// CUT-1 (production, 31 Dec 2026, agent 7): at 21:50 UTC its plan decided to buy Condition Recovery for 7 starters
// (77 to 85 condition) before the 22:50 lock of its cup match T7802. The scheduler put that action at 22:34, a random
// moment of the 48-minute window, which was capped at the next lock but not at the end of the active hours (06 to 22
// UTC). At 22:34 the plan logged "plan ended: active hours are over (until 22:00 UTC)" and the recovery never ran.
// Since 1 Dec 29 plans were cut this way and lost about 37 actions. Now a routine plan's window ends with the active
// hours: what fits runs before they end and what does not is dropped with its own line, never cut in silence.
import { mock, test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Mnemonic } from '@multiversx/sdk-core'
import type { Config } from '../../src/config.ts'
import { Service } from '../../src/service.ts'
import { extensions } from '../../src/extensions.ts'
import * as settings from '../../src/store/settings.ts'
import { parseAction, type PlannedAction } from '../../src/executor/actions.ts'
import { snapshot } from '../fixtures.ts'

const act = (raw: unknown): PlannedAction => ({ action: parseAction(raw), reason: '' })
const at = (hhmm: string, day = '2026-12-31') => Date.parse(`${day}T${hhmm}:00Z`)
const hhmmss = (ms: number) => new Date(ms).toISOString().slice(11, 19)
const train = (n: number) => act({ type: 'train', player_nonce: n, attribute: 'speed' })
const recovery = () => act({ type: 'buy', product: 'condition_recovery', player_nonces: [1, 2, 3, 4, 5, 6, 7] })

function testConfig(dir: string): Config {
  return {
    mnemonic: Mnemonic.generate().toString(), dataDir: dir, gatewayUrl: 'http://127.0.0.1:9', apiUrl: 'http://127.0.0.1:9', foxleagueUrl: 'http://127.0.0.1:9',
    gatewayRps: 5, apiRps: 1, foxleagueRps: 5, anthropicApiKey: undefined, model: 'claude-haiku-5-5', telegramToken: undefined, telegramChatId: undefined,
    isServer: false, defaultDryRun: true, maxAgents: 5,
  } as Config
}

/**
 * Runs a plan through runPlan on a clock frozen at `t0` (a 60-minute tick: a 48-minute window, 30 s between actions);
 * each action takes `runsMs` of that clock. Returns when each action reached the executor and the plan's info lines.
 */
async function runPlanned(t0: number, hours: [number, number], actions: PlannedAction[], o: { random: () => number; routine?: boolean; runsMs?: number; lock?: number }) {
  const svc = new Service(testConfig(mkdtempSync(join(tmpdir(), 'foxagent-cut-'))))
  svc.ensureAgents()
  svc.store.updateSettings(0, { tickMinutes: 60, tickJitterMinutes: 10, minGapSeconds: 30, activeHoursUtc: hours, actionProbability: 1, paidTrainingPerDay: 10 })
  const ran: { type: string; at: number }[] = []
  const snap = snapshot()
  // Enough training sessions for every plan below, so none waits for the new game day (RESET-1).
  snap.auth!.shop!.training!.slots_banked = 10
  if (o.lock) snap.auth!.upcoming!.matches = [{ phase: 'upcoming', strategy_locks_at: new Date(o.lock).toISOString() } as never]
  mock.timers.enable({ apis: ['Date'], now: t0 })
  const realRandom = Math.random
  try {
    const s = svc as unknown as { snapshot: unknown; notify: unknown; pause: unknown; executor: unknown; runPlan: (a: unknown, p: PlannedAction[], routine: boolean, snap?: unknown) => Promise<void> }
    s.snapshot = async () => snap
    ;(svc as unknown as { snapshots: Map<number, unknown> }).snapshots.set(0, snap)
    s.notify = () => undefined
    s.pause = async (ms: number) => { mock.timers.tick(Math.max(0, ms)) }
    s.executor = { liveEnabled: false, run: async (_a: unknown, _w: unknown, _s: unknown, a: PlannedAction[]) => { ran.push({ type: a[0]!.action.type, at: Date.now() }); mock.timers.tick(o.runsMs ?? 0); return [] } }
    Math.random = o.random
    await s.runPlan(svc.store.agent(0), actions, o.routine ?? true, snap)
  } finally {
    Math.random = realRandom
    mock.timers.reset()
  }
  const info = svc.store.activity(0, 50).filter(r => r.status === 'info').map(r => r.summary).reverse()
  return { ran, info }
}

test('CUT-1: a plan made at 21:50 with active hours to 22:00 runs its action before they end', async () => {
  // The draw of 31 Dec: 44 minutes into the 48-minute window, 22:34.
  const { ran, info } = await runPlanned(at('21:50'), [6, 22], [recovery()], { random: () => 44 / 48 })
  assert.deepEqual(ran.map(r => r.type), ['buy'], `the recovery never ran: ${info.join('; ')}`)
  assert.ok(ran[0]!.at < at('22:00'), `it ran at ${hhmmss(ran[0]!.at)}`)
  assert.deepEqual(info, [])
})

test('CUT-1: hours across midnight end the next morning, an all-day agent keeps its whole window', async () => {
  const night = await runPlanned(at('03:50'), [20, 4], [recovery()], { random: () => 0.99 })
  assert.deepEqual(night.ran.map(r => r.at < at('04:00')), [true], night.info.join('; '))
  // 22:00 is inside [20, 4]: the window is the whole 48 minutes.
  const evening = await runPlanned(at('22:00'), [20, 4], [recovery()], { random: () => 0.5 })
  assert.deepEqual(evening.ran.map(r => hhmmss(r.at)), ['22:24:00'])
  const allDay = await runPlanned(at('23:50'), [0, 24], [recovery()], { random: () => 0.5 })
  assert.deepEqual(allDay.ran.map(r => hhmmss(r.at)), ['00:14:00'])
})

test('CUT-1: actions that take their time still run before the end: each leaves the ones after it room', async () => {
  const { ran, info } = await runPlanned(at('21:50'), [6, 22], [train(1), train(2), train(3), recovery()], { random: () => 0.99, runsMs: 60_000 })
  assert.deepEqual(ran.map(r => r.type), ['train', 'train', 'train', 'buy'], info.join('; '))
  assert.ok(ran.every(r => r.at < at('22:00')), ran.map(r => hhmmss(r.at)).join(', '))
})

test('CUT-1: what no longer fits before the end is dropped with its own line, never cut in silence', async () => {
  // Three minutes left, 30 s between actions: six fit, the seventh would start at 22:00.
  const { ran, info } = await runPlanned(at('21:57'), [6, 22], Array.from({ length: 8 }, (_, i) => train(i + 1)), { random: () => 0.5 })
  assert.equal(ran.length, 6, ran.map(r => hhmmss(r.at)).join(', '))
  assert.ok(ran.every(r => r.at < at('22:00')))
  assert.deepEqual(info, [7, 8].map(n => `dropped from this plan: train #${n} speed: the time the actions before it take leaves no room before the active hours end (22:00 UTC); the next plan can play it`))
})

test('CUT-1: an owner request is unchanged: it runs at once and the end of the hours never stops it', async () => {
  const { ran, info } = await runPlanned(at('21:59'), [6, 22], [train(1), train(2), train(3), train(4)], { random: () => 0.5, routine: false })
  assert.deepEqual(ran.map(r => hhmmss(r.at)), ['21:59:00', '21:59:30', '22:00:00', '22:00:30'])
  assert.deepEqual(info, [])
})

test('CUT-1: a plan with our lock inside its window runs unsplit, also when the active hours end before that lock', async () => {
  // An extension of the install (src/extensions.ts) splits an action, except in a plan that prepares a match.
  extensions.splitAction = p => [1, 2, 3].map(index => ({ ...p, piece: { group: 1, index, of: 3 } }))
  try {
    for (const from of ['20:30', '21:50', '21:56']) {
      const { ran, info } = await runPlanned(at(from), [6, 22], [recovery()], { random: () => 0.5, lock: at(from) + 15 * 60_000 })
      assert.equal(ran.length, 1, `at ${from}: ${info.join('; ')}`)
    }
    // With no lock ahead it is split while the hours have room for its pieces.
    assert.equal((await runPlanned(at('21:50'), [6, 22], [recovery()], { random: () => 0.5 })).ran.length, 3)
  } finally {
    delete extensions.splitAction
  }
})

test('CUT-1: activeHoursEnd gives when the hours end, whatever their shape', () => {
  const end = (settings as unknown as { activeHoursEnd?: (h: [number, number], at: Date) => number }).activeHoursEnd
  assert.equal(typeof end, 'function', 'a helper next to insideActiveHours')
  const of = (h: [number, number], t: number) => { const e = end!(h, new Date(t)); return Number.isFinite(e) ? new Date(e).toISOString().slice(0, 16) : e }
  assert.equal(of([6, 22], at('21:50')), '2026-12-31T22:00')
  assert.equal(of([6, 22], at('06:00')), '2026-12-31T22:00')
  assert.equal(of([20, 4], at('21:00')), '2027-01-01T04:00')
  assert.equal(of([20, 4], at('03:59')), '2026-12-31T04:00')
  assert.equal(of([6, 24], at('23:50')), '2027-01-01T00:00')
  assert.equal(of([0, 24], at('23:50')), Infinity)
  // Outside them nothing is left to cap: the plan's own check ends it.
  assert.equal(of([6, 22], at('23:00')), Infinity)
})
