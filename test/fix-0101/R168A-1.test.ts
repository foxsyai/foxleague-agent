// R168A-1 (agent review of PR #168, AI spend): a Node timer can fire before the moment it was set for by the wall clock:
// by 1 ms now and then (measured on Node 22.22: 50 of 3,000 timers of 200 ms set at once; both clocks cut off parts of
// a millisecond) and by more when the computer's clock is set back a little meanwhile. A plan due exactly when our match
// before a lock is over then started 1 ms before it and did not count as in time for that lock (plannedFor,
// src/match-plans.ts, is exact). With kickoffs 30 minutes apart that match is not finished in the plan's snapshot
// either, so a quiet plan or one that failed was followed at once by a second full plan for the same lock, inside its
// last minutes. Now a timer that fires early waits out the rest: no plan starts before the moment it was due and "one
// plan per lock" stays exact.
import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { nextPrepAt } from '../../src/match-plans.ts'
import type { UpcomingMatches } from '../../src/foxleague/types.ts'
import { MIN, at, hhmm, hhmmss, iso, night, world } from './world.ts'

/** Every timer of more than a second fires this much sooner than asked. */
function early(t: TestContext, ms: number): void {
  const sleep = globalThis.setTimeout
  globalThis.setTimeout = ((fn: () => void, wait: number) => sleep(fn, wait > 1000 ? wait - ms : wait)) as typeof setTimeout
  t.after(() => { globalThis.setTimeout = sleep })
}
/** Runs the clock to `when`, its last half second by the millisecond: in bigger steps a timer never shows that it was early. */
async function to(w: { until: (when: number) => Promise<void> }, when: number): Promise<void> {
  await w.until(when - 500)
  while (Date.now() < when) await w.until(Date.now() + 1)
}
/** Kickoffs 30 minutes apart: the second lineup locks at 12:00, as the first match kicks off, and its plan is due at 11:47. */
const CLOSE = [{ id: 'one', kickoff: at('12:00') }, { id: 'two', kickoff: at('12:30') }]

for (const [what, fails] of [['with nothing to do', false], ['that fails', true]] as const) {
  test(`R168A-1: a plan ${what} whose timer fired a few ms early is the one plan of its lock`, async t => {
    const w = await world(t, at('10:00'), { matches: CLOSE, tick: 120 })
    w.fails = () => fails
    early(t, 1)
    w.schedule(0)
    await to(w, at('10:30'))
    await to(w, at('11:47'))
    await w.until(at('12:20'))
    assert.deepEqual(w.plans.map(p => hhmm(p.at)), ['10:00', '10:30', '11:47'], `plans at ${w.plans.map(p => hhmmss(p.at)).join(', ')}`)
  })
}

test('R168A-1: no scheduled plan starts before the moment it was due', async t => {
  const w = await world(t, at('10:00'), { matches: CLOSE, tick: 120 })
  early(t, 250)
  w.schedule(0)
  await to(w, at('10:30'))
  await to(w, at('11:47'))
  await w.until(at('11:48'))
  assert.deepEqual(w.plans.slice(1).map(p => iso(p.at)), [iso(at('10:30')), iso(at('11:47'))])
})

test('R168A-1: a plan due when the active hours begin is not lost to a timer that fired just before them', async t => {
  const w = await world(t, at('21:40'), { hours: [6, 22], matches: [{ id: 'dark', kickoff: night('05:15') }, { id: 'dawn', kickoff: night('06:45') }] })
  early(t, 1)
  w.schedule(0)
  await to(w, night('06:00'))
  await w.until(night('06:14'))
  assert.deepEqual(w.plans.map(p => hhmm(p.at)), ['21:40', '06:00'])
})

test('R168A-1: a plan that really started before our match was over is not in time for the lock, however close', () => {
  const now = at('11:49')
  const row = (kickoff: number, phase: string) => ({ tournament_id: 7802, scheduled_at: iso(kickoff), strategy_locks_at: iso(kickoff - 30 * MIN), phase, locked: phase === 'locked', tournament_match_id: `m${kickoff}` })
  const upcoming = { lead_minutes: 30, my_team_name: null, matches: [row(at('12:00'), 'locked'), row(at('12:30'), 'upcoming')] } as unknown as UpcomingMatches
  const next = (plannedAt: number) => nextPrepAt(upcoming, { now, cycleAt: now + 120 * MIN, plannedAt, seen: upcoming, hours: [0, 24], busy: false })
  assert.equal(next(at('11:47')), null)
  for (const before of [1000, 5000, 5 * MIN]) assert.equal(next(at('11:47') - before), now, `${before} ms before`)
})

test('R168A-1: a clock set far back does not hold a plan up: only a few ms are waited out', async t => {
  const w = await world(t, at('10:00'), { matches: [], tick: 120 })
  // The timer fires 10 minutes before its moment by the clock, as when the clock went back 10 minutes meanwhile.
  early(t, 10 * MIN)
  w.schedule(30 * MIN)
  await w.until(at('10:25'))
  assert.deepEqual(w.plans.map(p => hhmm(p.at)), ['10:20'])
})
