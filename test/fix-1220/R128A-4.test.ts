// R128A-4 (low, AI cost, the re-review of PR #128, 20 Dec 2026): `cli tick N` builds a Service, never starts it and
// ticks once. That process has no schedule, so every agent counted as planning now and two calls were found due: the
// request paid the one-hour cache write and the process ended with nobody to read it, where main paid the plain price.
// Now the cache rule says no until the service was started. R128A-4 failed on f61a20c.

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

test('R128A-4 a service that was never started (cli tick) sends the manual at the plain price and keeps nothing alive', async t => {
  t.mock.method(console, 'log', () => undefined)
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: MORNING })
  const { Service } = await import('../../src/service.ts')
  const dir = mkdtempSync(join(tmpdir(), 'foxagent-r128a4-'))
  try {
    const svc = new Service(config(dir))
    svc.ensureAgents()
    svc.store.updateSettings(0, { activeHoursUtc: [6, 22], tickMinutes: 120, tickJitterMinutes: 10, aiModel: HAIKU, aiEffort: 'medium' })
    const st = (svc as unknown as Inner).strategistFor(HAIKU)
    const r = record(st)
    await st.ask(snapshot(), 'plan now')
    assert.deepEqual(r.cached(), [false], 'never started: the plain price, as on main')
    t.mock.timers.tick(50 * MIN)
    await settle()
    assert.equal(r.plain.length, 0, 'nothing kept alive for a process that ends after its tick')
    // The control: the same agent once the service runs its schedule caches, as R128A-3 says.
    ;(svc as unknown as { started: boolean }).started = true
    await st.ask(snapshot(), 'plan now')
    assert.deepEqual(r.cached(), [false, true], 'started: cached at the default tick')
    st.stopKeepAlive()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
