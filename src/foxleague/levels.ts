// FoxLeague's switches of the competition levels, the organizer fees, the leave lock, the yellow card bans with
// the injuries, the fusion that mints its result and the replacement of a missing card, as /api/config serves them.
// No block (an older backend) is the rules of before: FoxLeague itself refuses what it no longer takes, before anything
// is paid. A config read just before a switch says `live: false`, so the moment it names counts too.

import type { FoxConfig } from './types.ts'

const passed = (from: string | null | undefined, now: Date): boolean => {
  const at = from ? Date.parse(from) : NaN
  return Number.isFinite(at) && at <= now.getTime()
}

/** Ranked costs a ticket, paid Bronze earns, XP and ELO go by level. */
export function levelsLive(cfg: FoxConfig | null | undefined, now: Date): boolean {
  const c = cfg?.competition_levels
  return Boolean(c) && (c!.live === true || passed(c!.live_from, now))
}

/**
 * A paid Bronze earns XP, ELO and a competitive match once the levels are live; a private one (an invite list) only
 * while FoxLeague serves `private_bronze_earns: true` (competition_levels.rs level_of). An unread flag, or a
 * tournament whose privacy was not read, is no.
 */
export function paidBronzeEarns(cfg: FoxConfig | null | undefined, now: Date, isPrivate: boolean | undefined): boolean {
  return levelsLive(cfg, now) && (isPrivate === false || cfg?.competition_levels?.private_bronze_earns === true)
}

/** A tournament's organizer pays a calendar deposit and, on an invite list, a private fee. */
export function organizerFeesLive(cfg: FoxConfig | null | undefined, now: Date): boolean {
  const c = cfg?.organizer_fees
  return Boolean(c) && (c!.live === true || passed(c!.live_from, now))
}

/** A team may leave only if the tournament keeps its minimum. */
export function leaveLockLive(cfg: FoxConfig | null | undefined): boolean {
  return cfg?.tournament_defaults?.leave_lock_live === true
}

/**
 * Yellow card bans and injuries count (FoxLeague's `card_bans`, one switch for both). From then every card's answer
 * carries its injury and its ban: one left out is unknown, never healthy.
 */
export function cardBansLive(cfg: FoxConfig | null | undefined, now: Date): boolean {
  const c = cfg?.card_bans
  return Boolean(c) && (c!.live === true || passed(c!.live_from, now))
}

/**
 * A ban can carry a time (FoxLeague #923, 21 Dec 2026): a ban made by a match that kicks off from
 * `card_bans.ban_min_hours_live_from` lasts at least `ban_min_hours` from that kickoff; from that moment every card's
 * answer carries its `suspended_until`. The other hours from a second moment (`ban_min_hours_next`, #983) change only
 * that time. No block or no moment (an older backend or the rule off) is no time; a moment that is no time is unknown,
 * so it counts as passed: a card's time left out is then unknown, never "none".
 */
export function banTimeLive(cfg: Pick<FoxConfig, 'card_bans'> | null | undefined, now: Date): boolean {
  const from: unknown = cfg?.card_bans?.ban_min_hours_live_from
  if (from === null || from === undefined) return false
  return typeof from !== 'string' || !Number.isFinite(Date.parse(from)) || passed(from, now)
}

/**
 * The MetaStaking Shop discount (FoxLeague's `metastaking_discount`): from its switch a wallet with FOXSY in MetaStaking
 * pays less in the Shop and FoxLeague's confirm takes only that wallet's price, so the rate must be read before paying.
 * No block (an older backend), or one switched off with no time set: every wallet pays the list price. A block that
 * cannot be read is no "off": unknown is not false.
 */
export function shopDiscountLive(cfg: FoxConfig | null | undefined, now: Date): boolean {
  const c = cfg?.metastaking_discount as { live?: unknown; live_from?: unknown } | null | undefined
  if (c === undefined || c === null) return false
  if (typeof c !== 'object' || typeof c.live !== 'boolean') return true
  if (c.live) return true
  if (c.live_from === null || c.live_from === undefined) return false
  return typeof c.live_from !== 'string' || !Number.isFinite(Date.parse(c.live_from)) || passed(c.live_from, now)
}

/**
 * The MetaStaking switch read and off: the block FoxLeague serves says `live: false` with no time, or a time still ahead.
 * FoxLeague's confirm then takes the full price only (shop_discount.rs `current`: before the switch the rate is 0), so a
 * rate served meanwhile is not paid by (R75A-1). No block or one that cannot be read is not this: unknown is not off.
 */
export function shopDiscountOff(cfg: FoxConfig | null | undefined, now: Date): boolean {
  const c = cfg?.metastaking_discount as { live?: unknown; live_from?: unknown } | null | undefined
  if (!c || typeof c !== 'object' || c.live !== false) return false
  if (c.live_from === null || c.live_from === undefined) return true
  return typeof c.live_from === 'string' && Number.isFinite(Date.parse(c.live_from)) && !passed(c.live_from, now)
}

/** The ELO pair cap governs (FoxLeague's `elo_pair_cap`): a meeting past its number a game day moves no ELO. */
export function eloPairCapLive(cfg: FoxConfig | null | undefined, now: Date): boolean {
  const c = cfg?.elo_pair_cap
  return Boolean(c) && (c!.live === true || passed(c!.live_from, now))
}

/**
 * FoxLeague's referral programme is open (its `referral` switch, Invite Friends): a fact for the plan only. The agents
 * take no part in it whatever it says (owner, 2026-11-19), so nothing of the executor reads it.
 */
export function referralLive(cfg: FoxConfig | null | undefined, now: Date): boolean {
  const c = cfg?.referral
  return Boolean(c) && (c!.live === true || passed(c!.live_from, now))
}

/**
 * FoxLeague puts another card in the place of one of the saved 18 that is in an auction at a lock or left for good, while 18
 * cards of the wallet are outside auctions (its `squad_replacement`, #980 and #993, mainnet since 2027-01-01T14:00:00Z).
 * It lets the agent do more, so only FoxLeague's own word, read now, counts (SQUAD-REPL-2): `live: true` with a moment
 * that has passed or none. No block, `live: false` after its moment too, a moment still ahead or anything unreadable is
 * no: the agent then keeps every card of its 18 out of an auction and a fusion, as before the switch.
 */
export function squadReplacementLive(cfg: FoxConfig | null | undefined, at: Date): boolean {
  const c = cfg?.squad_replacement as { live?: unknown; live_from?: unknown } | null | undefined
  if (!c || typeof c !== 'object' || c.live !== true) return false
  return c.live_from === null || c.live_from === undefined || (typeof c.live_from === 'string' && passed(c.live_from, at))
}

/** How near FoxLeague's fusion switch the old fusion stops: one sent then could reach the chain after it. */
export const FUSION_SWITCH_MARGIN_MS = 10 * 60_000

/**
 * Which fusion FoxLeague runs now (its `fusion_mint` switch): `pool`, the old fusion, a card drawn from the contract's
 * pool (`liveFrom`: when that ends, null when no switch is set); `mint`, the fusion that mints its result, prepared by
 * FoxLeague (from `live_from` the contract refuses the old one); `closed`, no fusion now (`why`): FoxLeague says fusion
 * is being updated, the switch is less than FUSION_SWITCH_MARGIN_MS away or the block cannot be read. Unknown is not
 * the old fusion: FoxLeague serves the block on mainnet since 2026-11-13, and one that is not exactly it closes fusion.
 */
export type FusionMode = { mode: 'pool'; liveFrom: string | null } | { mode: 'mint'; liveFrom: string | null } | { mode: 'closed'; why: string }

export function fusionMode(cfg: FoxConfig | null | undefined, now: Date): FusionMode {
  const f = cfg?.fusion_mint as { live?: unknown; live_from?: unknown; paused?: unknown } | null | undefined
  const unread: FusionMode = { mode: 'closed', why: "whether FoxLeague's fusion draws from the pool or mints a new card could not be read (its fusion_mint setting): not fusing blind" }
  if (!f || typeof f !== 'object' || typeof f.live !== 'boolean' || typeof f.paused !== 'boolean') return unread
  if (f.live_from !== null && f.live_from !== undefined && (typeof f.live_from !== 'string' || !Number.isFinite(Date.parse(f.live_from)))) return unread
  const liveFrom = (f.live_from as string | null | undefined) ?? null
  if (f.paused) return { mode: 'closed', why: 'FoxLeague says fusion is being updated: no fusion can be made right now' }
  if (f.live || passed(liveFrom, now)) return { mode: 'mint', liveFrom }
  if (liveFrom && Date.parse(liveFrom) - now.getTime() < FUSION_SWITCH_MARGIN_MS) {
    return { mode: 'closed', why: `FoxLeague's fusion changes at ${liveFrom}: no fusion in the last ${FUSION_SWITCH_MARGIN_MS / 60_000} minutes before it (an old fusion sent now could reach the chain after the switch and be refused there)` }
  }
  return { mode: 'pool', liveFrom }
}
