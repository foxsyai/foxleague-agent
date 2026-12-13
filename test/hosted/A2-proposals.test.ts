// A-2 of the Tier 5 plan (2026-12-12, section 5.4): a hosted plan signs nothing. Each action it plans becomes a
// proposal: checked by the same rules and caps as a self-hosted executor's action (a refused one is refused with the
// same words), priced, and given an expiry, the earliest of its deadline less 5 minutes, the next game-day reset for an
// item counted per game day, and two ticks after its plan. A proposal past its expiry is never signed.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { BACKEND_PAID_KINDS, EXPIRY_MARGIN_MS, SIGNED, nextResetMs, proposePlan, type ProposeInput } from '../../src/hosted/proposals.ts'
import { HOSTED } from '../../src/hosted/constants.ts'
import { checkAction, type RulesContext } from '../../src/executor/rules.ts'
import { actionDeadline } from '../../src/executor/deadlines.ts'
import type { Action } from '../../src/executor/actions.ts'
import type { BudgetView } from '../../src/executor/budget.ts'
import { fixedHosted } from '../../src/hosted/settings.ts'
import { OTHER, TEST_SETTINGS, snapshot } from '../fixtures.ts'
import { wholeToAtomic } from '../../src/util/encoding.ts'

/** 12 Dec 2026, 10:00 UTC: four hours before the game-day reset. */
const NOW = new Date('2026-12-12T10:00:00Z')
const H = 3600_000
const TWO_TICKS = 2 * HOSTED.tickMinutes * 60_000

function view(o: Partial<BudgetView> = {}): BudgetView {
  return {
    gameDay: '2026-12-11', month: '2026-12', dailyCapUsd: 10, spentTodayUsd: 0, remainingTodayUsd: 10, monthlyBudgetUsd: 300, spentMonthUsd: 0, remainingMonthUsd: 300,
    setupBudgetUsd: 0, spentSetupUsd: 0, remainingSetupUsd: 0, dryRun: false, ...o,
  } as BudgetView
}

/** A snapshot with one card at auction ending at `endsAt`, and the planning input around it. */
function input(endsAt: Date | null, more: Partial<ProposeInput> = {}): ProposeInput {
  const s = snapshot()
  s.takenAt = NOW.toISOString()
  if (endsAt) s.market.auctions = [{ nft_nonce: 4242, name: 'Card', position: 'MID', rarity: 'Uncommon', level: 1, condition: 100, highest_bid: null, min_price: 1000, ends_at: endsAt.toISOString() }] as never
  const auction = { seller: OTHER, minPrice: wholeToAtomic(1000), highestBid: 0n, highestBidder: null, endsAt: endsAt ?? new Date(NOW.getTime() + H) }
  return {
    snapshot: s,
    settings: { ...TEST_SETTINGS },
    view: view(),
    prices: { egldUsd: 4.5, foxsyUsd: 0.00225 },
    planAt: NOW,
    now: NOW,
    rules: (a: Action) => (a.type === 'bid' ? { priorBids: 0, cardLock: { until: null }, cardRarity: 'Uncommon', auction } : {}) as Omit<RulesContext, 'settings' | 'now'>,
    ...more,
  }
}

/** For an assertion's message: a proposal holds bigints. */
const show = (x: unknown) => JSON.stringify(x, (_k, v: unknown) => (typeof v === 'bigint' ? v.toString() : v))

const bid = (foxsy = 1000): Action => ({ type: 'bid', nonce: 4242, foxsy })

test('A2-4a a paid action becomes a signed proposal whose expiry is at most its deadline less 5 minutes', () => {
  const ends = new Date(NOW.getTime() + H)
  const [r] = proposePlan([{ action: bid(), reason: 'cheap Uncommon' }], input(ends))
  assert.ok(r && r.ok, show(r))
  const p = r.proposal
  assert.equal(p.signed, true)
  assert.equal(p.priceFoxsy, wholeToAtomic(1000))
  assert.equal(EXPIRY_MARGIN_MS, 5 * 60_000)
  assert.ok(p.expiresAt.getTime() <= ends.getTime() - EXPIRY_MARGIN_MS, 'never past the deadline less 5 minutes')
  assert.equal(p.expiresAt.getTime(), ends.getTime() - EXPIRY_MARGIN_MS)
  assert.equal(p.expiry, 'deadline')
  assert.equal(actionDeadline(p.action, input(ends).snapshot), ends.getTime(), 'the deadline is the executor\'s own reading')
})

test('A2-4b a deadline within 5 minutes or one the snapshot cannot read gives no proposal', () => {
  const [soon] = proposePlan([{ action: bid(), reason: 'r' }], input(new Date(NOW.getTime() + 4 * 60_000)))
  assert.ok(soon && !soon.ok)
  assert.match(soon.refusal, /deadline .*within 5 minutes/)
  const [unread] = proposePlan([{ action: bid(), reason: 'r' }], input(null))
  assert.ok(unread && !unread.ok)
  assert.match(unread.refusal, /deadline could not be read/)
})

test('A2-4c a capped action is refused as a self-hosted executor refuses it, in the same words', () => {
  const ends = new Date(NOW.getTime() + 3 * H)
  const i = input(ends)
  // Over the largest bid of the settings: the rules' own refusal.
  const over = bid(TEST_SETTINGS.maxBidFoxsy + 500)
  const [r] = proposePlan([{ action: over, reason: 'r' }], i)
  const verdict = checkAction(over, i.snapshot, { ...i.rules(over), settings: fixedHosted(i.settings), now: NOW } as RulesContext)
  assert.ok(!verdict.ok && r && !r.ok)
  assert.equal(r.refusal, verdict.refusal)
  // Over the daily cap: 1,000 FOXSY at $0.00225 is $2.25, with $2 left today.
  const [capped] = proposePlan([{ action: bid(), reason: 'r' }], input(ends, { view: view({ spentTodayUsd: 8, remainingTodayUsd: 2 }) }))
  assert.ok(capped && !capped.ok)
  assert.equal(capped.refusal, 'daily cap: $2.25 needed, $2.00 of $10.00 left today')
  // Two proposals of one plan count together: the second does not fit what the first leaves.
  const two = proposePlan([{ action: bid(), reason: 'r' }, { action: { type: 'bid', nonce: 4242, foxsy: 1100 }, reason: 'r' }], input(ends, { view: view({ spentTodayUsd: 6, remainingTodayUsd: 4 }) }))
  assert.ok(two[0]!.ok)
  assert.ok(!two[1]!.ok && /daily cap/.test(two[1]!.refusal), show(two[1]))
  // A price that cannot be read is no price: nothing paid is proposed.
  const [blind] = proposePlan([{ action: bid(), reason: 'r' }], input(ends, { prices: null }))
  assert.ok(blind && !blind.ok)
  assert.match(blind.refusal, /prices unavailable/)
})

test('A2-4d a swap or a registration is never proposed for a hosted team', () => {
  const r = proposePlan([{ action: { type: 'swap_egld_for_foxsy', foxsy: 1000 }, reason: 'r' }, { action: { type: 'register', team_name: 'Foxes' }, reason: 'r' }], input(null))
  for (const x of r) {
    assert.ok(!x.ok)
    assert.match(x.refusal, /not an action of a team FoxLeague hosts/)
  }
})

test('A2-4e an item counted per game day expires at the next reset; any other at two ticks after its plan', () => {
  const i = input(null)
  const reset = nextResetMs(NOW, 14)
  assert.equal(reset, Date.parse('2026-12-12T14:00:00Z'))
  assert.equal(nextResetMs(new Date('2026-12-12T15:00:00Z'), 14), Date.parse('2026-12-13T14:00:00Z'))
  const [train] = proposePlan([{ action: { type: 'train', player_nonce: 2, attribute: 'defense' }, reason: 'r' }], i)
  assert.ok(train && train.ok, show(train))
  assert.equal(train.proposal.signed, false, 'a free move: no signature, a tap or auto-approve')
  assert.equal(train.proposal.expiresAt.getTime(), reset)
  assert.equal(train.proposal.expiry, 'game day')
  const [formation] = proposePlan([{ action: { type: 'set_formation', formation: '4-4-2o' }, reason: 'r' }], i)
  assert.ok(formation && formation.ok, show(formation))
  assert.equal(formation.proposal.expiresAt.getTime(), NOW.getTime() + TWO_TICKS)
  assert.equal(formation.proposal.expiry, 'two ticks')
  // Planned at 10:00, made at 10:30: the two ticks count from the plan.
  const [late] = proposePlan([{ action: { type: 'set_formation', formation: '4-4-2o' }, reason: 'r' }], { ...i, now: new Date(NOW.getTime() + 30 * 60_000) })
  assert.ok(late && late.ok)
  assert.equal(late.proposal.expiresAt.getTime(), NOW.getTime() + TWO_TICKS)
})

/** The competition levels live, as FoxLeague serves them. */
const LIVE_LEVELS = {
  live: true, live_from: '2026-11-09T14:00:00Z', ranked_ticket_price_foxsy: 100,
  xp_factor_pct: { ranked: 25, bronze: 50, silver: 75, gold: 100 }, elo_k: { ranked: 5, bronze: 9, silver: 13, gold: 17 },
  private_bronze_earns: true, competitive_daily_cap: 3,
}

/** A planning input with the levels live and the team's ranked tickets as given. */
function ranked(tickets: number): ProposeInput {
  const i = input(null)
  i.snapshot.config!.competition_levels = LIVE_LEVELS
  const ticket = { live: true, tickets, price_foxsy: 100, discount_bp: 0, discounted_price_foxsy: 100 }
  return { ...i, rules: (a: Action) => (a.type === 'play_match' ? { rankedTicket: ticket } : i.rules(a)) as Omit<RulesContext, 'settings' | 'now'> }
}

test('A2-4f a ranked game that needs a ticket bought is refused: a hosted team buys no ticket, and the backend has no paid play_match (tier5-agent-4)', () => {
  const [r] = proposePlan([{ action: { type: 'play_match', match_type: 'ranked' }, reason: 'ranked today' }], ranked(0))
  assert.ok(r && !r.ok, show(r))
  assert.match(r.refusal, /no ranked ticket held: a team FoxLeague hosts buys none/)
  // The same plan's other proposals are not touched.
  const two = proposePlan([{ action: { type: 'play_match', match_type: 'ranked' }, reason: 'r' }, { action: { type: 'set_formation', formation: '4-4-2o' }, reason: 'r' }], ranked(0))
  assert.ok(!two[0]!.ok && two[1]!.ok, show(two))
})

test('A2-4g every kind the host marks signed is a paid kind of the backend (agent/limits.rs spend_of) (tier5-agent-4)', () => {
  // The backend's paid kinds at next-foxleague 5fc7288fd, backend/src/agent/limits.rs spend_of: a change there is a
  // change here, and a paid proposal of any other kind is refused by POST /api/agent/host/plans.
  const BACKEND_PAID = ['join_tournament', 'create_challenge', 'create_tournament', 'buy', 'fusion_cooldown_waiver', 'fusion_match_waiver', 'sync', 'fuse', 'bid', 'claim_refund', 'list_card', 'cancel_listing']
  assert.deepEqual([...BACKEND_PAID_KINDS].sort(), [...BACKEND_PAID].sort())
  for (const k of SIGNED) assert.ok(BACKEND_PAID_KINDS.has(k), `${k} is signed by the host and a paid kind of the backend`)
})

test('A2-4h a free move that uses a good the player bought (a held ranked ticket, a banked paid training slot) waits for the player\'s own tap, never auto-approve (crafted-6)', () => {
  const play: Action = { type: 'play_match', match_type: 'ranked' }
  // A held ticket: the ranked start uses it. No transaction, no FOXSY now, but a good bought with FOXSY.
  const [held] = proposePlan([{ action: play, reason: 'r' }], ranked(1))
  assert.ok(held && held.ok, show(held))
  assert.equal(held.proposal.signed, false)
  assert.equal(held.proposal.priceFoxsy, 0n)
  assert.equal(held.proposal.uses, 'ranked_ticket')
  // Before the levels a ranked start takes no ticket: a plain free move.
  const [plain] = proposePlan([{ action: play, reason: 'r' }], input(null))
  assert.ok(plain && plain.ok, show(plain))
  assert.equal(plain.proposal.uses, null)
  // Two ranked starts with one ticket held: the plan's first takes it, the second would buy one (refused, A2-4f).
  const two = proposePlan([{ action: play, reason: 'r' }, { action: play, reason: 'r' }], ranked(1))
  assert.ok(two[0]!.ok && two[0]!.proposal.uses === 'ranked_ticket', show(two[0]))
  assert.ok(!two[1]!.ok && /no ranked ticket held/.test(two[1]!.refusal), show(two[1]))
  // Training with one free session left and two paid slots banked: the plan's sessions are counted in its order, so
  // the first is free and the next ones use a banked slot; with the slots used up the last is refused.
  const i = input(null)
  i.snapshot.auth!.shop!.training = { daily_free: 2, premium_cap: 10, used_today: 1, premium_used_today: 0, slots_banked: 2 }
  const train = (n: number): Action => ({ type: 'train', player_nonce: n, attribute: 'defense' })
  const sessions = proposePlan([12, 13, 14, 15].map(n => ({ action: train(n), reason: 'r' })), i)
  assert.deepEqual(sessions.map(s => (s.ok ? s.proposal.uses : 'refused')), [null, 'training_slot', 'training_slot', 'refused'], show(sessions))
  assert.ok(sessions.slice(0, 3).every(s => s.ok && !s.proposal.signed && s.proposal.priceFoxsy === 0n))
  assert.match((sessions[3] as { refusal: string }).refusal, /daily training exhausted/)
})

test('A2-4i medicine is never proposed for a hosted team until Tier 5\'s allowances exist, even where the rules would pay it (D29); other Shop buys stay paid proposals', () => {
  // An injured card, a medicine count left this week and FoxLeague's own quote for exactly 2 days: the self-hosted
  // executor's rules pay it. The backend's tray takes any `buy` as a paid kind (limits.rs spend_of), so the host itself
  // must leave medicine out: D29 keeps it in the Shop of the app until the allowances make it free there.
  const i = input(null)
  i.snapshot.players = i.snapshot.players.map(p => (p.nonce === 12 ? { ...p, injuredUntil: new Date(NOW.getTime() + 3 * 24 * H).toISOString() } : p))
  const quote = { player_nonce: 12, injured_until: new Date(NOW.getTime() + 3 * 24 * H).toISOString(), served_until: NOW.toISOString(), price_per_day: 100, max_days: 2, days_paid: 2, cost_foxsy: 200, full_cost_foxsy: 200, discount_bp: 0 }
  const medicine: Action = { type: 'buy', product: 'medicine', player_nonces: [12], quantity: 2 }
  const ctx = { medicineDaysThisWeek: 0, medicineQuote: quote } as Omit<RulesContext, 'settings' | 'now'>
  const verdict = checkAction(medicine, i.snapshot, { ...ctx, settings: fixedHosted(i.settings), now: NOW } as RulesContext)
  assert.ok(verdict.ok, `the rules alone would pay it: ${show(verdict)}`)
  const withQuote: ProposeInput = { ...i, rules: (a: Action) => (a.type === 'buy' && a.product === 'medicine' ? ctx : i.rules(a)) }
  const [r] = proposePlan([{ action: medicine, reason: 'a starter out for the final' }], withQuote)
  assert.ok(r && !r.ok, show(r))
  assert.match(r.refusal, /medicine is not proposed for a team FoxLeague hosts .*D29/)
  // Refused before anything is read for it: no quote, no count, the same refusal.
  const [blind] = proposePlan([{ action: medicine, reason: 'r' }], input(null))
  assert.ok(blind && !blind.ok && /D29/.test(blind.refusal), show(blind))
  // A condition recovery for a tired card is still a paid proposal the player signs.
  const tired = input(null)
  tired.snapshot.players = tired.snapshot.players.map(p => (p.nonce === 12 ? { ...p, condition: 60 } : p))
  const [recovery] = proposePlan([{ action: { type: 'buy', product: 'condition_recovery', player_nonces: [12] }, reason: 'r' }], tired)
  assert.ok(recovery && recovery.ok && recovery.proposal.signed, show(recovery))
})
