// The bodies the host sends to FoxLeague's backend (next-foxleague backend/src/routes/agent_host.rs: PlanBody with
// NewProposal for POST /api/agent/host/plans, UsageBody for POST /api/agent/host/usage), made from the host's own
// reports (grand audit 2026-12-13, tier5-agent-14). The units differ: the host counts FOXSY in atomic units, an expiry
// as a time and the AI cost in USD; the backend takes whole FOXSY, minutes from the post and micro-USD. The backend
// refuses a whole plan for one proposal it would not write, so a proposal it would refuse never goes: it stays out
// with its reason (`left`). The shapes are pinned by test/hosted/backend-bodies.json, which the backend's tests read.

import type { Action, ActionType } from '../executor/actions.ts'
import { cut } from '../util/text.ts'
import type { PlanReport, UsageReport } from './host.ts'
import { BACKEND_PAID_KINDS, type BoughtGood } from './proposals.ts'

/** The backend's bounds of a plan (agent_host.rs): proposals a plan, minutes a proposal, characters of its texts. */
export const PLAN_PROPOSALS_MAX = 20
export const PROPOSAL_TTL_MAX_MINUTES = 48 * 60
const REASON_MAX_CHARS = 1_000
const SUMMARY_MAX_CHARS = 4_000

const ONE_FOXSY = 10n ** 18n

/** One proposal as the backend writes it (NewProposal). */
export interface NewProposalBody {
  action: Action
  reason: string
  paid: boolean
  /** Whole FOXSY, 0 for a free move. */
  price_foxsy: number
  urgent: boolean
  /** Minutes from the post, 1 to 2,880. */
  expires_in_minutes: number
  /** The bought good a move without a transaction uses up: it waits for the player's own tap, never auto-approve. */
  uses: BoughtGood | null
}

export interface PlanBody {
  user_id: number
  summary: string
  usage_id: number | null
  proposals: NewProposalBody[]
  /** The open proposals this plan withdraws: none yet (the host keeps no list of them). */
  withdraw: number[]
}

export interface UsageBody {
  user_id: number
  kind: 'plan' | 'chat'
  model: string
  effort: string
  input_tokens: number
  output_tokens: number
  cache_read_tokens: number
  cache_write_tokens: number
  usd_micro: number
}

/** The body of a plan posted at `now`, and the proposals left out of it with the reason. */
export function planBody(userId: number, r: PlanReport, now: Date): { body: PlanBody; left: { action: Action; why: string }[] } {
  const proposals: NewProposalBody[] = []
  const left: { action: Action; why: string }[] = []
  for (const p of r.proposals) {
    const leave = (why: string): void => {
      left.push({ action: p.action, why })
    }
    const minutes = Math.floor((p.expiresAt.getTime() - now.getTime()) / 60_000)
    if (!(minutes >= 1)) {
      leave('it ends within a minute of the post: the backend takes 1 minute to 48 hours')
      continue
    }
    if (p.signed && !BACKEND_PAID_KINDS.has(p.action.type as ActionType)) {
      leave(`${p.action.type} is never a paid proposal of the backend`)
      continue
    }
    if (!p.signed && p.priceFoxsy !== 0n) {
      leave('a free move names no price')
      continue
    }
    // Rounded up: the backend's fresh check holds the transaction's FOXSY to at most this price.
    const whole = p.priceFoxsy / ONE_FOXSY + (p.priceFoxsy % ONE_FOXSY > 0n ? 1n : 0n)
    if (p.priceFoxsy < 0n || whole > BigInt(Number.MAX_SAFE_INTEGER)) {
      leave('its price cannot be written in whole FOXSY')
      continue
    }
    if (proposals.length >= PLAN_PROPOSALS_MAX) {
      leave(`a plan carries at most ${PLAN_PROPOSALS_MAX} proposals`)
      continue
    }
    // The backend takes 1 to 1,000 characters; cut counts UTF-16 units, never fewer than the characters.
    const reason = cut(p.reason.trim(), REASON_MAX_CHARS).trim() || `${p.action.type} (the plan gave no reason)`
    proposals.push({ action: p.action, reason, paid: p.signed, price_foxsy: Number(whole), urgent: p.urgent, expires_in_minutes: Math.min(minutes, PROPOSAL_TTL_MAX_MINUTES), uses: p.uses })
  }
  return { body: { user_id: userId, summary: cut(r.summary, SUMMARY_MAX_CHARS), usage_id: r.usageId, proposals, withdraw: [] }, left }
}

/** The body of one metered AI call. A cost that is no number is unknown, never zero: throws. */
export function usageBody(userId: number, u: UsageReport): UsageBody {
  const count = (n: number) => (Number.isFinite(n) && n > 0 ? Math.round(n) : 0)
  if (!Number.isFinite(u.usd) || u.usd < 0) throw new Error(`the AI cost of the call is unknown (${u.usd}): not recorded as zero`)
  return {
    user_id: userId,
    kind: u.kind,
    model: u.model,
    effort: u.effort,
    input_tokens: count(u.inputTokens),
    output_tokens: count(u.outputTokens),
    cache_read_tokens: count(u.cacheReadTokens),
    cache_write_tokens: count(u.cacheWriteTokens),
    // Rounded up: the meter never counts less than was spent.
    usd_micro: Math.ceil(u.usd * 1_000_000),
  }
}
