// WIDEN-TOP (the owner's rule, 22 Dec 2026, its ladder refined the same day): the top of the OVR range of a tournament
// the agent created itself (more than 2 seats) may rise in steps counted back from the registration deadline, measured
// on the agent's own best XI OVR read right before the widen: no raise more than 72 hours before the deadline (the top
// stays at the create's best XI OVR rounded up), at most that OVR + 5 percent, rounded up, from 72 hours, at most + 10
// percent, rounded up, from 48 hours (WIDEN-REMOVE takes the last 24). Every step only while fewer teams are seated than
// the tournament's minimum: one that reached it is played, so a stronger team only costs. Before, any higher top passed:
// agent 8 raised a top to 55 with its own best XI OVR at 41.5. Unread (the OVR or the seats): no raise; lowering the
// minimum still works at any time. A 1v1 keeps its top fixed (OP-4, OP-5) and the owner's own widen (Telegram /do) keeps
// FoxLeague's rules, both as before.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseAction } from '../../src/executor/actions.ts'
import * as rules from '../../src/executor/rules.ts'
import { checkAction, type RulesContext } from '../../src/executor/rules.ts'
import type { TournamentDetail } from '../../src/foxleague/types.ts'
import { renderDigest } from '../../src/snapshot/digest.ts'
import { TEST_SETTINGS, dryWallet, setup, snapshot, tournament } from '../fixtures.ts'

const ME = snapshot().profile!.id
const H = 3600_000
const NOW = Date.parse('2026-12-22T12:00:00Z')
const iso = (t: number) => new Date(t).toISOString()
const seats = (n: number) => Array.from({ length: n }, (_, i) => ({ user_id: i === 0 ? ME : 500 + i }))
const own = (deadline: number, more: Record<string, unknown> = {}, seated = 1) =>
  tournament(7100, { format: 'round_robin', max_teams: 4, min_teams: 3, entry_fee_foxsy: 1000, creator_user_id: ME, ovr_min: 36, ovr_max: 40, deadline: iso(deadline), starts_at: iso(deadline + H), ...more }, seats(seated)) as TournamentDetail
const ctx = (t: TournamentDetail, more: Partial<RulesContext> = {}): RulesContext => ({ settings: TEST_SETTINGS, now: new Date(NOW), tournament: t, ownCreation: true, bestXiOvr: 40, ...more })
const raise = (ovr_max: number) => parseAction({ type: 'widen_range', tournament_id: 7100, ovr_max })
const lower = parseAction({ type: 'widen_range', tournament_id: 7100, ovr_min: 30 })

test('WIDEN-TOP the ladder: + 5 percent from 72 hours before the registration deadline, + 10 percent from 48', () => {
  const r = rules as Record<string, unknown>
  assert.equal(r.TOP_STEP_5_BEFORE_DEADLINE_MS, 72 * H)
  assert.equal(r.TOP_STEP_10_BEFORE_DEADLINE_MS, 48 * H)
})

test('WIDEN-TOP more than 72 hours before the deadline the top does not rise at all; the refusal says when it may', () => {
  const s = snapshot()
  for (const deadline of [NOW + 72 * H + 1, NOW + 100 * H]) {
    const r = checkAction(raise(41), s, ctx(own(deadline)))
    assert.equal(r.ok, false, iso(deadline))
  }
  const r = checkAction(raise(41), s, ctx(own(NOW + 100 * H)))
  assert.match(r.refusal!, /the top of T7100 stays at 40 until 2026-12-23 16:00 UTC \(72 hours before registration closes\): then up to 42 \(your best XI OVR 40 \+ 5 percent, rounded up\), up to 44 from 2026-12-24 16:00 UTC; leave ovr_max out to keep the top/)
  assert.equal(checkAction(lower, s, ctx(own(NOW + 100 * H))).ok, true, 'the minimum may go lower at any time')
})

test('WIDEN-TOP from 72 hours (exactly 72 included) to 48 the top rises to + 5 percent, rounded up, no further', () => {
  const s = snapshot()
  for (const deadline of [NOW + 72 * H, NOW + 60 * H, NOW + 48 * H + 1]) {
    // 40 x 1.05 is 42 exactly: no rest of a float may make it 43.
    assert.equal(checkAction(raise(42), s, ctx(own(deadline))).ok, true, `${iso(deadline)}: ${checkAction(raise(42), s, ctx(own(deadline))).refusal}`)
    assert.equal(checkAction(raise(43), s, ctx(own(deadline))).ok, false, iso(deadline))
  }
  const over = checkAction(raise(43), s, ctx(own(NOW + 60 * H)))
  assert.match(over.refusal!, /a top of 43 is above what T7100 may take now: at most 42 \(your best XI OVR 40 \+ 5 percent, rounded up\); up to 44 from 2026-12-23 00:00 UTC \(48 hours before registration closes\); a higher top lets stronger teams in; leave ovr_max out to keep the top/)
  // Agent 8: a top of 55 over 41.5 (5 percent: 43.575, so 44).
  assert.equal(checkAction(raise(44), s, ctx(own(NOW + 60 * H), { bestXiOvr: 41.5 })).ok, true)
  assert.equal(checkAction(raise(45), s, ctx(own(NOW + 60 * H), { bestXiOvr: 41.5 })).ok, false)
  assert.equal(checkAction(raise(55), s, ctx(own(NOW + 60 * H), { bestXiOvr: 41.5 })).ok, false)
})

test('WIDEN-TOP in the last 48 hours (exactly 48 included) the top rises to + 10 percent, rounded up, no further', () => {
  const s = snapshot()
  for (const deadline of [NOW + 48 * H, NOW + 30 * H, NOW + 60_000]) {
    const t = own(deadline)
    assert.equal(checkAction(raise(44), s, ctx(t)).ok, true, `${iso(deadline)}: ${checkAction(raise(44), s, ctx(t)).refusal}`)
    const over = checkAction(raise(45), s, ctx(t))
    assert.equal(over.ok, false, iso(deadline))
    assert.match(over.refusal!, /at most 44 \(your best XI OVR 40 \+ 10 percent, rounded up\)/)
  }
  // 41.5 x 1.1 is 45.65, so 46.
  assert.equal(checkAction(raise(46), s, ctx(own(NOW + 30 * H), { bestXiOvr: 41.5 })).ok, true)
  assert.equal(checkAction(raise(47), s, ctx(own(NOW + 30 * H), { bestXiOvr: 41.5 })).ok, false)
  // A top already above the step stays: it can only go higher; that is refused.
  assert.match(checkAction(raise(56), s, ctx(own(NOW + 30 * H, { ovr_max: 55 }), { bestXiOvr: 41.5 })).refusal!, /a top of 56 is above what T7100 may take now: at most 46/)
})

test('WIDEN-TOP a tournament at its minimum or above is played: no raise; seats that cannot be read raise nothing either', () => {
  const s = snapshot()
  for (const n of [3, 4]) {
    const r = checkAction(raise(42), s, ctx(own(NOW + 30 * H, {}, n)))
    assert.equal(r.ok, false, `${n} seated`)
    assert.match(r.refusal!, new RegExp(`the top of T7100 stays at 40: ${n} teams are seated, its minimum of 3 is reached, so it is played; leave ovr_max out to keep the top`))
    assert.equal(checkAction(lower, s, ctx(own(NOW + 30 * H, {}, n))).ok, true, 'the minimum may still go lower')
  }
  assert.match(checkAction(raise(42), s, ctx({ ...own(NOW + 30 * H), participants: undefined } as never)).refusal!, /its seats could not be read/)
  assert.match(checkAction(raise(42), s, ctx(own(NOW + 30 * H, { min_teams: null }))).refusal!, /its seats could not be read/)
})

test('WIDEN-TOP an unread best XI OVR raises nothing; lowering the minimum still works', () => {
  const s = snapshot()
  const t = own(NOW + 30 * H)
  for (const bestXiOvr of [null, undefined, Number.NaN]) {
    const r = checkAction(raise(41), s, ctx(t, { bestXiOvr }))
    assert.equal(r.ok, false, String(bestXiOvr))
    assert.match(r.refusal!, /your best XI OVR could not be read: the top of T7100 is not raised or removed blind; lower the minimum only \(leave ovr_max out\)/)
    assert.equal(checkAction(lower, s, ctx(t, { bestXiOvr })).ok, true)
  }
})

test('WIDEN-TOP unchanged: the top of a 1v1 stays; the owner\'s own widen keeps FoxLeague\'s rules', () => {
  const s = snapshot()
  const duel = own(NOW + 30 * H, { max_teams: 2, min_teams: 2 })
  assert.match(checkAction(raise(41), s, ctx(duel)).refusal!, /the top of a 1v1's range stays at 40: a higher one lets a stronger team take it/)
  const t = own(NOW + 100 * H, {}, 3)
  assert.equal(checkAction(raise(70), s, ctx(t, { byOwner: true, ownCreation: false, bestXiOvr: null })).ok, true)
  assert.equal(checkAction(parseAction({ type: 'widen_range', tournament_id: 7100, ovr_max: null }), s, ctx(t, { byOwner: true, ownCreation: false })).ok, true)
})

test('WIDEN-TOP the executor reads the best XI OVR right before raising a top and refuses a raise past the step', async () => {
  let reads = 0
  const fox = {
    tournament: async () => own(Date.now() + 60 * H),
    bestXiOvr: async () => { reads++; return { best_xi_ovr: 40 } },
    widenOvrRange: async (_w: unknown, _id: number, body: unknown) => body,
  }
  const m = setup({ fox })
  m.store.log({ agentIndex: 0, kind: 'create_tournament', status: 'confirmed', summary: 'create (T7100)', detail: { action: { type: 'create_tournament' }, reason: '', createdTournamentId: 7100 } })
  const [ok] = await m.exec.run(m.agent(), dryWallet, snapshot(), [{ action: raise(42), reason: '' }])
  assert.equal(ok!.status, 'dry_run', ok!.summary)
  const [high] = await m.exec.run(m.agent(), dryWallet, snapshot(), [{ action: raise(50), reason: '' }])
  assert.equal(high!.status, 'refused', high!.summary)
  assert.match(high!.summary, /at most 42/)
  assert.equal(reads, 2, 'one read for each widen that moves the top')
  const [low] = await m.exec.run(m.agent(), dryWallet, snapshot(), [{ action: lower, reason: '' }])
  assert.equal(low!.status, 'dry_run', low!.summary)
  assert.equal(reads, 2, 'no read for a widen that keeps the top')
})

test('WIDEN-TOP the plan sees what the top of its own tournament may rise to now, when each step opens and when removal may', () => {
  const s = snapshot()
  s.auth!.bestXiOvr = 40
  const deadline = NOW + 100 * H
  s.auth!.myTournaments = { active: [{ ...own(deadline).tournament, participant_count: 1, title: 'Winter Cup' }], completed: [] } as never
  s.ownCreations = [7100]
  // The organizer deposit its create paid, from its own log (R140A-1): without it removal stays closed.
  s.ownCreationDeposits = [{ tournamentId: 7100, depositFoxsy: 1000 }]
  const line = (at: number) => {
    s.takenAt = iso(at)
    return renderDigest(s).split('\n').find(l => l.startsWith('Your open T7100')) ?? ''
  }
  const early = line(NOW)
  assert.match(early, /OVR range 36 to 40, 1 of 4 seated/)
  assert.match(early, /its top \(each step only while fewer than 3 teams are seated\): no raise before 2026-12-23 16:00 UTC \(72 hours before registration closes\); up to 42 from 2026-12-23 16:00 UTC \(your best XI OVR 40 \+ 5 percent, rounded up\); up to 44 from 2026-12-24 16:00 UTC \(\+ 10 percent\)/)
  assert.match(early, /removing the top \(ovr_max null\) opens at 2026-12-25 16:00 UTC \(the last 24 hours\) and only if fewer than 3 teams are seated then/)
  assert.match(early, /to keep the top, leave ovr_max out/)
  const mid = line(deadline - 60 * H)
  assert.match(mid, /its top \(each step only while fewer than 3 teams are seated\): it may rise now to at most 42 \(your best XI OVR 40 \+ 5 percent, rounded up\); up to 44 from 2026-12-24 16:00 UTC \(\+ 10 percent\)/)
  const late = line(deadline - 30 * H)
  assert.match(late, /it may rise now to at most 44 \(your best XI OVR 40 \+ 10 percent, rounded up\); removing/)
  // At its minimum: the top stays.
  s.auth!.myTournaments = { active: [{ ...own(deadline).tournament, participant_count: 3 }], completed: [] } as never
  assert.match(line(NOW), /its top stays at 40: 3 teams are seated, its minimum of 3 is reached, so it is played/)
  // Unread: the plan is told the top stays.
  s.auth!.myTournaments = { active: [{ ...own(deadline).tournament, participant_count: 1 }], completed: [] } as never
  s.auth!.bestXiOvr = null
  assert.match(line(NOW), /your best XI OVR could not be read: its top stays where it is \(lower the minimum only\)/)
})
