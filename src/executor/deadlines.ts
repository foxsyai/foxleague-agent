// When a planned action must have run by, read from the snapshot its plan was made from: the time gates the executor
// checks (rules.ts) at the times that snapshot shows. It only picks the moment an action runs (scheduleActions in
// service.ts); the executor still checks everything against a fresh snapshot when the action runs, and nothing here
// lets an action skip a check.

import { ORGANIZER_START_MIN_MS, PUBLIC_DEADLINE_MIN_MS, type Action } from './actions.ts'
import type { AgentSnapshot } from '../snapshot/snapshot.ts'
import { BUSY_OPENS_MARGIN_S, INVITATION_MARGIN_MS } from './rules.ts'

/**
 * An action's deadline: the last moment the executor would still let it through by the plan's snapshot, in ms since
 * the epoch; 'unread' for an action with a time limit the snapshot cannot tell (unknown is not "none": it runs early);
 * 'now' for one that any other team can make pointless at any moment (audit 2026-11-16, BEH-9 and BEH-10): leaving
 * the agent's own unanswered 1v1 (until it runs, any team can take the 1v1 the plan decided not to play), leaving a
 * tournament it created (ORG-1: until it runs, any team can bring it to its minimum and lock the seats) and taking
 * another team's open 1v1 (it goes to the first team that takes it); null for an action with no time limit.
 */
export type Deadline = number | 'unread' | 'now' | null

/** A time FoxLeague served, or null when it is none. */
function time(v: unknown): number | null {
  if (typeof v !== 'string') return null
  const t = Date.parse(v)
  return Number.isFinite(t) ? t : null
}

/** The earliest of the times read, or null when none was. */
function earliest(ts: (number | null)[]): number | null {
  const read = ts.filter((t): t is number => t !== null)
  return read.length ? Math.min(...read) : null
}

interface Copy {
  deadline: unknown
  starts_at?: unknown
  tier?: unknown
  entry_fee_foxsy?: unknown
  format?: unknown
  status?: unknown
  max_teams?: unknown
  creator_user_id?: unknown
  target_user_id?: unknown
  targeted?: unknown
  targeted_to_you?: unknown
  participant_count?: unknown
}

/** An open 1v1 this team created and nobody has taken yet (a seat count it cannot read counts as not taken: a leave is never late). */
function ownUnanswered(c: Copy, me: number | undefined): boolean {
  return c.max_teams === 2 && me !== undefined && c.creator_user_id === me && c.status === 'open' && !(typeof c.participant_count === 'number' && c.participant_count >= 2)
}

/**
 * An open tournament of more than 2 teams this team created (ORG-1): a plan leaves one that no longer fits, and until the
 * leave runs any team that joins can bring it to its minimum, which locks the seats (FoxLeague's leave lock).
 */
function ownOpenTournament(c: Copy, me: number | undefined): boolean {
  return typeof c.max_teams === 'number' && c.max_teams > 2 && me !== undefined && c.creator_user_id === me && c.status === 'open' && c.format !== 'league_knockout'
}

/** An open 1v1 another team posted for anyone: the first team to take it plays it. */
function theirsOpen(c: Copy, me: number | undefined): boolean {
  return c.max_teams === 2 && me !== undefined && typeof c.creator_user_id === 'number' && c.creator_user_id !== me && c.status === 'open' && c.target_user_id === null && c.targeted !== true && c.targeted_to_you !== true
}

/**
 * Every copy of a tournament or 1v1 the snapshot holds: its own tournaments, the open ones, the 1v1s aimed at this
 * team and its League + Knockout invitations.
 */
function copies(s: AgentSnapshot | null | undefined, id: number): Copy[] {
  if (!s) return []
  const out: Copy[] = []
  for (const t of [...(s.auth?.myTournaments?.active ?? []), ...(s.market?.openStandard ?? []), ...(s.market?.openChallenges ?? [])]) if (t.id === id) out.push(t)
  for (const i of s.auth?.invitations ?? []) if (i.tournament?.id === id) out.push(i.tournament)
  // A 1v1 aimed at this team: always Silver or Gold, so a paid entry.
  for (const c of s.auth?.challengesForMe ?? []) if (c.tournament_id === id) out.push({ deadline: c.deadline, entry_fee_foxsy: c.entry_fee_foxsy })
  return out
}

/** When registration closes, by the earliest deadline a copy shows; null when no copy shows one. */
function closes(cs: Copy[]): number | null {
  return earliest(cs.map(c => time(c.deadline)))
}

/** The deadline of a planned action by the snapshot its plan was made from (see Deadline). */
export function actionDeadline(a: Action, s: AgentSnapshot | null | undefined): Deadline {
  switch (a.type) {
    case 'join_tournament': {
      // The executor: open, before the deadline, a paid entry not within 120 s of it (FoxLeague checks the deadline when
      // the join arrives, after the payment settled); a League + Knockout not within 30 minutes of its invitation's expiry.
      const cs = copies(s, a.tournament_id)
      const close = closes(cs)
      if (close === null) return 'unread'
      // Free only when every copy says a Bronze without a fee: anything else is paid, the stricter of the two.
      const free = cs.every(c => c.tier === 'bronze' && !(typeof c.entry_fee_foxsy === 'number' && c.entry_fee_foxsy > 0))
      let by = free ? close : close - BUSY_OPENS_MARGIN_S * 1000
      // A tournament starts after its deadline; a start that comes sooner closes it too.
      const start = earliest(cs.map(c => time(c.starts_at)))
      if (start !== null) by = Math.min(by, start)
      const inv = s?.auth?.invitations?.find(i => i.tournament_id === a.tournament_id)
      if (inv) {
        // The owner takes every invitation (LK-ALL, 2026-12-02); under the owner's FoxLeague plan of that day a seat
        // may go to the teams that accept first: an invitation left unanswered stays open until the seats are taken, a
        // last wave invites the whole leaderboard and an edition that does not fill refunds the last to join. At once.
        if (time(inv.expires_at) === null) return 'unread'
        return 'now'
      } else if (cs.some(c => c.format === 'league_knockout')) {
        return 'unread'
      }
      // Another team's open 1v1 goes to whoever takes it first: at once (BEH-10).
      if (cs.some(c => theirsOpen(c, s?.profile?.id))) return 'now'
      return by
    }
    case 'leave_tournament': {
      // The executor: open and before its deadline; a League + Knockout seat not within 30 minutes of its seats lock.
      const cs = copies(s, a.tournament_id)
      const close = closes(cs)
      if (close === null) return 'unread'
      // Its own 1v1 nobody took yet: the plan decided not to play it, and until the leave runs any team can (BEH-9).
      if (cs.some(c => ownUnanswered(c, s?.profile?.id))) return 'now'
      // Its own tournament the plan decided to leave: a join can lock its seats at any moment (ORG-1).
      if (cs.some(c => ownOpenTournament(c, s?.profile?.id))) return 'now'
      const seat = s?.auth?.leagueSeats?.find(x => x.tournamentId === a.tournament_id)
      if (!seat && !cs.some(c => c.format === 'league_knockout')) return close
      const lock = time(seat?.seatsLockAt)
      return lock === null ? 'unread' : Math.min(close, lock - INVITATION_MARGIN_MS)
    }
    case 'widen_range': {
      // The executor: only while it is open for joining, before its deadline.
      const close = closes(copies(s, a.tournament_id))
      return close === null ? 'unread' : close
    }
    case 'bid': {
      // The executor: before the auction's end.
      const end = time(s?.market?.auctions?.find(l => l.nft_nonce === a.nonce)?.ends_at)
      return end === null ? 'unread' : end
    }
    case 'buy': {
      // A home stadium: the executor pays for it until 120 s before its match's strategy lock (FoxLeague checks the lock
      // when the booking arrives, after the payment settled). Everything else in the shop has no time limit.
      if (a.product !== 'stadium') return null
      const lock = time(s?.auth?.upcoming?.matches?.find(m => m.tournament_match_id === a.tournament_match_id)?.strategy_locks_at)
      return lock === null ? 'unread' : lock - BUSY_OPENS_MARGIN_S * 1000
    }
    case 'cancel_listing':
      // A cancel matters only until the first bid (the executor refuses one after it) or the auction's end, and the
      // snapshot holds no end of the agent's own auctions (its market list leaves them out): unknown, so early.
      return 'unread'
    case 'create_tournament': {
      // A start at a fixed minute (2026-11-15): the executor wants the agent's own at least 3 days ahead (ORG-3),
      // registration closing more than 30 minutes from now and, on a public one, open 96 hours from now (CREATE-96).
      // Whole hours count from the run, so they have no time limit; a start the rules cannot read is refused whenever it runs.
      if (a.starts_at === undefined) return null
      const start = time(a.starts_at)
      const closeMs = a.registration_closes_minutes_before * 60_000
      const open = a.invite_user_ids?.length ? 0 : closeMs + PUBLIC_DEADLINE_MIN_MS
      return start === null ? null : start - Math.max(ORGANIZER_START_MIN_MS, closeMs + 30 * 60_000, open)
    }
    default:
      return null
  }
}
