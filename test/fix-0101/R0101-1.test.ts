// R0101-1 (review of KO-1): the fixture watch runs from a timer and the process turns the kill switch on for a promise
// nobody catches (main, `unhandledRejection`, Service.panic). FoxLeague's list of our coming matches is checked to be a
// list, not row by row. One `null` in it made nextFixtureRead throw outside the watch's try, so a malformed answer to a
// read that signs nothing would have stopped every agent of the install. scheduleNext reads the same rows from the
// tick's `finally`, with the same end and no next plan. A list with a row that is no match is now a failed read for the
// watch, every function of src/match-plans.ts passes such a row over and whatever else fails in a step of the watch is
// logged and asked again 3 minutes later.
import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { newMatches, nextFixtureRead, nextPrepAt, planUntil } from '../../src/match-plans.ts'
import type { UpcomingMatches } from '../../src/foxleague/types.ts'
import { MIN, at, hhmm, iso, night, world } from './world.ts'

/** What the process does with a promise nobody catches (src/service.ts, main); the error lines are kept off the output. */
function guard(t: TestContext, w: { svc: { panic: (err: unknown) => void } }): { rejected: string[]; errors: string[] } {
  const seen = { rejected: [] as string[], errors: [] as string[] }
  const onReject = (err: unknown) => { seen.rejected.push(err instanceof Error ? err.message : String(err)); w.svc.panic(err) }
  process.on('unhandledRejection', onReject)
  const error = console.error
  console.error = (...a: unknown[]) => { seen.errors.push(a.map(String).join(' ')) }
  t.after(() => { process.off('unhandledRejection', onReject); console.error = error })
  return seen
}
const during = (from: number, to: number) => Date.now() >= from && Date.now() < to

for (const [what, bad] of [['null', null], ['a text', 'match'], ['a number', 7]] as const) {
  test(`R0101-1: ${what} in the list of our coming matches never stops the install: the watch reads on and finds the next match`, async t => {
    const w = await world(t, at('23:45'))
    const seen = guard(t, w)
    // The semi-final is drawn at 00:01:30 while the list is still malformed. A plan started on it would be the one plan
    // that match gets and its own snapshot would fail on the same row.
    w.serveMatches = rows => (during(at('23:47'), night('00:06')) ? [...rows, bad] : rows)
    w.schedule(0)
    await w.until(night('00:06'))
    assert.deepEqual(seen.rejected, [])
    assert.equal(w.svc.store.killSwitch, false, 'the kill switch is on')
    assert.ok(w.reads.filter(r => r >= at('23:47')).length >= 5, `reads at ${w.reads.map(hhmm).join(', ')}`)
    assert.equal(w.plans.length, 1, 'no plan on a list that could not be read')
    await w.until(night('00:12'))
    assert.deepEqual(w.plans.map(p => p.knew.includes('semi')), [false, true])
    assert.ok(w.plans[1]!.at < night('00:10'), hhmm(w.plans[1]!.at))
  })
}

test('R0101-1: the same for a row of our tournaments', async t => {
  const w = await world(t, at('23:45'))
  const seen = guard(t, w)
  w.serveTournaments = rows => (during(at('23:47'), night('00:03')) ? [null, ...rows] : rows)
  w.schedule(0)
  await w.until(at('23:59'))
  // The list last read well stays in the snapshot the dashboard shows.
  const kept = (w.svc as unknown as { snapshots: Map<number, { auth: { myTournaments: { active: unknown[] } } }> }).snapshots.get(0)!.auth.myTournaments.active
  assert.ok(kept.length === 1 && kept[0] !== null, JSON.stringify(kept))
  await w.until(night('00:12'))
  assert.deepEqual(seen.rejected, [])
  assert.equal(w.svc.store.killSwitch, false)
  assert.deepEqual(w.plans.map(p => p.knew.includes('semi')), [false, true])
})

test('R0101-1: a step of the watch that fails elsewhere is logged and asked again, never a panic', async t => {
  const w = await world(t, at('23:45'))
  const seen = guard(t, w)
  w.schedule(0)
  await w.until(at('23:50'))
  const before = w.reads.length
  // The database busy with a command next to the service.
  const agent = w.svc.store.agent.bind(w.svc.store)
  w.svc.store.agent = (i: number) => { if (during(at('23:50'), at('23:58'))) throw new Error('database is locked'); return agent(i) }
  await w.until(at('23:58'))
  assert.deepEqual(seen.rejected, [])
  assert.equal(w.svc.store.killSwitch, false)
  assert.equal(w.reads.length, before)
  assert.ok(seen.errors.some(e => /fixture watch/.test(e) && /database is locked/.test(e)), seen.errors.join('\n'))
  await w.until(night('00:12'))
  assert.ok(w.reads.length > before, 'the watch reads on')
  assert.deepEqual(w.plans.map(p => p.knew.includes('semi')), [false, true])
})

test('R0101-1: scheduleNext passes a malformed row over: the next plan is set and the good rows still count', async t => {
  const w = await world(t, at('12:00'))
  const s = w.svc as unknown as { snapshots: Map<number, unknown>; nextAt: Map<number, number>; scheduleNext: (i: number) => void }
  const match = { tournament_id: 7802, scheduled_at: iso(at('13:45')), strategy_locks_at: iso(at('13:15')), phase: 'upcoming', locked: false, tournament_match_id: 'm1' }
  s.snapshots.set(0, { auth: { upcoming: { lead_minutes: 30, my_team_name: null, matches: [null, match, 'x'] } }, gameDay: { resetHourUtc: 14 } })
  s.scheduleNext(0)
  // An hour before the lock of 13:15; the cycle alone comes at 13:00.
  assert.equal(hhmm(s.nextAt.get(0)!), '12:15')
})

test('R0101-1: no function of the match plans throws on a row that is no match', () => {
  const now = at('12:00')
  const match = { tournament_id: 7802, scheduled_at: iso(now - 20 * MIN), strategy_locks_at: iso(now - 50 * MIN), phase: 'finished', locked: true, tournament_match_id: 'm1' }
  const list = (rows: unknown[]) => ({ lead_minutes: 30, my_team_name: null, matches: rows }) as UpcomingMatches
  const o = { now, cycleAt: now + 60 * MIN, plannedAt: 0, seen: list([undefined, match]), hours: [0, 24] as [number, number], busy: false }
  const own = { upcoming: list([null, match, 3]), mine: { active: [null], completed: [null] } as never, out: [] }
  assert.equal(nextPrepAt(own.upcoming, o), null)
  assert.equal(planUntil(own.upcoming, o), Infinity)
  assert.equal(nextFixtureRead(own, now, 0), now, 'the good row is still watched')
  assert.deepEqual(newMatches(own, list([null]), now), [])
})

test('R0101-1: a time out of range never keeps the schedule looking for the active hours for ever', () => {
  const now = at('12:00')
  const rows = [
    { tournament_id: 1, scheduled_at: null, strategy_locks_at: iso(now - 90 * MIN), phase: 'finished' },
    { tournament_id: 1, scheduled_at: iso(now + 60 * MIN), strategy_locks_at: iso(now + 30 * MIN), phase: 'upcoming' },
  ]
  const upcoming = { lead_minutes: -1e300, my_team_name: null, matches: rows } as never
  const at2 = nextPrepAt(upcoming, { now, cycleAt: now + 60 * MIN, plannedAt: 0, seen: undefined, hours: [6, 22], busy: false })
  assert.ok(at2 === null || at2 >= now, String(at2))
})
