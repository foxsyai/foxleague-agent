// Proposals instead of signing (plan of 2026-12-12, section 5.4). A hosted plan signs nothing: each planned action is
// checked by the same rules and caps a self-hosted executor applies (rules.ts checkAction, budget.ts capRefusal), with
// FoxLeague's fixed settings (settings.ts), and becomes a proposal with a price and an expiry, or a refusal in the
// executor's own words. The expiry is the earliest of the action's deadline less 5 minutes (the executor's own margin),
// the next game-day reset for an item counted per game day, and two ticks after its plan. A deadline the snapshot
// cannot read gives no proposal (unknown is not none), nor does one within 5 minutes. A swap or a registration is
// never a hosted team's, nor is buying a ranked ticket (decision D29: the Shop is off the agent token and a ticket is
// no paid kind of the tray). A signed proposal is only ever of a kind the backend takes as paid (BACKEND_PAID_KINDS):
// one other refused proposal made the backend refuse the whole plan (tier5-agent-4). A move without a transaction that
// uses up a good the player bought (a held ranked ticket, a banked paid training slot) names it (`uses`): it waits for
// the player's own tap, never auto-approve (crafted-6). FoxLeague's backend checks each proposal again on fresh state
// before the player signs.

import type { Action, ActionType, PlannedAction } from '../executor/actions.ts'
import { checkAction, type RulesContext } from '../executor/rules.ts'
import { actionDeadline } from '../executor/deadlines.ts'
import { capRefusal, costUsd, type BudgetView, type Prices } from '../executor/budget.ts'
import type { AgentSnapshot } from '../snapshot/snapshot.ts'
import type { AgentSettings } from '../store/settings.ts'
import type { SpendCategory } from '../store/db.ts'
import { formatAtomic } from '../util/encoding.ts'
import { HOSTED } from './constants.ts'
import { fixedHosted } from './settings.ts'

/** A proposal expires at least this long before its action's deadline: the player's signature and the relay take time. */
export const EXPIRY_MARGIN_MS = 5 * 60_000

/** Actions a hosted team never makes: the player registers in the app, and a hosted plan never trades FOXSY. */
export const NOT_HOSTED: ReadonlySet<ActionType> = new Set<ActionType>(['swap_egld_for_foxsy', 'register'])

/** Actions that are a transaction the player signs, whatever they cost (the rest are free moves on the agent token). */
export const SIGNED: ReadonlySet<ActionType> = new Set<ActionType>(['sync', 'buy', 'claim_refund', 'fuse', 'bid', 'list_card', 'cancel_listing', 'fusion_cooldown_waiver', 'fusion_match_waiver', 'create_challenge', 'create_tournament'])

/**
 * The kinds FoxLeague's backend takes as a paid proposal (next-foxleague, backend/src/agent/limits.rs `spend_of`):
 * every other paid kind is refused by POST /api/agent/host/plans. A paid join is the one kind signed only with a fee.
 */
export const BACKEND_PAID_KINDS: ReadonlySet<ActionType> = new Set<ActionType>([...SIGNED, 'join_tournament'])

/**
 * Medicine stays out of a hosted team's plans until Tier 5's allowances exist (decision D29, the open point of A-2's D9):
 * the backend's tray takes any `buy` as a paid kind, so the host itself leaves it out. The player buys medicine in the
 * Shop of the app. A ranked ticket is never bought either (the ranked start that would buy one is refused below).
 */
export const MEDICINE_REFUSAL = 'medicine is not proposed for a team FoxLeague hosts until Tier 5\'s allowances exist (decision D29): the owner buys it in the Shop of the app'

/** Whether an action is counted per game day (FoxLeague's daily allowances): its proposal ends at the next reset. */
function perGameDay(a: Action): boolean {
  return a.type === 'play_match' || a.type === 'train' || (a.type === 'buy' && a.product === 'training_slot')
}

/** The next game-day reset after `now`, in ms. */
export function nextResetMs(now: Date, resetHourUtc: number): number {
  const at = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), resetHourUtc)
  return at > now.getTime() ? at : at + 86_400_000
}

/** A good the player bought with FOXSY that a move without a transaction uses up (crafted-6). */
export type BoughtGood = 'ranked_ticket' | 'training_slot'

export interface Proposal {
  action: Action
  reason: string
  /** A transaction the player signs; false for a move without one (a tap, or auto-approve when `uses` is null). */
  signed: boolean
  /**
   * The bought good a move without a transaction uses up (a held ranked ticket, a banked paid training slot): it waits
   * for the player's own tap and is never auto-approved. null for every other proposal.
   */
  uses: BoughtGood | null
  /** FOXSY (atomic) it pays out of the player's wallet; the network fee is FoxLeague's relayer's. */
  priceFoxsy: bigint
  usd: number
  category: SpendCategory
  createdAt: Date
  expiresAt: Date
  /** What set the expiry. */
  expiry: 'deadline' | 'game day' | 'two ticks'
  /** Any other team can make it pointless at any moment (taking an open 1v1, an invitation): told to the player at once. */
  urgent: boolean
}

export type Proposed = { ok: true; proposal: Proposal } | { ok: false; action: Action; reason: string; refusal: string }

export interface ProposeInput {
  /** The snapshot the plan was made from. */
  snapshot: AgentSnapshot
  settings: AgentSettings
  /** The team's budget as FoxLeague's ledger holds it. */
  view: BudgetView
  /** USD prices; null when unread (nothing paid is proposed then). */
  prices: Prices | null
  /** When the plan was made, and now. */
  planAt: Date
  now: Date
  /** The fresh details the rules need for an action (a tournament, an auction, a quote), read by the host. */
  rules: (a: Action) => Omit<RulesContext, 'settings' | 'now'>
  /**
   * Set while the team's spend this game day and month cannot be read: why nothing that pays FOXSY is proposed (unknown
   * is not zero; the caps cannot be applied to an unread spend). Free moves are proposed as usual.
   */
  paidRefusal?: string
}

const hm = (ms: number) => `${new Date(ms).toISOString().slice(0, 16).replace('T', ' ')} UTC`

/** The snapshot with `sessions` more training sessions of the game day used, `slots` of them on banked paid slots. */
function afterTraining(s: AgentSnapshot, sessions: number, slots: number): AgentSnapshot {
  const t = s.auth?.shop?.training
  if (!t || !sessions) return s
  return { ...s, auth: { ...s.auth!, shop: { ...s.auth!.shop!, training: { ...t, used_today: t.used_today + sessions, slots_banked: t.slots_banked - slots } } } }
}

/**
 * The plan's actions as proposals or refusals, in its order. Each paid proposal counts against the caps of the next;
 * each training session and ranked start counts against the free sessions, the banked slots and the tickets of the
 * next (one snapshot serves the whole plan, and the self-hosted executor reads a fresh one before each action).
 */
export function proposePlan(actions: PlannedAction[], input: ProposeInput): Proposed[] {
  const settings = fixedHosted(input.settings)
  const now = input.now.getTime()
  let view = input.view
  let sessions = 0
  let slots = 0
  let tickets = 0
  const out: Proposed[] = []
  for (const { action, reason } of actions) {
    const refuse = (refusal: string): void => {
      out.push({ ok: false, action, reason, refusal })
    }
    if (NOT_HOSTED.has(action.type)) {
      refuse(`${action.type} is not an action of a team FoxLeague hosts`)
      continue
    }
    if (action.type === 'buy' && action.product === 'medicine') {
      refuse(MEDICINE_REFUSAL)
      continue
    }
    // A kind that is always a transaction needs no fresh read to be refused while the spend is unread.
    if (input.paidRefusal && SIGNED.has(action.type)) {
      refuse(input.paidRefusal)
      continue
    }
    const snapshot = action.type === 'train' ? afterTraining(input.snapshot, sessions, slots) : input.snapshot
    const ctx = input.rules(action)
    const ticket = action.type === 'play_match' && ctx.rankedTicket && tickets ? { ...ctx.rankedTicket, tickets: Math.max(0, ctx.rankedTicket.tickets - tickets) } : ctx.rankedTicket
    const verdict = checkAction(action, snapshot, { ...ctx, rankedTicket: ticket, settings, now: input.now } as RulesContext)
    if (!verdict.ok) {
      refuse(verdict.refusal ?? 'refused')
      continue
    }
    // A ranked game whose ticket would be bought first: the self-hosted executor pays it, a hosted team never does.
    if (action.type === 'play_match' && verdict.facts.ticket === 'buy') {
      refuse('no ranked ticket held: a team FoxLeague hosts buys none (the owner buys tickets in the Shop of the app; the next plan can use one)')
      continue
    }
    const signed = SIGNED.has(action.type) || verdict.foxsy > 0n
    if (signed && input.paidRefusal) {
      refuse(input.paidRefusal)
      continue
    }
    if (signed && !BACKEND_PAID_KINDS.has(action.type)) {
      refuse(`${action.type} would pay ${formatAtomic(verdict.foxsy, 2)} FOXSY: never a paid proposal of a team FoxLeague hosts`)
      continue
    }
    // The expiry: the earliest of what bounds it.
    const bounds: { at: number; why: Proposal['expiry'] }[] = []
    const deadline = actionDeadline(action, input.snapshot)
    if (deadline === 'unread') {
      refuse('its deadline could not be read from the snapshot (unknown is not none): no proposal, the next plan reads it again')
      continue
    }
    if (typeof deadline === 'number') {
      if (deadline - EXPIRY_MARGIN_MS <= now) {
        refuse(`its deadline ${hm(deadline)} is within 5 minutes: no proposal, it could not be signed in time`)
        continue
      }
      bounds.push({ at: deadline - EXPIRY_MARGIN_MS, why: 'deadline' })
    }
    if (perGameDay(action)) bounds.push({ at: nextResetMs(input.now, input.snapshot.gameDay.resetHourUtc), why: 'game day' })
    bounds.push({ at: input.planAt.getTime() + 2 * HOSTED.tickMinutes * 60_000, why: 'two ticks' })
    const first = bounds.reduce((a, b) => (b.at < a.at ? b : a))
    if (first.at <= now) {
      refuse(`its plan is older than two ticks (${hm(input.planAt.getTime())}): no proposal`)
      continue
    }
    // The caps, as the executor holds a payment to them: the USD value of the FOXSY at the valuation price.
    let usd = 0
    if (verdict.foxsy > 0n) {
      if (!input.prices) {
        refuse('prices unavailable, refusing to spend without a USD value')
        continue
      }
      usd = costUsd(verdict.foxsy, 0n, input.prices)
      const cap = capRefusal(view, verdict.category, usd)
      if (cap) {
        refuse(cap)
        continue
      }
      view = { ...view, spentTodayUsd: view.spentTodayUsd + usd, remainingTodayUsd: Math.max(0, view.remainingTodayUsd - usd), spentMonthUsd: view.spentMonthUsd + usd, remainingMonthUsd: Math.max(0, view.remainingMonthUsd - usd) }
    }
    // A move without a transaction that uses up a good bought with FOXSY waits for the player's own tap (crafted-6).
    const uses: BoughtGood | null = signed ? null : action.type === 'play_match' && verdict.facts.ticket === 'held' ? 'ranked_ticket' : action.type === 'train' && verdict.facts.usesPaidSlot === true ? 'training_slot' : null
    if (action.type === 'train') sessions++
    if (uses === 'training_slot') slots++
    if (uses === 'ranked_ticket') tickets++
    out.push({
      ok: true,
      proposal: {
        action,
        reason,
        signed,
        uses,
        priceFoxsy: verdict.foxsy,
        usd,
        category: verdict.category,
        createdAt: input.now,
        expiresAt: new Date(first.at),
        expiry: first.why,
        urgent: deadline === 'now',
      },
    })
  }
  return out
}
