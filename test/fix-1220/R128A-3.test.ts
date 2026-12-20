// R128A-3 (low, AI cost, the agent review of PR #128, 20 Dec 2026): KEEP-1 cached every call and kept the manual's cache
// alive while a call of its model and effort was due within 9 hours, a horizon weighed against a new cache write. What
// main pays for a lone agent is the plain input price, once a plan: CR1 caches only when another call is due within 55
// minutes. On Haiku 5.5 at a 240-minute tick the manual cost about 20% more than on main and a day with a single plan
// paid the write with no reader. Now the breakpoint is decided when the request is sent, by the keep-alive's own rule
// on the schedule, with a horizon taken from the model's read price.
//
// The cost model. Units: the manual at the plain input price is 1 (the list prices in PRICES).
// - A one-hour cache write costs 2. A read, a plan's or a keep-alive's, costs r, the read price over the input price:
//   0.1 on Haiku 5.5 (on both of its rate cards), 0.05 on Sonnet 5.5 and Opus 5.5, 0.025 on Fable 5.2.
// - main pays 1 a plan for a lone agent whose plans are more than 55 minutes apart.
// - A chain pays the write once, then a read every 50 minutes and a read at each plan.
// The horizon is H = 50 minutes x (floor(1/r) - 1), so any stretch of H carries at most floor(1/r) reads: at most one
// plain price. A keep-alive is sent while a call of the pair is due within H: the reads up to that call cost at most
// the plain price main pays for it. A request with no living cache writes it only when two more calls of the pair are
// due within H: those two pay at most one plain price in reads, so the write (one plain price more than main) and they
// cost at most what main pays (2 + 1 against 3). With one later call or none (the end of the active hours, a single
// plan in the day, a chat while every agent is paused) the manual goes at the plain price, as on main.
//
// The judgement calls, each on the side of never dearer than main: the chain is compared with main's plain price, not
// with a write; a write needs two calls due, since one alone never pays it back (2 + r against 2); a model with two rate
// cards is priced by its larger read share. The schedule's estimate of a next plan stays CR1's (the shortest cycle plus
// the whole window of the plan's actions). Its longest cycle (a quiet plan doubles the tick) would be safer still, but it
// would end the saving at the default tick on Haiku 5.5 (two cycles of 250 minutes are over its 450), while the default
// tick must keep saving on every model. The price of that choice, on Haiku 5.5 at the default tick: two quiet plans in a
// row at the top of their jitter, right after a write, carry 6 reads each and cost a fifth of one plain send more than
// main; a whole day of such plans still costs less than main (3.8 against 4).
// R128A-3 failed on 48f2cff (KEEP-1 with R128A-1 and R128A-2): the lone Haiku 5.5 plan at a 240-minute tick was cached.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Mnemonic } from '@multiversx/sdk-core'
import type { Config } from '../../src/config.ts'
import * as S from '../../src/strategist/strategist.ts'
import type { Strategist } from '../../src/strategist/strategist.ts'
import { snapshot } from '../fixtures.ts'

const HAIKU = 'claude-haiku-5-5'
const SONNET = 'claude-sonnet-5-5'
const OPUS = 'claude-opus-5-5'
const FABLE = 'claude-fable-5-2'
const MIN = 60_000
/** A Monday at the start of the default active hours (06:00 to 22:00 UTC). */
const MORNING = Date.parse('2026-12-21T06:00:00Z')

type Sent = { system: { cache_control?: unknown }[]; max_tokens: number }
type Inner = { nextAt: Map<number, number>; strategistFor(m: string): Strategist; shadowStrategistFor(m: string, e: string): Strategist }

const answer = (u: { read?: number; write?: number }, out: number) => ({ model: 'x', stop_reason: out ? 'end_turn' : 'max_tokens', content: out ? [{ type: 'text', text: 'ok' }] : [], usage: { input_tokens: 10, output_tokens: out, cache_read_input_tokens: u.read ?? 0, cache_creation_input_tokens: u.write ?? 0 } })

/** Lets the keep-alive that a timer started finish (its request and what follows). */
const settle = async () => {
  for (let i = 0; i < 5; i++) await new Promise(r => setImmediate(r))
}

function config(dir: string): Config {
  return {
    mnemonic: Mnemonic.generate().toString(), dataDir: dir, gatewayUrl: 'http://127.0.0.1:9', apiUrl: 'http://127.0.0.1:9', foxleagueUrl: 'http://127.0.0.1:9',
    gatewayRps: 5, apiRps: 1, foxleagueRps: 5, anthropicApiKey: 'sk-ant-not-a-real-key-for-this-test-only', model: 'claude-sonnet-5', telegramToken: undefined, telegramChatId: undefined,
    isServer: false, defaultDryRun: true, maxAgents: 5,
  } as Config
}

/** Records the requests of a strategist of the service; Anthropic writes the cache only for a request with the breakpoint. */
function record(st: Strategist) {
  const streamed: Sent[] = []
  const plain: Sent[] = []
  ;(st as unknown as { client: unknown }).client = { beta: { messages: {
    stream: (p: Sent) => ({ finalMessage: async () => (streamed.push(p), answer(p.system[0]!.cache_control ? { write: 110_000 } : {}, 10)) }),
    create: async (p: Sent) => (plain.push(p), answer({ read: 110_000 }, 0)),
  } } }
  return { streamed, plain, cached: () => streamed.map(p => p.system[0]!.cache_control !== undefined) }
}

/** One agent of the service, alone on its model at medium effort, planning now (06:00 UTC, its next tick not set yet). */
async function lone(o: { model: string; tick: number; hours?: [number, number] }) {
  const { Service } = await import('../../src/service.ts')
  const dir = mkdtempSync(join(tmpdir(), 'foxagent-r128a3-'))
  const svc = new Service(config(dir))
  svc.ensureAgents()
  ;(svc as unknown as { started: boolean }).started = true // as start() sets it: the cache rule reads the schedule (R128A-4)
  svc.store.updateSettings(0, { activeHoursUtc: o.hours ?? [6, 22], tickMinutes: o.tick, tickJitterMinutes: 10, aiModel: o.model, aiEffort: 'medium' })
  const inner = svc as unknown as Inner
  const st = inner.strategistFor(o.model)
  return { svc, inner, st, dir, ...record(st) }
}

test('R128A-3 the manual is cached only where the chain costs no more than the plain price main pays: two calls due within a horizon from the model\'s read price to write it, one to keep it', async t => {
  t.mock.method(console, 'log', () => undefined)
  const dirs: string[] = []
  try {
    const at = async (o: { model: string; tick: number; hours?: [number, number] }) => {
      t.mock.timers.reset()
      t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: MORNING })
      const one = await lone(o)
      dirs.push(one.dir)
      await one.st.ask(snapshot(), 'plan now')
      return one
    }

    // The reviewer's case: Haiku 5.5 at a 240-minute tick, its next plans about 7 and 14 hours on. Main sends the manual
    // at the plain price; so does this rule now, with no write and no keep-alive.
    const long = await at({ model: HAIKU, tick: 240 })
    assert.deepEqual(long.cached(), [false], 'Haiku 5.5 at a 240-minute tick: the plain price, as on main')
    t.mock.timers.tick(50 * MIN)
    await settle()
    assert.equal(long.plain.length, 0, 'nothing to keep alive')
    long.st.stopKeepAlive()

    // A single plan in the day: the next one fits in the active hours, the one after it does not.
    const single = await at({ model: OPUS, tick: 240, hours: [6, 14] })
    assert.deepEqual(single.cached(), [false], 'one later plan cannot pay the write back')
    single.st.stopKeepAlive()

    // Where two plans fit in its horizon, the model caches: every model at the default tick, the dearer ones at 240.
    for (const [model, tick] of [[HAIKU, 120], [SONNET, 120], [OPUS, 120], [FABLE, 120], [SONNET, 240], [OPUS, 240], [FABLE, 240]] as const) {
      const one = await at({ model, tick })
      assert.deepEqual(one.cached(), [true], `${model} at a ${tick}-minute tick: cached`)
      t.mock.timers.tick(50 * MIN)
      await settle()
      assert.equal(one.plain.length, 1, `${model} at a ${tick}-minute tick: kept alive 50 minutes on`)
      one.st.stopKeepAlive()
    }

    // A keep-alive is sent while a call is due within the horizon: Haiku 5.5's is 450 minutes, Opus 5.5's 950.
    for (const [model, sent] of [[HAIKU, 0], [OPUS, 1]] as const) {
      const one = await at({ model, tick: 120 })
      one.inner.nextAt.set(0, MORNING + 50 * MIN + 456 * MIN)
      t.mock.timers.tick(50 * MIN)
      await settle()
      assert.equal(one.plain.length, sent, `${model}: the next plan 456 minutes after the keep-alive is due`)
      one.st.stopKeepAlive()
    }

    // A chat while the only agent is paused: a living cache is read (by any strategist of the pair), a dead one is not
    // written again for nobody (CR1 sent it at the plain price; KEEP-1 wrote it).
    const chat = await at({ model: HAIKU, tick: 120 })
    chat.svc.store.setPaused(0, true)
    const shadow = chat.inner.shadowStrategistFor(HAIKU, 'medium')
    const other = record(shadow)
    t.mock.timers.tick(30 * MIN)
    await shadow.ask(snapshot(), 'how are we doing?')
    assert.deepEqual(other.cached(), [true], 'the cache of the other strategist of the pair still lives: read it')
    t.mock.timers.tick(90 * MIN)
    await settle()
    assert.equal(chat.plain.length + other.plain.length, 0, 'no keep-alive while nobody plans')
    await chat.st.ask(snapshot(), 'and now?')
    assert.deepEqual(chat.cached(), [true, false], 'an hour and a half on, the cache is gone and nothing is due: the plain price')
    chat.st.stopKeepAlive()
    shadow.stopKeepAlive()

    // A schedule that cannot be read at the request: the plain price; the plan is not failed for it.
    const errors: string[] = []
    t.mock.method(console, 'error', (m: string) => errors.push(m))
    const bare = new S.Strategist('test-key', HAIKU, 'medium', () => {
      throw new Error('database is locked')
    })
    const seen = record(bare)
    await bare.ask(snapshot(), 'plan now')
    assert.deepEqual(seen.cached(), [false])
    assert.match(errors.join('\n'), /schedule could not be read \(database is locked\), sent at the plain price/)
    bare.stopKeepAlive()

    // The horizon, from the read price: the reads over one horizon cost at most the plain price, one more would not.
    const horizon = (S as unknown as { keepHorizonMs?: (m: string) => number }).keepHorizonMs
    assert.equal(typeof horizon, 'function', 'keepHorizonMs')
    // The keep-alive is Claude's only: DeepSeek caches by itself (DS-11), so its models have no horizon to weigh.
    const claude = Object.keys(S.MODELS).filter(m => S.providerOf(m) === 'anthropic')
    assert.deepEqual(claude.map(m => [m, horizon!(m) / MIN]), [[HAIKU, 450], [SONNET, 950], [OPUS, 950], [FABLE, 1950]])
    for (const m of claude) {
      const share = Math.max(...S.rateCards(m).map(([input, , read]) => read / input))
      const reads = horizon!(m) / (50 * MIN) + 1
      assert.ok(reads * share <= 1 + 1e-9, `${m}: ${reads} reads at ${share} of the input price`)
      assert.ok((reads + 1) * share > 1 + 1e-9, `${m}: the longest such horizon`)
    }
  } finally {
    t.mock.timers.reset()
    for (const dir of dirs) rmSync(dir, { recursive: true, force: true })
  }
})
