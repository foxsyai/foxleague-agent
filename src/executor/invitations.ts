// LK-ALL (the owner, 2026-12-02): FoxLeague pays the prize of its Champions FoxLeague (the League + Knockout format)
// to the top 24, at every size it is played with (36 seats; 24, 28 or 32 teams when it is not full at the deadline,
// FoxLeague #868 and #869), so the owner takes every invitation. Plain code puts the accept first in each plan of
// an agent with an invitation it can accept; the executor checks it like any join (the owner's limits, the funds, a
// fresh read of the invitation right before paying); the agent never leaves such a seat (rules.ts).

import type { PlannedAction } from './actions.ts'
import type { AgentSnapshot } from '../snapshot/snapshot.ts'
import type { AgentSettings } from '../store/settings.ts'
import { INVITATION_MARGIN_MS } from './rules.ts'
import { atomicToFloat } from '../util/encoding.ts'

/** The reason the accept carries into the activity, from our own words (never an invitation's title). */
export const ACCEPT_REASON = 'the owner accepts every Champions FoxLeague invitation (LK-ALL): its prize goes to the top 24, at every size it is played with'

/**
 * Whether the owner's limits let this entry through, as the join rule judges them (rules.ts): within the maximum entry,
 * and with Gold off neither a Gold tier nor a Gold amount (from FoxLeague's Gold bound up; a bound not read is no bound
 * far away). One they refuse gets neither an accept nor a swap: each plan would swap for it and be refused (R104A-1).
 */
function withinLimits(s: AgentSnapshot, tier: unknown, fee: number, settings: Pick<AgentSettings, 'maxEntryFeeFoxsy' | 'entryFeesGold'>): boolean {
  if (!(fee >= 0) || fee > settings.maxEntryFeeFoxsy) return false
  if (settings.entryFeesGold.length) return true
  if (tier === 'gold') return false
  const goldMin: unknown = s.config?.tournament_fee_bounds?.gold_min
  return fee === 0 || (typeof goldMin === 'number' && Number.isFinite(goldMin) && fee < goldMin)
}

/**
 * The plan's actions with an accept (join_tournament) first for each pending invitation FoxLeague says can be accepted
 * now, more than 30 minutes from expiring (the executor refuses one at its edge) and within the owner's limits. The
 * agent's own join (not the owner's): every limit holds. A join of it the model planned itself is replaced by this one,
 * first and funded (R104A-2). When the FOXSY held is short of the entries, a swap of EGLD for what is missing (to the
 * next 100) goes before them: the executor refuses a join the wallet cannot pay and checks the swap like any other (the
 * swap limits, the gas reserve). A swap the model planned comes after the accept, so it is not counted on. An unread
 * wallet gets no swap from a guess.
 */
export function withInvitationAccepts(s: AgentSnapshot, actions: PlannedAction[], now: Date, settings: Pick<AgentSettings, 'maxEntryFeeFoxsy' | 'entryFeesGold'>): PlannedAction[] {
  const accepts: PlannedAction[] = []
  let fees = 0
  for (const i of s.auth?.invitations ?? []) {
    const id = Number(i.tournament_id)
    if (i.can_accept !== true || !Number.isSafeInteger(id) || id <= 0) continue
    if (!(Date.parse(i.expires_at) - now.getTime() > INVITATION_MARGIN_MS)) continue
    if (accepts.some(p => p.action.type === 'join_tournament' && p.action.tournament_id === id)) continue
    const fee = Number(i.entry_fee_foxsy)
    if (!withinLimits(s, i.tier, fee, settings)) continue
    accepts.push({ action: { type: 'join_tournament', tournament_id: id }, reason: ACCEPT_REASON })
    fees += fee
  }
  const accepted = new Set(accepts.map(p => (p.action.type === 'join_tournament' ? p.action.tournament_id : 0)))
  const rest = actions.filter(p => !(p.action.type === 'join_tournament' && accepted.has(p.action.tournament_id)))
  const held = s.chain ? atomicToFloat(s.chain.foxsy) : null
  const missing = held === null ? 0 : fees - held
  const swap: PlannedAction[] = accepts.length && missing > 0 ? [{ action: { type: 'swap_egld_for_foxsy', foxsy: Math.ceil(missing / 100) * 100 }, reason: `${ACCEPT_REASON}; the FOXSY held is short of the entry` }] : []
  return [...swap, ...accepts, ...rest]
}
