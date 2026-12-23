// The 1v1 counts (and the agent's own creations) the rules read from the activity log, in one place: the executor's
// checks and the plan request both call these, so the plan is told exactly what the rule will count (audit 2026-10-23, D2).

import { ApiRefusal, type FoxLeague } from '../foxleague/api.ts'
import type { ActivityRow, Store } from '../store/db.ts'
import type { AgentWallet } from '../wallet/wallet.ts'
import { CREATE_START_MAX_MS } from './actions.ts'

/** The 1v1 kinds whose rows name the opponent (detail.opponentUserId, written by the executor). */
const ONE_V_ONE_KINDS = ['join_tournament', 'create_challenge']
const WEEK_MS = 7 * 86_400_000

/**
 * How far back the agent's own creates are read: a tournament starts at most 30 days after it is created (P-O1b, 16 Nov
 * 2026) and its range can be widened until its deadline, before that start; a day more for room.
 */
const CREATED_MS = CREATE_START_MAX_MS + 86_400_000

/** Activity of the same ledger (dry run or live) the action is judged in. */
const counted = (dry: boolean, status: string) => (dry ? status === 'dry_run' : status === 'confirmed' || status === 'unconfirmed')

type Detail = { opponentUserId?: number; createdTournamentId?: number; organizerDepositFoxsy?: unknown; byOwner?: boolean; action?: { tournament_id?: unknown }; sent?: boolean }

function detailOf(r: ActivityRow): Detail {
  try {
    return JSON.parse(r.detail ?? '{}') as Detail
  } catch {
    return {}
  }
}

/** A 1v1 of the week that counts: entered, or its stake sent with the answer lost (`sent`, MON-2), and not refunded. */
function entered(r: ActivityRow, sent: boolean | undefined, dry: boolean, refunded: Set<string>): boolean {
  return (counted(dry, r.status) || (!dry && r.status === 'error' && sent === true)) && !(r.txHash && refunded.has(r.txHash))
}

/** Who took each open 1v1 the agents created, by tournament id (0: cancelled, nobody played it); FoxLeague's ids are unique. */
const TAKERS_KEY = 'open_1v1_takers'
const TAKERS_KEPT = 500

function openTakers(store: Store): Record<string, number> {
  try {
    return JSON.parse(store.getKv(TAKERS_KEY) ?? '{}') as Record<string, number>
  } catch {
    return {} // read again from FoxLeague
  }
}

/** FoxLeague's own answer for a tournament it does not have: HTTP 200, its envelope, exactly these words. */
function deletedOnFoxLeague(err: unknown): boolean {
  return err instanceof ApiRefusal && err.httpStatus === 200 && err.message === 'Tournament not found'
}

/**
 * Reads who took the open 1v1s this agent created in the last 7 days, so oneVOnesThisWeek counts them: an open challenge
 * names no opponent at its create (audit 2026-12-20, SEC-13). Each is noted once its taker is known or once FoxLeague
 * says it no longer has it (0, R1220A-5). Returns how many may have been played against a team that could not be read:
 * unknown, never "another team" (the rule counts them against the rival it judges). One that still waits has no taker yet.
 * Each is read with the agent's own session (`wallet`): FoxLeague shows a challenge still hidden to its creator only.
 */
export async function readOpenTakers(store: Store, fox: Pick<FoxLeague, 'tournament'>, wallet: AgentWallet, agentIndex: number, now: Date): Promise<number> {
  const known = openTakers(store)
  const refunded = store.refundedSeatHashes(agentIndex)
  const ids = new Set<number>()
  for (const r of store.activityOf(agentIndex, ['create_challenge'], new Date(now.getTime() - WEEK_MS))) {
    const d = detailOf(r)
    if (typeof d.opponentUserId === 'number' || typeof d.createdTournamentId !== 'number' || d.createdTournamentId in known) continue
    if (entered(r, d.sent, false, refunded)) ids.add(d.createdTournamentId)
  }
  const found: Record<string, number> = {}
  let unread = 0
  await Promise.all([...ids].map(async id => {
    try {
      const { tournament: t, participants } = await fox.tournament(id, wallet)
      // Without the creator's id the other team cannot be told from ours: no taker read.
      const taker = typeof t.creator_user_id === 'number' ? participants.find(p => p.user_id !== t.creator_user_id)?.user_id : undefined
      if (t.status === 'cancelled') found[id] = 0
      else if (typeof taker === 'number') found[id] = taker
      else if (t.status !== 'open' && t.status !== 'pending_sc') unread++
    } catch (err) {
      // FoxLeague answers a tournament it does not have with HTTP 200 and its envelope's "Tournament not found"
      // (tournaments.rs get_tournament): deleted while open, every seat refunded, nobody played it. A stranger gets the
      // same words for a row still hidden (create-and-join), so they count only here: our own challenge, read with our
      // own session as its creator (`wallet`). Every other failure stays unread (R1220A-5).
      if (deletedOnFoxLeague(err)) found[id] = 0
      else unread++
    }
  }))
  if (Object.keys(found).length) {
    // Merged into what is stored now: another agent may have noted its own meanwhile. The newest ids are kept.
    const all = Object.entries({ ...openTakers(store), ...found }).sort(([a], [b]) => Number(b) - Number(a))
    store.setKv(TAKERS_KEY, JSON.stringify(Object.fromEntries(all.slice(0, TAKERS_KEPT))))
  }
  return unread
}

/**
 * Per rival (FoxLeague user id): when this agent played or entered a 1v1 against it in the last 7 days, newest first.
 * The rule refuses a third within 7 days (MAX_1V1_PER_OPPONENT_WEEK) on exactly this count. A 1v1 whose stake came back
 * (FoxLeague cancelled it unaccepted, the agent closed it, or it never seated) was never played and does not count
 * (owner, 2026-10-24, audit D11); one still open, played or unknown counts: an error after its stake was signed and sent
 * (`sent`, FoxLeague's join refused or unanswered) is unknown, never "no 1v1" (audit 2026-11-16, MON-2). An open
 * challenge of ours counts against the team that took it, once readOpenTakers has read it (SEC-13).
 */
export function oneVOnesThisWeek(store: Store, agentIndex: number, dry: boolean, now: Date): Map<number, Date[]> {
  const out = new Map<number, Date[]>()
  const refunded = store.refundedSeatHashes(agentIndex)
  const takers = openTakers(store)
  for (const r of store.activityOf(agentIndex, ONE_V_ONE_KINDS, new Date(now.getTime() - WEEK_MS))) {
    const d = detailOf(r)
    const opp = d.opponentUserId ?? (r.kind === 'create_challenge' && d.createdTournamentId !== undefined ? takers[d.createdTournamentId] : undefined)
    if (!opp || typeof opp !== 'number' || !entered(r, d.sent, dry, refunded)) continue
    out.set(opp, [...(out.get(opp) ?? []), new Date(r.at)])
  }
  return out
}

/** This agent's targeted 1v1s to one rival in the last 7 days (targetedRecord). */
export interface TargetedRecord {
  sent: number
  /** Played, or taken by both teams now (`seated`). */
  accepted: number
  /** When each one it let expire was sent, newest first: its stake came back and this agent did not leave it itself. */
  unanswered: Date[]
}

/**
 * Per rival (FoxLeague user id): the targeted 1v1s this agent sent it in the last 7 days, from its own log and ledger
 * only (audit 2026-11-16, BEH-2 and P-V1; no agent reads another's state). One is unanswered when its stake came back
 * and the agent did not leave it itself (FoxLeague cancelled it unaccepted at its deadline), accepted when its stake
 * was closed as played or `seated` (the tournaments the snapshot shows taken by two teams) holds it. Since D11 an
 * unanswered one no longer counts toward the 2 a week, so without this a rival that let five expire read like one
 * never challenged.
 */
export function targetedRecord(store: Store, agentIndex: number, dry: boolean, now: Date, seated: Set<number> = new Set()): Map<number, TargetedRecord> {
  const out = new Map<number, TargetedRecord>()
  const since = new Date(now.getTime() - WEEK_MS)
  const refunded = store.refundedSeatHashes(agentIndex)
  const played = store.playedSeatHashes(agentIndex)
  const left = new Set<number>()
  for (const r of store.activityOf(agentIndex, ['leave_tournament'], since)) {
    const id = detailOf(r).action?.tournament_id
    if (counted(dry, r.status) && typeof id === 'number') left.add(id)
  }
  for (const r of store.activityOf(agentIndex, ['create_challenge'], since)) {
    const d = detailOf(r)
    const opp = d.opponentUserId
    // The executor names the opponent of a targeted create only: an open challenge has none.
    if (!counted(dry, r.status) || typeof opp !== 'number') continue
    const rec = out.get(opp) ?? { sent: 0, accepted: 0, unanswered: [] }
    rec.sent++
    const created = typeof d.createdTournamentId === 'number' ? d.createdTournamentId : null
    if ((r.txHash && played.has(r.txHash)) || (created !== null && seated.has(created))) rec.accepted++
    else if (r.txHash && refunded.has(r.txHash) && !(created !== null && left.has(created))) rec.unanswered.push(new Date(r.at))
    out.set(opp, rec)
  }
  return out
}

/**
 * When a rival at the weekly limit is free again: the moment enough of its 1v1s (`times`, newest first) are 7 days
 * old that fewer than `limit` remain. Null below the limit.
 */
export function weeklyFreeAt(times: Date[], limit: number): Date | null {
  if (times.length < limit) return null
  const sorted = [...times].sort((a, b) => b.getTime() - a.getTime())
  return new Date(sorted[limit - 1]!.getTime() + WEEK_MS)
}

/**
 * The tournaments and 1v1s this agent created itself in the last 31 days (CREATED_MS): the id FoxLeague gave a live create (written
 * by the executor), whatever came after it. One the owner asked for (Telegram /do: `byOwner`, written by the executor) or
 * made in FoxLeague is the owner's: the agent never widens its range (agent review of PR #38). The reason is never read:
 * it is the model's text, and since the owner's strategy has an "Organizer:" line the models write "Owner's organizer
 * instruction" for the agent's own creates, which then counted as the owner's for good (OWN-1, 19 Nov 2026). No row
 * needs it: `createdTournamentId` is written since PR #38 (26 Oct) and every path that acts for the owner writes
 * `byOwner` since PR #32 (24 Oct), before it.
 */
export function ownCreations(store: Store, agentIndex: number, now: Date): Set<number> {
  const out = new Set<number>()
  for (const r of store.activityOf(agentIndex, ['create_tournament', 'create_challenge'], new Date(now.getTime() - CREATED_MS))) {
    const d = detailOf(r)
    if (typeof d.createdTournamentId !== 'number' || d.byOwner === true) continue
    out.add(d.createdTournamentId)
  }
  return out
}

/**
 * The organizer deposit each of its own creations (ownCreations) paid at the create, from that create's row (R140A-1):
 * written by the executor next to the id since 22 Dec 2026, 0 when the create owed nothing. Null for a row without it
 * (every create before), one that cannot be read or rows of one id that disagree: no record, never a guess (rule 4).
 */
export function ownCreationDeposits(store: Store, agentIndex: number, now: Date): Map<number, number | null> {
  const out = new Map<number, number | null>()
  for (const r of store.activityOf(agentIndex, ['create_tournament', 'create_challenge'], new Date(now.getTime() - CREATED_MS))) {
    const d = detailOf(r)
    if (typeof d.createdTournamentId !== 'number' || d.byOwner === true) continue
    const v = d.organizerDepositFoxsy
    const deposit = typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : null
    const id = d.createdTournamentId
    out.set(id, out.has(id) && out.get(id) !== deposit ? null : deposit)
  }
  return out
}
