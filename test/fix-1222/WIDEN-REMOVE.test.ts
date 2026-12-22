// WIDEN-REMOVE (the owner's rule, 22 Dec 2026): the top of the OVR range of a tournament the agent created itself may
// be removed (ovr_max null) only when all of these hold: the last 24 hours before its registration deadline, fewer
// teams seated than its minimum and the calendar deposit FoxLeague keeps when it does not start at least the agent's
// own entry fee in it. The owner: if what you lose by not playing is the fee or more, remove the cap, at least the
// games happen. The deposit is FoxLeague's quote for the tournament's own shape (`/api/tournaments/organizer-fee/quote`,
// `deposit_foxsy`), read right before the widen. A deposit that cannot be read, organizer fees that are not live, seats
// or a best XI OVR that cannot be read: no removal (fail closed). Before, a null top always passed.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseAction } from '../../src/executor/actions.ts'
import * as rules from '../../src/executor/rules.ts'
import { checkAction, type RulesContext } from '../../src/executor/rules.ts'
import type { OrganizerFeeQuote, TournamentDetail } from '../../src/foxleague/types.ts'
import { renderDigest } from '../../src/snapshot/digest.ts'
import { ADDR, TEST_SETTINGS, dryWallet, liveWallet, setup, snapshot, tournament, withLive } from '../fixtures.ts'

const ME = snapshot().profile!.id
const H = 3600_000
const NOW = Date.parse('2026-12-22T12:00:00Z')
const iso = (t: number) => new Date(t).toISOString()
const FEES = { live: true, live_from: '2026-11-09T14:00:00Z', private_match_fee_foxsy: 0, calendar_deposit_per_match_foxsy: 25, calendar_deposit_min_foxsy: 0, calendar_deposit_grace_minutes: 60 }
const quote = (deposit_foxsy: number, more: Partial<OrganizerFeeQuote> = {}): OrganizerFeeQuote => ({ owed: true, games: deposit_foxsy / 25, private_fee_foxsy: 0, deposit_foxsy, total_foxsy: deposit_foxsy, grace_minutes: 60, no_free_cancel: false, ...more })
const seats = (n: number) => Array.from({ length: n }, (_, i) => ({ user_id: i === 0 ? ME : 500 + i }))
/** Its own round robin of 8 (min 3, entry 1000; 28 games, 700 FOXSY deposit at 25 a game), range 36 to 40. */
const own = (deadline: number, seated = 2, more: Record<string, unknown> = {}) =>
  tournament(7200, { format: 'round_robin', max_teams: 8, min_teams: 3, entry_fee_foxsy: 1000, creator_user_id: ME, ovr_min: 36, ovr_max: 40, deadline: iso(deadline), starts_at: iso(deadline + H), ...more }, seats(seated)) as TournamentDetail
const live = () => {
  const s = snapshot()
  s.config!.organizer_fees = { ...FEES }
  return s
}
const ctx = (t: TournamentDetail, more: Partial<RulesContext> = {}): RulesContext => ({ settings: TEST_SETTINGS, now: new Date(NOW), tournament: t, ownCreation: true, bestXiOvr: 40, organizerQuote: quote(1000), ...more })
const remove = parseAction({ type: 'widen_range', tournament_id: 7200, ovr_max: null })

test('WIDEN-REMOVE the window is the last 24 hours before the registration deadline', () => {
  assert.equal((rules as Record<string, unknown>).TOP_REMOVAL_BEFORE_DEADLINE_MS, 24 * H)
})

test('WIDEN-REMOVE all three hold (exactly 24 hours left, 2 of a minimum of 3 seated, a deposit equal to the fee): the top goes', () => {
  for (const deadline of [NOW + 24 * H, NOW + 60_000]) {
    const v = checkAction(remove, live(), ctx(own(deadline)))
    assert.equal(v.ok, true, `${iso(deadline)}: ${v.refusal}`)
    assert.deepEqual(v.facts, { min: 36, max: null })
  }
  // A deposit above the fee too; also with the minimum lowered in the same action.
  assert.equal(checkAction(remove, live(), ctx(own(NOW + 10 * H), { organizerQuote: quote(1200) })).ok, true)
  assert.equal(checkAction(parseAction({ type: 'widen_range', tournament_id: 7200, ovr_min: 30, ovr_max: null }), live(), ctx(own(NOW + 10 * H))).ok, true)
})

test('WIDEN-REMOVE a millisecond more than 24 hours before the deadline: refused, with when it opens and what the top may rise to', () => {
  const r = checkAction(remove, live(), ctx(own(NOW + 24 * H + 1)))
  assert.equal(r.ok, false)
  assert.match(r.refusal!, /the top of T7200 stays at 40: the top can be removed only in the last 24 hours before registration closes, from 2026-12-22 12:00 UTC; leave ovr_max out to keep the top; it may rise to 44 now/)
})

test('WIDEN-REMOVE seated at its minimum or above: it is played, the top stays', () => {
  for (const n of [3, 4]) {
    const r = checkAction(remove, live(), ctx(own(NOW + 10 * H, n)))
    assert.equal(r.ok, false, `${n} seated`)
    assert.match(r.refusal!, new RegExp(`${n} teams are seated, its minimum of 3 is reached, so it is played`))
  }
})

test('WIDEN-REMOVE a deposit one below the entry fee is refused', () => {
  const r = checkAction(remove, live(), ctx(own(NOW + 10 * H), { organizerQuote: quote(999) }))
  assert.equal(r.ok, false)
  assert.match(r.refusal!, /the deposit it keeps unfilled \(999 FOXSY\) is below your entry fee of 1000 FOXSY/)
  // A tournament FoxLeague holds no deposit for keeps nothing.
  assert.match(checkAction(remove, live(), ctx(own(NOW + 10 * H), { organizerQuote: quote(1000, { owed: false }) })).refusal!, /\(0 FOXSY\) is below your entry fee of 1000 FOXSY/)
})

test('WIDEN-REMOVE unknown is never a removal: deposit, organizer fees, seats, entry fee and best XI OVR', () => {
  const t = own(NOW + 10 * H)
  const why = (s: ReturnType<typeof snapshot>, c: RulesContext) => { const v = checkAction(remove, s, c); assert.equal(v.ok, false); return v.refusal! }
  assert.match(why(live(), ctx(t, { organizerQuote: null })), /the deposit it keeps unfilled could not be read/)
  assert.match(why(live(), ctx(t, { organizerQuote: undefined })), /the deposit it keeps unfilled could not be read/)
  assert.match(why(live(), ctx(t, { organizerQuote: quote(1000, { deposit_foxsy: '1000' as never }) })), /the deposit it keeps unfilled could not be read/)
  assert.match(why(live(), ctx(t, { organizerQuote: quote(1000, { deposit_foxsy: Number.NaN }) })), /the deposit it keeps unfilled could not be read/)
  assert.match(why(snapshot(), ctx(t)), /no organizer deposit is at stake \(FoxLeague's organizer fees are not live\)/)
  const off = live()
  off.config!.organizer_fees = { ...FEES, live: false, live_from: null }
  assert.match(why(off, ctx(t)), /organizer fees are not live/)
  assert.match(why(live(), ctx({ ...t, participants: undefined } as never)), /its seats could not be read/)
  assert.match(why(live(), ctx(own(NOW + 10 * H, 2, { min_teams: null }))), /its seats could not be read/)
  assert.match(why(live(), ctx(own(NOW + 10 * H, 2, { entry_fee_foxsy: null }))), /its entry fee could not be read/)
  assert.match(why(live(), ctx(t, { bestXiOvr: null })), /your best XI OVR could not be read: the top of T7200 is not raised or removed blind/)
})

test('WIDEN-REMOVE unchanged: a 1v1 keeps its top; the owner\'s own widen removes as before', () => {
  assert.match(checkAction(remove, live(), ctx(own(NOW + 10 * H, 1, { max_teams: 2, min_teams: 2 }))).refusal!, /the top of a 1v1's range stays at 40/)
  assert.equal(checkAction(remove, snapshot(), ctx(own(NOW + 100 * H, 3), { byOwner: true, ownCreation: false, organizerQuote: null, bestXiOvr: null })).ok, true)
})

test('WIDEN-REMOVE the executor asks FoxLeague\'s quote for the tournament\'s own shape, then removes only when the deposit is at least the fee', async () => {
  const quotes: Record<string, unknown>[] = []
  const sent: Record<string, unknown>[] = []
  let deposit = 1000
  const deadline = Date.now() + 10 * H
  const fox = {
    tournament: async () => own(deadline),
    bestXiOvr: async () => ({ best_xi_ovr: 40 }),
    organizerFeeQuote: async (_w: unknown, body: Record<string, unknown>) => { quotes.push(body); return quote(deposit) },
    widenOvrRange: async (_w: unknown, id: number, body: Record<string, unknown>) => { sent.push({ id, ...body }); return body },
  }
  const m = setup({ fox })
  m.store.log({ agentIndex: 0, kind: 'create_tournament', status: 'confirmed', summary: 'create (T7200)', detail: { action: { type: 'create_tournament' }, reason: '', createdTournamentId: 7200 } })
  await withLive(m.store, async () => {
    const [r] = await m.exec.run(m.agent(), liveWallet, live(), [{ action: remove, reason: '' }])
    assert.equal(r!.status, 'confirmed', r!.summary)
    deposit = 999
    const [n] = await m.exec.run(m.agent(), liveWallet, live(), [{ action: remove, reason: '' }])
    assert.equal(n!.status, 'refused', n!.summary)
    assert.match(n!.summary, /below your entry fee of 1000 FOXSY/)
  })
  assert.deepEqual(sent, [{ id: 7200, ovr_max: null }])
  assert.deepEqual(quotes[0], { format: 'round_robin', max_teams: 8, home_and_away: false, has_third_place_match: false, private: false, developer_mode: false, starts_at: iso(deadline + H) })
  assert.equal(quotes.length, 2)
  // Outside the window nothing is quoted: the time alone refuses.
  const far = setup({ fox: { ...fox, tournament: async () => own(Date.now() + 100 * H) } })
  far.store.log({ agentIndex: 0, kind: 'create_tournament', status: 'confirmed', summary: 'create (T7200)', detail: { action: { type: 'create_tournament' }, reason: '', createdTournamentId: 7200 } })
  const [f] = await far.exec.run(far.agent(), dryWallet, live(), [{ action: remove, reason: '' }])
  assert.equal(f!.status, 'refused', f!.summary)
  assert.equal(quotes.length, 2, 'no quote outside the last 24 hours')
})

test('WIDEN-REMOVE the plan sees whether removing the top is open, from the deposit the snapshot read', async () => {
  const { takeSnapshot } = await import('../../src/snapshot/snapshot.ts')
  const deadline = Date.now() + 10 * H
  const created = { ...own(deadline).tournament, participant_count: 2 }
  const cfg = live().config!
  const quotes: Record<string, unknown>[] = []
  const base = (deposit: number) => {
    const fox: Record<string, unknown> = {
      config: async () => cfg, user: async (a: string) => (a === ADDR ? snapshot().profile : null), team: async () => snapshot().team,
      players: async () => [], tournaments: async () => [], leaderboard: async () => ({ users: [], total: 0, limit: 200, offset: 0 }), listings: async () => [],
      floorPrices: async () => [], shopStatus: async () => snapshot().auth!.shop, dailyAllowance: async () => snapshot().auth!.allowance, activeMatch: async () => null,
      myTournaments: async () => ({ active: [created], completed: [] }), upcomingMatches: async () => ({ lead_minutes: 30, my_team_name: 'Agent', matches: [] }), challengesForMe: async () => [],
      tournament: async (id: number) => (id === 7200 ? own(deadline) : assert.fail(`T${id}`)),
      organizerFeeQuote: async (_w: unknown, body: Record<string, unknown>) => { quotes.push(body); return quote(deposit) },
      bestXiOvr: async () => ({ best_xi_ovr: 40 }),
      matchHistory: async () => [], matchFormations: async () => null,
    }
    const chain = { account: async () => ({ balance: 0n, nonce: 1 }), esdts: async () => [], egldUsd: async () => 25, query: async () => { throw new Error('no pool') } }
    return { chain, fox } as never
  }
  const line = async (deposit: number) => {
    const s = await takeSnapshot(base(deposit), { wallet: dryWallet })
    s.ownCreations = [7200]
    return renderDigest(s).split('\n').find(l => l.startsWith('Your open T7200')) ?? ''
  }
  assert.match(await line(1000), /removing the top \(ovr_max null\) is open now: 2 of its minimum 3 seated, the deposit it keeps unfilled \(1000 FOXSY\) is at least your entry fee of 1000 FOXSY/)
  assert.match(await line(999), /removing the top \(ovr_max null\) is closed: the deposit it keeps unfilled \(999 FOXSY\) is below your entry fee of 1000 FOXSY/)
  assert.equal(quotes.length, 2, 'one quote a snapshot')
  assert.equal(quotes[0]!.max_teams, 8)
})
