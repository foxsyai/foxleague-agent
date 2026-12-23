// Owner, 2026-10-24 (option 1 of the cost review, PR #28): the game manual is cached for an hour, and a cache write
// costs twice the input. A single agent at the 2-hour tick found the cache expired at every plan and paid the write
// each time, so the manual was cached only when another call was due within the hour (PR #29). A lone agent whose cycle
// is longer than the hour then never cached at all: one at a 60-minute tick made 137 plans with no cache read.
// KEEP-1 (2026-12-20): every call carries the one-hour breakpoint. A cache that served or stored the manual is read
// again by a max_tokens 0 request 50 minutes after its last use, while another call of its model and effort is due: a
// read costs a fraction of the input and renews the hour, so the cache is written once and the next plans read it.
// R128A-3 (agent review of PR #128): the breakpoint is decided when the request is sent again, by the keep-alive's own
// rule with a horizon from the model's read price, so no chain costs more than the plain price (test/fix-1220/R128A-3).

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Mnemonic } from '@multiversx/sdk-core'
import type { Config } from '../src/config.ts'
import { Strategist, keepHorizonMs } from '../src/strategist/strategist.ts'
import { snapshot } from './fixtures.ts'

type Sent = { system: { text?: string; cache_control?: unknown }[]; max_tokens: number; tools?: unknown; thinking?: unknown; output_config?: unknown; tool_choice?: unknown; model?: string; messages?: unknown }
type Usage = { read?: number; write?: number }

/**
 * A strategist whose client records each request: `streamed` the plans, chat and /ask (streamed), `plain` the
 * keep-alives (sent unstreamed). Each answers with the given cache counts.
 */
function recording(keepWarm: (model: string, effort: string, within?: number, calls?: number) => boolean = () => true, usage: { call?: Usage; keepAlive?: Usage | Error } = {}, model = 'claude-sonnet-5', effort = 'medium') {
  const booked: number[] = []
  const told: string[] = []
  const s = new Strategist('test-key', model, effort as never, keepWarm as never, { book: usd => booked.push(usd), say: text => told.push(text) })
  const streamed: Sent[] = []
  const plain: Sent[] = []
  const answer = (u: Usage, out: number) => ({ model: 'claude-sonnet-5', stop_reason: out ? 'end_turn' : 'max_tokens', content: out ? [{ type: 'text', text: 'ok' }] : [], usage: { input_tokens: 10, output_tokens: out, cache_read_input_tokens: u.read ?? 0, cache_creation_input_tokens: u.write ?? 0 } })
  ;(s as unknown as { client: unknown }).client = {
    beta: { messages: {
      stream: (p: Sent) => ({ finalMessage: async () => (streamed.push(p), answer(usage.call ?? { write: 60_000 }, 10)) }),
      create: async (p: Sent) => {
        plain.push(p)
        if (usage.keepAlive instanceof Error) throw usage.keepAlive
        return answer(usage.keepAlive ?? { read: 60_000 }, 0)
      },
    } },
  }
  return { s, streamed, plain, booked, told }
}

/** Lets the keep-alive that a timer started finish (its request and what follows). */
const settle = async () => {
  for (let i = 0; i < 5; i++) await new Promise(r => setImmediate(r))
}

test('a call carries the one-hour cache breakpoint when two more calls of its pair are due within its model\'s horizon, else goes at the plain price (R128A-3)', async () => {
  // KEEP-1 put the breakpoint on every call whatever the schedule said, so a call with nothing due after it paid the
  // write for nobody. The schedule is asked at each request again (a living cache asks nothing).
  let due = true
  const asked: unknown[][] = []
  const r = recording((m, e, within, calls) => (asked.push([m, e, within, calls]), due), { call: { write: 0 } })
  await r.s.ask(snapshot(), 'how are we doing?')
  due = false
  await r.s.ask(snapshot(), 'and now?')
  assert.deepEqual(r.streamed.map(p => p.system[0]!.cache_control), [{ type: 'ephemeral', ttl: '1h' }, undefined])
  const pair = ['claude-sonnet-5', 'medium', keepHorizonMs('claude-sonnet-5'), 2]
  assert.deepEqual(asked, [pair, pair], 'two calls of the pair within its horizon, asked at each request')
  assert.match(String(r.streamed[0]!.system[0]!.text), /./, 'the manual is sent')
  assert.equal(r.streamed[1]!.system[0]!.text, r.streamed[0]!.system[0]!.text, 'the same bytes, cached or not')
  r.s.stopKeepAlive()
})

test('a cached call is kept alive 50 minutes later by a max_tokens 0 request that reads the same prefix, and its cost is booked', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() })
  const r = recording()
  await r.s.ask(snapshot(), 'one')
  t.mock.timers.tick(49 * 60_000)
  await settle()
  assert.equal(r.plain.length, 0, 'not before 50 minutes')
  t.mock.timers.tick(60_000)
  await settle()
  assert.equal(r.plain.length, 1, 'one keep-alive at 50 minutes')
  const k = r.plain[0]!
  const call = r.streamed[0]!
  assert.equal(k.max_tokens, 0)
  assert.deepEqual(k.system, call.system, 'the same system prompt, manual and breakpoint')
  assert.deepEqual([k.tools, k.thinking, k.output_config, k.tool_choice, k.model], [call.tools, call.thinking, call.output_config, call.tool_choice, call.model], 'the same tools, thinking, effort and model')
  assert.equal(r.booked.length, 1, 'its cost goes to the AI spend')
  assert.ok(r.booked[0]! > 0)
  // It read the cache, so it renews itself 50 minutes on.
  t.mock.timers.tick(50 * 60_000)
  await settle()
  assert.equal(r.plain.length, 2)
  r.s.stopKeepAlive()
})

test('a real call within the 50 minutes postpones the keep-alive; none is sent while calls keep coming', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() })
  const r = recording(undefined, { call: { read: 60_000 } })
  await r.s.ask(snapshot(), 'one')
  t.mock.timers.tick(40 * 60_000)
  await r.s.ask(snapshot(), 'two')
  t.mock.timers.tick(40 * 60_000)
  await settle()
  assert.equal(r.plain.length, 0, '40 minutes after the second call: none yet')
  t.mock.timers.tick(10 * 60_000)
  await settle()
  assert.equal(r.plain.length, 1)
  r.s.stopKeepAlive()
})

test('no keep-alive when no other call of the pair is due, after a call that neither read nor wrote, or once the strategist moved to another model', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() })
  let due = false
  const asked: string[][] = []
  // Two calls due when the request is sent (R128A-3 asks then too), none when its keep-alive is due.
  const lone = recording((m, e, _within, calls = 1) => calls > 1 || (asked.push([m, e]), due))
  await lone.s.ask(snapshot(), 'one')
  t.mock.timers.tick(50 * 60_000)
  await settle()
  assert.equal(lone.plain.length, 0, 'nothing due: the cache is left to expire')
  assert.deepEqual(asked, [['claude-sonnet-5', 'medium']], 'the schedule is asked for the pair, when the keep-alive is due')
  due = true
  t.mock.timers.tick(60 * 60_000)
  await settle()
  assert.equal(lone.plain.length, 0, 'the chain ended: only the next real call starts it again')

  const below = recording(() => true, { call: { read: 0, write: 0 } })
  await below.s.ask(snapshot(), 'one')
  t.mock.timers.tick(50 * 60_000)
  await settle()
  assert.equal(below.plain.length, 0, 'a request the cache did not take (below its minimum) arms nothing')

  const moved = recording()
  await moved.s.ask(snapshot(), 'one')
  moved.s.configure('claude-opus-5-6', 'medium')
  t.mock.timers.tick(50 * 60_000)
  await settle()
  assert.equal(moved.plain.length, 0, 'the old model\'s cache is no longer this strategist\'s')
})

test('a keep-alive that fails or did not read the cache ends the chain, and stopKeepAlive drops a pending one', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() })
  const errors: string[] = []
  t.mock.method(console, 'error', (m: string) => errors.push(m))
  t.mock.method(console, 'log', () => undefined)
  const failing = recording(() => true, { keepAlive: new Error('overloaded') })
  await failing.s.ask(snapshot(), 'one')
  t.mock.timers.tick(50 * 60_000)
  await settle()
  assert.equal(failing.plain.length, 1)
  assert.match(errors.join('\n'), /keep-alive .* failed \(overloaded\)/)
  assert.equal(failing.booked.length, 0, 'nothing answered, nothing booked')
  t.mock.timers.tick(60 * 60_000)
  await settle()
  assert.equal(failing.plain.length, 1, 'not retried')

  const cold = recording(() => true, { keepAlive: { read: 0, write: 0 } })
  await cold.s.ask(snapshot(), 'one')
  t.mock.timers.tick(50 * 60_000)
  await settle()
  t.mock.timers.tick(50 * 60_000)
  await settle()
  assert.equal(cold.plain.length, 1, 'a keep-alive that neither read nor wrote does not renew itself')

  const stopped = recording()
  await stopped.s.ask(snapshot(), 'one')
  stopped.s.stopKeepAlive()
  t.mock.timers.tick(50 * 60_000)
  await settle()
  assert.equal(stopped.plain.length, 0)
})

test('the keep-alive is sent at the effort of the request it follows, with the same fallback parameters, and one chain keeps a pair however many strategists use it', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() })
  const r = recording(() => true, {}, 'claude-opus-5-6', 'high')
  const plan = (r.s as unknown as { planFromRequest(q: string, c?: AbortSignal, e?: string): Promise<unknown> }).planFromRequest.bind(r.s)
  await plan('one', undefined, 'low')
  const twin = recording(() => true, {}, 'claude-opus-5-6', 'high')
  await (twin.s as unknown as { planFromRequest(q: string, c?: AbortSignal, e?: string): Promise<unknown> }).planFromRequest('one', undefined, 'low')
  t.mock.timers.tick(50 * 60_000)
  await settle()
  assert.equal(r.plain.length + twin.plain.length, 1, 'one keep-alive for the pair, not one per strategist')
  const k = twin.plain[0] ?? r.plain[0]!
  const call = twin.streamed[0]!
  assert.deepEqual((k.output_config as { effort: string }).effort, 'low', 'the pair\'s effort, not the strategist\'s own')
  assert.deepEqual([(k as { betas?: unknown }).betas, (k as { fallbacks?: unknown }).fallbacks], [(call as { betas?: unknown }).betas, (call as { fallbacks?: unknown }).fallbacks])
  assert.deepEqual((k as { fallbacks?: unknown }).fallbacks, 'default', 'Opus 5.6 is asked with fallbacks, the keep-alive too')
  r.s.stopKeepAlive()
  twin.s.stopKeepAlive()
})

test('a slow answer that ends after a later call does not move the keep-alive earlier', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() })
  const r = recording()
  let release!: () => void
  const slow = new Promise<void>(res => (release = res))
  const client = (r.s as unknown as { client: { beta: { messages: { stream: (p: Sent) => { finalMessage: () => Promise<unknown> } } } } }).client
  const plainStream = client.beta.messages.stream
  let first = true
  client.beta.messages.stream = (p: Sent) => {
    if (!first) return plainStream(p)
    first = false
    return { finalMessage: async () => (await slow, plainStream(p).finalMessage()) }
  }
  const one = r.s.ask(snapshot(), 'slow, sent at 0')
  t.mock.timers.tick(20 * 60_000)
  await r.s.ask(snapshot(), 'quick, sent at 20')
  release()
  await one
  t.mock.timers.tick(50 * 60_000 - 1)
  await settle()
  assert.equal(r.plain.length, 0, 'not at 50 minutes after the older call')
  t.mock.timers.tick(1)
  await settle()
  assert.equal(r.plain.length, 1, 'exactly 50 minutes after the latest call')
  r.s.stopKeepAlive()
})

test('a keep-alive that writes instead of reading, or that the API refuses, is told to the owner once and ends the chain', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() })
  t.mock.method(console, 'error', () => undefined)
  t.mock.method(console, 'log', () => undefined)
  // Pairs no other test of this file uses: what a pair's keep-alive came to holds for the whole process.
  const miss = recording(() => true, { keepAlive: { write: 90_000 } }, 'claude-haiku-5-5', 'low')
  await miss.s.ask(snapshot(), 'one')
  t.mock.timers.tick(50 * 60_000)
  await settle()
  t.mock.timers.tick(60 * 60_000)
  await settle()
  assert.equal(miss.plain.length, 1, 'not renewed: a write means its prefix is not the plans\'')
  assert.equal(miss.booked.length, 1, 'its cost is booked all the same')
  assert.equal(miss.told.length, 1)
  assert.match(miss.told[0]!, /cannot be kept alive \(a keep-alive wrote 90000 tokens/)
  const asked = miss.plain.length
  await miss.s.ask(snapshot(), 'two')
  t.mock.timers.tick(50 * 60_000)
  await settle()
  assert.equal(miss.told.length, 1, 'told once per pair')
  assert.equal(miss.plain.length, asked, 'and no keep-alive follows')

  const { default: Anthropic } = await import('@anthropic-ai/sdk')
  const refused = recording(() => true, { keepAlive: new Anthropic.BadRequestError(400, { error: { message: 'max_tokens: 0 is not supported with fallbacks' } }, 'max_tokens: 0 is not supported with fallbacks', new Headers()) }, 'claude-opus-5-6', 'xhigh')
  await refused.s.ask(snapshot(), 'one')
  t.mock.timers.tick(50 * 60_000)
  await settle()
  assert.equal(refused.told.length, 1)
  assert.match(refused.told[0]!, /the API refused the keep-alive/)
  assert.equal((refused.s as unknown as { noFallback: Set<string> }).noFallback.size, 0, 'a refused keep-alive never turns the fallbacks off for the plans')
  refused.s.stopKeepAlive()
  miss.s.stopKeepAlive()
})

test('KEEP-8 once a keep-alive was refused, the pair is cached only when another call is due within the hour: no plan pays a cache write nobody reads', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() })
  t.mock.method(console, 'error', () => undefined)
  const { default: Anthropic } = await import('@anthropic-ai/sdk')
  const no = new Anthropic.BadRequestError(400, { error: { message: 'max_tokens: must be at least 1' } }, 'max_tokens: must be at least 1', new Headers())
  let nextInMinutes = 120
  const schedule = (_m: string, _e: string, within = 9 * 60 * 60_000) => nextInMinutes * 60_000 <= within
  const r = recording(schedule, { keepAlive: no }, 'claude-fable-5-2', 'high')
  const cached = () => r.streamed.map(p => p.system[0]!.cache_control !== undefined)
  await r.s.ask(snapshot(), 'one')
  t.mock.timers.tick(50 * 60_000)
  await settle()
  assert.equal(r.plain.length, 1)
  assert.match(r.told[0]!, /cached only when another call is due within the hour/, 'the owner is told what happens now')
  t.mock.timers.tick(70 * 60_000)
  await r.s.ask(snapshot(), 'two, the next one in 2 hours')
  assert.deepEqual(cached(), [true, false], 'the plain price, as before KEEP-1, instead of a write at every plan')
  nextInMinutes = 30
  await r.s.ask(snapshot(), 'three, another call in 30 minutes')
  nextInMinutes = 120
  t.mock.timers.tick(30 * 60_000)
  await r.s.ask(snapshot(), 'four, the cache of three still lives')
  assert.deepEqual(cached(), [true, false, true, true])
  t.mock.timers.tick(50 * 60_000)
  await settle()
  assert.equal(r.plain.length, 1, 'no second keep-alive for a pair that was refused')
  // Another strategist of the same pair (an agent's own model, a shadow) knows it too.
  const twin = recording(schedule, { keepAlive: no }, 'claude-fable-5-2', 'high')
  await twin.s.ask(snapshot(), 'one')
  assert.equal(twin.streamed[0]!.system[0]!.cache_control, undefined)
  assert.equal(twin.told.length, 0, 'told once for the pair, not once per strategist')
  // Another effort is another cache: untouched.
  const other = recording(schedule, {}, 'claude-fable-5-2', 'low')
  await other.s.ask(snapshot(), 'one')
  assert.ok(other.streamed[0]!.system[0]!.cache_control)
  other.s.stopKeepAlive()
})

test('R128A-1 a keep-alive stopped by the account (a usage limit reached, no credit left) tells nobody and gives nothing up: once it lifts, the pair\'s next call is cached and kept alive again', async t => {
  // Agent review of PR #128 (medium): Anthropic answers a reached workspace usage limit and an empty credit balance with
  // a 400 invalid_request_error (the fixtures of BEH-1 and LIFE-1), which the SDK makes a BadRequestError. The
  // keep-alive took it for a refusal of the keep-alive itself: the pair went back to CR1 until a restart and the owner
  // was told the cache cannot be kept alive, next to the account alert the failed plans already send.
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() })
  const errors: string[] = []
  t.mock.method(console, 'error', (m: string) => errors.push(m))
  t.mock.method(console, 'log', () => undefined)
  const { default: Anthropic } = await import('@anthropic-ai/sdk')
  const account: [string, string][] = [
    ['high', 'You have reached your specified workspace API usage limits. You will regain access on 2026-12-01 at 00:00 UTC.'],
    ['low', 'Your credit balance is too low to access the Anthropic API.'],
  ]
  for (const [effort, message] of account) {
    const err = Anthropic.APIError.generate(400, { type: 'error', error: { type: 'invalid_request_error', message } }, undefined, new Headers())
    assert.ok(err instanceof Anthropic.BadRequestError, 'the SDK class the keep-alive saw')
    // The next plan is due in two hours: within the keep-alive's horizon, never within the hour, so only KEEP-1's rule
    // caches it (CR1's, the rule of a pair given up, would not). A pair no other test of this file uses.
    const usage: { keepAlive: Usage | Error } = { keepAlive: err }
    const r = recording((_m, _e, within = 9 * 60 * 60_000) => within > 60 * 60_000, usage, 'claude-sonnet-5-6', effort)
    await r.s.ask(snapshot(), 'one')
    t.mock.timers.tick(50 * 60_000)
    await settle()
    assert.equal(r.plain.length, 1, `${effort}: the keep-alive was sent and failed`)
    assert.match(errors.join('\n'), /keep-alive claude-sonnet-5-6 at .* failed \(.*\): the cache is left to expire/)
    assert.deepEqual(r.told, [], `${effort}: nothing is said about the cache: the plans' account alert says what is wrong`)
    // The limit lifts: the next plan writes the cache again and the chain starts again.
    usage.keepAlive = { read: 60_000 }
    t.mock.timers.tick(70 * 60_000)
    await r.s.ask(snapshot(), 'two')
    assert.ok(r.streamed[1]!.system[0]!.cache_control, `${effort}: cached by KEEP-1's rule, not given up to CR1's`)
    t.mock.timers.tick(50 * 60_000)
    await settle()
    assert.equal(r.plain.length, 2, `${effort}: kept alive again`)
    r.s.stopKeepAlive()
  }
})

test('R128A-2 a new API key drops the pending keep-alive: the next real call starts the chain under that key, nothing is given up', async t => {
  // Agent review of PR #128 (low): the owner saves a key of another workspace while a keep-alive is pending. No plan
  // follows by itself, so the keep-alive was the first request with the new key: that workspace holds no cache entry,
  // it wrote the whole prefix at twice the input price and the pair was given up until a restart.
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() })
  t.mock.method(console, 'log', () => undefined)
  const usage: { keepAlive: Usage } = { keepAlive: { write: 90_000 } }
  const r = recording(() => true, usage, 'claude-sonnet-5-6', 'medium')
  await r.s.ask(snapshot(), 'one')
  // setApiKey makes a new connection; the test keeps its recorder in its place (no request leaves this computer).
  const client = (r.s as unknown as { client: unknown }).client
  r.s.setApiKey('another-test-key')
  ;(r.s as unknown as { client: unknown }).client = client
  t.mock.timers.tick(50 * 60_000)
  await settle()
  assert.equal(r.plain.length, 0, 'no keep-alive is the first request with the new key')
  assert.deepEqual(r.told, [], 'nothing given up')
  // The next real call writes the cache under the new key; its keep-alive reads it.
  usage.keepAlive = { read: 60_000 }
  t.mock.timers.tick(10 * 60_000)
  await r.s.ask(snapshot(), 'two')
  t.mock.timers.tick(50 * 60_000)
  await settle()
  assert.equal(r.plain.length, 1, 'the chain starts again from that call')
  assert.deepEqual(r.told, [])
  r.s.stopKeepAlive()
})

test('R128A-5 a request on its way when the owner saves a new API key arms no keep-alive: the next real call starts the chain under that key', async t => {
  // Re-review of 5a1ec06 (low): setApiKey drops the pending keep-alives, but a plan or a keep-alive already on its way
  // armed one when its answer came. With no real call in the next 50 minutes that keep-alive was the first request with
  // the new key: it wrote the cache at twice the input price, the pair was given up and the owner was told so.
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() })
  t.mock.method(console, 'log', () => undefined)
  type Client = { beta: { messages: { stream: (p: Sent) => { finalMessage: () => Promise<unknown> }; create: (p: Sent) => Promise<unknown> } } }
  const usage: { keepAlive: Usage } = { keepAlive: { write: 90_000 } }
  const r = recording(() => true, usage, 'claude-sonnet-5-6', 'medium')
  const client = (r.s as unknown as { client: Client }).client
  // setApiKey makes a new connection; the test keeps its recorder in its place (no request leaves this computer).
  const newKey = () => {
    r.s.setApiKey('another-test-key')
    ;(r.s as unknown as { client: unknown }).client = client
  }

  // A plan whose answer comes only after the key was saved.
  const stream = client.beta.messages.stream
  let answerPlan!: () => void
  const planHeld = new Promise<void>(res => { answerPlan = res })
  client.beta.messages.stream = (p: Sent) => ({ finalMessage: async () => { await planHeld; return stream(p).finalMessage() } })
  const asked = r.s.ask(snapshot(), 'one')
  await settle()
  newKey()
  answerPlan()
  await asked
  t.mock.timers.tick(50 * 60_000)
  await settle()
  assert.equal(r.plain.length, 0, 'the plan on its way armed no keep-alive for the new key')
  assert.deepEqual(r.told, [], 'nothing given up')

  // A keep-alive whose answer comes after the key was saved arms no next one and gives nothing up.
  client.beta.messages.stream = stream
  usage.keepAlive = { read: 60_000 }
  await r.s.ask(snapshot(), 'two')
  const create = client.beta.messages.create
  let answerKeepAlive!: () => void
  const keepAliveHeld = new Promise<void>(res => { answerKeepAlive = res })
  client.beta.messages.create = async (p: Sent) => { await keepAliveHeld; return create(p) }
  t.mock.timers.tick(50 * 60_000)
  await settle()
  newKey()
  answerKeepAlive()
  await settle()
  assert.equal(r.plain.length, 1, 'the keep-alive on its way was answered')
  usage.keepAlive = { write: 90_000 }
  t.mock.timers.tick(50 * 60_000)
  await settle()
  assert.equal(r.plain.length, 1, 'and armed no next one for the new key')
  assert.deepEqual(r.told, [], 'nothing given up')
  r.s.stopKeepAlive()
})

test('KEEP-9 a keep-alive whose timer fires late (the computer slept past the hour) is not sent: the cache is gone, nothing is refused', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() })
  const r = recording(() => true, { keepAlive: { write: 90_000 } }, 'claude-haiku-5-5', 'medium')
  await r.s.ask(snapshot(), 'one')
  // A sleeping computer stops the timer's clock, not the date.
  t.mock.timers.setTime(Date.now() + 3 * 60 * 60_000)
  t.mock.timers.tick(50 * 60_000)
  await settle()
  assert.equal(r.plain.length, 0)
  assert.equal(r.told.length, 0)
  await r.s.ask(snapshot(), 'two')
  assert.ok(r.streamed[1]!.system[0]!.cache_control, 'the next call caches as ever')
  r.s.stopKeepAlive()
})

test('a schedule that throws is caught: no unhandled rejection (it would turn the kill switch on)', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() })
  const errors: string[] = []
  t.mock.method(console, 'error', (m: string) => errors.push(m))
  const rejections: unknown[] = []
  const onRejection = (e: unknown) => rejections.push(e)
  process.on('unhandledRejection', onRejection)
  try {
    // It throws at the keep-alive, after a request that found two calls due (a throw at the request sends the manual
    // at the plain price: test/fix-1220/R128A-3.test.ts).
    const r = recording((_m, _e, _within, calls = 1) => {
      if (calls > 1) return true
      throw new Error('database is locked')
    })
    await r.s.ask(snapshot(), 'one')
    t.mock.timers.tick(50 * 60_000)
    await settle()
    assert.deepEqual(rejections, [])
    assert.match(errors.join('\n'), /keep-alive .* failed \(database is locked\)/)
    assert.equal(r.plain.length, 0)
  } finally {
    process.off('unhandledRejection', onRejection)
  }
})

test('without a schedule (the CLI) every call is still cached, and no keep-alive is sent', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() })
  const s = new Strategist('test-key', 'claude-sonnet-5', 'medium')
  const plain: unknown[] = []
  ;(s as unknown as { client: unknown }).client = { beta: { messages: {
    stream: () => ({ finalMessage: async () => ({ model: 'x', stop_reason: 'end_turn', content: [], usage: { input_tokens: 1, output_tokens: 1, cache_creation_input_tokens: 60_000 } }) }),
    create: async (p: unknown) => (plain.push(p), {}),
  } } }
  await s.ask(snapshot(), 'q')
  t.mock.timers.tick(50 * 60_000)
  await settle()
  assert.equal(plain.length, 0)
  s.stopKeepAlive()
})

test('the service books a keep-alive in the AI spend, tells the owner through its channel, and drops every keep-alive when it stops', async () => {
  const { Service } = await import('../src/service.ts')
  const svc = new Service({ ...testConfig(mkdtempSync(join(tmpdir(), 'foxagent-'))), anthropicApiKey: 'sk-ant-not-a-real-key-for-this-test-only' } as Config)
  svc.ensureAgents()
  const inner = svc as unknown as { strategistFor(m: string): Strategist; shadowStrategistFor(m: string, e: string): Strategist; notify(t: string): void; stopOnce(): Promise<void> }
  const all = svc.strategist!
  const own = inner.strategistFor('claude-haiku-5-5')
  const shadow = inner.shadowStrategistFor('claude-opus-5-6', 'high')
  const told: string[] = []
  inner.notify = (text: string) => void told.push(text)
  const total = () => Number(svc.store.getKv('model_usd_total') ?? 0)
  for (const st of [all, own, shadow]) {
    const before = total()
    ;(st as unknown as { book(usd: number): void }).book(0.25)
    assert.ok(Math.abs(total() - before - 0.25) < 1e-9, 'each strategist books into the AI spend')
    ;(st as unknown as { say(t: string): void }).say('x')
  }
  assert.equal(told.length, 3, 'each strategist tells the owner through the service')
  const stopped: Strategist[] = []
  for (const st of [all, own, shadow]) {
    const orig = st.stopKeepAlive.bind(st)
    st.stopKeepAlive = () => (stopped.push(st), orig())
  }
  await inner.stopOnce()
  assert.equal(stopped.length, 3, 'the stop drops the keep-alives of every strategist')
})

test('the CLI and older callers keep caching (no schedule known)', async () => {
  const s = new Strategist('test-key', 'claude-sonnet-5', 'medium')
  const systems: { cache_control?: unknown }[][] = []
  ;(s as unknown as { client: unknown }).client = { beta: { messages: { stream: (p: { system: { cache_control?: unknown }[] }) => ({ finalMessage: async () => { systems.push(p.system); return { model: 'x', stop_reason: 'end_turn', content: [], usage: { input_tokens: 1, output_tokens: 1 } } } }) } } }
  await s.ask(snapshot(), 'q')
  assert.ok(systems[0]![0]!.cache_control)
})

function testConfig(dir: string): Config {
  return {
    mnemonic: Mnemonic.generate().toString(), dataDir: dir, gatewayUrl: 'http://127.0.0.1:9', apiUrl: 'http://127.0.0.1:9', foxleagueUrl: 'http://127.0.0.1:9',
    gatewayRps: 5, apiRps: 1, foxleagueRps: 5, anthropicApiKey: undefined, model: 'claude-sonnet-5', telegramToken: undefined, telegramChatId: undefined,
    isServer: false, defaultDryRun: true, maxAgents: 5,
  } as Config
}

test('the service reads from its schedule whether another call is due in time: an active agent inside its hours, or a short cycle', async () => {
  const { Service } = await import('../src/service.ts')
  const svc = new Service(testConfig(mkdtempSync(join(tmpdir(), 'foxagent-'))))
  svc.ensureAgents()
  svc.store.addAgent(1, 'erd1qyu5wthldzr8wx5c9ucg8kjagg0jfs53s8nr3zpz3hypefsdd8ssycr6th')
  const inner = svc as unknown as { nextAt: Map<number, number>; callExpectedWithin: (within: number, now?: number) => boolean }
  const now = Date.now()
  for (const i of [0, 1]) svc.store.updateSettings(i, { activeHoursUtc: [0, 24], tickMinutes: 120, tickJitterMinutes: 10 })
  // Agent 1 is planning now (its entry is the moment it fired); agent 2 is due in 2 hours.
  inner.nextAt.set(0, now - 1000)
  inner.nextAt.set(1, now + 120 * 60_000)
  assert.equal(inner.callExpectedWithin(55 * 60_000, now), false, 'a lone cycle of 2 hours: nothing within the hour')
  inner.nextAt.set(1, now + 30 * 60_000)
  assert.equal(inner.callExpectedWithin(55 * 60_000, now), true, 'agent 2 plans in 30 minutes')
  svc.store.setPaused(1, true)
  assert.equal(inner.callExpectedWithin(55 * 60_000, now), false, 'a paused agent does not plan')
  svc.store.setPaused(1, false)
  svc.store.updateSettings(1, { activeHoursUtc: [(new Date(now + 30 * 60_000).getUTCHours() + 2) % 24, (new Date(now + 30 * 60_000).getUTCHours() + 3) % 24] })
  assert.equal(inner.callExpectedWithin(55 * 60_000, now), false, 'its next tick falls outside its active hours: no plan')
  // Agent review of PR #29 (low): an agent's next plan is set only after its plan's actions ran (up to 0.8 of its
  // tick), so a lone Zeus agent at 60 minutes plans again after about 90 minutes, not 50.
  svc.store.updateSettings(0, { tickMinutes: 60, tickJitterMinutes: 10 })
  assert.equal(inner.callExpectedWithin(55 * 60_000, now), false, 'a lone Zeus agent: its plan window comes first')
  svc.store.updateSettings(0, { tickMinutes: 25, tickJitterMinutes: 5 })
  assert.equal(inner.callExpectedWithin(55 * 60_000, now), true, 'the planning agent\'s own cycle and window are under the hour')
  svc.store.setKillSwitch(true)
  assert.equal(inner.callExpectedWithin(55 * 60_000, now), false, 'the kill switch stops every plan')
})

test('the service keeps a cache alive while a call of its pair is due within the horizon it is asked for; none once it stops', async () => {
  const { Service } = await import('../src/service.ts')
  const svc = new Service({ ...testConfig(mkdtempSync(join(tmpdir(), 'foxagent-'))), anthropicApiKey: 'sk-ant-not-a-real-key-for-this-test-only' } as Config)
  svc.ensureAgents()
  ;(svc as unknown as { started: boolean }).started = true // as start() sets it: the cache rule reads the schedule (R128A-4)
  const inner = svc as unknown as { nextAt: Map<number, number>; stopping: boolean; cacheRule(): (m: string, e: string, within: number, calls?: number) => boolean; aiOf(a: unknown): { model: string; effort: string } }
  const now = Date.now()
  svc.store.updateSettings(0, { activeHoursUtc: [0, 24], tickMinutes: 60, tickJitterMinutes: 5 })
  const ai = inner.aiOf(svc.store.agents()[0])
  // Since R128A-3 the strategist names the horizon (keepHorizonMs, from the model's read price); 9 hours here.
  const rule = (m: string, e: string, within = 9 * 60 * 60_000) => inner.cacheRule()(m, e, within)
  // A lone agent at the hour cycle, planning now (its entry is the moment it fired): its next plan is about 100
  // minutes away, past the hour, yet its cache is worth keeping.
  inner.nextAt.set(0, now - 1000)
  assert.equal(rule(ai.model, ai.effort), true, 'a lone agent at a 60-minute tick')
  assert.equal(rule(ai.model, ai.effort === 'low' ? 'high' : 'low'), false, 'another effort is another cache')
  inner.nextAt.set(0, now + 2 * 60 * 60_000)
  assert.equal(rule(ai.model, ai.effort, 55 * 60_000), false, 'KEEP-8 asks the same schedule with the cache\'s own life')
  inner.nextAt.set(0, now + 8 * 60 * 60_000)
  assert.equal(rule(ai.model, ai.effort), true, 'next plan in 8 hours (a 240-minute tick and its window): kept')
  inner.nextAt.set(0, now + 10 * 60 * 60_000)
  assert.equal(rule(ai.model, ai.effort), false, 'next plan in 10 hours: left to expire')
  inner.nextAt.set(0, now + 30 * 60_000)
  svc.store.setPaused(0, true)
  assert.equal(rule(ai.model, ai.effort), false, 'a paused agent does not plan')
  svc.store.setPaused(0, false)
  svc.store.setKillSwitch(true)
  assert.equal(rule(ai.model, ai.effort), false, 'the kill switch stops every plan')
  svc.store.setKillSwitch(false)
  inner.stopping = true
  assert.equal(rule(ai.model, ai.effort), false, 'a stopping service sends none')
})
