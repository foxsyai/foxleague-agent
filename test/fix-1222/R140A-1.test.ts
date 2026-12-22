// R140A-1 (low, the agent review of PR #140): WIDEN-REMOVE took the deposit at stake from FoxLeague's quote for a new
// tournament of that shape today, not from the deposit this tournament holds. A tournament created with no organizer
// payment (nothing owed at the create, organizer fees not live yet or FoxLeague asking none) whose quote later read a
// deposit of the entry fee or more opened the removal with nothing at stake; and whether the quote route answers for a
// tournament that exists as for a new one is FoxLeague's behaviour, not verified. Now the amount at stake is the
// organizer deposit the agent paid at the create, from its own record: the create's row keeps it next to the
// tournament it made (0 when the create owed nothing); the removal reads that row. No record (every tournament
// created before this change) or a deposit below the fee: the top stays. No quote is read for a removal.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseAction } from '../../src/executor/actions.ts'
import { checkAction, type RulesContext } from '../../src/executor/rules.ts'
import * as rivals from '../../src/executor/rivals.ts'
import { ApiRefusal } from '../../src/foxleague/api.ts'
import type { OrganizerFeeQuote, TournamentDetail } from '../../src/foxleague/types.ts'
import { renderDigest } from '../../src/snapshot/digest.ts'
import type { Store } from '../../src/store/db.ts'
import { ADDR, TEST_SETTINGS, dryWallet, liveWallet, setup, snapshot, tournament, withLive } from '../fixtures.ts'

const ME = snapshot().profile!.id
const H = 3600_000
const NOW = Date.parse('2026-12-22T12:00:00Z')
const iso = (t: number) => new Date(t).toISOString()
const FEES = { live: true, live_from: '2026-11-09T14:00:00Z', private_match_fee_foxsy: 0, calendar_deposit_per_match_foxsy: 25, calendar_deposit_min_foxsy: 0, calendar_deposit_grace_minutes: 60 }
const quote = (deposit_foxsy: number, more: Partial<OrganizerFeeQuote> = {}): OrganizerFeeQuote => ({ owed: true, games: deposit_foxsy / 25, private_fee_foxsy: 0, deposit_foxsy, total_foxsy: deposit_foxsy, grace_minutes: 60, no_free_cancel: false, ...more })
const seats = (n: number) => Array.from({ length: n }, (_, i) => ({ user_id: i === 0 ? ME : 500 + i }))
/** Its own round robin of 8 (min 3, entry 1000), range 36 to 40, 2 seated. */
const own = (deadline: number, seated = 2) =>
  tournament(7200, { format: 'round_robin', max_teams: 8, min_teams: 3, entry_fee_foxsy: 1000, creator_user_id: ME, ovr_min: 36, ovr_max: 40, deadline: iso(deadline), starts_at: iso(deadline + H) }, seats(seated)) as TournamentDetail
const live = () => {
  const s = snapshot()
  s.config!.organizer_fees = { ...FEES }
  return s
}
/** The rules' context of a removal 10 hours before the deadline, the other conditions met; `more` sets the record. */
const ctx = (more: Record<string, unknown>): RulesContext => ({ settings: TEST_SETTINGS, now: new Date(NOW), tournament: own(NOW + 10 * H), ownCreation: true, bestXiOvr: 40, ...more } as RulesContext)
const remove = parseAction({ type: 'widen_range', tournament_id: 7200, ovr_max: null })
/** The row of the agent's own live create of T7200; `deposit` is what it recorded (left out: a row from before). */
const created = (store: Store, deposit?: unknown) =>
  store.log({ agentIndex: 0, kind: 'create_tournament', status: 'confirmed', summary: 'create (T7200)', detail: { action: { type: 'create_tournament' }, reason: '', createdTournamentId: 7200, ...(deposit === undefined ? {} : { organizerDepositFoxsy: deposit }) } })

test('R140A-1 a create with no organizer payment never opens the removal, whatever FoxLeague quotes today', () => {
  // What the code before took for the deposit at stake: a quote of 1000 for that shape now.
  const v = checkAction(remove, live(), ctx({ ownDepositFoxsy: 0, organizerQuote: quote(1000) }))
  assert.equal(v.ok, false, 'nothing was paid at the create, so nothing is at stake')
  assert.match(v.refusal!, /the top of T7200 stays at 40: the organizer deposit you paid at its create \(0 FOXSY\) is below your entry fee of 1000 FOXSY/)
})

test('R140A-1 a recorded deposit equal to the entry fee opens it, with the other conditions; one below refuses', () => {
  const ok = checkAction(remove, live(), ctx({ ownDepositFoxsy: 1000 }))
  assert.equal(ok.ok, true, ok.refusal)
  assert.deepEqual(ok.facts, { min: 36, max: null })
  const below = checkAction(remove, live(), ctx({ ownDepositFoxsy: 999, organizerQuote: quote(1000) }))
  assert.equal(below.ok, false)
  assert.match(below.refusal!, /the organizer deposit you paid at its create \(999 FOXSY\) is below your entry fee of 1000 FOXSY/)
  // The other conditions still hold: organizer fees live, below the minimum, the last 24 hours.
  assert.match(checkAction(remove, snapshot(), ctx({ ownDepositFoxsy: 1000 })).refusal!, /organizer fees are not live/)
})

test('R140A-1 a record that is missing or cannot be read refuses: every tournament created before this change', () => {
  for (const d of [undefined, null, '1000', -1, 1.5, Number.NaN]) {
    const v = checkAction(remove, live(), ctx({ ownDepositFoxsy: d, organizerQuote: quote(1000) }))
    assert.equal(v.ok, false, String(d))
    assert.match(v.refusal!, /the organizer deposit you paid at its create is not on record/, String(d))
  }
})

test('R140A-1 the executor reads the deposit from the create\'s own row and never asks FoxLeague\'s quote for a removal', async () => {
  const run = async (deposit: unknown) => {
    let quotes = 0
    const sent: unknown[] = []
    const m = setup({
      fox: {
        tournament: async () => own(Date.now() + 10 * H),
        bestXiOvr: async () => ({ best_xi_ovr: 40 }),
        organizerFeeQuote: async () => { quotes++; return quote(1000) },
        widenOvrRange: async (_w: unknown, id: number, body: Record<string, unknown>) => { sent.push({ id, ...body }); return body },
      },
    })
    created(m.store, deposit)
    let r: { status: string; summary: string } | undefined
    await withLive(m.store, async () => { r = (await m.exec.run(m.agent(), liveWallet, live(), [{ action: remove, reason: '' }]))[0] })
    return { r: r!, quotes, sent }
  }
  const paid = await run(1000)
  assert.equal(paid.r.status, 'confirmed', paid.r.summary)
  assert.deepEqual(paid.sent, [{ id: 7200, ovr_max: null }])
  const none = await run(0)
  assert.equal(none.r.status, 'refused', none.r.summary)
  assert.match(none.r.summary, /\(0 FOXSY\) is below your entry fee of 1000 FOXSY/)
  const before = await run(undefined)
  assert.equal(before.r.status, 'refused', before.r.summary)
  assert.match(before.r.summary, /is not on record/)
  for (const x of [paid, none, before]) assert.equal(x.quotes, 0, 'no quote is read for a removal')
  assert.deepEqual([none.sent, before.sent], [[], []])
})

/** FoxLeague's quote once the organizer fees are live: a deposit of 150 and a private fee of 40, 190 in all. */
const LIVE = { owed: true, games: 6, private_fee_foxsy: 40, deposit_foxsy: 150, total_foxsy: 190, grace_minutes: 60, no_free_cancel: false }
const cup = parseAction({ type: 'create_tournament', title: 'Autumn Cup', format: 'round_robin', tier: 'silver', max_teams: 4, min_teams: 3, entry_fee_foxsy: 1000, starts_in_hours: 120, registration_closes_minutes_before: 60, round_interval_minutes: 30, ovr_max: 20 })
/**
 * A live create of the cup. `asks`: FoxLeague refuses a create without an organizer payment; `held`: a payment of an
 * earlier run that no create used waits in the log (its total, 190, is the quote's). Gives the result, the create's row,
 * the bodies FoxLeague got, the transactions sent and the organizer payments booked.
 */
const createWith = async (o: { fees: boolean; asks: boolean; held?: boolean }) => {
  const bodies: Record<string, unknown>[] = []
  const sends: string[] = []
  const m = setup({
    fox: {
      bestXiOvr: async () => ({ best_xi_ovr: 20 }),
      organizerFeeQuote: async () => LIVE,
      createTournament: async (_w: unknown, body: Record<string, unknown>) => {
        bodies.push(body)
        if (o.asks && !body.organizer_fee_tx_hash) throw new ApiRefusal('This tournament needs a payment of 190 FOXSY from its organizer before it is created.', 'organizer_fee_required')
        return { id: 55 }
      },
      tournament: async () => tournament(55),
      joinTournament: async () => ({ participant_id: 1 }),
    },
    chain: { send: async () => { sends.push('send'); return `hash${sends.length}` } },
  })
  if (o.held) m.store.addPending('hashheld', 0, 'organizer_fee', { total: 190 })
  const s = o.fees ? live() : snapshot()
  let r: { status: string; summary: string } | undefined
  await withLive(m.store, async () => { r = (await m.exec.run(m.agent(), liveWallet, s, [{ action: cup, reason: '' }]))[0] })
  const organizerPaid = m.store.db.prepare("SELECT count(*) n FROM spend WHERE agent_idx = 0 AND dry_run = 0 AND action = 'shop:organizer_fee'").get() as { n: number }
  return { r: r!, detail: JSON.parse(m.store.activity(0, 1)[0]!.detail ?? '{}') as Record<string, unknown>, bodies, sends, organizerPaid: Number(organizerPaid.n), pending: m.store.pending(0) }
}

test('R140A-1 the create\'s row records the organizer deposit it paid: the deposit part of the payment, 0 when it owed nothing', async () => {
  const paid = await createWith({ fees: true, asks: true })
  assert.equal(paid.r.status, 'confirmed', paid.r.summary)
  assert.equal(paid.detail.createdTournamentId, 55)
  assert.equal(paid.detail.organizerDepositFoxsy, 150, 'the deposit, not the private fee nor the total')
  // FoxLeague asked no organizer payment at the create: nothing is at stake.
  const unasked = await createWith({ fees: true, asks: false })
  assert.equal(unasked.r.status, 'confirmed', unasked.r.summary)
  assert.equal(unasked.detail.organizerDepositFoxsy, 0)
  // Organizer fees not live: nothing owed, nothing at stake.
  const off = await createWith({ fees: false, asks: false })
  assert.equal(off.r.status, 'confirmed', off.r.summary)
  assert.equal(off.detail.organizerDepositFoxsy, 0)
})

// R140B-1 (low, the agent review's second round of PR #140, test only): no test held the record on the path where the
// create uses an organizer payment an earlier run made and no create used (the executor's pendingOrganizer): nothing is
// signed for the organizer then, yet the deposit is at stake all the same.
test('R140B-1 a create that uses a payment an earlier run held signs nothing for the organizer and records its deposit', async () => {
  const held = await createWith({ fees: true, asks: true, held: true })
  assert.equal(held.r.status, 'confirmed', held.r.summary)
  assert.equal(held.organizerPaid, 0, 'nothing was signed or booked for the organizer')
  assert.deepEqual(held.sends, ['send'], 'one transaction: the seat alone')
  assert.deepEqual(held.bodies.map(b => b.organizer_fee_tx_hash), ['hashheld'], 'the create carried the held payment, once')
  assert.deepEqual(held.pending.filter(p => p.kind === 'organizer_fee'), [], 'the held payment is used')
  assert.equal(held.detail.createdTournamentId, 55)
  assert.equal(held.detail.organizerDepositFoxsy, 150, 'the deposit part of the held payment, not the private fee nor the total')
})

test('R140A-1 the log gives each own creation its recorded deposit, null without a record; the owner\'s is not the agent\'s', () => {
  const read = (rivals as Record<string, unknown>).ownCreationDeposits as ((store: Store, i: number, now: Date) => Map<number, number | null>) | undefined
  assert.equal(typeof read, 'function', 'a helper of the executor reads the record from the log')
  const m = setup()
  created(m.store, 1000)
  m.store.log({ agentIndex: 0, kind: 'create_tournament', status: 'confirmed', summary: 'create (T7201)', detail: { action: { type: 'create_tournament' }, reason: '', createdTournamentId: 7201 } })
  m.store.log({ agentIndex: 0, kind: 'create_tournament', status: 'confirmed', summary: 'create (T7202)', detail: { action: { type: 'create_tournament' }, reason: '', createdTournamentId: 7202, organizerDepositFoxsy: '500' } })
  m.store.log({ agentIndex: 0, kind: 'create_tournament', status: 'confirmed', summary: 'create (T7203)', detail: { action: { type: 'create_tournament' }, reason: '', createdTournamentId: 7203, organizerDepositFoxsy: 900, byOwner: true } })
  const got = read!(m.store, 0, new Date())
  assert.deepEqual([...got.entries()].sort((a, b) => a[0] - b[0]), [[7200, 1000], [7201, null], [7202, null]])
})

test('R140A-1 the plan reads that removal stays closed without a record and why; with one equal to the fee it is open', async () => {
  const at = (deadline: number, deposits?: { tournamentId: number; depositFoxsy: number | null }[]) => {
    const s = live()
    s.auth!.bestXiOvr = 40
    s.takenAt = iso(NOW)
    s.auth!.myTournaments = { active: [{ ...own(deadline).tournament, participant_count: 2, title: 'Winter Cup' }], completed: [] } as never
    s.ownCreations = [7200]
    if (deposits) (s as unknown as Record<string, unknown>).ownCreationDeposits = deposits
    return renderDigest(s).split('\n').find(l => l.startsWith('Your open T7200')) ?? ''
  }
  assert.match(at(NOW + 10 * H), /removing the top \(ovr_max null\) is closed: the organizer deposit you paid at its create is not on record/)
  assert.match(at(NOW + 60 * H), /removing the top \(ovr_max null\) stays closed: the organizer deposit you paid at its create is not on record/)
  assert.match(at(NOW + 60 * H, [{ tournamentId: 7200, depositFoxsy: 0 }]), /removing the top \(ovr_max null\) stays closed: the organizer deposit you paid at its create \(0 FOXSY\) is below your entry fee of 1000 FOXSY/)
  assert.match(at(NOW + 60 * H, [{ tournamentId: 7200, depositFoxsy: 1000 }]), /removing the top \(ovr_max null\) opens at 2026-12-24 00:00 UTC \(the last 24 hours\) and only if fewer than 3 teams are seated then/)
  assert.match(at(NOW + 10 * H, [{ tournamentId: 7200, depositFoxsy: 1000 }]), /removing the top \(ovr_max null\) is open now: 2 of its minimum 3 seated, the organizer deposit you paid at its create \(1000 FOXSY\) is at least your entry fee of 1000 FOXSY/)
  // The snapshot reads no quote for it.
  const { takeSnapshot } = await import('../../src/snapshot/snapshot.ts')
  const base = live()
  let quotes = 0
  const fox: Record<string, unknown> = {
    config: async () => base.config, user: async (a: string) => (a === ADDR ? base.profile : null), team: async () => base.team,
    players: async () => [], tournaments: async () => [], leaderboard: async () => ({ users: [], total: 0, limit: 200, offset: 0 }), listings: async () => [],
    floorPrices: async () => [], shopStatus: async () => base.auth!.shop, dailyAllowance: async () => base.auth!.allowance, activeMatch: async () => null,
    myTournaments: async () => ({ active: [{ ...own(Date.now() + 10 * H).tournament, participant_count: 2 }], completed: [] }), upcomingMatches: async () => ({ lead_minutes: 30, my_team_name: 'Agent', matches: [] }), challengesForMe: async () => [],
    tournament: async () => own(Date.now() + 10 * H),
    organizerFeeQuote: async () => { quotes++; return quote(1000) },
    bestXiOvr: async () => ({ best_xi_ovr: 40 }),
    matchHistory: async () => [], matchFormations: async () => null,
  }
  const chain = { account: async () => ({ balance: 0n, nonce: 1 }), esdts: async () => [], egldUsd: async () => 25, query: async () => { throw new Error('no pool') } }
  await takeSnapshot({ chain, fox } as never, { wallet: dryWallet })
  assert.equal(quotes, 0, 'no organizer quote is read for an own tournament')
})
