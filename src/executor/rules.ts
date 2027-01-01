// Game gates checked locally before anything is built or sent, from the snapshot (the server stays
// the final judge; these keep the agent from sending what the interface would refuse, and from
// paying for something that cannot work). Every number is read live where a public source exists.

import { blockingWindow, ceilMinute, clash, nextPlanLeadMs } from './slots.ts'
import { percent, winChance } from '../snapshot/winchance.ts'
import type { Action } from './actions.ts'
import { CREATE_START_MAX_MS, CREATE_START_MIN_MS, FORMATION_SLOTS, ORGANIZER_START_MIN_MS, PUBLIC_DEADLINE_MIN_MS, createStartMs, rangeWords } from './actions.ts'
import type { AgentSnapshot, PlayerView } from '../snapshot/snapshot.ts'
import type { CanFuse, CanList, FoxConfig, FusionPrepared, MatchWaiverQuote, MedicineQuote, MyTournaments, OrganizerFeeQuote, PendingLeagueInvitation, RankedTicketView, StadiumQuote, Tournament, TournamentDetail, UpcomingMatch } from '../foxleague/types.ts'
import { aRarity, matchGate } from '../foxleague/gate.ts'
import { seatsText, stadiumPrice, stadiumTerms } from '../foxleague/stadiums.ts'
import { RARITY_LEVEL, type Auction } from '../chain/players.ts'
import type { AgentSettings } from '../store/settings.ts'
import { wholeToAtomic } from '../util/encoding.ts'
import { fusionMode, leaveLockLive, levelsLive, organizerFeesLive, paidBronzeEarns, shopDiscountLive, shopDiscountOff, squadReplacementLive } from '../foxleague/levels.ts'
import { fusionMintTx, fusionPreviewCheck, fusionSignedCheck } from './tx.ts'
import { WORN_BEFORE, createJudge, firstJudgedStart, startCalendarVerdict } from '../snapshot/calendar.ts'
import { STATS } from '../foxleague/types.ts'
import type { SpendCategory } from '../store/db.ts'

export interface Verdict {
  ok: boolean
  refusal?: string
  /** FOXSY (atomic) this action pays out of the wallet. */
  foxsy: bigint
  category: SpendCategory
  /** Facts the executor needs to build the call (fee, sc id, product price...). */
  facts: Record<string, unknown>
  notes: string[]
}

export interface RulesContext {
  settings: AgentSettings
  /** Fresh tournament detail, fetched by the executor for join and refund checks. */
  tournament?: TournamentDetail | null
  /** Last match starts recorded by this agent (the cooldowns are not public). */
  lastMatchStartAt?: Date | null
  lastRankedStartAt?: Date | null
  /** Escrow the tournaments contract holds for this wallet (view getEntryAmount), for refund claims. */
  entryAmount?: bigint
  /** Fusion pre-check (GET /api/fusion/can-fuse) and the pool stock of the output, fetched for the old fuse. */
  canFuse?: CanFuse | null
  fusionPool?: number
  /**
   * From FoxLeague's fusion switch: its prepared fusionMint (POST /api/fusion/prepare), its refusal in its own words, or
   * null when it gave no answer. FUSION_UNASKED while the executor has not asked it yet (R73A-2): every other check runs
   * and the verdict carries no transaction to sign.
   */
  fusionPrepared?: FusionPrepared | { refusal: string } | typeof FUSION_UNASKED | null
  /** The card's live auction (view getAuction), fetched for bid and cancel_listing. */
  auction?: Auction | null
  /** Listing pre-check and the current floor of the card's rarity (0 when none is listed), fetched for list_card; null = unavailable. */
  canList?: CanList | null
  floorPrice?: number | null
  /** The other side of a 1v1 (joined or created): its ELO and lineup strength at full condition, null when unreadable. */
  opponent?: { userId: number; elo: number | null; strength?: number | null }
  /**
   * For joining a League + Knockout: the team's pending invitation to it, read again right before the payment;
   * 'not invited' when there is none, null when the invitations could not be read (refused).
   */
  invitation?: PendingLeagueInvitation | 'not invited' | null
  /** The owner asked for this action (dashboard or Telegram), not the plan. */
  byOwner?: boolean
  /** For joining a tournament or 1v1 with an OVR range: the team's best XI OVR read right before paying, null when unreadable. */
  bestXiOvr?: number | null
  /** For widening an OVR range: this agent created the tournament or 1v1 itself (its own create in its log), not the owner. */
  ownCreation?: boolean
  /**
   * For removing the top of the agent's own tournament range (WIDEN-REMOVE, R140A-1): the organizer deposit it paid at
   * the create, from that create's row in its own log (0 when the create owed nothing); null or absent: no record.
   */
  ownDepositFoxsy?: number | null
  /** For a join of a standard tournament: each seated team's lineup strength and ELO, null when unread. */
  field?: { userId: number; strength: number | null; elo: number | null }[]
  /** 1v1s this agent already played or entered against that opponent in the last 7 days. */
  oneVOneWithOpponentThisWeek?: number
  /** Open 1v1s this agent created in the last 7 days whose taker could not be read (rivals.ts readOpenTakers, SEC-13). */
  openTakersUnread?: number
  /** For a targeted challenge: how many of this agent's targeted 1v1s the rival let expire in the last 7 days, and when that frees (rivals.ts targetedRecord). */
  opponentUnanswered?: { count: number; freeAt: Date | null }
  /** XP boosters and Common packs this agent bought in the last 7 days (its own log), for the level's counts. */
  boostersThisWeek?: number
  packsThisWeek?: number
  /** Days of medicine this agent bought in the last 7 days (its own log), for the level's count. */
  medicineDaysThisWeek?: number
  /** An open challenge this agent created in the last 4 hours (its longest deadline) may still wait (R54A-3). */
  openChallengeRecent?: boolean
  /** The same for a targeted challenge (SEC-14). */
  targetedChallengeRecent?: boolean
  /** For a change that may weaken the eleven: the rival of each targeted 1v1 of ours that waits, by tournament, read now; null when unread (SEC-14). */
  waitingRivals?: Map<number, { elo: number | null; strength: number | null }>
  /**
   * The action is one piece of a larger one (see src/extensions.ts). A match waiver piece may buy part of what is
   * missing; the first piece checks the whole group (exactly the missing matches, within the max shop payment).
   */
  piece?: { index: number; of: number }
  /** The rarity of the card at auction (its FoxLeague player record). */
  cardRarity?: string
  /** Bids this agent already placed on the same auction in the last 48 hours. */
  priorBids?: number
  /** Shop products whose payment is still waiting for FoxLeague's confirmation. */
  pendingShop?: Set<string>
  /** A ranked start once the levels are live: the tickets held and their price, null when unread. */
  rankedTicket?: RankedTicketView | null
  /** A ticket payment still waits for FoxLeague's confirmation. */
  pendingTicket?: boolean
  /** A tournament create once the organizer fees are live: what it owes, null when unread. */
  organizerQuote?: OrganizerFeeQuote | null
  /** A tournament create: FoxLeague's calendar for its shape from its start (ORG-2), null when unread. */
  startCalendar?: unknown
  /** An organizer payment no create has used yet: the next create sends this hash, never a second payment. */
  pendingOrganizer?: { hash: string; total: number }
  /** When this agent last bought an XP booster within 24 h less the renewal margin (its own log), null for none. */
  lastBoosterAt?: Date | null
  /** A seat in this tournament is paid and waiting for FoxLeague's confirmation (retried with the same hash). */
  pendingJoin?: boolean
  /** Fusion waiver quotes, fetched for the waiver actions; null = unreadable. */
  cooldownQuote?: { days: number; costAtomic: bigint } | null
  matchQuote?: MatchWaiverQuote | null
  /** FoxLeague's medicine quote for the card and the days asked, fetched for buy medicine; null = unreadable. */
  medicineQuote?: MedicineQuote | null
  /** For a home stadium: FoxLeague's quote for exactly that match and those seats; null = unreadable. */
  stadiumQuote?: StadiumQuote | null
  /** FOXSY this agent paid for home stadiums in the last 7 days (its ledger, what came back left out), for the level's limit. */
  stadiumFoxsyThisWeek?: number
  /** This agent already paid for the stadium of that match (its own log, on the safe side; not when the payment came back). */
  stadiumPaid?: boolean
  /**
   * A transfer lock the card at auction carries (inherited by the buyer), and its injury, which a sale keeps too
   * (injuryUnread: once the bans are live, FoxLeague's answer left it out); null = its details could not be read.
   */
  cardLock?: { until: Date | null; injuredUntil?: Date | null; injuryUnread?: boolean } | null
  now: Date
}

/**
 * In `fusionPrepared`: FoxLeague's prepare not asked yet (GitHub review of PR #73, R73A-2). The prepare is a write on
 * FoxLeague (it signs a new card for 10 minutes, at most one every 2 seconds a wallet, up to 45 s), so the executor asks
 * it only once every check of the agent's own passed, and never in a dry run. With it a fusion that passes every other
 * check is allowed `unprepared`: the executor then asks the prepare and checks again with its answer, live, or counts
 * the fusion without simulating it, in a dry run. Only a prepared fusion is ever built to be signed. A symbol, so no
 * answer read from FoxLeague can ever be taken for it.
 */
export const FUSION_UNASKED: unique symbol = Symbol('fusion prepare not asked yet')

const refuse = (refusal: string, category: SpendCategory = 'play'): Verdict => ({ ok: false, refusal, foxsy: 0n, category, facts: {}, notes: [] })
const allow = (foxsyWhole: number | bigint, facts: Record<string, unknown> = {}, category: SpendCategory = 'play', notes: string[] = []): Verdict => ({
  ok: true,
  foxsy: typeof foxsyWhole === 'bigint' ? foxsyWhole : wholeToAtomic(foxsyWhole),
  category,
  facts,
  notes,
})

function card(s: AgentSnapshot, nonce: number): PlayerView | undefined {
  return s.players.find(p => p.nonce === nonce)
}

/** FoxLeague's top MetaStaking Shop discount: 1,000 basis points, 10 percent (shop_discount.rs MAX_BP). */
const MAX_SHOP_DISCOUNT_BP = 1000

/**
 * FoxLeague's Shop price of `full` whole FOXSY for a wallet at `bp` basis points off (shop_discount.rs discounted_price):
 * the discount rounded down, so the price is rounded up, taken once on a payment's total.
 */
export function shopPrice(full: number, bp: number): number {
  return full - Math.floor((full * bp) / 10_000)
}

/**
 * The MetaStaking rate FoxLeague serves this wallet (audit 2026-11-16, MNT-2 and CHN-1): from the switch its confirm
 * takes only the wallet's own price, so any other amount is refused and refunded after it settled. A whole number of
 * basis points, 0 to 1,000, is the rate. Anything else is unread: before the switch the list price (the rate is 0 there),
 * once the switch is live or its time has passed null, and nothing is paid. The switch is read first: while FoxLeague
 * serves it off, the list price whatever rate is served, the only amount its confirm takes then (R75A-1).
 */
export function shopRateBp(served: unknown, cfg: FoxConfig, now: Date): number | null {
  if (shopDiscountOff(cfg, now)) return 0
  if (typeof served === 'number' && Number.isSafeInteger(served) && served >= 0 && served <= MAX_SHOP_DISCOUNT_BP) return served
  return shopDiscountLive(cfg, now) ? null : 0
}

const SHOP_RATE_UNREAD = "this wallet's Shop price could not be read (FoxLeague's MetaStaking discount is on and its confirm takes only the wallet's own price): not paying blind"

/** A price FoxLeague serves next to the rate must be the same price, or neither is known. */
function servedPriceRefusal(served: unknown, mine: number, what: string): string | null {
  if (served === undefined || served === null) return null
  return served === mine ? null : `the ${what} price FoxLeague serves this wallet (${String(served).slice(0, 12)}) is not the list price less its MetaStaking discount (${mine}): not paying blind`
}

/** How close to the moment the contract's waivable days drop by one a cooldown waiver buys one day less (CHN-U4). */
const WAIVER_DAY_MARGIN_MS = 10 * 60_000

/**
 * Milliseconds from now to the moment the contract's quote of a card's waivable cooldown days drops from the days it
 * quoted to one less: it quotes ceil((readyAt - now - floor) / 1 day) (player_nft.rs cooldown_waiver_quote). Above
 * zero while the agent's clock still counts the quoted days; at or below zero once its clock counts one less, the
 * quote read from a block a little behind it (R2M-2). Null when the card's ready time or FoxLeague's floor
 * (`fusion_cooldown_waiver_floor_seconds`) cannot be read, or when its clock counts neither (the two do not describe the
 * same card): then nothing is moved.
 */
function waiverDayDropsInMs(readyAt: string | null, cfg: FoxConfig, quotedDays: number, now: Date): number | null {
  const ready = Date.parse(readyAt ?? '')
  const floor = (cfg as Record<string, unknown>).fusion_cooldown_waiver_floor_seconds
  if (!Number.isFinite(ready) || typeof floor !== 'number' || !Number.isFinite(floor) || floor < 0) return null
  const above = ready - now.getTime() - floor * 1000
  const drop = above - (quotedDays - 1) * 86_400_000
  // The clock's count is the quoted days (0 < drop <= a day) or one less (minus a day < drop <= 0).
  return drop > -86_400_000 && drop <= 86_400_000 ? drop : null
}

/**
 * Unrevealed tournament or 1v1 match of ours within the next hour (the casual and ranked lockout of play_match). The
 * upcoming matches unreadable is no "none": the reason then says so and the caller refuses. FoxLeague's play gate
 * reads the same rows as its 1v1 gate (see oneVOneBusy), unchanged on 2026-10-15; a casual or ranked start pays
 * nothing, so this window stays as it was and the 1v1 gate, where a stake is paid first, reads the full rule.
 */
function tournamentMatchWithinHour(s: AgentSnapshot, now: Date): string | null {
  const upcoming = s.auth?.upcoming
  if (!upcoming) return 'your upcoming matches could not be read'
  for (const m of upcoming.matches) {
    if (m.phase === 'finished') continue
    const at = new Date(m.scheduled_at).getTime()
    if (at - now.getTime() <= 3600_000 && at + 15 * 60_000 > now.getTime()) return `T${m.tournament_id} match at ${m.scheduled_at}`
  }
  return null
}

/** FoxLeague's statuses of a running tournament, the only ones its busy rows read (matches.rs tournament_busy_rows_sql). */
const RUNNING_STATUSES = new Set(['active', 'simulating', 'simulation_delayed'])
/** Before the start: no fixtures yet; FoxLeague creates them when the tournament goes active. */
const NOT_STARTED_STATUSES = new Set(['open', 'pending_sc'])
/** FoxLeague's TOURNAMENT_BUSY_LEAD_HOURS (matches.rs): a team is busy from this long before a kickoff. */
const BUSY_LEAD_MS = 3600_000

/**
 * Why FoxLeague would call this team busy with a tournament right now and refuse a 1v1 create or join, or null
 * (#512, 2026-10-15: the 1v1 gates read the play gate's rows, matches.rs tournament_busy_rows_sql). Busy: from an
 * hour before one of your own fixtures kicks off until its broadcast ends, however late that is; in groups_knockout
 * every team of a group from an hour before the group's last kickoff until every match of the group has ended; in
 * Swiss every team of a round from an hour before its own kickoff in it until every match of the round has ended.
 * The agent sees only its own fixtures (GET /api/tournaments/upcoming-matches), so it stays busy wherever it cannot
 * tell that a group or a round has ended: an own knockout fixture is listed only once the whole group has ended, the
 * next Swiss round only once the round before it has. Unknown is busy: a format or status the agent does not know,
 * fixtures missing from the list, a tournament about to start whose fixtures are not out yet.
 */
function oneVOneBusy(s: AgentSnapshot, now: Date): string | null {
  const upcoming = s.auth?.upcoming
  const mine = s.auth?.myTournaments
  if (!upcoming) return 'your upcoming matches could not be read'
  if (!mine) return 'your current tournaments could not be read'
  const t0 = now.getTime()
  // A stake signed now settles and reaches FoxLeague's gate a minute or two later: busy that much earlier (R58A-1).
  const lead = BUSY_LEAD_MS + BUSY_OPENS_MARGIN_S * 1000
  const at = (m: UpcomingMatch) => new Date(m.scheduled_at).getTime()
  for (const m of upcoming.matches) {
    if (m.phase !== 'finished' && at(m) - t0 <= lead) return `T${m.tournament_id} match at ${m.scheduled_at} (busy from an hour before kickoff until its broadcast ends)`
  }
  // The list is read whole or not at all (api.ts upcomingMatches, R2M-3): no page of FoxLeague's can cut a match from it.
  for (const t of mine.active) {
    // A 1v1's only match is a row above; another active 1v1 is refused before this check (one at a time).
    if (t.max_teams === 2 || t.status === 'completed' || t.status === 'cancelled') continue
    if (NOT_STARTED_STATUSES.has(t.status)) {
      // It can go active, with its fixtures, at any moment once the start is near.
      if (new Date(t.starts_at).getTime() - t0 <= lead) return `T${t.id} starts at ${t.starts_at} and its fixtures are not out yet`
      continue
    }
    if (!RUNNING_STATUSES.has(t.status)) return `T${t.id} has the status ${t.status}, which the agent does not know: whether it keeps you busy is unknown`
    const own = upcoming.matches.filter(m => m.tournament_id === t.id).sort((x, y) => at(x) - at(y))
    switch (t.format) {
      case 'knockout':
      case 'round_robin':
      // FoxLeague counts a League + Knockout as busy only through the team's own fixtures (matches.rs busy rows).
      case 'league_knockout':
        continue // only the own fixtures, read above
      case 'groups_knockout': {
        if (own.some(m => m.group_name === undefined)) return `T${t.id}: FoxLeague did not say which of your fixtures are group matches: whether your group has ended is unknown`
        const group = own.filter(m => m.group_name !== null && m.group_name !== '3rd Place')
        if (own.length > group.length) continue // an own knockout fixture is listed: the whole group has ended
        if (!group.length) return `T${t.id}: none of your group fixtures is in the list: whether your group has ended is unknown`
        // The group's last kickoff is no earlier than your own last group match: busy from an hour before that.
        if (at(group[group.length - 1]!) - t0 <= lead) return `T${t.id}: your group has not ended for every team yet (no knockout fixture of yours is listed)`
        continue
      }
      case 'swiss': {
        if (!own.length) return `T${t.id}: none of your Swiss fixtures is in the list: whether your round has ended is unknown`
        if (own[own.length - 1]!.phase === 'finished') return `T${t.id}: your Swiss round has not ended for every team yet (the next round is not out)`
        continue // the next round is listed, so every round before it has ended; its own match is read above
      }
      default:
        return `T${t.id} is a ${t.format} tournament, a format the agent does not know: whether it keeps you busy is unknown`
    }
  }
  return null
}

/** Effective tier bounds (Silver top is min(silver_max, gold_min - 1), docs 10.1). */
export function tierBounds(s: AgentSnapshot, tier: 'bronze' | 'silver' | 'gold'): [number, number] | null {
  const b = s.config?.tournament_fee_bounds
  if (!b) return null
  if (tier === 'bronze') return typeof b.bronze_min === 'number' && typeof b.bronze_max === 'number' ? [b.bronze_min, Math.min(b.bronze_max, b.silver_min - 1)] : null
  return tier === 'silver' ? [b.silver_min, Math.min(b.silver_max, b.gold_min - 1)] : [b.gold_min, Number.MAX_SAFE_INTEGER]
}

/** FoxLeague's GROUPS_KNOCKOUT_MIN_TEAMS, GROUP_MIN_TEAMS and GROUP_MAX_TEAMS (tournament_engine.rs). */
const GROUPS_MIN_TEAMS = 6
const GROUP_MIN_TEAMS = 3
const GROUP_MAX_TEAMS = 6

const VALID_SIZES: Record<string, (n: number) => boolean> = {
  knockout: n => [4, 8, 16, 32].includes(n),
  groups_knockout: n => [8, 16, 32, 64].includes(n),
  round_robin: n => n >= 3 && n <= 20,
  swiss: n => n >= 3 && n <= 32,
}

/**
 * The formats the agent knows (their sizes, matches and windows above). Any other one, such as FoxLeague's
 * admin-only league_knockout of 2026-10-15 (a 36-team league and a two-legged knockout), is neither joined nor
 * created: its matches, schedule and busy rows are unknown, and an estimate is no reason to pay a seat. A League +
 * Knockout is the exception for joining: by invitation, with its own checks (join_tournament).
 */
function unsupportedFormat(format: string, doing: 'joining' | 'creating'): string | null {
  // A League + Knockout is joined by invitation (its own checks in join_tournament) and created only by FoxLeague's admin.
  if (format === 'league_knockout') return doing === 'joining' ? null : 'a League + Knockout is created by FoxLeague only'
  return Object.hasOwn(VALID_SIZES, format) ? null : `format ${format} is not supported yet: not ${doing} blind`
}

/** One of the four formats the agent knows how to join and create. */
export function supportedFormat(format: string): boolean {
  return Object.hasOwn(VALID_SIZES, format)
}

/** Largest size worth creating: what recently filled plus a margin (README: 16-20 is the norm, not 64). */
export function sizeCeiling(s: AgentSnapshot): number {
  // A League + Knockout fills by invitation: its 36 seats say nothing about what an open tournament fills.
  const seated = s.market.recentStandard.filter(t => t.status === 'completed' && t.format !== 'league_knockout').map(t => t.seated)
  const best = seated.length ? Math.max(...seated) : 0
  return Math.max(8, Math.ceil(best * 1.25))
}

// Hard limits from the adversarial review (test/audit.test.ts), independent of what the model proposes.
/** A 1v1 is refused against a team this many ELO points (or more) above the agent. */
export const MAX_1V1_ELO_GAP = 100
/**
 * A 1v1 stake is not signed when the team's busy hour opens this soon, by FoxLeague's own count for a join or by the
 * agent's fixtures for a create and a join: the payment settles and reaches the join gate after it (its own app holds 60 s).
 */
export const BUSY_OPENS_MARGIN_S = 120
/** A 1v1 is refused when the rival's lineup (at full condition) is more than this much stronger than ours today. */
export const MAX_1V1_STRENGTH_RATIO = 1.1
export const MAX_1V1_PER_OPPONENT_WEEK = 2
/** No third targeted 1v1 to a rival that let this many of this agent's targeted 1v1s expire in the last 7 days (audit 2026-11-16, P-V1). */
export const MAX_UNANSWERED_PER_OPPONENT_WEEK = 2
export const MAX_BIDS_PER_AUCTION = 2

/**
 * The percent a bid must stand over the top bid, as the players contract asks it (player_nft.rs: amount >= top bid x
 * (100 + percent) / 100; the owner sets it from 1 to 50, 5 when unset) and /api/config serves it
 * (auction_min_increment_percent). An answer without it is the contract's own default; one that is no whole number
 * from 1 to 50 is unread (null): a raise under the real step reverts and loses its gas (audit 2026-11-11, INTEG-3).
 */
export function auctionMinRaisePercent(cfg: Pick<FoxConfig, 'auction_min_increment_percent'> | null | undefined): number | null {
  const served = cfg?.auction_min_increment_percent
  if (served === undefined) return 5
  return typeof served === 'number' && Number.isInteger(served) && served >= 1 && served <= 50 ? served : null
}

/**
 * What a card of a rarity costs from Common packs and fusion fees alone, at FoxLeague's live prices: 3^n Commons
 * at a fifth of a pack each plus every fusion fee on the way up (Rare 5,000, Epic 15,400, Legendary 47,000 in
 * October 2026). A bid above it pays more than building the card; null when the prices are unknown.
 */
export function packAndFusionCost(cfg: { common_pack_price_foxsy?: number; fusion_costs_foxsy?: number[] } | null | undefined, rarity: string): number | null {
  // Own keys only: a name every object inherits (toString, __proto__) is no rarity.
  const level = Object.hasOwn(RARITY_LEVEL, rarity) ? (RARITY_LEVEL as Record<string, number>)[rarity] : undefined
  const pack = cfg?.common_pack_price_foxsy
  const fees = cfg?.fusion_costs_foxsy
  if (level === undefined || !pack || pack <= 0 || !Array.isArray(fees) || fees.length < level) return null
  let cost = pack / 5
  for (let i = 0; i < level; i++) cost = 3 * cost + fees[i]!
  return Math.round(cost)
}
/**
 * The most a bid may pay for a card (owner, 2026-10-23): what building one yourself costs and bringing it to its match
 * gate, since only a card at its gate can be listed. Building is the Common packs and the fusion fees, plus the time
 * it takes, priced the way FoxLeague prices time: every competitive match an input or the card needs to reach its gate
 * at the rarity's price for a bought match (a Common has none: the cheapest match price), and every day of a fused
 * input's cooldown at the price of a day bought off, all of them, whether or not that wait can be bought. On mainnet
 * that is Common 600, Uncommon 2,200, Rare 14,450, Epic 60,400, Legendary 225,650 FOXSY. Without the gate rows or
 * the cooldown settings, the packs and fees alone (lower, so stricter); without those, no ceiling, as before.
 */
export function auctionCeiling(cfg: Pick<FoxConfig, 'common_pack_price_foxsy' | 'fusion_costs_foxsy' | 'rarity_match_gate' | 'fusion_card_cooldown_seconds' | 'fusion_cooldown_waiver_price_per_day'> | null | undefined, rarity: string): number | null {
  const base = packAndFusionCost(cfg, rarity)
  if (base === null) return null
  const level = (RARITY_LEVEL as Record<string, number>)[rarity]!
  const rows = cfg?.rarity_match_gate?.rarities
  const perDay = cfg?.fusion_cooldown_waiver_price_per_day
  const cooldown = cfg?.fusion_card_cooldown_seconds
  if (!Array.isArray(rows) || !(typeof perDay === 'number' && perDay > 0) || !(typeof cooldown === 'number' && cooldown > 0)) return base
  const cheapest = Math.min(...rows.map(r => r.price_per_match).filter(p => typeof p === 'number' && p > 0))
  if (!Number.isFinite(cheapest)) return base
  const order = ['Common', 'Uncommon', 'Rare', 'Epic', 'Legendary']
  // A card of `level` played to its gate; a fused input also through its cooldown, before it can be fused again. The
  // card bought is not charged its own cooldown: a card may be listed inside it (agent review of PR #20).
  const toGate = (l: number, input: boolean): number | null => {
    const row = rows.find(r => r.rarity === order[l])
    if (!row || !(row.gate >= 0)) return null
    return row.gate * (row.price_per_match > 0 ? row.price_per_match : cheapest) + (input && l > 0 ? (cooldown / 86_400) * perDay : 0)
  }
  let made = cfg!.common_pack_price_foxsy / 5
  for (let l = 0; l < level; l++) {
    const wait = toGate(l, true)
    if (wait === null) return base
    made = 3 * (made + wait) + cfg!.fusion_costs_foxsy[l]!
  }
  const own = toGate(level, false)
  return own === null ? base : Math.round(made + own)
}

/** The owner's limit for a bid on a card of this rarity; null for a rarity the game does not have. */
export function rarityBidLimit(settings: Pick<AgentSettings, 'maxBidCommonFoxsy' | 'maxBidUncommonFoxsy' | 'maxBidRareFoxsy' | 'maxBidEpicFoxsy' | 'maxBidLegendaryFoxsy'>, rarity: string | null | undefined): number | null {
  if (rarity === 'Common') return settings.maxBidCommonFoxsy
  if (rarity === 'Uncommon') return settings.maxBidUncommonFoxsy
  if (rarity === 'Rare') return settings.maxBidRareFoxsy
  if (rarity === 'Epic') return settings.maxBidEpicFoxsy
  if (rarity === 'Legendary') return settings.maxBidLegendaryFoxsy
  return null
}

/** FoxLeague's 30 seconds between match starts and 15 minutes after a ranked start, each with a margin (play_match). */
export const MATCH_COOLDOWN_MS = 35_000
export const RANKED_COOLDOWN_MS = 15.5 * 60_000
/**
 * A casual or ranked match holds its team until its broadcast has aired, and another start before then is refused
 * ("already in match"): the simulation (about 1.5 minutes, up to 5), the recording (600 s plus stoppage time, 615 s
 * seen) and 30 s (matches.rs live_match_predicate, broadcast_holds_its_team_sql), so up to about 15.75 minutes. 11
 * minutes was too short (FoxLeague's release of 2026-11-05, R85-1), and so was 13: from 9 to 16 Nov 7 of 17 second
 * starts at 13.1 minutes were refused, none of 36 from 14.16 minutes up (audit 2026-11-16, BEH-7). 16 minutes covers
 * the slowest simulation, as the ranked spacing does; a later one is still caught by the active match read before
 * each start.
 */
export const MATCH_RUNS_MS = 16 * 60_000

/** Hours of transfer lock a card bought at auction may still carry. */
export const MAX_INHERITED_LOCK_HOURS = 72
/** Lowest reserve per rarity, whatever the floor says (one junk listing can drag the floor to 500). */
export const MIN_RESERVE_FOXSY: Record<string, number> = { Common: 500, Uncommon: 1500, Rare: 4000, Epic: 10000, Legendary: 25000 }
/** The strongest cards (by synced total) are the squad's core and never sold. */
export const CORE_CARDS = 18
/** An XP booster may be bought again only when the running one has at most this many hours left (no stacking). */
export const XP_BOOSTER_RENEW_HOURS = 2

const NEXT_RARITY = ['Uncommon', 'Rare', 'Epic', 'Legendary'] as const

/**
 * FoxLeague's League + Knockout ("Champions FoxLeague", next-foxleague tournament_engine.rs, read 2026-10-24): 36 seats
 * (since FoxLeague #868 and #869, 2026-12-02: not full at the deadline it is played with 24, 28 or 32 teams, the last to
 * join are refunded on chain, below 24 it is cancelled; the same shape at every size), 8 league matches each, then places 1 to 24 play the knockout (play-off, round of 16, quarter-finals and semi-finals
 * over two legs, then the final or the third place match): at most 9 more. Its matches are played one at a time for
 * the whole tournament, 4 a team in the league (144 for 36) then 46 knockout matches, one per round interval.
 */
export const LK_LEAGUE_MATCHES = 8
export const LK_KNOCKOUT_MATCHES = 9
const LK_KNOCKOUT_SLOTS = 46
/** A League + Knockout is accepted with a real chance of the knockout: places 1 to 24 (owner, 2026-10-24). */
export const LK_KNOCKOUT_PLACES = 24
/**
 * An invitation this close to its expiry is not paid into (FoxLeague closes it when the next wave runs), and a League +
 * Knockout seat this close to its seats lock is not left.
 */
export const INVITATION_MARGIN_MS = 30 * 60_000

/**
 * Minutes from a tournament's first match to its last with all its seats taken. FoxLeague plays ONE match of the whole
 * tournament every round interval, in every format (tournament_engine.rs reschedule_sequential, MNT-1), so its span is
 * all its matches less one, times the interval. A format the agent cannot count keeps the densest guess: one match of
 * the team every interval.
 */
export function scheduleSpanMinutes(format: string, maxTeams: number, homeAndAway: boolean, interval: number, groupSize = 4, thirdPlace = false): number {
  const shape = fieldShape(format, maxTeams, maxTeams, homeAndAway, groupSize, thirdPlace)
  return ((shape?.total ?? matchesAtMost(format, maxTeams, homeAndAway, groupSize)) - 1) * interval
}

/** How many groups a Groups + Knockout of `teams` forms (FoxLeague's flexible_group_count); null: it cannot start with them. */
function groupCount(teams: number, maxTeams: number, groupSize: number): number | null {
  if (teams < GROUPS_MIN_TEAMS) return null
  let groups = Math.max(2, 2 ** Math.ceil(Math.log2(Math.ceil(maxTeams / Math.max(1, groupSize)))))
  while (groups > 2 && GROUP_MIN_TEAMS * groups > teams) groups /= 2
  return GROUP_MIN_TEAMS * groups <= teams && Math.ceil(teams / groups) <= Math.max(GROUP_MAX_TEAMS, groupSize) ? groups : null
}

/**
 * A tournament that starts with `teams` teams: the most matches one team plays (`own`) and all the matches FoxLeague
 * plays, one every round interval (`total`). A knockout n - 1 and its third place match; a round robin every pairing,
 * twice home and away; a Swiss its rounds of floor(n / 2) matches; a Groups + Knockout its group games (groups as even
 * as FoxLeague deals them) and the knockout of the top 2 of each group; a League + Knockout its league matches and its 46
 * knockout slots. Null: a field it cannot start with (a knockout plays a full bracket only) or a format not counted here.
 */
function fieldShape(format: string, teams: number, maxTeams: number, homeAndAway: boolean, groupSize: number, thirdPlace: boolean): { own: number; total: number } | null {
  const pairs = (n: number) => (n * (n - 1)) / 2
  const legs = homeAndAway ? 2 : 1
  switch (format) {
    case 'knockout':
      return teams >= 2 && Number.isInteger(Math.log2(teams)) ? { own: Math.log2(teams), total: teams - 1 + (thirdPlace && teams >= 4 ? 1 : 0) } : null
    case 'round_robin':
      return teams >= 2 ? { own: (teams - 1) * legs, total: pairs(teams) * legs } : null
    case 'swiss': {
      if (teams < 2) return null
      const rounds = Math.ceil(Math.log2(teams)) + 1
      return { own: rounds, total: rounds * Math.floor(teams / 2) }
    }
    case 'groups_knockout': {
      const groups = groupCount(teams, maxTeams, groupSize)
      if (groups === null) return null
      const small = Math.floor(teams / groups)
      const bigger = teams % groups
      const groupGames = bigger * pairs(small + 1) + (groups - bigger) * pairs(small)
      return { own: Math.ceil(teams / groups) - 1 + Math.log2(groups * 2), total: groupGames + groups * 2 - 1 + (thirdPlace && groups >= 2 ? 1 : 0) }
    }
    case 'league_knockout':
      return { own: LK_LEAGUE_MATCHES + LK_KNOCKOUT_MATCHES, total: teams * (LK_LEAGUE_MATCHES / 2) + LK_KNOCKOUT_SLOTS }
    default:
      return null
  }
}

/**
 * Every field a tournament can start with, the largest first, as `own` and `total` (fieldShape): its matches come
 * faster for a team in a small field, so each is judged. None countable: the densest guess at its maximum.
 */
function possibleFields(format: string, minTeams: number | undefined, maxTeams: number, homeAndAway: boolean, groupSize: number, thirdPlace: boolean): { teams: number; own: number; total: number }[] {
  const out: { teams: number; own: number; total: number }[] = []
  // FoxLeague's largest tournament has 64 seats: a size no tournament can have is counted the densest way below.
  const sane = Number.isInteger(maxTeams) && maxTeams >= 2 && maxTeams <= 256
  const lo = typeof minTeams === 'number' && Number.isInteger(minTeams) && minTeams >= 2 && minTeams <= maxTeams ? minTeams : maxTeams
  for (let teams = maxTeams; sane && teams >= lo; teams--) {
    const shape = fieldShape(format, teams, maxTeams, homeAndAway, groupSize, thirdPlace)
    if (shape) out.push({ teams, ...shape })
  }
  if (out.length) return out
  const own = matchesAtMost(format, maxTeams, homeAndAway, groupSize, minTeams)
  return [{ teams: maxTeams, own, total: own }]
}

/** The top a public tournament the agent creates takes, in a refusal's words: its number when the best XI OVR was read. */
function ownTopNamed(s: AgentSnapshot, ctx: RulesContext): string {
  const best = [ctx.bestXiOvr, s.auth?.bestXiOvr].map(readOvr).find((v): v is number => v !== null)
  return best === undefined ? ', your best XI OVR rounded up (the snapshot gives it)' : ` ${ovrTop(best, 0)} (your best XI OVR ${best}, rounded up)`
}

/**
 * An OVR range on a create (FoxLeague, 2026-10-24): the agent always takes its own seat, and FoxLeague refuses a creator
 * outside their own range, so the range must hold the team's best XI OVR, read right before the create (unreadable: none).
 */
function createRangeRefusal(a: { ovr_min?: number; ovr_max?: number; target_user_id?: number | null; invite_user_ids?: number[] }, ctx: RulesContext): string | null {
  if (a.ovr_min === undefined && a.ovr_max === undefined) return null
  // Only the chosen team can accept a targeted challenge, and only the invited teams join a private tournament: a range
  // could only lock them out, unread (agent review of PR #35).
  if (typeof a.target_user_id === 'number') return 'no OVR range on a targeted challenge: only the chosen team can accept it'
  if (a.invite_user_ids?.length) return 'no OVR range on a private tournament: it could lock out the teams you invite'
  const ovr = ctx.bestXiOvr
  if (typeof ovr !== 'number' || !Number.isFinite(ovr)) return 'your best XI OVR could not be read: no OVR range without it'
  if ((a.ovr_min !== undefined && ovr < a.ovr_min) || (a.ovr_max !== undefined && ovr > a.ovr_max)) return `your best XI OVR is ${ovr}, outside the OVR range you set (${rangeWords(a.ovr_min, a.ovr_max)}): FoxLeague refuses a creator outside their own range`
  return null
}

/*
 * The top of the OVR range of a tournament the agent created itself (the owner, 22 Dec 2026). It starts at the agent's
 * own best XI OVR rounded up (CREATE-TOP), so only teams of its strength or weaker join. While fewer teams are seated
 * than its minimum it may rise on a ladder counted back from the registration deadline, measured on that OVR
 * (WIDEN-TOP); in the last 24 hours it may go when the deposit an unfilled one keeps is at least the entry fee
 * (WIDEN-REMOVE). The rules and the snapshot ask these functions, so the offer and the refusal cannot drift. A 1v1 keeps
 * its top fixed (OP-4, OP-5); the owner's own create and widen keep FoxLeague's rules.
 */
/** From this long before the registration deadline the top may rise to the best XI OVR + 5 percent; never earlier. */
export const TOP_STEP_5_BEFORE_DEADLINE_MS = 72 * 3600_000
/** From this long before the registration deadline the top may rise to the best XI OVR + 10 percent. */
export const TOP_STEP_10_BEFORE_DEADLINE_MS = 48 * 3600_000
/** From this long before the registration deadline the top may be removed (WIDEN-REMOVE), never earlier. */
export const TOP_REMOVAL_BEFORE_DEADLINE_MS = 24 * 3600_000

const at16 = (t: number) => `${new Date(t).toISOString().slice(0, 16).replace('T', ' ')} UTC`
const readOvr = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null)

/**
 * A whole top `pct` percent above the best XI OVR, rounded up (FoxLeague takes whole tops of 1 to 100). The OVR has one
 * decimal, so a whole result (40 x 1.05 = 42) comes only from a whole OVR, which the product and the division keep exact.
 */
export function ovrTop(bestXiOvr: number, pct: 0 | 5 | 10): number {
  return Math.min(100, Math.ceil((bestXiOvr * (100 + pct)) / 100))
}

/** A step of the ladder: from when it opens and the highest top it allows. */
export interface TopStep {
  at: number
  max: number
  pct: 5 | 10
}

/**
 * What the top of the agent's own tournament may rise to now (null: no step open yet, more than 72 hours before the
 * deadline) and the steps still ahead, earliest first; null when the best XI OVR or the deadline cannot be read.
 */
export function ownTopRoom(bestXiOvr: unknown, deadlineMs: number, nowMs: number): { now: TopStep | null; ahead: TopStep[] } | null {
  const best = readOvr(bestXiOvr)
  if (best === null || !Number.isFinite(deadlineMs)) return null
  const steps: TopStep[] = [
    { at: deadlineMs - TOP_STEP_5_BEFORE_DEADLINE_MS, max: ovrTop(best, 5), pct: 5 },
    { at: deadlineMs - TOP_STEP_10_BEFORE_DEADLINE_MS, max: ovrTop(best, 10), pct: 10 },
  ]
  return { now: steps.filter(x => nowMs >= x.at).at(-1) ?? null, ahead: steps.filter(x => nowMs < x.at) }
}

/** Why the top of the agent's own tournament may not move for its seats: unread or its minimum reached (it is played). */
export function topSeatsRefusal(t: Pick<Tournament, 'min_teams'>, seated: unknown): string | null {
  if (typeof seated !== 'number' || !Number.isSafeInteger(seated) || !Number.isSafeInteger(t.min_teams)) return 'its seats could not be read'
  if (seated >= t.min_teams) return `${seated} teams are seated, its minimum of ${t.min_teams} is reached, so it is played`
  return null
}

/**
 * Why the organizer deposit the agent paid at its create does not make the top of its tournament worth removing, null
 * when it does (WIDEN-REMOVE, R140A-1): the deposit from its own record, at least its entry fee in it. No record (a
 * tournament created before the record was kept) or one that cannot be read refuses (rule 4); a create that owed
 * nothing recorded 0, nothing at stake. Never FoxLeague's quote for a new tournament of that shape: what the agent paid
 * is what an unfilled one keeps.
 */
export function topDepositRefusal(t: Pick<Tournament, 'entry_fee_foxsy'>, deposit: unknown): string | null {
  const fee = t.entry_fee_foxsy
  if (typeof fee !== 'number' || !Number.isSafeInteger(fee) || fee < 0) return 'its entry fee could not be read'
  if (typeof deposit !== 'number' || !Number.isSafeInteger(deposit) || deposit < 0) return 'the organizer deposit you paid at its create is not on record (a tournament created before the record was kept has none)'
  if (deposit < fee) return `the organizer deposit you paid at its create (${deposit} FOXSY) is below your entry fee of ${fee} FOXSY: a stronger team would cost more than the deposit`
  return null
}

/**
 * Why the top of the agent's own tournament may not be removed now, null when it may (WIDEN-REMOVE): the last 24
 * hours before its registration deadline, fewer teams seated than its minimum, FoxLeague's organizer fees live and the
 * organizer deposit the agent paid at the create (its own record) at least its entry fee in it (topDepositRefusal).
 * Then a game against a stronger team costs less than the deposit lost. Anything unread refuses (rule 4).
 */
export function topRemovalRefusal(t: Pick<Tournament, 'deadline' | 'min_teams' | 'entry_fee_foxsy'>, seated: unknown, deposit: unknown, feesLive: boolean, nowMs: number): string | null {
  const deadline = Date.parse(t.deadline)
  if (!Number.isFinite(deadline)) return 'its registration deadline could not be read'
  if (deadline - nowMs > TOP_REMOVAL_BEFORE_DEADLINE_MS) return `the top can be removed only in the last 24 hours before registration closes, from ${at16(deadline - TOP_REMOVAL_BEFORE_DEADLINE_MS)}`
  const seats = topSeatsRefusal(t, seated)
  if (seats) return seats
  const fee = t.entry_fee_foxsy
  if (typeof fee !== 'number' || !Number.isSafeInteger(fee) || fee < 0) return 'its entry fee could not be read'
  if (!feesLive) return "no organizer deposit is at stake (FoxLeague's organizer fees are not live)"
  return topDepositRefusal(t, deposit)
}

/** Our League + Knockouts that have started and are not over, the team out of them or not. */
export function startedLeagueKnockouts(mine: MyTournaments | null | undefined): Tournament[] {
  return (mine?.active ?? []).filter(t => t.format === 'league_knockout' && t.started_at && t.status !== 'completed' && t.status !== 'cancelled')
}

/** The team is proven out of this League + Knockout, which still runs (src/snapshot/league-out.ts; CHAMP-OUT). */
export function outOfEdition(s: AgentSnapshot, id: number): boolean {
  return s.auth?.outOfLeagueKnockouts?.includes(id) === true
}

/**
 * Our League + Knockout that has started and that the team is still in: no other standard tournament meanwhile
 * (FoxLeague's option C). FoxLeague frees a team at once when it is out, so does the agent since CHAMP-OUT (24 Dec 2026);
 * whether it is out unread or unclear, the team counts as in until the edition is over.
 */
export function runningLeagueKnockout(s: AgentSnapshot): Tournament | undefined {
  return startedLeagueKnockouts(s.auth?.myTournaments).find(t => !outOfEdition(s, t.id))
}

/** Until when a League + Knockout under way closes other tournaments: the words of the rules and of the snapshot. */
export const UNTIL_OUT = 'until your team is out of it or it is over (1v1s and ranked stay open)'

/**
 * The tournament of more than 2 teams this team created that is still among its active ones: one created tournament at
 * a time. The create rule and the snapshot's starts (src/snapshot/calendar.ts createsClosed, WEAR-7) ask this one
 * function, so the offer and the refusal cannot drift. Undefined without a profile and when the list could not be read.
 */
export function runningOwnCreation(s: AgentSnapshot): Tournament | undefined {
  const me = s.profile
  return me ? s.auth?.myTournaments?.active.find(t => t.creator_user_id === me.id && t.max_teams > 2) : undefined
}

/** Matches one team may play in a tournament at most (it goes all the way), by format and size. */
/**
 * FoxLeague's flexible Groups + Knockout (tournament_engine.rs flexible_group_count, groups_knockout_most_matches): from 6
 * teams, as many groups as give each at least 3 teams, a power of 2, never more than a full one has; the top 2 advance.
 * The most one team can play over every field from `minTeams` up: the largest group and a run to the final.
 */
function groupsKnockoutMostMatches(maxTeams: number, groupSize: number, minTeams: number): number {
  const full = Math.max(2, 2 ** Math.ceil(Math.log2(Math.ceil(maxTeams / Math.max(1, groupSize)))))
  let most = 0
  for (let teams = Math.max(GROUPS_MIN_TEAMS, minTeams); teams <= maxTeams; teams++) {
    let groups = full
    while (groups > 2 && GROUP_MIN_TEAMS * groups > teams) groups /= 2
    const largest = Math.ceil(teams / groups)
    if (GROUP_MIN_TEAMS * groups > teams || largest > Math.max(GROUP_MAX_TEAMS, groupSize)) continue
    most = Math.max(most, largest - 1 + Math.log2(groups * 2))
  }
  return most
}

export function matchesAtMost(format: string, maxTeams: number, homeAndAway: boolean, groupSize = 4, minTeams = GROUPS_MIN_TEAMS): number {
  const rounds = (n: number) => Math.ceil(Math.log2(Math.max(2, n)))
  switch (format) {
    case 'knockout':
      return rounds(maxTeams)
    case 'groups_knockout':
      return groupsKnockoutMostMatches(maxTeams, groupSize, minTeams) || groupSize - 1 + rounds((maxTeams / groupSize) * 2)
    case 'round_robin':
      return (maxTeams - 1) * (homeAndAway ? 2 : 1)
    case 'swiss':
      return rounds(maxTeams) + 1
    case 'league_knockout':
      return LK_LEAGUE_MATCHES + LK_KNOCKOUT_MATCHES
    default:
      // Never joined or created (unsupportedFormat); only a tournament already held could have one: counted as a league.
      return maxTeams - 1
  }
}

/** The most condition a card can have. */
const MAX_CONDITION = 100

/** Condition points a card regenerates per hour of rest: FoxLeague's daily rate, half of it after age 30. */
function regenPerHour(p: PlayerView, cfg: FoxConfig): number {
  const rate = (cfg.condition_regen_points_per_day ?? 48) / 24
  return p.ageYears > 30 ? rate / 2 : rate
}

/** The condition an appearance costs a card: FoxLeague's base until age 30, rising evenly to 3 times it at 39 (Player Aging). */
export function appearanceCost(p: PlayerView, base: number): number {
  return base * (1 + 2 * Math.min(1, Math.max(0, (p.ageYears - 30) / 9)))
}

/**
 * Why a casual game now would cost the next match that counts some condition, or null when it is free (owner,
 * 2026-11-04): every card of `squad` (the eleven and bench that would play) must be back to full condition before the
 * next strategy lock of a tournament or 1v1 match of ours, so the game takes nothing from that match. A 1v1 of ours that
 * waits for an opponent can be accepted, and played minutes later, at any time; a tournament under way whose next match
 * is not listed may play at any time; a calendar that cannot be read is no free time.
 */
export function casualCostRefusal(s: AgentSnapshot, squad: number[], now: Date): string | null {
  const cfg = s.config
  const upcoming = s.auth?.upcoming
  const mine = s.auth?.myTournaments
  if (!cfg || !upcoming || !mine) return 'your calendar could not be read: no casual game blind'
  const waiting = mine.active.find(t => t.max_teams === 2 && NOT_STARTED_STATUSES.has(t.status))
  if (waiting) return `your 1v1 T${waiting.id} waits for an opponent: it can be accepted at any time and played minutes later, so a casual game now could cost it condition`
  const lead = (upcoming.lead_minutes ?? 30) * 60_000
  const locks: { at: number; what: string }[] = []
  for (const m of upcoming.matches) {
    if (m.phase !== 'upcoming') continue
    const lock = Date.parse(m.strategy_locks_at)
    if (!Number.isFinite(lock)) return `the lock of your T${m.tournament_id} match could not be read`
    locks.push({ at: lock, what: `your T${m.tournament_id} match locks at ${m.strategy_locks_at}` })
  }
  for (const t of mine.active) {
    // An edition the team is out of plays no match of it any more (CHAMP-OUT).
    if (t.max_teams === 2 || outOfEdition(s, t.id)) continue
    if (NOT_STARTED_STATUSES.has(t.status)) {
      const startsAt = Date.parse(t.starts_at)
      if (!Number.isFinite(startsAt)) return `the start of your T${t.id} could not be read`
      locks.push({ at: startsAt - lead, what: `your T${t.id} starts at ${t.starts_at}` })
    } else if (!upcoming.matches.some(m => m.tournament_id === t.id && m.phase === 'upcoming')) {
      return `your T${t.id} is under way and its next match is not listed yet: it may play at any time`
    }
  }
  const next = locks.filter(l => l.at > now.getTime()).sort((x, y) => x.at - y.at)[0]
  if (!next) return null
  const hours = (next.at - now.getTime()) / 3600_000
  // Unknown is not a value (OPEN-1): with a match that counts ahead, a cost or a regeneration that cannot be read is no free game.
  const base = cfg.condition_loss_per_match_ranked
  const regen = cfg.condition_regen_points_per_day
  if (typeof base !== 'number' || !(base > 0) || !Number.isFinite(base)) return 'the condition a casual game costs could not be read: no casual game blind'
  if (typeof regen !== 'number' || !(regen > 0) || !Number.isFinite(regen)) return 'the condition a card regains could not be read: no casual game blind'
  for (const n of squad) {
    const p = card(s, n)
    // A card that could not be read is no free card (audit 2026-11-04, INPUT-3).
    if (!p) return `#${n} could not be read: no casual game blind`
    const back = p.condition - appearanceCost(p, base) + regenPerHour(p, cfg) * hours
    if (!Number.isFinite(back) || back < MAX_CONDITION) return `#${n} would not be back to full condition before ${next.what} (${Math.floor(back)} of ${MAX_CONDITION}): a casual game now would cost that match condition`
  }
  return null
}

/** Hours from `now` to an ISO time, 0 when it is past or unreadable. */
export function hoursUntil(iso: string, now: Date): number {
  const h = (new Date(iso).getTime() - now.getTime()) / 3600_000
  return Number.isFinite(h) && h > 0 ? h : 0
}

/**
 * The roster could not be read: the snapshot's warning of a failed read (snapshot.ts leaves no card then), the one
 * test the create rule (WEAR-5), the snapshot's starts (calendar.ts squadUnread) and the digest ask. A roster read whole
 * and empty is no unknown (FoxLeague leaves out every card in an auction).
 */
export function rosterUnread(s: AgentSnapshot): boolean {
  return s.warnings.some(w => w.startsWith('players: '))
}

/**
 * The squad a schedule wears down: the eleven and the bench, each a card in the wallet. Empty, the schedule rule finds
 * no condition to spend and squadLegal finds the squad's cards missing, so every create is refused at any start: the
 * snapshot offers no start then (calendar.ts createsClosed, WEAR-6).
 */
export function matchSquad(s: AgentSnapshot): PlayerView[] {
  return s.team ? [...s.team.lineup, ...s.team.substitutes].map(n => card(s, n)).filter((p): p is PlayerView => Boolean(p)) : []
}

/**
 * A team out of a single-leg knockout (MNT-1c): a knockout match of it (no group) FoxLeague lists as finished with our
 * score below theirs, in a knockout or the knockout phase of a Groups + Knockout. A level score went to penalties the list
 * does not show, and a League + Knockout plays two legs: neither is read as out. Anything unread is no exit.
 */
function knockedOut(x: Tournament, listed: UpcomingMatch[]): boolean {
  if (x.format !== 'knockout' && x.format !== 'groups_knockout') return false
  return listed.some(m => m.phase === 'finished' && m.group_name === null && typeof m.is_home === 'boolean' && typeof m.home_score === 'number' && typeof m.away_score === 'number' && (m.is_home ? m.home_score < m.away_score : m.away_score < m.home_score))
}

/**
 * What the squad's other tournaments (1v1s apart) still bring around a tournament that plays from `start` to `end`:
 * the matches before its start and those whose play overlaps it. Started: each fixture FoxLeague lists by its own time
 * (one after `end` plays after this tournament), and the rounds not drawn yet as overlapping; not started: the most its
 * format can bring. One over by now and before the start (as its schedule says) and listing no fixture brings nothing.
 * Null: unreadable.
 */
function otherMatches(s: AgentSnapshot, cfg: FoxConfig, id: number | undefined, now: Date, start: number, end: number): { before: number; during: number; beforeEnd: number } | null {
  const mine = s.auth?.myTournaments
  if (!mine) return null
  const groupSize = cfg.tournament_defaults?.groups_knockout_group_size ?? 4
  let before = 0
  let during = 0
  // When the last of the matches before the start ends: the squad rests up to it, then pays for them.
  let beforeEnd = now.getTime()
  // Matches whose time is known only as "by `at`": before the start they cost the squad then; otherwise they overlap.
  // An unreadable start overlaps everything (as before the projection): nothing is moved out of the schedule's count.
  const owe = (n: number, at: number) => {
    if (n <= 0) return
    if (Number.isFinite(start) && Number.isFinite(at) && at < start) {
      before += n
      beforeEnd = Math.max(beforeEnd, at)
    } else during += n
  }
  for (const x of mine.active) {
    if (x.id === id || x.max_teams === 2) continue
    // What a tournament under way still owes is read from the upcoming matches: unread is unknown, never 1 (MON-1).
    if (x.started_at && !s.auth?.upcoming) return null
    const total = matchesAtMost(x.format, x.max_teams, Boolean(x.home_and_away), groupSize, x.min_teams)
    const listed = (s.auth?.upcoming?.matches ?? []).filter(m => m.tournament_id === x.id)
    const pending = listed.filter(m => m.phase !== 'finished')
    const xStart = new Date(x.starts_at).getTime()
    // Its play ends after all its matches, one every interval, and never before a fixture FoxLeague still lists for it
    // (a match moves later when a team is busy elsewhere, never earlier): one still listed is never taken for over (MNT-1).
    const projected = xStart + scheduleSpanMinutes(x.format, x.max_teams, Boolean(x.home_and_away), x.round_interval_minutes ?? 30, groupSize, x.has_third_place_match === true) * 60_000
    const xEnd = Math.max(projected, ...pending.map(m => Date.parse(m.scheduled_at)).filter(Number.isFinite))
    if (!pending.length && (xStart > end || (xEnd < start && xEnd < now.getTime()))) continue
    if (!x.started_at) {
      owe(total, xEnd)
      continue
    }
    // Out of a knockout (MNT-1c): only the fixtures still listed, and a third place match that may follow. Out of a
    // League + Knockout (CHAMP-OUT) its third place match is played or not the team's: only the fixtures still listed.
    const outOfLk = outOfEdition(s, x.id)
    if (outOfLk || knockedOut(x, listed)) {
      for (const m of pending) {
        const at = Date.parse(m.scheduled_at)
        if (!(Number.isFinite(at) && Number.isFinite(end) && at > end)) owe(1, at)
      }
      owe(!outOfLk && x.has_third_place_match === true && !listed.some(m => m.group_name === '3rd Place') ? 1 : 0, xEnd)
      continue
    }
    // Each listed fixture by its kickoff: before the start, during this tournament, or after its last match (none here).
    for (const m of pending) {
      const at = Date.parse(m.scheduled_at)
      if (Number.isFinite(at) && Number.isFinite(end) && at > end) continue
      owe(1, at)
    }
    // FoxLeague draws a Swiss round and a knockout round (Groups + Knockout and League + Knockout too) only once the
    // round before has ended, so a round not drawn yet is still owed (MON-3): the most the format brings less the
    // finished matches it lists (it lists them for a day only, so this can count more, never less). A round robin lists
    // every fixture from its start. Their times are unknown: up to its end.
    const undrawn = x.format === 'round_robin' ? 0 : total - (listed.length - pending.length)
    owe(Math.max(1, pending.length, undrawn) - pending.length, xEnd)
  }
  return { before, during, beforeEnd }
}

/**
 * Each card's condition at a tournament's start: today's plus what it regenerates up to the end of its other
 * tournaments' matches before then (at most 100), less an even share of what those matches cost, plus what it
 * regenerates from then to the start (at most 100). Resting is capped before the matches are paid for, so
 * regeneration that would be wasted at 100 never pays for them (agent review of PR #24). A start that is past or
 * unreadable is today's condition (a projection never guesses upward). Null: the agent's tournaments are unreadable.
 */
export function conditionAtStart(s: AgentSnapshot, t: { id?: number; starts_at: string; end?: number }, now: Date): { hours: number; during: number; at: (p: PlayerView) => number } | null {
  const cfg = s.config
  if (!cfg) return { hours: 0, during: 0, at: p => p.condition }
  const start = new Date(t.starts_at).getTime()
  const owed = otherMatches(s, cfg, t.id, now, start, t.end ?? start)
  if (!owed) return null
  const hours = hoursUntil(t.starts_at, now)
  const squad = matchSquad(s)
  const spent = hours > 0 && squad.length ? (owed.before * 11 * (cfg.condition_loss_per_match ?? 10)) / squad.length : 0
  const restBefore = owed.before ? Math.min(hours, Math.max(0, (owed.beforeEnd - now.getTime()) / 3600_000)) : 0
  const cap = (c: number) => Math.max(0, Math.min(MAX_CONDITION, c))
  return { hours, during: owed.during, at: p => (hours > 0 ? cap(cap(p.condition + regenPerHour(p, cfg) * restBefore) - spent + regenPerHour(p, cfg) * (hours - restBefore)) : p.condition) }
}

/**
 * Refuses a tournament whose schedule would wear the squad below the playable condition: every
 * appearance costs 11 starters the match loss, against the squad's condition above the floor at the
 * start (conditionAtStart: today's plus what it regenerates until then, less what its other tournaments
 * cost before then, at most 100) plus what it regenerates over the tournament's span (half the rate after
 * age 30). FoxLeague plays one match of the whole tournament every round interval (MNT-1), so a team's
 * matches are spread over all of them; a small field brings them faster, so every field from its minimum
 * to its maximum is judged. Matches the squad already owes to tournaments it sits in, when their play
 * overlaps, count too: two tournaments at the same hour each look fine alone. Needs the snapshot's team
 * and the agent's tournaments (unreadable = refused).
 */
export function scheduleRefusal(
  s: AgentSnapshot,
  t: { id?: number; format: string; max_teams: number; min_teams?: number; home_and_away?: boolean; has_third_place_match?: boolean | null; round_interval_minutes?: number | null; starts_at: string },
  now: Date,
): string | null {
  const cfg = s.config
  if (!cfg || !s.team) return null
  const groupSize = cfg.tournament_defaults?.groups_knockout_group_size ?? 4
  const interval = t.round_interval_minutes ?? 30
  const start = new Date(t.starts_at).getTime()
  const floor = cfg.min_field_condition ?? 30
  const loss = cfg.condition_loss_per_match ?? 10
  const about = (h: number) => (h < 10 ? h.toFixed(1) : String(Math.round(h)))
  for (const field of possibleFields(t.format, t.min_teams, t.max_teams, Boolean(t.home_and_away), groupSize, t.has_third_place_match === true)) {
    const own = field.own
    const span = (field.total - 1) * interval
    const end = start + span * 60_000
    const atStart = conditionAtStart(s, { id: t.id, starts_at: t.starts_at, end }, now)
    if (!atStart) return 'your current tournaments could not be read: not taking on another schedule blind'
    const owed = atStart.during
    const matches = own + owed
    if (matches <= 1) continue
    const hours = span / 60
    // A card injured past the schedule's end plays none of it: it adds no condition (one out for a part still counts whole).
    const squad = matchSquad(s).filter(p => !outInjured(p, new Date(end)))
    const available = squad.reduce((sum, p) => sum + Math.max(0, atStart.at(p) - floor) + regenPerHour(p, cfg) * hours, 0)
    const needed = matches * 11 * loss
    if (needed <= available) continue
    const also = owed ? ` (${own} here plus ${owed} still owed to your other tournaments at the same time)` : ''
    const size = field.teams < t.max_teams ? ` if it starts with ${field.teams} teams` : ''
    const when = atStart.hours > 0 ? ` at its start in ${Math.round(atStart.hours)} h` : ''
    return `the schedule would wear the squad down: up to ${matches} matches${also} in about ${about(hours)} h${size} (FoxLeague plays one match of the tournament every ${interval} min) need ~${needed} condition, the squad has ~${Math.round(available)} above ${floor}${when} with recovery`
  }
  return null
}

/**
 * Lineup strength as the match engine sees it: synced stats scaled by condition, stat x (50 +
 * condition/2) / 100, summed over the starting eleven. A rival's squad is taken at full condition
 * (it can rest or buy recovery before the match). Ours at today's condition, or at the one `condition`
 * gives (a tournament's start, conditionAtStart); `lineup` gives another eleven.
 */
export function lineupStrength(s: AgentSnapshot, condition: (p: PlayerView) => number = p => p.condition, lineup: number[] = s.team?.lineup ?? []): number {
  return lineup.reduce((sum, n) => {
    const p = card(s, n)
    return sum + (p ? (p.syncedTotal * (50 + condition(p) / 2)) / 100 : 0)
  }, 0)
}

/**
 * Our eleven's OVR today, in the unit of FoxLeague's OVR range: each starter's card OVR (its 7 synced stats averaged,
 * exact, as FoxLeague's `models::CardOvr` since its main of 22 Dec 2026, #939; until then it rounded each card down,
 * SYNC8-2) scaled by its condition, over the eleven (a slot without a card counts 0). Nothing is rounded before the
 * eleven is averaged, as in FoxLeague's team OVR. `lineup` and `condition` give another eleven or the condition after a
 * change. Null when the team, the roster or a starter's stats or condition could not be read (R54A-2).
 */
export function elevenOvrToday(s: AgentSnapshot, lineup: number[] | undefined = s.team?.lineup, condition: (p: PlayerView) => number = p => p.condition): number | null {
  if (!s.team || !s.players.length || !lineup?.length) return null
  let sum = 0
  for (const n of lineup) {
    const p = card(s, n)
    if (!p) continue
    const c = condition(p)
    if (!Number.isFinite(p.syncedTotal) || !Number.isFinite(c)) return null
    sum += ((p.syncedTotal / STATS.length) * (50 + Math.max(0, c) / 2)) / 100
  }
  return sum / 11
}

/**
 * A card's OVR as FoxLeague shows it since its main of 22 Dec 2026 (#939, `models::CardOvr::as_f64`): the average of its
 * seven stats with one decimal, half up, worked out in whole numbers (stats adding up to 376 read 53.7; no tie can
 * happen, as no whole number of sevenths ends in half a tenth). Null when a stat is no number: unknown, never a lower OVR.
 */
export function cardOvrShown(stats: readonly unknown[]): number | null {
  if (stats.length !== STATS.length || !stats.every(v => typeof v === 'number' && Number.isFinite(v))) return null
  const sum = (stats as number[]).reduce((a, b) => a + b, 0)
  return Math.floor((20 * sum + STATS.length) / (2 * STATS.length)) / 10
}

/**
 * The paid training sessions of this game day: the sessions past the free ones, both counted from the 14:00 UTC reset.
 * FoxLeague's premium_used_today counts training_slot purchases in the last 24 hours (shop.rs), not sessions (INTEG-1),
 * and its training gate ignores it (TRAIN-1).
 */
export function paidSessionsToday(t: { used_today: number; daily_free: number }): number {
  return Math.max(0, t.used_today - t.daily_free)
}

/** The training quota as FoxLeague's shop status serves it. */
export type TrainingQuota = { daily_free: number; premium_cap: number; used_today: number; premium_used_today: number; slots_banked: number }

/**
 * Why the game day has no training session left for the agent: the day's free sessions used up and no paid one it may
 * take (FoxLeague's daily_free + premium_cap sessions a game day reached, none banked or the level's paid sessions a
 * day), the refusal only the next game day lifts; null when a session can run and when a count it needs could not be
 * read (the train rule refuses that itself: unknown is no "used up"). The train rule and the scheduler's wait for the
 * reset (RESET-1) both read it here.
 *
 * FoxLeague's gate (TRAIN-1): at most daily_free + premium_cap sessions a game day, counted from the reset
 * (training.rs `max_slots`, `daily_cap_reached`) and past the free ones each session takes a banked slot, refused with
 * none banked (`try_consume_training_slot`). premium_used_today, the purchases of the last 24 hours, is FoxLeague's
 * shop card readout only: its gate ignores it (shop.rs `TrainingQuota`), so it decides nothing here.
 */
export function trainingDayRefusal(t: TrainingQuota, paidPerDay: number): string | null {
  if (!Number.isFinite(t.used_today) || !Number.isFinite(t.daily_free)) return null
  if (t.used_today < t.daily_free) return null
  // Either known fact alone ends the day: the other may then be unread.
  const max = Number.isFinite(t.premium_cap) ? t.daily_free + t.premium_cap : NaN
  if (t.used_today >= max) return `daily training exhausted (${t.used_today} used, FoxLeague allows ${max} a game day)`
  if (Number.isFinite(t.slots_banked) && t.slots_banked <= 0) return `daily training exhausted (${t.used_today} used, ${t.slots_banked} paid slots banked)`
  if (!Number.isFinite(t.premium_cap) || !Number.isFinite(t.slots_banked)) return null
  const paidToday = paidSessionsToday(t)
  if (paidToday >= paidPerDay) return `${paidPerDay} paid training sessions a day at this level, ${paidToday} used today`
  return null
}

/**
 * Why a purchase of `more` training slots goes over the counts, null when it fits: the level's paid sessions a day
 * (owner, 2026-11-06) and FoxLeague's own paid sessions a game day (`premium_cap`, R91A-1), each counting the paid
 * sessions used today and the slots still banked. A number it needs that could not be read refuses (rule 4). The buy
 * rule and the scheduler's in-plan count (newDayHolds) both read it, so a purchase the executor refuses adds no slot
 * to the plan's count (R91A-2).
 */
export function slotPurchaseRefusal(t: TrainingQuota, more: number, paidPerDay: number): string | null {
  // No slot is bought while a number of FoxLeague's training gate is unread (TRAIN-1); the purchases of the last 24
  // hours are no part of that gate.
  if (!Number.isFinite(t.premium_cap) || !Number.isFinite(t.slots_banked) || !Number.isFinite(t.used_today) || !Number.isFinite(t.daily_free)) return "training quota unknown (the sessions used today, the free ones, FoxLeague's paid sessions a day or the paid slots banked could not be read)"
  const paidToday = paidSessionsToday(t)
  if (paidToday + t.slots_banked + more > paidPerDay) return `${paidPerDay} paid training sessions a day at this level: ${paidToday} used today and ${t.slots_banked} banked leave room for ${Math.max(0, paidPerDay - paidToday - t.slots_banked)}`
  // FoxLeague's own paid sessions a game day bound it too: a slot past them could not be used before the reset (R91A-1).
  if (paidToday + t.slots_banked + more > t.premium_cap) return `FoxLeague runs at most ${t.premium_cap} paid training sessions a game day: ${paidToday} used today and ${t.slots_banked} banked leave room for ${Math.max(0, t.premium_cap - paidToday - t.slots_banked)}`
  return null
}

/** Why the game day has no match start left (FoxLeague's daily starts, casual and ranked together), or null (RESET-1). */
export function matchDayRefusal(al: { today_count: number; daily_limit: number }): string | null {
  return al.today_count >= al.daily_limit ? `daily match limit reached (${al.today_count}/${al.daily_limit})` : null
}

/** The condition a training session costs a card (FoxLeague's `training_condition_loss`, not public), before age. */
export const TRAINING_CONDITION_LOSS = 5

/** Our own 1v1s still waiting for their opponent, as our tournaments show them. */
export function ownWaiting1v1s(s: AgentSnapshot): Tournament[] {
  return (s.auth?.myTournaments?.active ?? []).filter(t => t.max_teams === 2 && NOT_STARTED_STATUSES.has(t.status) && t.creator_user_id === s.profile?.id)
}

/** A 1v1 only one named team can take. A target the answer leaves out is no target: checked as open (R54A-6). */
export function isTargeted(t: Pick<Tournament, 'targeted' | 'target_user_id'>): boolean {
  return Boolean(t.targeted) || typeof t.target_user_id === 'number'
}

/**
 * An open 1v1 of ours waiting for an opponent was created while a team at the top of its range was at most 10 percent
 * stronger than our eleven (R54A-1); a change while it waits keeps it so (agent review of PR #54, R54A-3): a ranked
 * start, training a starter, another eleven. `lineup` and `condition` describe the eleven after the change. Our
 * tournaments unread: refused only while a challenge of ours may still wait (`ctx.openChallengeRecent`,
 * `ctx.targetedChallengeRecent`). A targeted one is held to its rival instead (waitingTargetRefusal). `today`: the
 * eleven before the change.
 */
function waitingOpenRefusal(s: AgentSnapshot, ctx: RulesContext, what: string, lineup: number[] | undefined, condition: (p: PlayerView) => number = p => p.condition, today: number[] | undefined = s.team?.lineup): string | null {
  const mine = s.auth?.myTournaments
  if (!mine) {
    const kind = ctx.openChallengeRecent ? 'an open' : ctx.targetedChallengeRecent ? 'a targeted' : null
    return kind ? `your current tournaments could not be read and ${kind} challenge of yours may still wait: no ${what} blind` : null
  }
  for (const t of ownWaiting1v1s(s)) {
    if (isTargeted(t)) {
      const why = waitingTargetRefusal(t, s, ctx, what, lineup, condition, today)
      if (why) return why
      continue
    }
    // An eleven already below the bar (a tournament match during the wait) may still be made stronger (R54A-4), whatever
    // the range says (R54A-7).
    const after = elevenOvrToday(s, lineup, condition)
    const now = elevenOvrToday(s, today)
    if (after !== null && now !== null && after >= now) continue
    const top = t.ovr_max
    if (typeof top !== 'number' || !Number.isFinite(top)) return `the range of your open challenge T${t.id} could not be read: no ${what} while it waits`
    if (after === null) return `your open challenge T${t.id} waits and your eleven after this ${what} could not be read: no ${what} blind`
    if (top > after * MAX_1V1_STRENGTH_RATIO) return `your open challenge T${t.id} waits for an opponent (up to OVR ${top}): after this ${what} your eleven would play at OVR ${after.toFixed(1)} and a fresh team at its top would be more than 10 percent stronger; leave it first or wait until it is taken or expires`
  }
  return null
}

/**
 * FoxLeague counts the match-fit cards of the whole wallet again when a waiting 1v1 of ours fills (elevenAtLock), so an
 * action that takes a card away or tires one may not leave fewer than 11 for it: a 3-0 forfeit costs the stake (agent
 * review of PR #162, R162A-1). `after` is each card after the action, null for one that is gone. A count already short
 * is only not made shorter. Our tournaments unread: held while a challenge of ours may still wait, as waitingOpenRefusal.
 */
function waitingFitRefusal(s: AgentSnapshot, ctx: RulesContext, what: string, after: (p: PlayerView) => PlayerView | null): string | null {
  const mine = s.auth?.myTournaments
  const waiting = ownWaiting1v1s(s)
  if (mine ? !waiting.length : !(ctx.openChallengeRecent || ctx.targetedChallengeRecent)) return null
  const { fit: left, short } = elevenAtLock({ ...s, players: s.players.map(after).filter((p): p is PlayerView => p !== null) }, ctx.now)
  if (left >= 11 || left >= elevenAtLock(s, ctx.now).fit) return null
  const which = waiting.length ? `your 1v1 T${waiting[0]!.id} waits` : 'a 1v1 of yours may wait'
  if (short) return `${which} for its opponent: after this ${what} FoxLeague would forfeit it: ${short}; leave it first or wait until it is played or expires`
  return `${which} for its opponent: after this ${what} only ${left} match-fit players would be left for its eleven shirts and it would be forfeited; leave it first or wait until it is played or expires`
}

/** The snapshot after a listing (the card in its auction) or a fusion (the three gone, their new card not counted). */
export function afterLeaving(s: AgentSnapshot, a: Extract<Action, { type: 'list_card' | 'fuse' }>): AgentSnapshot {
  return { ...s, players: a.type === 'fuse' ? s.players.filter(p => !a.player_nonces.includes(p.nonce)) : s.players.map(p => (p.nonce === a.nonce ? { ...p, listed: true } : p)) }
}

/**
 * Whether the eleven our 1v1s are judged by (elevenFor1v1) is another one `after` a listing, a fusion or a training session:
 * it took or tired a starter or a card that plays for one, which is often a spare outside the 18 (R169A-2, R169A-3).
 * `after` keeps the card objects the action leaves alone, so a tired card of the eleven is told by its own object. The
 * team unread: unknown, so it may (R54A-5).
 */
export function elevenChanges(s: AgentSnapshot, after: AgentSnapshot, at: Date): boolean {
  const now = elevenFor1v1(s, at).lineup
  const then = elevenFor1v1(after, at).lineup
  return !now || !then || String(now) !== String(then) || then.some(n => card(s, n) !== card(after, n))
}

/**
 * A listing, a fusion or a training session that changes our eleven while a 1v1 of ours waits (SQUAD-REPL-4): the eleven
 * FoxLeague would play after it is held to the bar of the 1v1's create, as a new eleven is. Whether it changes is asked
 * of the elevens before and after, never of the card's own place (R169A-2, R169A-3).
 */
function waitingElevenRefusal(s: AgentSnapshot, ctx: RulesContext, what: string, after: AgentSnapshot): string | null {
  if (!elevenChanges(s, after, ctx.now)) return null
  return waitingOpenRefusal(s, ctx, what, elevenFor1v1(after, ctx.now).lineup, p => (card(after, p.nonce) ?? p).condition, elevenFor1v1(s, ctx.now).lineup)
}

/**
 * Another eleven while a 1v1 of ours waits. A starter who cannot play now (injured, listed for sale, in a transfer
 * cooldown) counts for nothing, before the change and after it: counted as if he played, the healthy card that replaces
 * him reads as a weaker eleven and the repair is refused, ranked games with it (review of SEC-14).
 */
function waitingLineupRefusal(s: AgentSnapshot, ctx: RulesContext, lineup: number[]): string | null {
  const playing = (eleven: number[]) => eleven.filter(n => {
    const p = card(s, n)
    return !p || !(outInjured(p, ctx.now) || p.listed === true || p.transferLockedUntil)
  })
  return waitingOpenRefusal(s, ctx, 'lineup', playing(lineup), undefined, playing(s.team!.lineup))
}

/**
 * A 1v1 against a known team needs at least this win chance (Zeus's floor, every level's since 2026-11-06: a 1v1 pays
 * on average from about 56 percent); a seated team is clearly stronger with both margins below.
 */
export const MIN_1V1_CHANCE = 0.55
export const STRONGER_SQUAD = 1.05
export const STRONGER_ELO = 50
/** What "clearly stronger" counts, for a refusal: the same margins judgeField uses. */
const STRONGER_WORDS = `a lineup more than ${Math.round((MAX_1V1_STRENGTH_RATIO - 1) * 100)} percent above yours or more than ${Math.round((STRONGER_SQUAD - 1) * 100)} percent above yours with an ELO more than ${STRONGER_ELO} above yours`
/**
 * A targeted 1v1 of ours that waits was created against a rival at most 10 percent stronger and from a win chance of
 * MIN_1V1_CHANCE; its rival may accept at any moment until the deadline, so a change that weakens our eleven keeps both
 * (audit 2026-12-20, SEC-14). The rival is read now (`ctx.waitingRivals`), never taken as at the create; it or our
 * eleven after the change unread refuses. A change that makes the eleven no weaker always passes, as for an open one.
 */
function waitingTargetRefusal(t: Tournament, s: AgentSnapshot, ctx: RulesContext, what: string, lineup: number[] | undefined, condition: (p: PlayerView) => number, today: number[] | undefined): string | null {
  const rival = typeof t.target_user_id === 'number' ? `user ${t.target_user_id}` : 'its rival'
  // lineupStrength sums what it can read, so whether both elevens were read is asked of elevenOvrToday.
  const after = elevenOvrToday(s, lineup, condition) === null ? null : lineupStrength(s, condition, lineup)
  if (after === null) return `your 1v1 T${t.id} waits for ${rival} and your eleven after this ${what} could not be read: no ${what} blind`
  if (elevenOvrToday(s, today) !== null && after >= lineupStrength(s, undefined, today)) return null
  const opp = ctx.waitingRivals?.get(t.id)
  const mine = s.profile?.elo_rating
  if (!opp || opp.elo === null || opp.strength === null || typeof mine !== 'number' || !Number.isFinite(mine)) return `your 1v1 T${t.id} waits for ${rival}, whose strength or ELO (or your own ELO) could not be read: no ${what} while it waits`
  const p = winChance({ myElo: mine, oppElo: opp.elo, myStrength: after || null, oppStrength: opp.strength })
  if (opp.strength <= after * MAX_1V1_STRENGTH_RATIO && p !== null && p >= MIN_1V1_CHANCE) return null
  return `your 1v1 T${t.id} waits for ${rival}: after this ${what} your eleven would play at lineup strength ${Math.round(after)} against ${Math.round(opp.strength)} (a win chance of about ${percent(p)}, at least ${percent(MIN_1V1_CHANCE)} needed); leave it first or wait until it is played or expires`
}

/** No entry into a field with this many clearly stronger teams, or this many unread (every level since 2026-11-06). */
export const FIELD_LIMIT = 3

/** One seated team of a tournament: its lineup strength at full condition and its ELO, null when unread. */
export interface FieldSeat {
  userId: number
  strength: number | null
  elo: number | null
}

/**
 * How a seated field compares with us, the one test the join rule and the plan's field line both use. Clearly
 * stronger: a lineup that was read and is more than 10 percent above ours (MAX_1V1_STRENGTH_RATIO, the margin a 1v1
 * is refused at), whatever its ELO; or a lineup more than 5 percent above ours with an ELO more than 50 above ours; a
 * lineup that could not be read counts when its ELO alone is clearly higher. ELO is the one number a rival controls
 * downward (a new team starts at 1200, a team can lose on purpose), so it may add to what the lineups say and never
 * take away from it: a field of elevens far stronger than ours at a low ELO is no even field (audit 2026-11-11,
 * MONEY-1). Clearly weaker: both margins the other way, both known. Unread: neither known. The rest is even (or known
 * only in part).
 */
export function judgeField(field: FieldSeat[], ours: number, myElo: number): { stronger: number; weaker: number; even: number; unread: number; strongestElo: number | null; strongestLineup: number | null } {
  const isStronger = (f: FieldSeat) =>
    (f.strength !== null && f.strength > ours * MAX_1V1_STRENGTH_RATIO) || (f.elo !== null && f.elo > myElo + STRONGER_ELO && (f.strength === null || f.strength > ours * STRONGER_SQUAD))
  const stronger = field.filter(isStronger).length
  const weaker = field.filter(f => f.elo !== null && f.elo < myElo - STRONGER_ELO && f.strength !== null && f.strength * STRONGER_SQUAD < ours).length
  // A seat known only in part (its ELO or its lineup unread) and not already clearly stronger is unread, never even
  // (grand audit 2026-11-06, EDGE-2).
  const unread = field.filter(f => !isStronger(f) && (f.strength === null || f.elo === null)).length
  const elos = field.map(f => f.elo).filter((e): e is number => e !== null)
  const lineups = field.map(f => f.strength).filter((x): x is number => x !== null)
  return { stronger, weaker, unread, even: field.length - stronger - weaker - unread, strongestElo: elos.length ? Math.max(...elos) : null, strongestLineup: lineups.length ? Math.max(...lineups) : null }
}

/**
 * Why a standard tournament's seated field keeps the agent out (null when it does not): what was read and the rule it
 * breaks. Every level (Zeus's rule until 2026-11-06) enters only with a chance of the top three: not when three seated
 * teams are clearly stronger. Never blind: a field that could not be read is no field to pay into.
 */
function fieldRefusal(s: AgentSnapshot, t: Tournament, ctx: RulesContext): { read: string; rule: string } | null {
  if (!ctx.field) return { read: 'the seated teams could not be read', rule: 'no field is entered blind' }
  // Our eleven as it will be at the start (the rivals are taken at full condition): rested, less what our other tournaments cost before it.
  const atStart = conditionAtStart(s, t, ctx.now)
  if (!atStart) return { read: 'your current tournaments could not be read', rule: 'no field is judged blind' }
  const elo = s.profile?.elo_rating
  if (typeof elo !== 'number' || !Number.isFinite(elo)) return { read: 'your own ELO could not be read', rule: 'no field is judged blind' }
  const field = judgeField(ctx.field, lineupStrength(s, atStart.at), elo)
  if (field.unread >= FIELD_LIMIT) return { read: `${field.unread} seated teams could not be read`, rule: 'no field is entered blind' }
  if (field.stronger >= FIELD_LIMIT) return { read: `${field.stronger} seated teams are clearly stronger (${STRONGER_WORDS})`, rule: 'no real chance of the top three' }
  return null
}

/**
 * An open challenge carries an OVR range around the team's best XI OVR, both ends (the owner, 2026-11-16, OPEN-1V1: the
 * week's open challenges lost more than they won, most taken by the strongest teams their range let in). Refused
 * without, naming the values that work: the top at the best XI OVR rounded up (no stronger team can take it, and
 * FoxLeague refuses a creator above its own top) and a bottom about 10 percent under it, as the snapshot suggests.
 * The best XI OVR the executor read for a range, else the one in the action's own snapshot.
 */
function openRangeMissing(a: { target_user_id: number | null; ovr_min?: number; ovr_max?: number }, s: AgentSnapshot, ctx: RulesContext): string | null {
  if (a.target_user_id !== null || (a.ovr_min !== undefined && a.ovr_max !== undefined)) return null
  const best = [ctx.bestXiOvr, s.auth?.bestXiOvr].find((v): v is number => typeof v === 'number' && Number.isFinite(v))
  if (best === undefined) return 'an open challenge needs an OVR range up to your best XI OVR, with both ends (ovr_min and ovr_max, the snapshot gives them)'
  return `an open challenge needs an OVR range up to your best XI OVR ${best}, with both ends: ovr_max ${Math.ceil(best)} and ovr_min ${Math.max(1, Math.floor(best * 0.9))} (about 10 percent under; any ovr_min up to ${Math.floor(best)} holds your own OVR)`
}

/** The 1v1 gates both join and create share: a known, not stronger opponent, not farmed every day. */
function oneVOneOpponentRefusal(s: AgentSnapshot, ctx: RulesContext): string | null {
  const opp = ctx.opponent
  if (!opp || opp.elo === null) return "the opponent's strength could not be read"
  const mine = s.profile?.elo_rating
  // An ELO that cannot be read is no 1200 (EDGE-1).
  if (typeof mine !== 'number' || !Number.isFinite(mine)) return 'your own ELO could not be read: no 1v1 blind'
  if (opp.elo - mine >= MAX_1V1_ELO_GAP) return `the opponent is far stronger (ELO ${opp.elo} vs ${mine})`
  // ELO alone is the one number a rival controls (new teams start at 1200): compare the squads too.
  if (opp.strength === null || opp.strength === undefined) return "the opponent's squad could not be read"
  const { strength: ours, note } = elevenFor1v1(s, ctx.now)
  if (opp.strength > ours * MAX_1V1_STRENGTH_RATIO) return `the opponent's squad is stronger (lineup strength ${Math.round(opp.strength)} vs ours ${Math.round(ours)} at today's condition${note && `; ${note}`})`
  if ((ctx.oneVOneWithOpponentThisWeek ?? 0) >= MAX_1V1_PER_OPPONENT_WEEK) return `already ${MAX_1V1_PER_OPPONENT_WEEK} 1v1s against user ${opp.userId} in the last 7 days`
  const unread = ctx.openTakersUnread ?? 0
  if ((ctx.oneVOneWithOpponentThisWeek ?? 0) + unread >= MAX_1V1_PER_OPPONENT_WEEK) return `who took ${unread} of your open 1v1s this week could not be read, so user ${opp.userId} may already be at ${MAX_1V1_PER_OPPONENT_WEEK} in the last 7 days: no 1v1 blind`
  const ignored = ctx.opponentUnanswered
  if (ignored && ignored.count >= MAX_UNANSWERED_PER_OPPONENT_WEEK) return `user ${opp.userId} let ${ignored.count} of your targeted 1v1s expire unanswered in the last 7 days: no third targeted 1v1 to it${ignored.freeAt ? ` before ${ignored.freeAt.toISOString().slice(0, 16)} UTC` : ''}`
  const p = winChance({ myElo: mine, oppElo: opp.elo, myStrength: ours || null, oppStrength: opp.strength })
  if (p !== null && p < MIN_1V1_CHANCE) return `the win chance against user ${opp.userId} is about ${percent(p)}; a 1v1 against a known team is played from ${percent(MIN_1V1_CHANCE)}`
  return null
}

/**
 * The 1v1 gates FoxLeague applies after the stake is paid (one active 1v1 at a time, not busy with a tournament),
 * checked from the agent's own state. Either route unreadable is no "none": the stake is not paid blind.
 */
function oneVOneStateRefusal(s: AgentSnapshot, now: Date): string | null {
  const mine = s.auth?.myTournaments
  if (!mine) return 'your current tournaments could not be read (an active 1v1 is unknown): not paying a stake blind'
  if (mine.active.some(x => x.max_teams === 2)) return 'already in an active 1v1'
  if (!s.auth?.upcoming) return 'your upcoming matches could not be read (whether a tournament keeps you busy is unknown): not paying a stake blind'
  const busy = oneVOneBusy(s, now)
  if (busy) return `busy with a tournament, FoxLeague refuses a 1v1 now: ${busy}`
  return null
}

/**
 * Why no fusion with this card could happen soon, or null: three cards of its rarity (not Legendary, not
 * listed, not in a transfer lock) and at least 18 cards left after it. Waivers are bought only then.
 */
function fusionBlocked(s: AgentSnapshot, c: PlayerView): string | null {
  if (c.rarity === 'Legendary') return 'a Legendary cannot be fused'
  const peers = s.players.filter(p => p.rarity === c.rarity && p.listed === false && !p.transferLockedUntil)
  if (peers.length < 3) return `only ${peers.length} ${c.rarity} card${peers.length === 1 ? '' : 's'} free for fusion, 3 are needed`
  const left = s.players.filter(p => p.listed === false).length - 2
  if (left < 18) return `a fusion would leave ${left} cards and a match needs 18: get spare cards first`
  return null
}

/** Fixture phases a booster bought now still doubles: FoxLeague awards a match's XP when its result is applied. */
const BOOSTER_PHASES = new Set(['upcoming', 'locked', 'live'])

/**
 * Why the XP booster would have nothing of its own to double, or null (every level since 2026-11-06): it needs a Silver or Gold tournament
 * or 1v1 match of its own listed, not over, kicking off within the booster's 24 hours, or a paid Bronze one once the
 * competition levels are live (casual and free Bronze matches earn no XP; a ranked game is no fixture to count on). FoxLeague reads the booster when a match's result is applied (at the reveal of a tournament or
 * 1v1 match; matches.rs apply_match_results, a purchase verified within the last 24 h), so buying it once the fixture
 * is drawn loses nothing, while a seat in an open tournament can still come back (audit D9, 2026-10-23). Either list
 * unreadable is no "none".
 */
function noBoosterFixture(s: AgentSnapshot, now: Date): string | null {
  const upcoming = s.auth?.upcoming
  const mine = s.auth?.myTournaments
  if (!upcoming || !mine) return 'your fixtures could not be read: the XP booster is bought only for competitive matches of your own'
  const sure = upcoming.matches.some(m => {
    const at = Date.parse(m.scheduled_at)
    const t = mine.active.find(x => x.id === m.tournament_id)
    const earns = t?.tier === 'silver' || t?.tier === 'gold' || (t?.tier === 'bronze' && t.entry_fee_foxsy > 0 && paidBronzeEarns(s.config, now, t.is_private))
    return BOOSTER_PHASES.has(m.phase) && Number.isFinite(at) && at - now.getTime() <= 24 * 3600_000 && earns
  })
  return sure ? null : 'no competitive match of yours is scheduled in the next 24 hours (a seat in an open tournament can still come back): the XP booster is bought once your fixtures are drawn'
}

/**
 * Why a Legendary's match waiver buys nothing the agent would list, or null: the squad checks of list_card, kept stricter
 * for a payment of up to 27,000 FOXSY. The card is outside the lineup and bench (list_card itself may take one of the 18
 * since SQUAD-REPL-2), at least 18 cards stay after it and it is not among the CORE_CARDS strongest.
 */
function listingBlocked(s: AgentSnapshot, c: PlayerView): string | null {
  if (inSquad(s, c.nonce)) return `#${c.nonce} is in the lineup or on the bench`
  const unlisted = s.players.filter(p => p.listed === false)
  if (unlisted.length - 1 < 18) return 'listing it would leave fewer than 18 cards; a match needs 18'
  const rank = [...unlisted].sort((x, y) => y.syncedTotal - x.syncedTotal).findIndex(p => p.nonce === c.nonce)
  if (rank >= 0 && rank < CORE_CARDS) return `#${c.nonce} is among the ${CORE_CARDS} strongest cards: the agent sells only spares`
  return null
}

/**
 * The agent's own team could not be read (FoxLeague answered without its lineup, or not at all). Nothing that
 * depends on who plays may run blind: no lineup or formation change, no match, and no card leaves the squad.
 */
const TEAM_UNREADABLE = 'the team could not be read (lineup and bench unknown): not acting blind'

function inSquad(s: AgentSnapshot, nonce: number): boolean {
  return Boolean(s.team && (s.team.lineup.includes(nonce) || s.team.substitutes.includes(nonce)))
}

/** The cards of the wallet outside auctions FoxLeague asks for before it fills a place of the 18 (eighteen_outside_the_auctions). */
const SQUAD_CARDS = 18

/**
 * The places of the saved 18 whose card cannot take them, and what FoxLeague has for them. Open: the card is in an auction,
 * its listing could not be read or it is not in the roster (sold, sent, fused or in an auction: FoxLeague's own-session
 * roster leaves that one out, INT-1). `outside`: the cards of the wallet outside auctions, tired, injured and
 * transfer-locked ones too. `may`: the ones among them that may come in, outside the 18 and in no transfer cooldown.
 */
function openPlaces(s: AgentSnapshot): { open: number[]; outside: number; may: number } {
  const outside = s.players.filter(p => p.listed === false)
  return {
    open: [...new Set([...(s.team?.lineup ?? []), ...(s.team?.substitutes ?? [])])].filter(n => card(s, n)?.listed !== false),
    outside: outside.length,
    may: outside.filter(p => !inSquad(s, p.nonce) && !p.transferLockedUntil).length,
  }
}

const awayText = (open: number[]): string =>
  `${open.slice(0, 4).map(n => `#${n}`).join(', ')}${open.length > 4 ? ` and ${open.length - 4} more` : ''} of your 18 ${open.length === 1 ? 'is' : 'are'} in an auction or gone`

/**
 * Why FoxLeague would forfeit a match that locks with the saved 18 as it is, or null: the 18 is whole or FoxLeague fills
 * every place of it (its manual, "Auto-subs and forfeit"). For the time its switch is live (squadReplacementLive), which
 * the caller asks first: before it any open place is a forfeit.
 */
export function squadShort(s: AgentSnapshot): string | null {
  const { open, outside, may } = openPlaces(s)
  if (!open.length || (outside >= SQUAD_CARDS && may >= open.length)) return null
  const which = awayText(open)
  return outside < SQUAD_CARDS
    ? `${which} and only ${outside} of your cards are outside an auction (it fills a place of the 18 only from ${SQUAD_CARDS})`
    : `${which} and only ${may} of your cards outside the 18 may take ${open.length === 1 ? 'its place' : `the ${open.length} places`} (none that is in a transfer cooldown)`
}

/**
 * While FoxLeague fills an open place of the 18 a listing or a fusion may take one of its cards (SQUAD-REPL-2, the owner's
 * decision of 1 Jan 2027). Why not, or null: FoxLeague could not fill every place open `after` it (afterLeaving), whatever
 * card it takes: with a place open already a spare may be the one FoxLeague needs (R169A-1). The new card of a fusion is
 * not counted, since nothing says that it is in the count of a lock that follows at once. Before the switch no card of
 * the 18 leaves (the callers refuse it) and spare cards keep their rule.
 */
function openPlacesRefusal(nonces: number[], after: AgentSnapshot, at: Date): string | null {
  if (!squadReplacementLive(after.config, at)) return null
  const { open, outside, may } = openPlaces(after)
  if (!open.length) return null
  const one = open.length === 1
  const why =
    outside < SQUAD_CARDS ? `only ${outside} of your cards would be outside an auction (FoxLeague fills ${one ? 'its place' : 'a place of the 18'} only from ${SQUAD_CARDS})`
    : may < open.length ? `only ${may} of your cards outside the 18 may take ${one ? 'its place' : `the ${open.length} places open then`} (none that is in a transfer cooldown)`
    : null
  const own = nonces.find(n => inSquad(after, n))
  return why && `${own !== undefined ? `#${own} is in the lineup or on the bench` : awayText(open)} and ${why}: set a squad without ${own !== undefined || one ? 'it' : 'them'} first`
}

function canFuseReason(c: CanFuse): string {
  // FoxLeague serves the spacing left as text ("0d 19h"); a number is seconds (an older answer).
  const left = typeof c.cooldown_remaining === 'number' && Number.isFinite(c.cooldown_remaining) ? `${Math.ceil(c.cooldown_remaining / 3600)} h` : typeof c.cooldown_remaining === 'string' && /^\d+d \d+h$/.test(c.cooldown_remaining) ? c.cooldown_remaining : null
  if (c.cooldown_remaining) return `wallet fusion cooldown${left ? `, ${left} left` : ''}${c.cooldown_end ? ` (until ${c.cooldown_end})` : ''}`
  const who = (c.dirty_players ?? c.blocked_players ?? []).map(n => `#${n}`).join(', ')
  return `${c.reason ?? 'not fusable'}${who ? ` (${who})` : ''}`
}

/**
 * The fusion that mints its result, from FoxLeague's switch on (the agent's own card checks passed before): FoxLeague's
 * prepare checked the cards on chain, the wallet spacing, the injuries and the bans before it signed the new card. The agent
 * signs its answer only when it is exactly the fusion planned (fusionMintTx, fusionPreviewCheck, fusionSignedCheck) and
 * pays exactly the fee of the rarity, within the max shop payment (the FOXSY in the wallet is checked by the caller). An
 * unanswered prepare is no "yes"; FoxLeague's refusal is its word. Not asked yet (FUSION_UNASKED), the fusion is allowed `unprepared`, with nothing to
 * sign: the executor asks the prepare only then and checks again with its answer.
 */
function mintFusion(a: Extract<Action, { type: 'fuse' }>, s: AgentSnapshot, ctx: RulesContext, inputs: PlayerView[]): Verdict {
  const rarity = inputs[0]!.rarity
  if (rarity === 'Legendary') return refuse('a Legendary cannot be fused')
  const fee = s.config?.fusion_costs_foxsy?.[RARITY_LEVEL[rarity]]
  if (!fee) return refuse(`fusion cost for ${rarity} unknown`)
  if (fee > ctx.settings.maxShopPaymentFoxsy) return refuse(`a fusion fee of ${fee} FOXSY exceeds the per-action maximum ${ctx.settings.maxShopPaymentFoxsy} (Max shop payment)`)
  const output = `${NEXT_RARITY[RARITY_LEVEL[rarity]]} ${inputs[a.position_of]!.position}`
  const p = ctx.fusionPrepared
  if (p === FUSION_UNASKED) return allow(fee, { fee, nonces: a.player_nonces, positionChoice: a.position_of, unprepared: true }, 'play', [`2 cards fewer, a new ${output} in their place (minted now, level 1, condition 100)`])
  if (p === null || p === undefined) return refuse("the fusion could not be prepared (FoxLeague's /fusion/prepare gave no answer): not fusing blind")
  if ('refusal' in p) return refuse(`FoxLeague says not now: ${p.refusal}`)
  try {
    fusionMintTx(s.agent.address, p, { feeAtomic: wholeToAtomic(fee), nonces: a.player_nonces, positionChoice: a.position_of, now: ctx.now })
    fusionPreviewCheck(p.preview, inputs, a.position_of)
    fusionSignedCheck(p, inputs)
  } catch (err) {
    return refuse(err instanceof Error ? err.message : String(err))
  }
  return allow(fee, { fee, nonces: a.player_nonces, positionChoice: a.position_of, prepared: p }, 'play', [`2 cards fewer, ${mintedText(p) ?? `a new ${output}`} in their place (minted now, level 1, condition 100)`])
}

/**
 * What FoxLeague's preview says the fusion mints, from numbers and known words only; null when it is not readable.
 * Its OVR has one decimal since FoxLeague's main of 22 Dec 2026 (#939, SYNC8-4): any number on the OVR scale of 0 to 100.
 */
function mintedText(p: FusionPrepared): string | null {
  const v = p.preview
  const rarities = ['Uncommon', 'Rare', 'Epic', 'Legendary']
  const ovr = v?.ovr
  if (!v || !rarities.includes(v.rarity) || !['GK', 'DEF', 'MID', 'FWD'].includes(v.position) || typeof ovr !== 'number' || !(ovr >= 0 && ovr <= 100) || !Array.isArray(v.stats)) return null
  const stats = v.stats.filter(x => (STATS as readonly string[]).includes(x?.stat) && Number.isInteger(x.value)).map(x => `${x.stat} ${x.value}`)
  return `a new ${v.rarity} ${v.position}, OVR ${Math.round(ovr * 10) / 10}${stats.length === 7 ? ` (${stats.join(', ')})` : ''}`
}

/**
 * Out of every match at `at` (FoxLeague, card_injuries.rs: injured_until past the kickoff), or its injury unread
 * once the bans are live: unknown is not healthy.
 */
export function outInjured(p: PlayerView, at: Date): boolean {
  return p.disciplineUnread === true || (p.injuredUntil !== null && Date.parse(p.injuredUntil) > at.getTime())
}

/** The line of a position as FoxLeague numbers it: keeper, defender, midfielder, forward. */
const LINE: Record<PlayerView['position'], number> = { GK: 0, DEF: 1, MID: 2, FWD: 3 }
/** What each stat adds to a card's score for a shirt of each line, in hundredths, in the order of STATS (FoxLeague, out_cards.rs WEIGHTS). */
const SHIRT_WEIGHTS = [
  [15, 0, 40, 30, 0, 15, 0],
  [20, 0, 35, 25, 0, 0, 20],
  [15, 20, 0, 0, 25, 25, 15],
  [25, 30, 0, 15, 20, 10, 0],
]
/** The line of slot `i` of a formation (GK, then its defenders, midfielders and forwards); undefined for one the agent does not know. */
function slotLine(formation: string | undefined, i: number): number | undefined {
  const slots = formation !== undefined && Object.hasOwn(FORMATION_SLOTS, formation) ? FORMATION_SLOTS[formation]! : null
  if (!slots) return undefined
  return i === 0 ? 0 : i <= slots.DEF ? 1 : i <= slots.DEF + slots.MID ? 2 : 3
}
const syncedSum = (p: Pick<PlayerView, 'synced'>): number => STATS.reduce((sum, k) => sum + (p.synced[k] ?? 0), 0)

/** How well a card fits a shirt of `line`, in thousandths of a point: FoxLeague's Best XI order (out_cards.rs fit_score). */
export function shirtScore(p: Pick<PlayerView, 'position' | 'synced'>, line: number): number {
  const tenths = Math.floor((20 * syncedSum(p) + 7) / 14)
  const weighted = STATS.reduce((sum, k, i) => sum + SHIRT_WEIGHTS[line]![i]! * (p.synced[k] ?? 0), 0)
  return (LINE[p.position] === line ? 40_000 : 0) + tenths * 100 + weighted * 3
}

/**
 * The eleven FoxLeague would play from the saved one now and how many of its shirts a match-fit card wears: the
 * decision its 1v1 gate and its strategy lock share (tournament_simulator.rs settle_squad, FoxLeague #957 of 24 Dec
 * 2026 and #980 of 28 Dec; fewer than 11 is a forfeit, refused after the stake is paid). Fit: condition, no transfer
 * cooldown, not injured. A starter that is not gives its shirt to the best fit card of the bench and of the rest of the
 * wallet (none that is listed for sale, none whose listing or stats are unread): the shirt's own line first, then the
 * nearest one; then the higher score, the bench before the wallet, the lower number. The shirts are taken in order, an
 * injured starter's after the tired ones. The last resort (KEEPER-1): a goal no keeper can take goes to the best
 * outfielder, an injured starter's shirt no outfielder can take to the best keeper and, once every shirt had its turn, a
 * tired one's too. So 11 fit cards of any line are always enough. With no card for it the starter keeps the shirt and
 * counts as unfit. The saved eleven fits its formation and has no injured starter where a stake depends on it
 * (squadLegal), so a starter's position is its shirt's line (audit 2026-11-11, INTEG-1).
 *
 * While FoxLeague's `squad_replacement` is live (SQUAD-REPL-3) a starter whose place is open (openPlaces) gives its shirt
 * as an injured one does; FoxLeague fills the place of a card that is gone for good before the lock, from the same cards.
 * A place nobody may fill is a forfeit, even when 11 could play: `short` says why and no shirt counts (`fit` 0). Before
 * the switch, or when it cannot be read, a listed starter counts as it is and a missing one as a shirt nobody wears: no
 * match starts with either (squadLegal).
 */
export function elevenAtLock(s: AgentSnapshot, at: Date): { eleven: number[]; fit: number; short: string | null } {
  const lineup = s.team?.lineup ?? []
  const bench = s.team?.substitutes ?? []
  const replaced = squadReplacementLive(s.config, at)
  const short = replaced ? squadShort(s) : null
  if (short) return { eleven: [...lineup], fit: 0, short }
  const min = s.config?.min_field_condition ?? Number.NaN
  const fit = (p: PlayerView): boolean => p.condition >= min && !p.transferLockedUntil && !outInjured(p, at)
  // The bench in its saved order, then the wallet by card number: FoxLeague's order, which decides a tie.
  const pool = [
    ...bench.map(n => ({ p: card(s, n), wallet: 0 })),
    ...s.players.filter(p => !lineup.includes(p.nonce) && !bench.includes(p.nonce)).sort((a, b) => a.nonce - b.nonce).map(p => ({ p, wallet: 1 })),
  ].filter((c): c is { p: PlayerView; wallet: number } => Boolean(c.p && fit(c.p) && c.p.listed === false && Number.isFinite(c.p.syncedTotal)))
  type Cover = (typeof pool)[number]
  const eleven = [...lineup]
  /** The card's place is open: in an auction, its listing unread or gone from the roster. */
  const away = (p: PlayerView | undefined): boolean => replaced && p?.listed !== false
  const starters = lineup.map((n, i) => ({ i, p: card(s, n) })).filter(x => x.p !== undefined || replaced)
  const unfit = starters.filter(x => !x.p || away(x.p) || !fit(x.p))
  let filled = starters.length - unfit.length
  /** The best card of the shirt's line, else of the nearest one; a keeper for the goal and only for it (best_for_shirt). */
  const byLine = (shirt: number | undefined): Cover | undefined =>
    shirt === undefined ? undefined : pool
      .filter(c => (LINE[c.p.position] === 0) === (shirt === 0))
      .map(c => ({ c, distance: Math.abs(LINE[c.p.position] - shirt), score: shirtScore(c.p, shirt) }))
      .sort((a, b) => a.distance - b.distance || b.score - a.score || a.c.wallet - b.c.wallet || a.c.p.nonce - b.c.p.nonce)[0]?.c
  /** The best card left whatever its line, by whole OVR, the first on a tie (last_resort_keeper, cover_for_a_ban). */
  const anyCard = (): Cover | undefined => pool.reduce<Cover | undefined>((top, c) => (!top || Math.floor(syncedSum(c.p) / 7) > Math.floor(syncedSum(top.p) / 7) ? c : top), undefined)
  const give = (i: number, c: Cover): void => {
    pool.splice(pool.indexOf(c), 1)
    eleven[i] = c.p.nonce
    filled++
  }
  const out = (p: PlayerView | undefined): boolean => !p || away(p) || outInjured(p, at)
  const open: number[] = []
  for (const { i, p } of [...unfit.filter(x => !out(x.p)), ...unfit.filter(x => out(x.p))]) {
    // A card that is gone shows no position: its shirt is the slot of the saved formation (an unknown one: any card).
    const shirt = p ? LINE[p.position] : slotLine(s.team?.formation, i)
    const best = byLine(shirt) ?? (shirt === 0 || out(p) ? anyCard() : undefined)
    if (best) give(i, best)
    else open.push(i)
  }
  // Every shirt had its turn: the ones still open are tired outfielders' and the cards left are keepers.
  for (const i of open) {
    const best = anyCard()
    if (best) give(i, best)
  }
  return { eleven, fit: filled, short: null }
}

/**
 * The saved eleven with the card FoxLeague brings on in the shirt of each starter in an auction or gone (elevenAtLock),
 * while it fills such a place; a shirt nobody takes is left out. Before the switch the eleven as saved.
 */
function standInEleven(s: AgentSnapshot, at: Date): number[] | undefined {
  if (!squadReplacementLive(s.config, at)) return s.team?.lineup
  const { eleven } = elevenAtLock(s, at)
  const inHand = (n: number): boolean => card(s, n)?.listed === false
  return s.team?.lineup.map((n, i) => (inHand(n) ? n : eleven[i]!)).filter(inHand)
}

/**
 * Our eleven as a 1v1 is judged by: the weaker of the saved one and the one FoxLeague would play (elevenAtLock), so a
 * tired starter counts as the card that takes its shirt and never as more than itself (WALLET-3). `note` says so. A
 * keeper in the field counts with its own stats, as FoxLeague plays it: a strong one raises nothing (KEEPER-1). While
 * FoxLeague fills an open place a starter in an auction or gone counts as the card that takes its shirt in both
 * (standInEleven); a side FoxLeague would forfeit has no strength (SQUAD-REPL-3).
 */
export function elevenFor1v1(s: AgentSnapshot, at: Date): { lineup: number[] | undefined; strength: number; note: string } {
  const { eleven, short } = elevenAtLock(s, at)
  const own = standInEleven(s, at)
  if (short) return { lineup: own, strength: 0, note: `FoxLeague would forfeit: ${short}` }
  const saved = lineupStrength(s, undefined, own)
  const played = lineupStrength(s, undefined, eleven)
  if (!(played < saved)) return { lineup: own, strength: saved, note: '' }
  const out = (own ?? []).filter(n => !eleven.includes(n)).length
  return { lineup: eleven, strength: played, note: `${out} starter${out === 1 ? ' who is' : 's who are'} not match-fit would give the shirt to a weaker card: save a fit eleven first` }
}

/** The words of the 1v1 gate's refusal: what counts as match-fit and who may take a tired starter's shirt. */
const matchFitRefusal = (fit: number, minCondition: number): string =>
  `only ${fit} match-fit players for the eleven shirts (condition >= ${minCondition}, no transfer cooldown, not injured, not listed; the whole wallet was counted, a keeper in the field or a field player in goal only as the last resort)`

/**
 * `at`: when the match is played (now for a game, a 1v1 or a casual test; a tournament's start for an entry). A
 * starter injured then is refused: every strength the rules compare is the saved eleven's; FoxLeague would put a card
 * of its own choice in the shirt. `what` names the moment in the reason.
 */
function squadLegal(s: AgentSnapshot, at: Date, what = ''): string | null {
  if (!s.team) return 'no team'
  if (s.team.lineup.length !== 11) return 'lineup does not have 11 players'
  if (s.team.substitutes.length !== 7) return `bench has ${s.team.substitutes.length}/7 substitutes`
  for (const n of [...s.team.lineup, ...s.team.substitutes]) {
    const p = card(s, n)
    if (!p) return `#${n} in the squad is not in the wallet`
    const held = listedRefusal(p)
    if (held) return held
    if (p.transferLockedUntil) return `#${n} is in a transfer cooldown until ${p.transferLockedUntil}`
    // Stats or condition FoxLeague's answer left out make the squad's strength NaN, which no "stronger than" test
    // catches (grand audit 2026-11-06, EDGE-1): no match, entry or 1v1 on a squad that cannot be read.
    if (!Number.isFinite(p.syncedTotal) || !Number.isFinite(p.condition)) return `#${n}'s stats or condition could not be read: not acting blind`
  }
  for (const n of s.team.lineup) {
    const p = card(s, n)!
    if (p.disciplineUnread) return `#${n}'s injury could not be read: not acting blind`
    if (outInjured(p, at)) return `starter #${n} is injured until ${p.injuredUntil}${what}: save an eleven without it first (set_lineup or, when its line is short, set_formation with a lineup)`
  }
  const fit = lineupPositionsOk(s, s.team.formation, s.team.lineup)
  if (fit) return `the saved lineup does not fit the formation ${s.team.formation} (${fit}): save one that fits first (set_lineup or set_formation with lineup and substitutes)`
  return null
}

/**
 * A card the marketplace contract holds takes no part in anything the agent does: FoxLeague trains none, plays none
 * and fuses none (#752; the training page: "A player that is in an auction cannot be trained"). A card whose auction
 * state the roster did not give is unknown, never "in the wallet" (SYNC-3, AGENTS.md rule 4; FoxLeague's API
 * description requires listed_for_sale on every card, so it is no refusal on a normal day).
 */
function listedRefusal(p: PlayerView): string | null {
  if (p.listed === false) return null
  if (p.listed === true) return `#${p.nonce} is listed for sale`
  return `whether #${p.nonce} is in an auction (listed for sale) could not be read: not acting blind`
}

/**
 * A card in an auction takes no Shop item of its own (FoxLeague #752, the owner's rule of 14 Nov 2026 there): the
 * marketplace contract holds it until the auction ends and it may be another manager's then. FoxLeague sells no
 * Condition Recovery, Reduce Cooldown, Medicine or Fusion Match Waiver for it; a payment confirmed for one anyway is
 * refused and refunded whole (the gas lost), a bulk recovery that names it too, and before #752 it kept the payment.
 * The players contract waives nothing on a card it holds. A card whose auction state the roster did not give is
 * unknown, never "in the wallet": refused for these items (SYNC-2, AGENTS.md rule 4).
 */
function inAuctionRefusal(p: PlayerView): string | null {
  if (p.listed === false) return null
  if (p.listed === true) return `card #${p.nonce} is in an auction (listed for sale): FoxLeague sells no Condition Recovery, Reduce Cooldown, Medicine or Fusion Match Waiver for it until the auction ends`
  return `whether card #${p.nonce} is in an auction could not be read: nothing is bought for it blind`
}

/** An eleven and bench for `formation`: cards in the wallet, free to play, each starter in a slot of its position. */
function lineupVerdict(s: AgentSnapshot, formation: string, lineup: number[], substitutes: number[], minCondition: number, now: Date): Verdict {
  const all = [...lineup, ...substitutes]
  if (new Set(all).size !== all.length) return refuse('a card appears twice')
  for (const n of all) {
    const p = card(s, n)
    if (!p) return refuse(`#${n} is not in the wallet`)
    const held = listedRefusal(p)
    if (held) return refuse(held)
    if (p.transferLockedUntil) return refuse(`#${n} is in a transfer cooldown`)
  }
  const bad = lineupPositionsOk(s, formation, lineup)
  if (bad) return refuse(bad)
  const notes: string[] = []
  if (substitutes.length < 7) notes.push('fewer than 7 substitutes: the server fills the bench')
  const tired = lineup.filter(n => (card(s, n)?.condition ?? 0) < minCondition)
  if (tired.length) notes.push(`starters under condition ${minCondition}: ${tired.map(n => `#${n}`).join(',')}`)
  // Saving is free and the next match may fall after the injury; no match starts while one is in the eleven (squadLegal).
  for (const n of lineup) {
    const p = card(s, n)!
    if (outInjured(p, now)) notes.push(p.injuredUntil ? `starter #${n} is injured until ${p.injuredUntil}: no match starts with it in the eleven` : `starter #${n}'s injury could not be read`)
  }
  return allow(0, {}, 'play', notes)
}

/**
 * Why `lineup` does not fit `formation` (slot order GK, DEF, MID, FWD; FoxLeague refuses such a save since rc.78), or
 * null. A slot past the end of a short lineup (none saved or a short one) is told how many of the 11 it holds, never
 * "#undefined" (R126A-1): the same return as before, only its words.
 */
export function lineupPositionsOk(s: AgentSnapshot, formation: string, lineup: number[]): string | null {
  const slots = FORMATION_SLOTS[formation]
  if (!slots) return `unknown formation ${formation}`
  const expected = ['GK', ...Array(slots.DEF).fill('DEF'), ...Array(slots.MID).fill('MID'), ...Array(slots.FWD).fill('FWD')]
  for (let i = 0; i < 11; i++) {
    const p = card(s, lineup[i]!)
    if (!p) return i < lineup.length ? `#${lineup[i]} is not in the wallet` : `the lineup holds ${lineup.length} of 11 starters`
    if (p.position !== expected[i]) return `slot ${i} of ${formation} wants a ${expected[i]}, #${p.nonce} is a ${p.position}`
  }
  return null
}

export function checkAction(a: Action, s: AgentSnapshot, ctx: RulesContext): Verdict {
  const cfg = s.config
  const registered = s.registration.registered
  const foxsyBal = s.chain?.foxsy ?? 0n
  if (!cfg) return refuse('live config unavailable (GET /api/config failed): refusing to act blind')

  const needFoxsy = (whole: number, v: Verdict): Verdict =>
    v.ok && foxsyBal < wholeToAtomic(whole) ? { ...v, ok: false, refusal: `needs ${whole} FOXSY, wallet holds less (swap first)` } : v

  switch (a.type) {
    case 'swap_egld_for_foxsy': {
      // Whether the team exists decides the swap's allowance (setup budget or daily cap): unknown is not "unregistered".
      if (s.registration.profileUnreadable) return refuse('team registration state could not be read (profile route failed): no swap this tick, the next plan tries again')
      if (!cfg.dex_swap_enabled) return refuse('the FoxLeague swap is switched off (dex_swap_enabled false)')
      const max = Math.min(ctx.settings.maxSwapFoxsy, typeof cfg.dex_swap_max_foxsy === 'number' ? cfg.dex_swap_max_foxsy : 50_000)
      if (a.foxsy > max) return refuse(`swap of ${a.foxsy} FOXSY exceeds the per-swap limit ${max}`)
      return allow(0, { foxsyOut: wholeToAtomic(a.foxsy), slippageBps: cfg.dex_swap_slippage_bps }, registered ? 'play' : 'setup')
    }

    case 'register': {
      const r = s.registration
      if (r.profileUnreadable) return refuse('team registration state could not be read (profile route failed): nothing paid, the next plan tries again', 'setup')
      if (r.registered) return refuse('already registered', 'setup')
      if (r.whitelisted === false) return refuse('wallet not whitelisted (registration.whitelist_required is on)', 'setup')
      if (!r.relayerEnabled) return refuse('registration relayer is off', 'setup')
      if ((r.relaysRemaining ?? 0) <= 0) return refuse('relayer daily cap reached', 'setup')
      if (r.feePaidOnChain) return allow(0, { feePaid: true }, 'setup', ['fee already paid on chain: only POST /api/register'])
      // Unknown is not unpaid: a failed profile read also looks like an unregistered team, and the fee path below
      // would pay 5,000 FOXSY again. Nothing is paid; the next plan tries again.
      if (r.feePaidOnChain === null) return refuse('registration fee state could not be read (isRegistrationPaid failed): nothing paid, the next plan tries again', 'setup')
      const fee = BigInt(cfg.registration_fee_wei)
      if (cfg.registration_fee_foxsy_wei && BigInt(cfg.registration_fee_foxsy_wei) !== fee) return refuse('registration fee misconfigured (contract and relay disagree)', 'setup')
      if (foxsyBal < fee) return refuse(`needs ${cfg.registration_fee_foxsy} FOXSY for the fee (swap first)`, 'setup')
      return allow(fee, { feeAtomic: fee }, 'setup')
    }

    case 'sync': {
      if (!registered) return refuse('not registered')
      // A listed card is left out (FoxLeague syncs no card the marketplace contract holds); one whose auction state
      // could not be read refuses the sync with that reason rather than being left out unnamed (review of PR #87).
      const named = s.players.filter(p => p.dirty && (a.nonce === undefined || p.nonce === a.nonce))
      const unreadCard = named.find(p => p.listed !== true && p.listed !== false)
      if (unreadCard) return refuse(listedRefusal(unreadCard)!)
      const dirty = named.filter(p => p.listed === false)
      if (!dirty.length) return refuse(a.nonce === undefined ? 'no dirty cards to sync' : `#${a.nonce} has nothing to sync`)
      const changed = dirty.filter(p => Object.keys(p.live).some(k => p.live[k] !== p.synced[k]))
      const cost = cfg.sync_cost_foxsy * dirty.length
      return needFoxsy(cost, allow(cost, { cards: dirty.length }, 'play', [`${changed.length} of ${dirty.length} dirty cards have stat changes`]))
    }

    case 'train': {
      if (!registered) return refuse('not registered')
      const p = card(s, a.player_nonce)
      if (!p) return refuse(`#${a.player_nonce} is not in the wallet`)
      const held = listedRefusal(p)
      if (held) return refuse(held)
      if (p.condition < cfg.min_field_condition) return refuse(`#${p.nonce} condition ${p.condition} is below ${cfg.min_field_condition}`)
      if ((p.live[a.attribute] ?? 0) >= p.cap) return refuse(`#${p.nonce} ${a.attribute} is at its ${p.rarity} cap ${p.cap}: XP would be lost`)
      const t = s.auth?.shop?.training
      if (!t) return refuse('training quota unknown (shop status unavailable)')
      // Whether this session is paid, and how many paid ones the game day has had: the sessions past the free ones
      // (FoxLeague's premium_used_today counts purchases in 24 hours, not sessions: grand audit 2026-11-06, INTEG-1; its
      // training gate ignores it, TRAIN-1). Numbers it cannot read are no count (EDGE-3, R55A-3).
      if (!Number.isFinite(t.used_today) || !Number.isFinite(t.daily_free)) return refuse('training quota unknown (the sessions used today or the free ones could not be read)')
      const paid = t.used_today >= t.daily_free
      // Used up for the game day (the scheduler holds such a session for the reset by the same reading, RESET-1).
      const dayDone = trainingDayRefusal(t, ctx.settings.paidTrainingPerDay)
      if (dayDone) return refuse(dayDone)
      if (paid && (!Number.isFinite(t.premium_cap) || !Number.isFinite(t.slots_banked))) return refuse("training quota unknown (FoxLeague's paid sessions a day or the paid slots banked could not be read)")
      const trained = (q: PlayerView): PlayerView => (q.nonce === p.nonce ? { ...q, condition: q.condition - appearanceCost(q, TRAINING_CONDITION_LOSS) } : q)
      const waits = waitingElevenRefusal(s, ctx, 'training', { ...s, players: s.players.map(trained) })
      if (waits) return refuse(waits)
      const short = waitingFitRefusal(s, ctx, 'training', trained)
      if (short) return refuse(short)
      return allow(0, { usesPaidSlot: paid })
    }

    case 'set_formation': {
      if (!registered) return refuse('not registered')
      if (!s.team) return refuse(TEAM_UNREADABLE)
      if (s.team.formation === a.formation) return refuse(`formation is already ${a.formation}${a.lineup ? ' (a new eleven alone is set_lineup)' : ''}`)
      // With a lineup both go in one save; alone, FoxLeague refuses a shape the saved eleven does not fit.
      if (a.lineup) {
        const waits = waitingLineupRefusal(s, ctx, a.lineup)
        if (waits) return refuse(waits)
        return lineupVerdict(s, a.formation, a.lineup, a.substitutes ?? [], cfg.min_field_condition, ctx.now)
      }
      const mismatch = lineupPositionsOk(s, a.formation, s.team.lineup)
      if (mismatch) return refuse(`${a.formation} needs a lineup that fits it (${mismatch}): send set_formation with lineup and substitutes in its slot order`)
      return allow(0, {}, 'play')
    }

    case 'set_lineup': {
      if (!registered) return refuse('not registered')
      if (!s.team) return refuse(TEAM_UNREADABLE)
      const waits = waitingLineupRefusal(s, ctx, a.lineup)
      if (waits) return refuse(waits)
      return lineupVerdict(s, s.team.formation, a.lineup, a.substitutes, cfg.min_field_condition, ctx.now)
    }

    case 'play_match': {
      if (!registered) return refuse('not registered')
      if (!s.team) return refuse(TEAM_UNREADABLE)
      const al = s.auth?.allowance
      if (!al) return refuse('daily allowance unknown')
      const startsDone = matchDayRefusal(al)
      if (startsDone) return refuse(startsDone)
      if (s.auth?.activeMatch) return refuse(`already in match #${s.auth.activeMatch.match_id ?? s.auth.activeMatch.tournament_match_id ?? '?'}`)
      const busy = tournamentMatchWithinHour(s, ctx.now)
      if (busy) return refuse(s.auth?.upcoming ? `pre-match lockout: ${busy}` : `${busy} (the pre-match lockout is unknown): no match started blind`)
      const legal = squadLegal(s, ctx.now)
      if (legal) return refuse(legal)
      // A casual test is played by its own eleven (agent review of PR #49).
      const exhausted = (a.match_type === 'casual' && a.test ? a.test.lineup : s.team.lineup).filter(n => (card(s, n)?.condition ?? 0) <= 0)
      if (exhausted.length) return refuse(`starters at condition 0: ${exhausted.map(n => `#${n}`).join(',')}`)
      if (a.match_type === 'casual') {
        // The casual test bench (owner, 2026-11-04): an eleven that fits its formation, and only when the condition it
        // costs is back before the next match that counts. No count of its own: casual and ranked share FoxLeague's
        // daily starts (owner, 2026-11-06, OP-7).
        if (a.test) {
          const fit = lineupVerdict(s, a.test.formation, a.test.lineup, a.test.substitutes, cfg.min_field_condition, ctx.now)
          if (!fit.ok) return fit
          // FoxLeague would start the game with another card in an injured starter's shirt: not the eleven under test.
          const hurt = a.test.lineup.map(n => card(s, n)!).find(p => outInjured(p, ctx.now))
          if (hurt) return refuse(hurt.injuredUntil ? `#${hurt.nonce} is injured until ${hurt.injuredUntil}: a test eleven plays without it` : `#${hurt.nonce}'s injury could not be read: not testing blind`)
        }
        const cost = casualCostRefusal(s, a.test ? [...a.test.lineup, ...a.test.substitutes] : [...s.team.lineup, ...s.team.substitutes], ctx.now)
        if (cost) return refuse(cost)
      }
      if (ctx.lastMatchStartAt && ctx.now.getTime() - ctx.lastMatchStartAt.getTime() < MATCH_COOLDOWN_MS) return refuse('match cooldown (30 s)')
      if (a.match_type === 'ranked' && ctx.lastRankedStartAt && ctx.now.getTime() - ctx.lastRankedStartAt.getTime() < RANKED_COOLDOWN_MS) return refuse('ranked cooldown (15 min)')
      if (a.match_type === 'ranked') {
        const waits = waitingOpenRefusal(s, ctx, 'ranked game', s.team.lineup, p => p.condition - appearanceCost(p, cfg.condition_loss_per_match_ranked))
        if (waits) return refuse(waits)
        const short = waitingFitRefusal(s, ctx, 'ranked game', p => (inSquad(s, p.nonce) ? { ...p, condition: p.condition - appearanceCost(p, cfg.condition_loss_per_match_ranked) } : p))
        if (short) return refuse(short)
      }
      if (a.match_type === 'ranked' && levelsLive(cfg, ctx.now)) {
        // One ticket per game, paid before the draw. Tickets that cannot be read are no "none": it could pay for nothing.
        if (ctx.pendingTicket) return refuse("a ranked ticket payment is still waiting for FoxLeague's confirmation: not paying twice")
        const ticket = ctx.rankedTicket
        if (!ticket) return refuse('your ranked tickets could not be read: no ranked start blind')
        if (ticket.tickets > 0) return allow(0, { ticket: 'held' })
        if (!Number.isSafeInteger(ticket.price_foxsy) || ticket.price_foxsy <= 0) return refuse('the ranked ticket price could not be read: not paying blind')
        // The wallet's own price, the only amount the sale accepts (MNT-2, CHN-1): its rate and the price after it.
        const bp = shopRateBp(ticket.discount_bp, cfg, ctx.now)
        if (bp === null) return refuse(SHOP_RATE_UNREAD)
        const price = shopPrice(ticket.price_foxsy, bp)
        const served = servedPriceRefusal(ticket.discounted_price_foxsy, price, 'ranked ticket')
        if (served) return refuse(served)
        if (price > ctx.settings.maxShopPaymentFoxsy) return refuse(`a ranked ticket of ${price} FOXSY exceeds the per-action maximum ${ctx.settings.maxShopPaymentFoxsy}`)
        return needFoxsy(price, allow(price, { ticket: 'buy' }, 'play', [`a ranked ticket of ${price} FOXSY, once FoxLeague asks for one`]))
      }
      return allow(0)
    }

    case 'join_tournament': {
      if (!registered || !s.profile) return refuse('not registered')
      const d = ctx.tournament
      if (!d) return refuse(`tournament T${a.tournament_id} not found`)
      const t: Tournament = d.tournament
      if (t.status !== 'open') return refuse(`T${t.id} is ${t.status}`)
      // A deadline that is no time is unread, never "still ahead".
      const deadline = Date.parse(t.deadline)
      if (!Number.isFinite(deadline)) return refuse(`T${t.id}'s registration deadline could not be read: not joining blind`)
      if (deadline <= ctx.now.getTime()) return refuse(`T${t.id} registration deadline passed`)
      // FoxLeague checks the deadline when POST /join arrives, not when the payment landed (tournaments.rs: "Registration
      // deadline has passed", the entry refunded and the gas lost). A payment signed now settles and reaches that gate a
      // minute or two later, the margin the 1v1 busy hour has (audit 2026-11-11, INTEG-5). A free seat signs nothing.
      const paidEntry = !(t.tier === 'bronze' && !(t.entry_fee_foxsy > 0))
      if (paidEntry && deadline - ctx.now.getTime() <= BUSY_OPENS_MARGIN_S * 1000) return refuse(`T${t.id}'s registration deadline is in ${Math.max(0, Math.round((deadline - ctx.now.getTime()) / 1000))} s: a payment signed now reaches FoxLeague's join after it (the entry refunded, the gas lost)`)
      if (t.is_private && d.user_can_join_private !== true) return refuse(`T${t.id} is private and this team is not invited`)
      if (t.developer_mode) return refuse(`T${t.id} is a developer tournament`)
      const unknownJoin = unsupportedFormat(t.format, 'joining')
      if (unknownJoin) return refuse(unknownJoin)
      // A tier that is none of FoxLeague's three is unread, as an unknown format is: every tier rule below would pass it
      // by. Its label is not repeated (audit 2026-11-11, MONEY-4).
      if (t.tier !== 'bronze' && t.tier !== 'silver' && t.tier !== 'gold') return refuse(`T${t.id} is of a tier the agent does not know: not joining blind`)
      if (!ctx.settings.entryFeesGold.length) {
        if (t.tier === 'gold') return refuse(`Gold is off for this agent: no Gold amounts in its settings`)
        // Gold off holds by the amount too, whatever the label says: an entry from FoxLeague's Gold bound up is a Gold
        // amount. A bound that cannot be read is no bound far away.
        if (t.entry_fee_foxsy > 0) {
          const goldMin: unknown = cfg.tournament_fee_bounds?.gold_min
          if (typeof goldMin !== 'number' || !Number.isFinite(goldMin)) return refuse('Gold is off for this agent and the Gold fee bound could not be read: not joining blind')
          if (t.entry_fee_foxsy >= goldMin) return refuse(`Gold is off for this agent: an entry of ${t.entry_fee_foxsy} FOXSY is a Gold amount (from ${goldMin}), whatever the tournament is labelled`)
        }
      }
      const lk = t.format === 'league_knockout'
      if (lk) {
        // By invitation only, read again right before the payment: the contract admits only invited wallets (paying
        // without being listed loses the gas). FoxLeague's own refusal can quote a title others wrote: not repeated here.
        const inv = ctx.invitation
        if (inv === null || inv === undefined) return refuse('the invitations could not be read: not paying blind')
        if (inv === 'not invited' || inv.tournament_id !== t.id) return refuse(`T${t.id} is a League + Knockout (by invitation only) and this team has no pending invitation to it`)
        if (!inv.can_accept) return refuse('FoxLeague says this invitation cannot be accepted now (a team plays one League + Knockout at a time or the wallet is not on its on-chain list yet): not paying')
        if (!(Date.parse(inv.expires_at) - ctx.now.getTime() > INVITATION_MARGIN_MS)) return refuse('the invitation expires within 30 minutes: not paying at its edge')
      }
      // An OVR range (FoxLeague, 2026-10-24) is checked once at the join against the best XI OVR; outside it the paid
      // entry is refunded and the gas lost, so the agent joins only inside it, never blind.
      // FoxLeague compares the best XI OVR to one decimal (held in tenths, ovr_range.rs), the value its route answers.
      const lo = t.ovr_min ?? null
      const hi = t.ovr_max ?? null
      if (lo !== null || hi !== null) {
        const known = (v: unknown) => v === null || (typeof v === 'number' && Number.isFinite(v))
        if (!known(lo) || !known(hi)) return refuse(`T${t.id} carries an OVR range the agent cannot read: not paying blind`)
        const ovr = ctx.bestXiOvr
        if (typeof ovr !== 'number' || !Number.isFinite(ovr)) return refuse('your best XI OVR could not be read: not paying into an OVR range blind')
        if (lo !== null && ovr < lo) return refuse(`T${t.id} takes teams with a best XI OVR from ${lo}; yours is ${ovr}`)
        if (hi !== null && ovr > hi) return refuse(`T${t.id} takes teams with a best XI OVR up to ${hi}; yours is ${ovr}`)
      }
      const running = runningLeagueKnockout(s)
      if (t.max_teams > 2 && running && running.id !== t.id) return refuse(`your team is in T${running.id}, a League + Knockout that has started: no other tournament ${UNTIL_OUT}`)
      const left = startedLeagueKnockouts(s.auth?.myTournaments).find(x => x.id !== t.id)
      if (t.max_teams > 2 && left) {
        // Out of `left`, which still runs (CHAMP-OUT): FoxLeague keeps that seat until the edition is over, so another
        // League + Knockout waits (its one-seat rule, other_league_knockout).
        if (lk) return refuse(`your team holds a seat in T${left.id}, a League + Knockout that still runs: one at a time, even out of it`)
        // Any other tournament is open again. FoxLeague answers the join before it is paid (viewer_join_refusal, read
        // with our wallet a moment ago): a payment it would refund loses its gas. Its words can quote a title a player
        // wrote: not repeated here. Missing is unread, never a yes (rule 4).
        const answer: unknown = d.viewer_join_refusal
        if (answer !== null) return refuse(`your team is out of T${left.id} (a League + Knockout that still runs) but ${typeof answer === 'string' ? 'FoxLeague says that it would refuse this join now' : "FoxLeague's own check of this join could not be read"}: not paying`)
      }
      const myId = s.profile.id
      if (d.participants.some(p => p.user_id === myId)) return refuse(`already in T${t.id}`)
      if (ctx.pendingJoin) return refuse(`a seat in T${t.id} is already paid and waiting for FoxLeague's confirmation: not paying twice`)
      if (d.participants.length >= t.max_teams) return refuse(`T${t.id} is full`)
      const oneVOne = t.max_teams === 2
      // A 1v1 locks minutes after the join; a tournament's first lineup locks at its start (a start that cannot be
      // read is judged as now, the stricter of the two).
      const startsAt = Date.parse(t.starts_at)
      const legal = oneVOne || !(startsAt > ctx.now.getTime()) ? squadLegal(s, ctx.now) : squadLegal(s, new Date(startsAt), `, past the start of T${t.id}`)
      if (legal) return refuse(legal)
      if (oneVOne) {
        if ((t.targeted || t.target_user_id !== null) && t.target_user_id !== s.profile.id && !t.targeted_to_you) return refuse('1v1 is locked to another opponent')
        if (d.participants.length < 1) return refuse('1v1 creator has not paid yet')
        const opp = oneVOneOpponentRefusal(s, ctx)
        if (opp) return refuse(opp)
        // FoxLeague's own answer by the rows of its join gate (it answers false on its own failed read: the rules below still decide).
        if (d.viewer_blocked_tournament_window === true) return refuse('FoxLeague says this team is busy with a tournament (viewer_blocked_tournament_window): it would refuse the join after the stake is paid')
        // The seconds until that gate turns on (FoxLeague, 2026-11-03): a stake signed now reaches the join after it.
        const opens = d.viewer_tournament_window_opens_in_secs
        if (typeof opens === 'number' && opens <= BUSY_OPENS_MARGIN_S) return refuse(`FoxLeague says this team is busy with a tournament in ${Math.max(0, Math.round(opens))} s (viewer_tournament_window_opens_in_secs): it would refuse the join after the stake is paid`)
        const blind = oneVOneStateRefusal(s, ctx.now)
        if (blind) return refuse(blind)
        const { fit } = elevenAtLock(s, ctx.now)
        if (fit < 11) return refuse(matchFitRefusal(fit, cfg.min_field_condition))
      }
      // LK-ALL (the owner, 2026-12-02): FoxLeague pays a Champions FoxLeague's prize to the top 24 at every size it is
      // played with (36 seats; 24, 28 or 32 teams when it is not full at the deadline), so
      // every invitation is taken within the owner's limits: neither its invited teams nor its schedule refuse it (the
      // money, the invitation read right before paying and FoxLeague's own gates above still do).
      const notes: string[] = []
      if (!oneVOne && !lk) {
        const worn = scheduleRefusal(s, t, ctx.now)
        if (worn) return refuse(worn)
        // The owner decides for themselves whether a strong field is worth the entry (OWNER-JOIN-1, 2027-01-01): for the
        // join they sent as an action this check alone steps aside and the verdict says what it read. The agent's own
        // joins keep it, a request in words among them (the model plans it).
        const weak = fieldRefusal(s, t, ctx)
        if (weak && !ctx.byOwner) return refuse(`${weak.read}: ${weak.rule}`)
        if (weak) notes.push(`the field check was skipped for the owner's own join: ${weak.read}`)
      }
      // A free Bronze (one FoxLeague's own team creates; the players' free ones were cancelled at the levels' switch) seats without a payment and earns nothing; a paid one goes on chain like Silver.
      if (t.tier === 'bronze' && !(t.entry_fee_foxsy > 0)) return allow(0, { free: true, tier: 'bronze', scId: t.sc_tournament_id ?? t.id, fee: 0 }, 'play', notes)
      if (t.entry_fee_foxsy <= 0) return refuse('paid tier without a fee cannot take entries')
      if (t.entry_fee_foxsy > ctx.settings.maxEntryFeeFoxsy) return refuse(`entry fee ${t.entry_fee_foxsy} exceeds the per-action maximum ${ctx.settings.maxEntryFeeFoxsy}`)
      if (t.sc_tournament_id === null) return refuse(`T${t.id} is not on chain yet (pending_sc)`)
      return needFoxsy(t.entry_fee_foxsy, allow(t.entry_fee_foxsy, { tier: t.tier, scId: t.sc_tournament_id, fee: t.entry_fee_foxsy, oneVOne }, 'play', notes))
    }

    case 'leave_tournament': {
      const d = ctx.tournament
      if (!d || !s.profile) return refuse(`tournament T${a.tournament_id} not found`)
      if (!d.participants.some(p => p.user_id === s.profile!.id)) return refuse(`not in T${a.tournament_id}`)
      if (d.tournament.status !== 'open' || new Date(d.tournament.deadline) <= ctx.now) return refuse('can only leave an open tournament before its deadline')
      // The leave lock: a tournament that reached its minimum is played, so the seat stays until more teams join.
      if (leaveLockLive(cfg) && d.participants.length === d.tournament.min_teams) return refuse(`T${a.tournament_id} is at its minimum of ${d.tournament.min_teams} teams: its seats are locked until more teams join`)
      // A League + Knockout (LK-ALL, the owner, 2026-12-02; it could leave its own seat before the seats locked from
      // 2026-10-24): the owner keeps every seat, since its prize goes to the top 24 and leaving closes the invitation for
      // good. The owner may leave as before.
      if (d.tournament.format === 'league_knockout' && !ctx.byOwner) return refuse('the owner keeps every Champions FoxLeague seat (LK-ALL): only the owner leaves one')
      // Our own 1v1 nobody accepted: leaving refunds the stake, cancelling closes it and frees the 1v1 slot.
      const ownChallenge = d.tournament.max_teams === 2 && d.tournament.creator_user_id === s.profile.id && d.participants.length === 1
      // A Champions FoxLeague seat (FoxLeague's own format field, read fresh for this leave; never the title) is given up
      // with the wallet's signature of FoxLeague's text since FoxLeague #931 (21 Dec 2026): the executor asks for it.
      const champions = d.tournament.format === 'league_knockout'
      return allow(0, { cancel: ownChallenge, scId: d.tournament.sc_tournament_id ?? d.tournament.id, champions, byOwner: ctx.byOwner === true }, 'play', ownChallenge ? ['your own 1v1: the stake comes back and the challenge is closed'] : [])
    }

    case 'widen_range': {
      // FoxLeague's widen_refusal (ovr_range.rs, #542): the creator, while open for joining, wider only, no new bound.
      if (!registered || !s.profile) return refuse('not registered')
      const d = ctx.tournament
      if (!d) return refuse(`tournament T${a.tournament_id} not found`)
      const t = d.tournament
      if (t.format === 'league_knockout') return refuse('no OVR range on a League + Knockout')
      if (t.developer_mode) return refuse('no OVR range on a developer tournament')
      if (t.creator_user_id !== s.profile.id) return refuse(`only the creator of T${t.id} can change its OVR range`)
      // A range the owner set by hand (same team) is the owner's decision, as a seat they took (R32A-1); the owner may widen as before.
      if (!ctx.ownCreation && !ctx.byOwner) return refuse('a tournament or challenge this agent did not create (the owner\'s): only the owner widens its range')
      if (t.status !== 'open' || !(new Date(t.deadline) > ctx.now)) return refuse(`the range can change only while T${t.id} is open for joining`)
      const cur = { min: t.ovr_min ?? null, max: t.ovr_max ?? null }
      const readable = (v: unknown) => v === null || (typeof v === 'number' && Number.isFinite(v))
      if (!readable(cur.min) || !readable(cur.max)) return refuse(`T${t.id} carries an OVR range the agent cannot read`)
      if (cur.min === null && cur.max === null) return refuse(`T${t.id} has no OVR range: it already takes teams of any OVR`)
      const next = { min: a.ovr_min === undefined ? cur.min : a.ovr_min, max: a.ovr_max === undefined ? cur.max : a.ovr_max }
      if (next.min === cur.min && next.max === cur.max) return refuse(`the range is already ${rangeWords(cur.min ?? undefined, cur.max ?? undefined)}: nothing to change`)
      if ((cur.min === null && next.min !== null) || (cur.max === null && next.max !== null)) return refuse('never a new bound where there was none: widening only lowers a minimum or raises a maximum')
      if ((cur.min !== null && next.min !== null && next.min > cur.min) || (cur.max !== null && next.max !== null && next.max < cur.max)) return refuse('wider only: a lower minimum or a higher maximum')
      // The top of a 1v1's range is what keeps a stronger team out of an open challenge (OP-4): never raised or removed (OP-5).
      if (t.max_teams === 2 && next.max !== cur.max) return refuse(`the top of a 1v1's range stays at ${cur.max ?? 'none'}: a higher one lets a stronger team take it; lower the minimum or let it expire and create another`)
      // The top of its own tournament (the owner, 22 Dec 2026): it rises on WIDEN-TOP's ladder, measured on the best XI
      // OVR read right before; it goes only on WIDEN-REMOVE's conditions, each step only below its minimum. A null top
      // outside them is refused with the whole action (WIDEN-1: plans sent "ovr_max": null meaning "unchanged" next to a
      // lower minimum). Unread raises and removes nothing; a lower minimum alone needs no read and stays open at any
      // time. The owner's own widen keeps FoxLeague's rules.
      if (next.max !== cur.max && !ctx.byOwner) {
        const room = ownTopRoom(ctx.bestXiOvr, Date.parse(t.deadline), ctx.now.getTime())
        const keep = 'leave ovr_max out to keep the top'
        if (!room) return refuse(`your best XI OVR could not be read: the top of T${t.id} is not raised or removed blind; lower the minimum only (leave ovr_max out)`)
        const seated = Array.isArray(d.participants) ? d.participants.length : null
        const seats = topSeatsRefusal(t, seated)
        if (seats) return refuse(`the top of T${t.id} stays at ${cur.max}: ${seats}; ${keep}`)
        const best = `your best XI OVR ${ctx.bestXiOvr}`
        if (next.max === null) {
          const why = topRemovalRefusal(t, seated, ctx.ownDepositFoxsy, organizerFeesLive(cfg, ctx.now), ctx.now.getTime())
          if (why) return refuse(`the top of T${t.id} stays at ${cur.max}: ${why}; ${keep}${room.now ? `; it may rise to ${room.now.max} now` : ''}`)
        } else if (!room.now) {
          const [five, ten] = room.ahead
          return refuse(`the top of T${t.id} stays at ${cur.max} until ${at16(five!.at)} (72 hours before registration closes): then up to ${five!.max} (${best} + 5 percent, rounded up), up to ${ten!.max} from ${at16(ten!.at)}; ${keep}`)
        } else if (next.max > room.now.max) {
          const step = room.ahead[0] ? `; up to ${room.ahead[0].max} from ${at16(room.ahead[0].at)} (48 hours before registration closes)` : ''
          return refuse(`a top of ${next.max} is above what T${t.id} may take now: at most ${room.now.max} (${best} + ${room.now.pct} percent, rounded up)${step}; a higher top lets stronger teams in; ${keep}`)
        }
      }
      return allow(0, { min: next.min, max: next.max }, 'play', ['more teams can join; nobody seated is measured again'])
    }

    case 'create_tournament': {
      if (!registered || !s.profile) return refuse('not registered')
      if (a.tier === 'bronze' && !levelsLive(cfg, ctx.now)) return refuse('a Bronze tournament earns nothing until the competition levels are live: none is created before them')
      const invites = a.invite_user_ids ?? []
      // Private at every level (owner, 2026-11-06, OP-6).
      if (a.invite_user_ids?.length) {
        if (a.tier === 'bronze' && !paidBronzeEarns(cfg, ctx.now, true)) return refuse('a private Bronze earns nothing while FoxLeague keeps private_bronze_earns off: create it public or at Silver')
        if (invites.includes(s.profile.id)) return refuse('cannot invite yourself')
        if (invites.length > a.max_teams - 1) return refuse(`at most ${a.max_teams - 1} invited teams for ${a.max_teams} seats`)
        if (invites.length + 1 < a.min_teams) return refuse(`a private tournament fills only with its invited teams and you: ${invites.length + 1} cannot reach the minimum of ${a.min_teams}; invite more active teams`)
      }
      if (a.tier === 'gold' && !ctx.settings.entryFeesGold.length) return refuse('Gold is off for this agent: no Gold amounts in its settings')
      // CREATE-NO-MIN (the owner, 24 Dec 2026): never a minimum on a public tournament the agent creates: it only keeps
      // weaker teams out of one that must fill (T7516, 39 to 43 for 3 teams). Asked before the range itself is judged, so
      // one refusal names all there is to send, also for a minimum above the team's own OVR (R158A-1). The owner's own
      // create may carry one; a private tournament takes no range at all (createRangeRefusal).
      const publicOwn = !invites.length && !ctx.byOwner
      if (publicOwn && a.ovr_min !== undefined) return refuse(`a public tournament you create takes no ovr_min: it only keeps weaker teams out, so fewer can fill it; leave ovr_min out, send only ovr_max${ownTopNamed(s, ctx)}`)
      const tournamentRange = createRangeRefusal(a, ctx)
      if (tournamentRange) return refuse(tournamentRange)
      const list = a.tier === 'bronze' ? ctx.settings.entryFeesBronze : a.tier === 'silver' ? ctx.settings.entryFeesSilver : ctx.settings.entryFeesGold
      if (!list.includes(a.entry_fee_foxsy)) return refuse(`entry fee ${a.entry_fee_foxsy} is not one of the configured amounts ${list.join('/') || '(none set)'}`)
      const bounds = tierBounds(s, a.tier)
      if (!bounds || a.entry_fee_foxsy < bounds[0] || a.entry_fee_foxsy > bounds[1]) return refuse(`fee outside the ${a.tier} bounds`)
      if (a.entry_fee_foxsy > ctx.settings.maxEntryFeeFoxsy) return refuse(`entry fee exceeds the per-action maximum ${ctx.settings.maxEntryFeeFoxsy}`)
      // parseAction lets only the known formats through; the rules hold even for an action built another way.
      const unknownCreate = unsupportedFormat(a.format, 'creating')
      if (unknownCreate) return refuse(unknownCreate)
      if (!VALID_SIZES[a.format]!(a.max_teams)) return refuse(`${a.max_teams} teams is not a valid ${a.format} size`)
      if (a.format === 'knockout' && a.min_teams !== a.max_teams) return refuse('knockout needs min_teams = max_teams')
      if (a.format === 'groups_knockout' && a.min_teams < GROUPS_MIN_TEAMS) return refuse(`groups_knockout needs min_teams of ${GROUPS_MIN_TEAMS} or more`)
      if (a.min_teams > a.max_teams || a.min_teams < 3) return refuse('min_teams must be 3..max_teams')
      const ceiling = sizeCeiling(s)
      if (a.max_teams > ceiling) return refuse(`${a.max_teams} teams is larger than recent tournaments fill (ceiling ${ceiling})`)
      // The start, counted from now, when the create runs: a minute the plan named, or whole hours from this moment. Every
      // check below and the start FoxLeague is sent (facts.startsAt) are this one instant (2026-11-15).
      const startsAt = createStartMs(a, ctx.now.getTime())
      if (startsAt === null) return refuse('the start could not be read: starts_at, a UTC minute such as 2026-11-17T19:49Z')
      const startIso = new Date(startsAt).toISOString()
      const ahead = startsAt - ctx.now.getTime()
      if (!(ahead >= CREATE_START_MIN_MS)) return refuse(`starts ${startIso.slice(0, 16)} UTC, less than 2 hours from now: pick a later free start`)
      if (ahead > CREATE_START_MAX_MS) return refuse(`starts ${startIso.slice(0, 16)} UTC, more than ${CREATE_START_MAX_MS / 86_400_000} days from now`)
      if (a.registration_closes_minutes_before >= ahead / 60_000 - 30) return refuse('registration would close within 30 minutes of now')
      const mine = runningOwnCreation(s)
      if (mine) return refuse(`already running T${mine.id}: one created tournament at a time`)
      const runningLk = runningLeagueKnockout(s)
      if (runningLk) return refuse(`your team is in T${runningLk.id}, a League + Knockout that has started: no other tournament ${UNTIL_OUT}`)
      // FoxLeague refuses a create whose blocking window overlaps any live tournament's: check it first. The first free
      // start is named as the minute itself: whole hours from now would be stale by the next plan and miss a narrow gap.
      // The next plan reads it, so it is searched from 2 hours after the latest moment that plan's create can run
      // (R74A-1): the 2-hour floor of this moment would be about an hour ahead by then. The next plan reads the refusal
      // cut to 300 characters after the action's description (a title of up to 60): the start comes first, then the
      // taken window, so a cut takes the window and never the minute (R74A-4).
      // The soonest start this create may have: FoxLeague's 2 hours for the owner's own (Telegram /do), 3 days for the
      // agent's (ORG-3); for a public one of the agent's its registration open 96 hours (CREATE-96). The free starts a
      // refusal names are searched from it, so the next plan does not pick one too soon.
      const publicMs = PUBLIC_DEADLINE_MIN_MS + a.registration_closes_minutes_before * 60_000
      const minAhead = ctx.byOwner ? CREATE_START_MIN_MS : invites.length ? ORGANIZER_START_MIN_MS : Math.max(ORGANIZER_START_MIN_MS, publicMs)
      // The start a refusal below names passes this very create's schedule rule too (WEAR-3, calendar.ts createJudge):
      // it changes only that start or the words, never whether the create is refused.
      const shape = { format: a.format, teams: a.max_teams, home_and_away: Boolean(a.home_and_away) }
      const judge = createJudge(s, { format: a.format, max_teams: a.max_teams, min_teams: a.min_teams, home_and_away: a.home_and_away, has_third_place_match: a.format === 'knockout', round_interval_minutes: a.round_interval_minutes }, ctx.now.getTime())
      const taken = clash(s.market.slots ?? [], blockingWindow(a.format, a.max_teams, Boolean(a.home_and_away), startsAt))
      if (taken) {
        const lo = ceilMinute(ctx.now.getTime() + minAhead + nextPlanLeadMs(ctx.settings))
        const hi = ctx.now.getTime() + CREATE_START_MAX_MS
        const next = firstJudgedStart(shape, [{ first: lo, last: hi }], s.market.slots ?? [], lo, hi, judge)
        const iso = (t: number) => new Date(t).toISOString().slice(0, 16)
        const takenWindow = `the taken window is ${iso(taken.start)} to ${iso(ceilMinute(taken.end))} UTC`
        if (next.unread) return refuse(`time slot taken by T${taken.id}; no free start is named: ${next.unread} (${takenWindow})`)
        return refuse(`time slot taken by T${taken.id}; ${next.start !== null ? `the first free start for this format and size is starts_at ${iso(next.start)}Z (late enough for the next plan to create it${next.worn ? `; ${WORN_BEFORE}` : ''}; ${takenWindow})` : `no free start the next plan can still create in the next ${CREATE_START_MAX_MS / 86_400_000} days${next.worn ? ' passes the schedule rule (wear) for this create' : ''} (${takenWindow})`}`)
      }
      // FoxLeague's own calendar for this start, a tournament being created counted too (ORG-2, src/snapshot/calendar.ts).
      const held = startCalendarVerdict(ctx.startCalendar, shape, s.market.slots ?? [], Math.max(startsAt, ctx.now.getTime() + minAhead + nextPlanLeadMs(ctx.settings)), ctx.now.getTime() + CREATE_START_MAX_MS, judge)
      if (held && 'refusal' in held) return refuse(held.refusal)
      // ORG-3: a tournament the agent creates, public or private, starts at least 3 days ahead, so teams have days to see
      // it and join before its deadline (an unfilled one keeps the organizer's deposit). Private too: its seats fill only
      // when the invited teams join, and an invitation seen late is the same risk as a listing seen late. A stricter
      // check than FoxLeague's 2 hours, never a looser one; the owner's own create keeps the 2 hours.
      if (!ctx.byOwner && ahead < ORGANIZER_START_MIN_MS) {
        return refuse(`starts ${startIso.slice(0, 16)} UTC, less than ${ORGANIZER_START_MIN_MS / 86_400_000} days from now: a tournament this agent creates needs days to fill; the earliest start allowed is starts_at ${new Date(ceilMinute(ctx.now.getTime() + ORGANIZER_START_MIN_MS)).toISOString().slice(0, 16)}Z (take one of your own starts, all ${ORGANIZER_START_MIN_MS / 86_400_000} days ahead or more)`)
      }
      // CREATE-96 (the owner, 22 Dec 2026): a public tournament the agent creates keeps its registration open at least 96
      // hours after the create, so the top of its range has a day at the create's value before WIDEN-TOP's first step, 72
      // hours before the deadline. A private one keeps ORG-3's 3 days to its start; the owner's own create FoxLeague's 2 hours.
      const closes = startsAt - a.registration_closes_minutes_before * 60_000
      if (!ctx.byOwner && !invites.length && closes - ctx.now.getTime() < PUBLIC_DEADLINE_MIN_MS) {
        return refuse(`registration would close ${at16(closes)}, less than ${PUBLIC_DEADLINE_MIN_MS / 3600_000} hours from now: a public tournament this agent creates keeps registration open at least ${PUBLIC_DEADLINE_MIN_MS / 3600_000} hours, so the top of its range has a day before it may rise; with registration_closes_minutes_before ${a.registration_closes_minutes_before} the earliest start allowed is starts_at ${new Date(ceilMinute(ctx.now.getTime() + publicMs)).toISOString().slice(0, 16)}Z (take one of your own starts or close registration nearer the start)`)
      }
      // An unread roster is no card at all to the schedule rule, which would refuse in its words of wear: the plan's
      // line says unread, so does the refusal (WEAR-5). Every create refused here was refused before: the warning comes
      // only with no card read, which the squad check below refuses at the latest. scheduleRefusal is unchanged.
      if (rosterUnread(s)) return refuse('your roster could not be read (unknown, never empty): nothing is judged blind, so no tournament is created until it is read')
      // The executor creates a knockout with its third place match (executor.ts), one match more in its schedule.
      const worn = scheduleRefusal(s, { format: a.format, max_teams: a.max_teams, min_teams: a.min_teams, home_and_away: a.home_and_away, has_third_place_match: a.format === 'knockout', round_interval_minutes: a.round_interval_minutes, starts_at: startIso }, ctx.now)
      if (worn) return refuse(worn)
      const legal = squadLegal(s, new Date(startsAt), ', past the start of your tournament')
      if (legal) return refuse(legal)
      // CREATE-TOP (the owner, 22 Dec 2026): a public tournament the agent creates has a top, its best XI OVR rounded up
      // (createRangeRefusal above read that OVR and checked the range holds it), so only teams of its strength or weaker
      // join; a minimum was refused above (CREATE-NO-MIN). A private one takes no range; the owner's own create keeps
      // FoxLeague's rules.
      if (publicOwn) {
        if (a.ovr_max === undefined) return refuse(`a public tournament you create needs ovr_max${ownTopNamed(s, ctx)}: only teams of your strength or weaker can join; leave ovr_min out`)
        const top = ovrTop(ctx.bestXiOvr!, 0)
        if (a.ovr_max > top) return refuse(`a public tournament you create takes ovr_max ${top} at most (your best XI OVR ${ctx.bestXiOvr}, rounded up): a higher top lets stronger teams join a tournament you pay into`)
      }
      // What the organizer owes: one payment, once FoxLeague asks for it at the create; nothing on a tournament it exempts.
      let organizerFoxsy = 0
      let organizerHash: string | undefined
      // The deposit part of that payment (not the private fee), which the create's row keeps as what is at stake when
      // the tournament does not fill (R140A-1); 0 when nothing is owed; left out when FoxLeague's quote cannot be read.
      let organizerDepositFoxsy: number | undefined = 0
      // The private fee this create owes, which FoxLeague can keep when it gives the deposit back (R134A-1b). Also with a
      // payment held from before: its row then remembers that it went with this create (R148A-1). Left out when the quote's
      // cannot be read.
      let organizerPrivateFeeFoxsy: number | undefined
      const organizerNotes: string[] = held && 'note' in held ? [held.note] : []
      if (organizerFeesLive(cfg, ctx.now)) {
        const q = ctx.organizerQuote
        if (!q) return refuse('what this tournament owes its organizer could not be read: not creating blind')
        if (q.owed) {
          if (!Number.isSafeInteger(q.total_foxsy) || q.total_foxsy <= 0) return refuse('the organizer payment could not be read: not paying blind')
          if (q.total_foxsy > ctx.settings.maxShopPaymentFoxsy) return refuse(`an organizer payment of ${q.total_foxsy} FOXSY exceeds the per-action maximum ${ctx.settings.maxShopPaymentFoxsy}: a smaller tournament owes less`)
          const held = ctx.pendingOrganizer
          if (held && held.total !== q.total_foxsy) return refuse(`an organizer payment of ${held.total} FOXSY waits to be used or returned (this tournament owes ${q.total_foxsy}): not paying a second one; a tournament that owes ${held.total} can use it`)
          if (held) organizerHash = held.hash
          else organizerFoxsy = q.total_foxsy
          if (Number.isSafeInteger(q.private_fee_foxsy) && q.private_fee_foxsy >= 0) organizerPrivateFeeFoxsy = q.private_fee_foxsy
          organizerDepositFoxsy = Number.isSafeInteger(q.deposit_foxsy) && q.deposit_foxsy >= 0 ? q.deposit_foxsy : undefined
          organizerNotes.push(`organizer payment ${q.total_foxsy} FOXSY (deposit ${q.deposit_foxsy}${q.private_fee_foxsy > 0 ? `, private fee ${q.private_fee_foxsy}` : ''}, ${q.games} games): the deposit is kept if too few teams join by the deadline`)
          if (q.no_free_cancel) organizerNotes.push('this time slot has no free cancel')
        }
      }
      const total = a.entry_fee_foxsy + organizerFoxsy
      return needFoxsy(total, allow(total, { fee: a.entry_fee_foxsy, organizerFoxsy, startsAt: startIso, ...(organizerDepositFoxsy !== undefined ? { organizerDepositFoxsy } : {}), ...(organizerPrivateFeeFoxsy !== undefined ? { organizerPrivateFeeFoxsy } : {}), ...(organizerHash ? { organizerHash } : {}), ...(a.invite_user_ids?.length ? { invites } : {}) }, 'play', organizerNotes))
    }

    case 'create_challenge': {
      if (!registered || !s.profile) return refuse('not registered')
      if (a.tier === 'gold' && !ctx.settings.entryFeesGold.length) return refuse('Gold is off for this agent: no Gold amounts in its settings')
      const challengeRange = createRangeRefusal(a, ctx)
      if (challengeRange) {
        // An open challenge has one legal top, the best XI OVR rounded up: the refusal names it (audit 2026-11-16, BEH-4).
        const ovr = ctx.bestXiOvr
        const legal = a.target_user_id === null && typeof ovr === 'number' && Number.isFinite(ovr) ? `; an open challenge takes ovr_max ${Math.ceil(ovr)} (no other value) and any ovr_min up to ${Math.floor(ovr)}` : ''
        return refuse(`${challengeRange}${legal}`)
      }
      const unranged = openRangeMissing(a, s, ctx)
      if (unranged) return refuse(unranged)
      if (a.target_user_id === null) {
        // Open, at every level and any configured stake (owner, 2026-11-06, OP-2/OP-3): whoever takes it cannot be read
        // before, so FoxLeague's own range check keeps every stronger team out: its top is the team's best XI OVR,
        // rounded up so the creator fits its own range (OP-4; the farming guard of A2 for a rival nobody chose).
        // createRangeRefusal above has read that OVR and checked the range holds it.
        if (a.ovr_max === undefined) return refuse('an open challenge needs an OVR range up to your best XI OVR (ovr_max, the snapshot gives it): FoxLeague then keeps every stronger team out')
        const top = Math.ceil(ctx.bestXiOvr!)
        if (a.ovr_max > top) return refuse(`an open challenge takes ovr_max ${top}, no other value (your best XI OVR ${ctx.bestXiOvr}, rounded up): a higher top lets a stronger team take it, a lower one and FoxLeague refuses you as its creator`)
        // The best XI OVR ignores condition: the strongest team that may take it plays at the range's top at full
        // condition, ours at today's, held to A2's ratio (agent review of PR #54, R54A-1).
        const { lineup: plays, note } = elevenFor1v1(s, ctx.now)
        const today = elevenOvrToday(s, plays)
        if (today === null) return refuse('your eleven could not be read: no open challenge blind')
        if (a.ovr_max > today * MAX_1V1_STRENGTH_RATIO) return refuse(`a team at the top of the range (OVR ${a.ovr_max}) at full condition would be more than 10 percent stronger than your eleven today (OVR ${today.toFixed(1)} at today's condition${note && `; ${note}`}): let the starters recover first`)
      } else {
        if (a.target_user_id === s.profile.id) return refuse('cannot challenge yourself')
        const opp = oneVOneOpponentRefusal(s, ctx)
        if (opp) return refuse(opp)
      }
      const list = a.tier === 'silver' ? ctx.settings.entryFeesSilver : ctx.settings.entryFeesGold
      if (!list.includes(a.stake_foxsy)) return refuse(`stake ${a.stake_foxsy} is not one of the configured amounts ${list.join('/')}`)
      const bounds = tierBounds(s, a.tier)
      if (!bounds || a.stake_foxsy < bounds[0] || a.stake_foxsy > bounds[1]) return refuse(`stake outside the ${a.tier} bounds`)
      if (a.stake_foxsy > ctx.settings.maxEntryFeeFoxsy) return refuse(`stake exceeds the per-action maximum ${ctx.settings.maxEntryFeeFoxsy}`)
      const blind = oneVOneStateRefusal(s, ctx.now)
      if (blind) return refuse(blind)
      const legal = squadLegal(s, ctx.now)
      if (legal) return refuse(legal)
      // The creator's own seat goes through FoxLeague's join gate after the stake is paid (tournaments.rs: the create
      // leaves the match-fit gate to the creator's later join): the same count as a join.
      const { fit } = elevenAtLock(s, ctx.now)
      if (fit < 11) return refuse(matchFitRefusal(fit, cfg.min_field_condition))
      return needFoxsy(a.stake_foxsy, allow(a.stake_foxsy, { fee: a.stake_foxsy }))
    }

    case 'buy': {
      if (!registered) return refuse('not registered')
      if (a.product === 'condition_recovery' && !s.team) return refuse(TEAM_UNREADABLE)
      if (ctx.pendingShop?.has(a.product)) return refuse(`a ${a.product} payment is still waiting for FoxLeague's confirmation`)
      const prices = cfg.shop_prices_foxsy
      let amount: number
      const facts: Record<string, unknown> = { product: a.product }
      // The wallet's MetaStaking rate (MNT-2, CHN-1): FoxLeague's confirm takes only the list price less it, once on the
      // payment's total. Medicine carries its own rate in its quote and a home stadium has none.
      const shop = s.auth?.shop
      const bp = a.product === 'medicine' || a.product === 'stadium' ? 0 : shopRateBp(shop?.metastaking_discount_bp, cfg, ctx.now)
      if (bp === null) return refuse(SHOP_RATE_UNREAD)
      const servedUnit = (key: string) => (shop?.discounted_prices && typeof shop.discounted_prices === 'object' ? (shop.discounted_prices as Record<string, unknown>)[key] : undefined)
      switch (a.product) {
        case 'condition_recovery': {
          let total = 0
          for (const n of a.player_nonces ?? []) {
            const p = card(s, n)
            if (!p) return refuse(`#${n} is not in the wallet`)
            const held = inAuctionRefusal(p)
            if (held) return refuse(held)
            total += Math.ceil((prices.condition * (100 - p.condition)) / 100)
          }
          if (total <= 0) return refuse('selected cards are already at full condition')
          const unit = servedPriceRefusal(servedUnit('condition_recovery'), shopPrice(prices.condition, bp), 'condition recovery')
          if (unit) return refuse(unit)
          // FoxLeague's recovery buys the points its payment is worth at the wallet's rate (shop_discount.rs full_value_of).
          amount = shopPrice(total, bp)
          facts.player_nonces = a.player_nonces
          break
        }
        case 'xp_booster': {
          // Buying again restarts FoxLeague's 24 h from the new purchase: the hours left are lost. Only a booster
          // about to end may be renewed. An unreadable shop status or expiry is unknown, never "no booster".
          const shop = s.auth?.shop
          if (!shop || typeof shop.xp_booster_active !== 'boolean') return refuse('XP booster status unknown (shop status unavailable)')
          if (shop.xp_booster_active) {
            const until = typeof shop.xp_booster_expires_at === 'string' ? Date.parse(shop.xp_booster_expires_at) : NaN
            if (!Number.isFinite(until)) return refuse('XP booster active, expiry unknown')
            if (until - ctx.now.getTime() > XP_BOOSTER_RENEW_HOURS * 3600_000) return refuse(`XP booster active until ${new Date(until).toISOString()}: another one now would throw away the hours left`)
          }
          // FoxLeague also reads "none active" when its own booster query fails: the agent's own purchase still runs.
          if (ctx.lastBoosterAt) {
            const hours = (ctx.now.getTime() - ctx.lastBoosterAt.getTime()) / 3600_000
            if (hours < 24 - XP_BOOSTER_RENEW_HOURS) return refuse(`an XP booster was bought ${Math.max(0, Math.floor(hours))} h ago: another one now would throw away the hours left`)
          }
          const none = noBoosterFixture(s, ctx.now)
          if (none) return refuse(none)
          // The level's count (owner, 2026-11-06), from the agent's own purchases of the last 7 days.
          const perWeek = ctx.settings.boostersPerWeek
          if (perWeek <= 0) return refuse('no XP booster at this level (Boosters a week is 0)')
          if (typeof ctx.boostersThisWeek !== 'number') return refuse('the XP boosters bought this week could not be counted: not buying blind')
          if (ctx.boostersThisWeek >= perWeek) return refuse(`${perWeek} XP booster${perWeek === 1 ? '' : 's'} a week at this level, ${ctx.boostersThisWeek} bought in the last 7 days`)
          amount = shopPrice(prices.xp_booster, bp)
          const served = servedPriceRefusal(servedUnit('xp_booster'), amount, 'XP booster')
          if (served) return refuse(served)
          break
        }
        case 'training_slot': {
          // The level's count of paid sessions a day and FoxLeague's, those used today and those still banked counted
          // (slotPurchaseRefusal, which the scheduler's in-plan count reads too: R91A-2).
          const t = s.auth?.shop?.training
          if (!t) return refuse('training quota unknown (shop status unavailable)')
          const more = a.quantity ?? 1
          const over = slotPurchaseRefusal(t, more, ctx.settings.paidTrainingPerDay)
          if (over) return refuse(over)
          const unit = servedPriceRefusal(servedUnit('training_slot'), shopPrice(prices.training, bp), 'training slot')
          if (unit) return refuse(unit)
          amount = shopPrice(prices.training * more, bp)
          facts.quantity = a.quantity
          break
        }
        case 'medicine': {
          // One injured card of the wallet, whole days, at FoxLeague's own quote for exactly those days (its confirm
          // quotes again and takes that amount only; anything else comes back whole and costs the gas).
          const n = a.player_nonces?.[0]
          const days = a.quantity
          const p = typeof n === 'number' ? card(s, n) : undefined
          if (!p || typeof days !== 'number') return refuse(`#${n} is not in the wallet`)
          const held = inAuctionRefusal(p)
          if (held) return refuse(held)
          if (!p.injuredUntil) return refuse(`#${n} is not injured`)
          // The level's count (owner, 2026-11-10), in days over all cards, from the agent's own purchases of the last 7 days.
          const perWeek = ctx.settings.medicineDaysPerWeek
          if (!(perWeek > 0)) return refuse('no medicine at this level (Medicine days a week is 0)')
          if (typeof ctx.medicineDaysThisWeek !== 'number' || !Number.isFinite(ctx.medicineDaysThisWeek)) return refuse('the medicine bought this week could not be counted: not buying blind')
          if (ctx.medicineDaysThisWeek + days > perWeek) return refuse(`${perWeek} medicine day${perWeek === 1 ? '' : 's'} a week at this level: ${ctx.medicineDaysThisWeek} bought in the last 7 days leave room for ${Math.max(0, perWeek - ctx.medicineDaysThisWeek)}`)
          const q = ctx.medicineQuote
          if (!q) return refuse(`the medicine quote for #${n} could not be read: not paying blind`)
          const whole = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0
          if (!whole(q.max_days) || !whole(q.price_per_day) || !whole(q.cost_foxsy) || !whole(q.days_paid)) return refuse(`the medicine quote for #${n} could not be read: not paying blind`)
          if (q.max_days < 1) return refuse(`no day of #${n}'s injury is left to save: a third of every injury is always served`)
          if (days > q.max_days) return refuse(`medicine saves #${n} ${q.max_days} day${q.max_days === 1 ? '' : 's'} at most (a third of every injury is always served)`)
          // The quote's cost is the days' full cost less the wallet's MetaStaking rate it carries (MNT-2, CHN-1).
          const rate = shopRateBp(q.discount_bp, cfg, ctx.now)
          if (rate === null) return refuse(SHOP_RATE_UNREAD)
          const full = q.price_per_day * days
          if (q.player_nonce !== n || q.days_paid !== days || q.price_per_day <= 0 || (q.full_cost_foxsy !== undefined && q.full_cost_foxsy !== full) || q.cost_foxsy !== shopPrice(full, rate)) return refuse(`the medicine quote does not match ${days} day${days === 1 ? '' : 's'} at ${q.price_per_day} FOXSY${rate ? ` less ${rate / 100} percent` : ''}: not paying blind`)
          amount = q.cost_foxsy
          facts.player_nonces = [n]
          facts.quantity = days
          break
        }
        case 'stadium': {
          // A bigger stadium for one home match, at FoxLeague's own quote for exactly it (its booking prices the match
          // again and takes that amount only; anything else comes back whole and costs the gas).
          const T = `T${a.tournament_id}`
          const id = a.tournament_match_id
          const seats = a.seats ?? 0
          // The level's limit, in FOXSY over any 7 days, from the agent's own ledger.
          const perWeek = ctx.settings.stadiumFoxsyPerWeek
          if (!(perWeek > 0)) return refuse('no bigger home stadium at this level (Home stadiums a week is 0)')
          if (ctx.stadiumPaid !== false) return refuse(ctx.stadiumPaid ? `you already paid for the stadium of match ${id} (it is booked or that payment is still on its way back)` : `whether the stadium of match ${id} is paid for already could not be read: not paying blind`)
          const d = ctx.tournament
          if (!d?.tournament || d.tournament.id !== a.tournament_id) return refuse(`${T} could not be read: not paying blind`)
          if (d.stadiums === null) return refuse(`${T} is played on neutral ground: it has no stadium to book`)
          const terms = stadiumTerms(d.stadiums)
          if (!terms) return refuse(`the stadium terms of ${T} could not be read: not paying blind`)
          if (!terms.booking_open) return refuse("FoxLeague's stadium booking is not open now")
          const row = Array.isArray(d.matches) ? d.matches.find(m => m?.id === id) : undefined
          if (!row) return refuse(`match ${id} is not in ${T} as FoxLeague shows it now`)
          // Only this team's own list says which side is ours: a name on the page is another player's text.
          if (!s.auth?.upcoming) return refuse('your coming matches could not be read: not paying blind')
          const ours = s.auth.upcoming.matches.find(m => m.tournament_match_id === id && m.tournament_id === a.tournament_id)
          if (!ours || ours.is_home !== true) return refuse(`match ${id} of ${T} is not a coming home match of yours: only the home team books its stadium`)
          if (typeof row.stadium_seats !== 'number' || !Number.isFinite(row.stadium_seats)) return refuse(`the stadium of match ${id} could not be read: not paying blind`)
          if (row.stadium_seats !== terms.free_seats) return refuse(`match ${id}: its stadium is booked already (${seatsText(row.stadium_seats)} seats) and cannot be changed`)
          // The lock: FoxLeague checks it when the booking arrives, after the payment settled.
          const lock = Date.parse(ours.strategy_locks_at)
          if (!Number.isFinite(lock)) return refuse(`match ${id}: its strategy lock could not be read: not paying blind`)
          const left = lock - ctx.now.getTime()
          if (left <= 0 || ours.locked !== false || ours.phase !== 'upcoming') return refuse(`match ${id}: its lineups are locked, its stadium can no longer change`)
          if (left <= BUSY_OPENS_MARGIN_S * 1000) return refuse(`match ${id}: its lineups lock in ${Math.floor(left / 60_000)} min: a payment signed now reaches FoxLeague's booking after it (the price comes back, the gas is lost)`)
          if (row.stadium_booking_open !== true) return refuse(`FoxLeague takes no booking for match ${id} now`)
          const price = stadiumPrice(terms, seats)
          if (price === null) return refuse(`${T} takes ${seatsText(terms.free_seats + terms.step_seats)} to ${seatsText(terms.max_seats)} seats, in steps of ${seatsText(terms.step_seats)}`)
          const q = ctx.stadiumQuote
          if (!q) return refuse('the stadium quote could not be read: not paying blind')
          const one = Array.isArray(q.bookings) && q.bookings.length === 1 ? q.bookings[0] : undefined
          if (one?.tournament_match_id !== id || one?.seats !== seats || one?.price_foxsy !== price || q.total_foxsy !== price) return refuse(`the stadium quote does not match ${seatsText(seats)} seats at ${terms.step_price_foxsy} FOXSY for each ${seatsText(terms.step_seats)} above ${seatsText(terms.free_seats)}: not paying blind`)
          const spent = ctx.stadiumFoxsyThisWeek
          if (typeof spent !== 'number' || !Number.isFinite(spent)) return refuse('what went to home stadiums this week could not be counted: not buying blind')
          if (spent + price > perWeek) return refuse(`${perWeek} FOXSY a week for home stadiums at this level: ${spent} spent in the last 7 days leave ${Math.max(0, perWeek - spent)}, this one costs ${price}`)
          amount = price
          facts.tournament_id = a.tournament_id
          facts.tournament_match_id = id
          facts.seats = seats
          break
        }
        case 'common_pack': {
          if (!cfg.common_pack_available) return refuse(`Common pack unavailable${cfg.common_pack_unavailable_reason ? `: ${cfg.common_pack_unavailable_reason}` : ''}`)
          // FoxLeague's own count for the wallet (GET /api/shop/status; it refuses the confirm of a pack over the quota
          // after the payment settled). A status that failed or an answer without the number is unread, never "some
          // left": the agent's own 7-day count below knows nothing of packs bought in the app (audit 2026-11-11, INTEG-6).
          const left = s.auth?.shop?.common_pack_remaining_this_week
          if (typeof left !== 'number' || !Number.isFinite(left)) return refuse('the Common packs left this week could not be read (the shop status or its weekly quota): not buying blind')
          if (left <= 0) return refuse('weekly Common pack quota used')
          // The level's count (owner, 2026-11-06), from the agent's own purchases of the last 7 days.
          const perWeek = ctx.settings.packsPerWeek
          if (perWeek <= 0) return refuse('no Common packs at this level (Packs a week is 0)')
          if (typeof ctx.packsThisWeek !== 'number') return refuse('the Common packs bought this week could not be counted: not buying blind')
          if (ctx.packsThisWeek >= perWeek) return refuse(`${perWeek} Common pack${perWeek === 1 ? '' : 's'} a week at this level, ${ctx.packsThisWeek} bought in the last 7 days`)
          amount = shopPrice(cfg.common_pack_price_foxsy, bp)
          const served = servedPriceRefusal(shop?.common_pack_discounted_price_foxsy, amount, 'Common pack')
          if (served) return refuse(served)
          break
        }
      }
      if (amount > ctx.settings.maxShopPaymentFoxsy) return refuse(`payment ${amount} FOXSY exceeds the per-action maximum ${ctx.settings.maxShopPaymentFoxsy}`)
      return needFoxsy(amount, allow(amount, { ...facts, amount }))
    }

    case 'fuse': {
      if (!registered) return refuse('not registered')
      if (!s.team) return refuse(TEAM_UNREADABLE)
      const cards = a.player_nonces.map(n => card(s, n))
      const missing = a.player_nonces.filter((_n, i) => !cards[i])
      if (missing.length) return refuse(`${missing.map(n => `#${n}`).join(', ')} not in the wallet`)
      const inputs = cards as PlayerView[]
      const rarity = inputs[0]!.rarity
      if (inputs.some(c => c.rarity !== rarity)) return refuse('all three cards must be the same rarity')
      if (rarity === 'Legendary') return refuse('a Legendary cannot be fused')
      // FoxLeague's fusion switch (fusion_mint): the old fusion until it, the fusion that mints its result from it; none
      // while FoxLeague updates fusion, in the minutes before the switch or when the switch cannot be read.
      const mode = fusionMode(cfg, ctx.now)
      if (mode.mode === 'closed') return refuse(mode.why)
      const mint = mode.mode === 'mint'
      // FoxLeague's match gate of the rarity (2026-10-12): Common 5, Uncommon 15, Rare 45, Epic 135, part really played.
      // From the switch FoxLeague signs the competitive matches the card shows, synced or not.
      const g = matchGate(cfg, rarity)
      const after = afterLeaving(s, a)
      for (const c of inputs) {
        const held = listedRefusal(c)
        if (held) return refuse(held)
        if (c.transferLockedUntil) return refuse(`#${c.nonce} is in a transfer cooldown until ${c.transferLockedUntil}`)
        if (c.fusionReadyAt === 'unknown') return refuse(`#${c.nonce}'s fusion cooldown could not be read: not fusing blind`)
        if (c.fusionReadyAt) return refuse(`#${c.nonce} is in its fusion cooldown until ${c.fusionReadyAt}`)
        // FoxLeague's Fusion tab refuses both; its contract sees neither, and the new card would only inherit them.
        if (c.disciplineUnread) return refuse(`#${c.nonce}'s injury could not be read: not fusing blind`)
        if (c.injuredUntil) return refuse(`#${c.nonce} is injured until ${c.injuredUntil}: an injured card cannot be fused`)
        if (c.suspended) return refuse(`#${c.nonce} is suspended (a yellow card ban to serve): a suspended card cannot be fused`)
        // A ban also lasts a time from the kickoff that gave it (FoxLeague #923; 24 hours since 29 Dec 2026, #983, before that
        // 48): the card stays Suspended until its own `suspended_until` and FoxLeague's Fusion tab, pre-check and prepare
        // refuse it, the ban served or not (BAN48-1).
        if (c.suspendedUntil) return refuse(`#${c.nonce} is suspended until ${c.suspendedUntil}: a card inside the hours of its ban cannot be fused before then`)
        if (inSquad(s, c.nonce) && !squadReplacementLive(cfg, ctx.now)) return refuse(`#${c.nonce} is in the lineup or on the bench: set a squad without it first`)
        if (c.dirty && !mint) return refuse(`#${c.nonce} has unsynced stats: sync first (the contract reads the on-chain match count)`)
        if (c.competitiveMatches < g.floor) return refuse(`#${c.nonce} has played ${c.competitiveMatches} competitive matches; ${aRarity(rarity)} must really play ${g.floor} of its ${g.gate}`)
        if (c.competitiveMatches + c.fusionMatchCredit < g.gate) return refuse(`#${c.nonce} has ${c.competitiveMatches + c.fusionMatchCredit} of the ${g.gate} competitive matches ${aRarity(rarity)} needs for fusion`)
      }
      const short = waitingFitRefusal(s, ctx, 'fusion', p => (a.player_nonces.includes(p.nonce) ? null : p)) ?? waitingElevenRefusal(s, ctx, 'fusion', after)
      if (short) return refuse(short)
      const left = s.players.filter(p => p.listed === false).length - 2
      if (left < 18) return refuse(`fusion would leave ${left} cards; a match needs 18`)
      const stays = openPlacesRefusal(a.player_nonces, after, ctx.now)
      if (stays) return refuse(stays)
      if (mint) {
        const v = mintFusion(a, s, ctx, inputs)
        return v.ok ? needFoxsy(Number(v.facts.fee), v) : v
      }
      // The wallet fusion cooldown and the dirty-card check live in the pre-check: unreadable is no "yes".
      if (ctx.canFuse === null) return refuse('the fusion pre-check is unavailable: not fusing blind')
      if (ctx.canFuse && !ctx.canFuse.can_fuse) return refuse(`FoxLeague says not now: ${canFuseReason(ctx.canFuse)}`)
      const output = `${NEXT_RARITY[RARITY_LEVEL[rarity]]} ${inputs[a.position_of]!.position}`
      if (ctx.fusionPool === 0) return refuse(`no ${output} left in the fusion pool; try later`)
      const fee = cfg.fusion_costs_foxsy?.[RARITY_LEVEL[rarity]]
      if (!fee) return refuse(`fusion cost for ${rarity} unknown`)
      // The level's largest single shop payment holds the fee too (owner's level table, 2026-11-06: Steady's 500 reaches
      // the fees up to 400; grand audit DOCS-1).
      if (fee > ctx.settings.maxShopPaymentFoxsy) return refuse(`a fusion fee of ${fee} FOXSY exceeds the per-action maximum ${ctx.settings.maxShopPaymentFoxsy} (Max shop payment)`)
      return needFoxsy(fee, allow(fee, { fee, nonces: a.player_nonces, positionChoice: a.position_of }, 'play', [`2 cards fewer, one ${output} in their place`]))
    }

    case 'bid': {
      if (!registered) return refuse('not registered')
      if (!cfg.auction_enabled) return refuse('auctions are switched off')
      const au = ctx.auction
      if (!au) return refuse(`#${a.nonce} is not at auction`)
      if (au.endsAt <= ctx.now) return refuse(`the auction of #${a.nonce} has ended`)
      if (au.seller === s.agent.address) return refuse('a seller cannot bid on its own auction')
      if (au.highestBidder === s.agent.address) return refuse('already the top bidder')
      // In atomic units, rounded up to whole FOXSY: a rival's fractional bid or reserve (600.999) never
      // leaves the agent a whole-FOXSY bid just under the contract's minimum.
      const ceilWhole = (x: bigint) => Number((x + 10n ** 18n - 1n) / 10n ** 18n)
      const top = Number(au.highestBid / 10n ** 18n)
      // The raise over a top bid is the contract's setting, served by FoxLeague: never a number of the agent's own.
      const raise = auctionMinRaisePercent(cfg)
      if (au.highestBid !== 0n && raise === null) return refuse('the minimum raise over a top bid could not be read: not bidding blind')
      const minAtomic = au.highestBid === 0n ? au.minPrice : [(au.highestBid * BigInt(100 + raise!) + 99n) / 100n, au.highestBid + 1n].reduce((x, y) => (x > y ? x : y))
      const min = ceilWhole(minAtomic)
      // With a ceiling (P2, audit 2026-11-16): the fresh minimum when it moved past the bid planned, up to the ceiling;
      // every check below holds the bid actually made.
      const bid = a.max_foxsy !== undefined && a.foxsy < min && min <= a.max_foxsy ? min : a.foxsy
      if (bid < min) return refuse(`bid ${bid} FOXSY is below the minimum ${min} (${top ? `top bid ${top} + ${raise} percent` : 'the reserve'})${a.max_foxsy !== undefined ? `, above your ceiling ${a.max_foxsy}` : ''}`)
      if (bid > ctx.settings.maxBidFoxsy) return refuse(`bid ${bid} FOXSY exceeds the per-action maximum ${ctx.settings.maxBidFoxsy}`)
      // Its limit and the build cost both hang on the rarity: unknown, no bid (agent review of PR #21).
      if (!ctx.cardRarity || !Object.hasOwn(RARITY_LEVEL, ctx.cardRarity)) return refuse(`the rarity of #${a.nonce} could not be read: not bidding blind`)
      const limit = rarityBidLimit(ctx.settings, ctx.cardRarity)
      if (limit !== null && bid > limit) return refuse(`bid ${bid} FOXSY is above your limit for ${aRarity(ctx.cardRarity!)} (${limit} FOXSY)`)
      const ceiling = ctx.cardRarity ? auctionCeiling(cfg, ctx.cardRarity) : null
      if (ceiling !== null && bid > ceiling) return refuse(`bid ${bid} FOXSY is above what ${aRarity(ctx.cardRarity)} costs to build yourself (${ceiling} FOXSY: Common packs, fusion fees and the matches and days it takes, at FoxLeague's own prices): building it is cheaper`)
      if ((ctx.priorBids ?? 0) >= MAX_BIDS_PER_AUCTION) return refuse(`already ${MAX_BIDS_PER_AUCTION} bids on #${a.nonce}: no bidding war`)
      if (ctx.cardLock === null) return refuse(`the details of #${a.nonce} could not be read: not bidding blind`)
      const lock = ctx.cardLock?.until
      if (lock && lock.getTime() - ctx.now.getTime() > MAX_INHERITED_LOCK_HOURS * 3600_000) return refuse(`#${a.nonce} carries a transfer lock until ${lock.toISOString()}: it could not play for weeks`)
      // A sale keeps the card's injury. Whether an injured card is worth its price is the plan's call (owner,
      // 2026-11-10), however long it is out; one whose injury cannot be read is not: unknown is not healthy.
      if (ctx.cardLock?.injuryUnread) return refuse(`the injury of #${a.nonce} could not be read: not bidding blind`)
      const hurt = ctx.cardLock?.injuredUntil
      const notes = ['refunded at once if outbid; the card arrives when the auction is settled']
      if (bid > a.foxsy) notes.push(`the minimum moved to ${min} since the plan: bid ${bid}, within your ceiling ${a.max_foxsy}`)
      if (lock && lock > ctx.now) notes.push(`the card carries a transfer lock until ${lock.toISOString()}`)
      if (hurt && hurt > ctx.now) notes.push(`the card is injured until ${hurt.toISOString()}: it plays no match before`)
      return needFoxsy(bid, allow(bid, { nonce: a.nonce, bid }, 'play', notes))
    }

    case 'list_card': {
      if (!registered) return refuse('not registered')
      if (!s.team) return refuse(TEAM_UNREADABLE)
      if (!cfg.auction_enabled) return refuse('auctions are switched off')
      const c = card(s, a.nonce)
      if (!c) return refuse(`#${a.nonce} is not in the wallet`)
      if (c.listed === true) return refuse(`#${a.nonce} is already listed`)
      const held = listedRefusal(c)
      if (held) return refuse(held)
      const after = afterLeaving(s, a)
      if (inSquad(s, a.nonce) && !squadReplacementLive(cfg, ctx.now)) return refuse(`#${a.nonce} is in the lineup or on the bench: set a squad without it first`)
      if (s.players.filter(p => p.listed === false).length - 1 < 18) return refuse('listing would leave fewer than 18 cards; a match needs 18')
      const stays = openPlacesRefusal([a.nonce], after, ctx.now)
      if (stays) return refuse(stays)
      const short = waitingFitRefusal(s, ctx, 'listing', p => (p.nonce === a.nonce ? { ...p, listed: true } : p)) ?? waitingElevenRefusal(s, ctx, 'listing', after)
      if (short) return refuse(short)
      if (c.dirty) return refuse(`#${a.nonce} has unsynced stats: sync first (the contract reads the on-chain match count)`)
      const gate = matchGate(cfg, c.rarity)
      if (c.competitiveMatches < gate.floor || c.competitiveMatches + c.fusionMatchCredit < gate.gate) {
        return refuse(`#${a.nonce} needs ${gate.gate} competitive matches, ${gate.floor} of them played, to be listed (${aRarity(c.rarity)}); it has ${c.competitiveMatches} played${c.fusionMatchCredit ? ` + ${c.fusionMatchCredit} waived` : ''}`)
      }
      const platformMin = cfg.marketplace_min_list_price_foxsy ?? 500
      if (a.reserve_foxsy < platformMin) return refuse(`reserve below the platform minimum of ${platformMin} FOXSY`)
      const rarityMin = MIN_RESERVE_FOXSY[c.rarity] ?? platformMin
      if (a.reserve_foxsy < rarityMin) return refuse(`reserve ${a.reserve_foxsy} is under the ${c.rarity} minimum of ${rarityMin} FOXSY`)
      const rank = s.players.filter(p => p.listed === false).sort((x, y) => y.syncedTotal - x.syncedTotal).findIndex(p => p.nonce === a.nonce)
      if (rank >= 0 && rank < CORE_CARDS) return refuse(`#${a.nonce} is among the ${CORE_CARDS} strongest cards: the agent sells only spares`)
      if (ctx.floorPrice === null) return refuse('the marketplace floor is unavailable: not listing blind')
      if (ctx.floorPrice && a.reserve_foxsy < ctx.floorPrice) return refuse(`reserve ${a.reserve_foxsy} is under the ${c.rarity} floor of ${ctx.floorPrice}: the agent does not sell below the market`)
      if (ctx.canList === null) return refuse('the listing pre-check is unavailable: not listing blind')
      if (ctx.canList && !ctx.canList.can_list) return refuse(`FoxLeague says not now: ${ctx.canList.reason ?? (ctx.canList.can_relist_at ? `relist cooldown until ${ctx.canList.can_relist_at}` : 'not listable')}`)
      return allow(0, { nonce: a.nonce, reserve: a.reserve_foxsy }, 'play', ['a 24-hour auction; the seller pays 10 percent of the winning bid; unsold, the card comes back'])
    }

    case 'fusion_cooldown_waiver':
    case 'fusion_match_waiver': {
      if (!registered) return refuse('not registered')
      if (!s.team) return refuse(TEAM_UNREADABLE)
      const c = card(s, a.nonce)
      if (!c) return refuse(`#${a.nonce} is not in the wallet`)
      const held = inAuctionRefusal(c)
      if (held) return refuse(held)
      // Only for a fusion that can really happen: otherwise the FOXSY buys nothing. A Legendary is never fused, but
      // FoxLeague sells its match waiver for the listing gate (405, 135 played): bought only for a card the agent
      // would list (audit C1, 2026-10-23). Its cooldown waiver still buys nothing.
      const forListing = a.type === 'fusion_match_waiver' && c.rarity === 'Legendary'
      const blocked = forListing ? listingBlocked(s, c) : fusionBlocked(s, c)
      if (blocked) return refuse(forListing ? `#${a.nonce} is not a card the agent would list (${blocked}): a waiver would be wasted` : `no fusion is possible with #${a.nonce} yet (${blocked}): a waiver would be wasted`)
      const purpose = forListing ? 'listing' : 'fusion'
      let costAtomic: bigint
      const notes: string[] = []
      const extra: Record<string, unknown> = {}
      if (a.type === 'fusion_cooldown_waiver') {
        if (!c.fusionReadyAt) return refuse(`#${a.nonce} has no fusion cooldown running`)
        // The day the quote drops is read from the cooldown's end: unread, the waiver could revert and its gas be lost.
        if (c.fusionReadyAt === 'unknown') return refuse(`#${a.nonce}'s fusion cooldown could not be read: no waiver bought blind`)
        const q = ctx.cooldownQuote
        if (!q) return refuse(`the cooldown waiver quote for #${a.nonce} could not be read`)
        if (q.days <= 0 || q.costAtomic <= 0n) return refuse(`nothing to waive on #${a.nonce}: its cooldown is at the 3-day floor already`)
        // Since 2026-10-12 some of the days can be bought: the ready time moves that many days earlier.
        if (a.days !== undefined && a.days > q.days) return refuse(`#${a.nonce} has ${q.days} day${q.days > 1 ? 's' : ''} above the 3-day floor to waive, not ${a.days}`)
        let days = a.days ?? q.days
        // The contract quotes ceil((readyAt - now - floor) / 1 day) at its block and takes exactly days x price, never
        // more days than it quotes then: when the quoted days drop by one before the block, all of them revert and the
        // gas is lost (CHN-U4). So close to that moment one day less is bought, named, which holds on either side of it:
        // before it by the agent's clock, and just after it, when the quote came from a block a little behind (R2M-2).
        const drop = waiverDayDropsInMs(c.fusionReadyAt, cfg, q.days, ctx.now)
        if (drop !== null && Math.abs(drop) <= WAIVER_DAY_MARGIN_MS && days === q.days) {
          if (q.days <= 1) {
            return refuse(drop > 0
              ? `#${a.nonce}'s last waivable day ends in ${Math.max(1, Math.ceil(drop / 60_000))} minutes: a waiver now could reach the chain after it and revert`
              : `#${a.nonce}'s last waivable day ended by the agent's clock after its quote was read: a waiver now would revert`)
          }
          days = q.days - 1
        }
        costAtomic = (q.costAtomic / BigInt(q.days)) * BigInt(days)
        if (days < q.days) extra.days = days
        notes.push(days === q.days ? `#${a.nonce} ready for fusion ${q.days} day${q.days > 1 ? 's' : ''} sooner (3 days left)` : `#${a.nonce} ready for fusion ${days} of its ${q.days} waivable days sooner`)
      } else {
        const g = matchGate(cfg, c.rarity)
        if (!g.waiver) return refuse(`${aRarity(c.rarity)} has no match waiver: its ${g.gate} competitive matches must really be played`)
        // The quote counts the matches on chain: unsynced ones would be bought again. Sync first.
        if (c.dirty) return refuse(`#${a.nonce} has unsynced stats: sync first, its unsynced matches may already cover part of the ${g.gate}`)
        const q = ctx.matchQuote
        if (!q) return refuse(`the match waiver quote for #${a.nonce} could not be read`)
        if (c.competitiveMatches > q.chain_played) return refuse(`#${a.nonce} has ${c.competitiveMatches - q.chain_played} competitive matches not on chain yet: sync first`)
        // The quote names the gate the contract holds this card to; the config's row is the fallback.
        const minMatches = q.gate ?? g.gate
        const floor = q.floor ?? g.floor
        if (q.chain_played < floor) return refuse(`#${a.nonce} has really played ${q.chain_played} competitive matches on chain; ${aRarity(c.rarity)} must play ${floor} before credit can be bought`)
        const needed = minMatches - q.chain_played - q.credit
        if (needed <= 0) return refuse(`#${a.nonce} already has the ${minMatches} matches ${purpose} needs`)
        if (ctx.piece) {
          const target = Math.min(needed, q.max_purchasable)
          if (ctx.piece.index === 1 && ctx.piece.of * a.matches !== target) return refuse(`#${a.nonce} needs exactly ${target} to reach ${minMatches}: the pieces would buy ${ctx.piece.of * a.matches}`)
          if (a.matches < 1 || a.matches > target) return refuse(`#${a.nonce} can take 1 to ${target} more matches, not ${a.matches}`)
        } else if (a.matches !== Math.min(needed, q.max_purchasable)) {
          return refuse(needed > q.max_purchasable
            ? `#${a.nonce} needs ${needed} more but only ${q.max_purchasable} can be bought: play more matches first`
            : `#${a.nonce} needs exactly ${needed} to reach ${minMatches}: buy that many, not ${a.matches}`)
        }
        if (needed > q.max_purchasable) return refuse(`#${a.nonce} needs ${needed} more but only ${q.max_purchasable} can be bought: play more matches first`)
        costAtomic = BigInt(q.price_wei) * BigInt(a.matches)
        extra.matches = a.matches
        notes.push(a.matches === needed ? `#${a.nonce} reaches ${minMatches} competitive matches for ${purpose}` : `#${a.nonce} +${a.matches} toward the ${minMatches} matches for ${purpose} (${needed - a.matches} to go)`)
      }
      const whole = Number(costAtomic / 10n ** 18n)
      // The first piece of a split waiver answers for the whole group, as the unsplit action would.
      const groupWhole = ctx.piece?.index === 1 ? whole * ctx.piece.of : whole
      if (groupWhole > ctx.settings.maxShopPaymentFoxsy) return refuse(`${groupWhole} FOXSY exceeds the per-action maximum ${ctx.settings.maxShopPaymentFoxsy} (Max shop payment)`)
      return needFoxsy(whole, allow(costAtomic, { costAtomic, nonce: a.nonce, ...extra }, 'play', notes))
    }

    case 'cancel_listing': {
      const au = ctx.auction
      if (!au) return refuse(`#${a.nonce} is not at auction`)
      if (au.seller !== s.agent.address) return refuse(`#${a.nonce} is not this agent's auction`)
      if (au.highestBid > 0n) return refuse('the auction has bids and cannot be cancelled')
      return allow(0, { nonce: a.nonce })
    }

    case 'claim_refund': {
      const d = ctx.tournament
      if (!d) return refuse(`tournament T${a.tournament_id} not found`)
      if (d.tournament.status !== 'cancelled' && d.tournament.status !== 'completed') return refuse(`T${a.tournament_id} is ${d.tournament.status}: refunds open only when cancelled or completed`)
      if (ctx.entryAmount === 0n) return refuse(`no escrow of ours left in T${a.tournament_id} (getEntryAmount = 0)`)
      return allow(0, { scId: d.tournament.sc_tournament_id ?? d.tournament.id })
    }
  }
}
