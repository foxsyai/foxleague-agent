// KO-1 (production, 31 Dec 2026 to 1 Jan 2027, agent 7): FoxLeague drew the knockout matches of the cup T7802 only when
// the round before them ended, about 19 minutes before each lineup lock: the groups were over at 00:01 and the semi-final
// locked at 00:20, the semi-final was over at 01:01 and the final locked at 01:20. The preparation plan was made only for
// the first lock of a match session, and the cycle of 60 minutes (120 after a plan with no action) hit such a window at
// best one time in four, so the eleven went into both matches as they were. Now (a) a plan starts for every lock of ours
// once our match before it is over and (b) after our last known match in a tournament the agent reads its coming
// matches every 3 minutes, with no model call, and plans at once when the next one is drawn.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { MIN, T7802, at, hhmm, hhmmss, night, world, type Match } from './world.ts'

const sync = (n: number) => Array.from({ length: n }, () => ({ action: { type: 'sync' }, reason: '' }))
const planTimes = (w: { plans: { at: number }[] }) => w.plans.map(p => hhmm(p.at))

// ---- (a) a plan in time for every lock of ours ----

test('KO-1a: a plan starts after our match before a lock is over and in time for that lock, not only for the first of a session', async t => {
  const w = await world(t, at('18:20'))
  // The cycle of 60 minutes alone: plans at 18:20 and about 19:22, seven minutes after the 19:15 lock of matchday 2.
  w.schedule(0)
  await w.until(at('19:20'))
  const inTime = w.plans.filter(p => p.at >= at('19:01') && p.at <= at('19:02'))
  assert.equal(inTime.length, 1, `plans at ${planTimes(w).join(', ')}: none between the end of our 18:45 match and the 19:15 lock`)
  // One for that lock, no more: the next one is the cycle's.
  assert.deepEqual(planTimes(w), ['18:20', '19:01'])
})

test('KO-1a: the plan that runs while our match is played ends its actions in time for the plan after it', async t => {
  const w = await world(t, at('18:20'))
  w.draws(0.99)
  w.answer = () => (w.plans.length > 1 ? [] : sync(3))
  w.schedule(0)
  await w.until(at('19:20'))
  // Its window went up to 19:05, ten minutes before the lock: the plan after our match would have waited for it.
  assert.equal(w.ran.length, 3)
  assert.ok(w.ran.every(r => r.at < at('19:02')), w.ran.map(r => hhmmss(r.at)).join(', '))
  assert.deepEqual(planTimes(w), ['18:20', '19:01'])
})

test('KO-1a: outside the active hours no such plan is made', async t => {
  const w = await world(t, at('18:20'), { hours: [6, 19] })
  w.schedule(0)
  await w.until(at('19:20'))
  assert.deepEqual(planTimes(w), ['18:20'])
})

test('KO-1a: a lock whose hour before begins outside the active hours gets its plan when they begin', async t => {
  const w = await world(t, at('21:40'), { hours: [6, 22], matches: [{ id: 'dawn', kickoff: night('07:00') }] })
  w.schedule(0)
  await w.until(night('06:29'))
  // The hour before the 06:30 lock begins at 05:30, outside the hours; the cycle alone comes after the lock.
  assert.deepEqual(planTimes(w), ['21:40', '06:00'])
})

test('KO-1a: a match played before the active hours begin: the plan for the lock after it starts when they do', async t => {
  const w = await world(t, at('21:40'), { hours: [6, 22], matches: [{ id: 'dark', kickoff: night('05:15') }, { id: 'dawn', kickoff: night('06:45') }] })
  w.schedule(0)
  await w.until(night('06:14'))
  // The first match is over at 05:31, the second lineup locks at 06:15.
  assert.deepEqual(planTimes(w), ['21:40', '06:00'])
})

test('KO-1a: a plan that fails is not asked again for the same lock: at most one such plan per lock', async t => {
  const w = await world(t, at('18:20'))
  w.fails = () => true
  w.schedule(0)
  await w.until(at('20:00'))
  assert.deepEqual(planTimes(w), ['18:20', '19:01'])
})

test('KO-1a: a plan that another one still running held up starts when that one ends', async t => {
  const w = await world(t, at('18:20'))
  w.schedule(0)
  await w.until(at('19:00'))
  // An owner request of 19:00:30 is still running at 19:01; it is no plan for the match.
  await w.until(at('19:00:30'))
  w.answer = () => []
  void w.svc.tick(0, 'sync')
  await w.until(at('19:20'))
  assert.deepEqual(planTimes(w), ['18:20', '19:00', '19:02'])
})

test('KO-1a: matches so close that the one before is never over in time still get a plan each, at the last useful moment', async t => {
  // Kickoffs 30 minutes apart: the second lineup locks as the first match kicks off.
  const w = await world(t, at('10:00'), { matches: [{ id: 'one', kickoff: at('12:00') }, { id: 'two', kickoff: at('12:30') }], tick: 120 })
  w.schedule(0)
  await w.until(at('12:20'))
  assert.deepEqual(planTimes(w), ['10:00', '10:30', '11:47'])
})

// ---- (b) the fixture watch ----

test('KO-1b: T7802: the semi-final drawn at 00:01 with its lock at 00:20 gets a plan before 00:10, and so does the final', async t => {
  const w = await world(t, at('23:45'))
  w.schedule(0)
  await w.until(night('01:19'))
  const semi = w.plans.find(p => p.knew.includes('semi'))
  assert.ok(semi && semi.at < night('00:10'), `plans at ${w.plans.map(p => `${hhmm(p.at)} (${p.knew.length} matches)`).join(', ')}: none saw the semi-final before 00:10`)
  const final = w.plans.find(p => p.knew.includes('final'))
  assert.ok(final && final.at < night('01:10'), `plans at ${planTimes(w).join(', ')}: none saw the final before 01:10`)
  assert.deepEqual(w.plans.map(p => p.knew.length), [3, 4, 5], 'one plan per new match, no more')
  // Said once, with the id and the times only.
  assert.deepEqual(w.info().filter(l => l.includes('new match')).map(l => l.slice(6)), [
    'new match of ours: T7802 kicks off 2027-01-01 00:50 UTC, its lineup locks 00:20 UTC: a plan for it starts at once',
    'new match of ours: T7802 kicks off 2027-01-01 01:50 UTC, its lineup locks 01:20 UTC: a plan for it starts at once',
  ])
})

test('KO-1b: the watch begins when our match has aired and asks at most every 3 minutes', async t => {
  const w = await world(t, at('23:30'))
  w.schedule(0)
  await w.until(at('23:59'))
  const watch = w.reads.slice(1) // the first is the plan's own snapshot
  assert.ok(watch.length >= 8 && watch.length <= 10, `${watch.length} reads: ${watch.map(hhmm).join(', ')}`)
  assert.ok(watch[0]! >= at('23:32'), hhmmss(watch[0]!))
  assert.ok(watch.every((r, i) => i === 0 || r - watch[i - 1]! >= 3 * MIN), watch.map(hhmmss).join(', '))
})

test('KO-1b: a routine plan running when the new match is drawn ends at its next step with its own line', async t => {
  const w = await world(t, at('23:48'))
  // Two actions drawn 40 minutes into the 48-minute window, about 00:30: after the lock the new match has at 00:20.
  w.draws(0.85)
  w.answer = () => (w.plans.length > 1 ? [] : sync(2))
  w.schedule(0)
  await w.until(night('00:19'))
  const ended = w.info().filter(l => l.includes('plan ended'))
  assert.equal(ended.length, 1, w.info().join('\n'))
  assert.match(ended[0]!, /^00:0\d plan ended: T7802 has a new match of ours \(its lineup locks 00:20 UTC\) that it did not see; a new plan starts$/)
  assert.deepEqual(w.ran, [], 'the actions of the plan that never saw the match do not run')
  assert.deepEqual(w.plans.map(p => p.knew.includes('semi')), [false, true])
  assert.ok(w.plans[1]!.at < night('00:10'), planTimes(w).join(', '))
})

test('KO-1b: a plan started by hand ends the same way and the plan for the new match starts after it', async t => {
  const w = await world(t, at('23:48'))
  w.draws(0.85)
  w.answer = () => (w.plans.length > 1 ? [] : sync(1))
  void w.svc.tick(0)
  await w.until(night('00:10'))
  assert.deepEqual(w.ran, [])
  assert.deepEqual(w.plans.map(p => p.knew.includes('semi')), [false, true])
})

test('KO-1b: a plan still being made when the match is drawn runs none of its actions: the new plan replaces it', async t => {
  const w = await world(t, at('23:45'))
  w.schedule(0)
  await w.until(at('23:59:30'))
  // Plan now at 00:01: its snapshot is a moment too old, its model answers at 00:02:30 with actions for now.
  w.draws(0)
  w.answer = () => (w.plans.length === 2 ? sync(2) : [])
  await w.until(night('00:01:20'))
  void w.svc.tick(0)
  await w.until(night('00:10'))
  assert.deepEqual(w.plans.map(p => p.knew.includes('semi')), [false, false, true], planTimes(w).join(', '))
  assert.deepEqual(w.ran, [])
})

test('KO-1b: an owner request is never ended: the plan for the new match starts after it', async t => {
  const w = await world(t, at('23:50'))
  w.schedule(0)
  await w.until(night('00:00:30'))
  w.answer = () => (w.plans.length === 2 ? sync(6) : [])
  // The owner's /do of 00:00:30 runs six actions 30 s apart from 00:02: the semi-final is drawn meanwhile.
  void w.svc.tick(0, 'sync six times')
  await w.until(night('00:12'))
  assert.equal(w.ran.length, 6, w.info().join('\n'))
  assert.deepEqual(w.info().filter(l => l.includes('plan ended')), [])
  assert.deepEqual(w.plans.map(p => p.knew.includes('semi')), [false, false, true])
  assert.ok(w.plans[2]!.at < night('00:10'), planTimes(w).join(', '))
})

test('KO-1b: a failed read starts no plan and never counts as over: the watch goes on until the answer comes', async t => {
  const w = await world(t, at('23:45'))
  w.schedule(0)
  await w.until(at('23:50'))
  w.readFails = () => Date.now() < night('00:07')
  await w.until(night('00:06:50'))
  assert.deepEqual(planTimes(w), ['23:45'], 'no plan on an unread answer')
  assert.ok(w.reads.length >= 5, `${w.reads.length} reads`)
  await w.until(night('00:12'))
  assert.deepEqual(w.plans.map(p => p.knew.includes('semi')), [false, true], planTimes(w).join(', '))
})

test('KO-1b: outside the active hours nothing is read and no plan starts', async t => {
  const w = await world(t, at('21:40'), { hours: [6, 22] })
  w.schedule(0)
  await w.until(at('22:00'))
  const before = w.reads.length
  assert.ok(before >= 1)
  await w.until(night('02:00'))
  assert.equal(w.reads.length, before, w.reads.map(hhmm).join(', '))
  assert.equal(w.plans.filter(p => p.at >= at('22:00')).length, 0)
})

test('KO-1b: nor while the agent is paused or the kill switch is on', async t => {
  const w = await world(t, at('23:30'))
  w.schedule(0)
  await w.until(at('23:31:55'))
  const before = w.reads.length
  w.svc.store.setPaused(0, true)
  await w.until(at('23:45'))
  w.svc.store.setPaused(0, false)
  w.svc.store.setKillSwitch(true)
  await w.until(night('00:04'))
  assert.equal(w.reads.length, before, w.reads.map(hhmm).join(', '))
  // Released: the watch goes on where it was and finds the match.
  w.svc.store.setKillSwitch(false)
  await w.until(night('00:10'))
  assert.deepEqual(w.plans.map(p => p.knew.includes('semi')), [false, true])
})

test('KO-1b: the watch ends when the tournament is over', async t => {
  const w = await world(t, at('23:30'), { matches: T7802.slice(0, 3), cup: () => ({ status: Date.now() >= at('23:50') ? 'completed' : 'active' }) })
  w.schedule(0)
  await w.until(night('00:20'))
  assert.ok(w.reads.length >= 7 && w.reads.at(-1)! < at('23:54'), w.reads.map(hhmm).join(', '))
})

test('KO-1b: the watch ends after a knockout tie lost on goals in a round whose loser is out', async t => {
  const quarter: Match = { id: 'quarter', kickoff: at('23:20'), label: 'Quarterfinal', score: [0, 3] }
  const w = await world(t, at('23:25'), { matches: [quarter] })
  w.schedule(0)
  await w.until(night('00:20'))
  assert.ok(w.reads.length <= 2, w.reads.map(hhmm).join(', '))
})

test('KO-1b: a semi-final lost is watched: the third place match is drawn after it', async t => {
  const semi: Match = { id: 'semi', kickoff: at('23:20'), label: 'Semifinal', score: [0, 3] }
  const third: Match = { id: 'third', kickoff: night('00:20'), drawnAt: at('23:31:35'), label: 'Final', group: '3rd Place' }
  const w = await world(t, at('23:25'), { matches: [semi, third] })
  w.schedule(0)
  await w.until(at('23:50'))
  assert.deepEqual(w.plans.map(p => p.knew.includes('third')), [false, true], planTimes(w).join(', '))
  assert.ok(w.plans[1]!.at < at('23:36'))
})

test('KO-1b: the watch gives up 90 minutes after our match aired', async t => {
  const w = await world(t, at('23:30'), { matches: T7802.slice(0, 3), tick: 240 })
  w.schedule(0)
  await w.until(night('03:00'))
  assert.ok(w.reads.length >= 29 && w.reads.at(-1)! <= night('01:02'), `${w.reads.length} reads, the last at ${hhmm(w.reads.at(-1)!)}`)
})

for (const [what, cup] of [['a round robin lists every match from its start', { format: 'round_robin' }], ['a 1v1 has one match', { max_teams: 2, format: 'knockout' }]] as const) {
  test(`KO-1b: ${what}: no watch`, async t => {
    const w = await world(t, at('23:30'), { matches: T7802.slice(0, 3), cup: () => cup, tick: 240 })
    w.schedule(0)
    await w.until(night('00:30'))
    assert.equal(w.reads.length, 1, w.reads.map(hhmm).join(', '))
  })
}

test("KO-1b: one plan per new match, also when it fails: the next one is the cycle's", async t => {
  const w = await world(t, at('23:45'))
  w.fails = () => w.plans.length > 1
  w.schedule(0)
  await w.until(night('00:50'))
  assert.equal(w.plans.length, 2, planTimes(w).join(', '))
})

test('KO-1b: a match weeks ahead is no timer that overflows: nothing is read before it', async t => {
  const w = await world(t, at('10:00'), { matches: [{ id: 'far', kickoff: at('18:00') + 40 * 86_400_000 }], tick: 240 })
  const sleep = globalThis.setTimeout
  const delays: number[] = []
  globalThis.setTimeout = ((fn: () => void, ms: number) => (delays.push(ms), sleep(fn, ms))) as typeof setTimeout
  try {
    w.schedule(0)
    await w.until(at('12:00'))
  } finally {
    globalThis.setTimeout = sleep
  }
  assert.equal(w.reads.length, 1)
  // Node fires a longer one after 1 ms, again and again.
  assert.ok(delays.length > 2 && delays.every(ms => ms < 2 ** 31), `the longest: ${Math.max(...delays)} ms`)
})
