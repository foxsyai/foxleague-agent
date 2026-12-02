// LK-ALL (the owner, 2026-12-02): FoxLeague pays the prize of its Champions FoxLeague (the League + Knockout format)
// to the top 24 of the 36 teams, so the owner takes every invitation. Plain code puts the accept first in each plan of
// an agent with an invitation it can accept; the executor checks it like any join (the owner's limits, the funds, a
// fresh read of the invitation right before paying); the agent never leaves such a seat (rules.ts).

import type { PlannedAction } from './actions.ts'
import type { AgentSnapshot } from '../snapshot/snapshot.ts'
import { INVITATION_MARGIN_MS } from './rules.ts'
import { atomicToFloat } from '../util/encoding.ts'

/** The reason the accept carries into the activity, from our own words (never an invitation's title). */
export const ACCEPT_REASON = 'the owner accepts every Champions FoxLeague invitation (LK-ALL): its prize goes to the top 24 of 36'

/**
 * The plan's actions with an accept (join_tournament) first for each pending invitation FoxLeague says can be accepted
 * now and that is more than 30 minutes from expiring (the executor refuses one at its edge), unless the plan already
 * accepts it. The agent's own join (not the owner's): every limit holds. When the FOXSY held is short of the entries,
 * a swap of EGLD for what is missing (to the next 100) goes before them: the executor refuses a join the wallet cannot
 * pay; it checks the swap like any other (the swap limits, the gas reserve). An unread wallet gets no swap from a guess.
 */
export function withInvitationAccepts(s: AgentSnapshot, actions: PlannedAction[], now: Date): PlannedAction[] {
  const accepts: PlannedAction[] = []
  let fees = 0
  for (const i of s.auth?.invitations ?? []) {
    const id = Number(i.tournament_id)
    if (i.can_accept !== true || !Number.isSafeInteger(id) || id <= 0) continue
    if (!(Date.parse(i.expires_at) - now.getTime() > INVITATION_MARGIN_MS)) continue
    if (accepts.some(p => p.action.type === 'join_tournament' && p.action.tournament_id === id)) continue
    if (actions.some(p => p.action.type === 'join_tournament' && p.action.tournament_id === id)) continue
    accepts.push({ action: { type: 'join_tournament', tournament_id: id }, reason: ACCEPT_REASON })
    fees += Number(i.entry_fee_foxsy) > 0 ? Number(i.entry_fee_foxsy) : 0
  }
  const held = s.chain ? atomicToFloat(s.chain.foxsy) : null
  const missing = held === null ? 0 : fees - held
  const swap: PlannedAction[] = accepts.length && missing > 0 ? [{ action: { type: 'swap_egld_for_foxsy', foxsy: Math.ceil(missing / 100) * 100 }, reason: `${ACCEPT_REASON}; the FOXSY held is short of the entry` }] : []
  return [...swap, ...accepts, ...actions]
}
