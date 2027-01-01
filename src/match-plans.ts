// When an agent plans for its own matches, read from FoxLeague's list of them (GET /api/tournaments/upcoming-matches):
// a plan in time for every lineup lock and the watch for the next match a tournament has not drawn yet (KO-1). Pure
// functions of that list and the clock: the service keeps the timers, and nothing here signs, pays or asks a model.

import type { MyTournaments, UpcomingMatch, UpcomingMatches } from './foxleague/types.ts'
import { MATCH_RUNS_MS } from './executor/rules.ts'
import { MIN_TICK_MINUTES, insideActiveHours } from './store/settings.ts'

const MINUTE = 60_000

/** How long before the first strategy lock of a match session the preparation plan starts (its actions are spread over the time after it). */
const PREP_BEFORE_LOCK_MS = 60 * MINUTE
/** A lock this close to our one before it belongs to the same match session. */
const SESSION_GAP_MS = 2 * 60 * MINUTE
/** A plan's actions finish at least this long before the agent's next strategy lock. */
export const LOCK_MARGIN_MS = 10 * MINUTE
/**
 * The last useful moment for a plan before a lock: its actions end LOCK_MARGIN_MS before the lock and the model needs a
 * few minutes to answer. With rounds of 30 minutes our match ends by 16 minutes after its kickoff (MATCH_RUNS_MS) and the
 * next lineup can lock 30 minutes after it, so this is 17 minutes after that kickoff.
 */
const PREP_LATEST_MS = LOCK_MARGIN_MS + 3 * MINUTE
/** A preparation plan that finds another plan still running asks again this much later. */
const BUSY_RETRY_MS = 30_000

/**
 * From kickoff to the end of a tournament match's broadcast, when FoxLeague draws what comes after it: 11 minutes and 0
 * to 35 seconds in every match of T7802 (31 Dec 2026). The watch asks first after it; MATCH_RUNS_MS stays the time a
 * match holds its team at the most.
 */
const MATCH_AIRED_MS = 12 * MINUTE
/** The watch: one read of our coming matches this often, for at most this long after our last known match aired. */
export const WATCH_EVERY_MS = 3 * MINUTE
const WATCH_FOR_MS = 90 * MINUTE

/** The lists of ours FoxLeague last answered, each as last read well: a failed read changes nothing of them. */
export interface OwnMatches {
  upcoming: UpcomingMatches
  /** Our tournaments; null when never read: what they are is then unknown. */
  mine: MyTournaments | null
  /** League + Knockouts we are proven out of (src/snapshot/league-out.ts). */
  out: number[]
}

const time = (v: unknown): number => (typeof v === 'string' ? Date.parse(v) : NaN)

const isRow = (v: unknown): boolean => v !== null && typeof v === 'object'
/** A list whose rows are all rows: the API client checks the list, not each row of it. One that is not was not read (R0101-1). */
export const allRows = (v: unknown): boolean => Array.isArray(v) && v.every(isRow)
/** Our matches, a row that is none passed over: these functions run from timers and a malformed answer must not throw there (R0101-1). */
const rowsOf = (upcoming: UpcomingMatches | null | undefined): UpcomingMatch[] => (upcoming?.matches ?? []).filter(isRow)

interface Lock {
  key: string
  lock: number
  kickoff: number
  open: boolean
}

/** Our matches by lock, the finished ones too. A kickoff that is no time is the lock plus the lead; a row with no readable lock is left out. */
function locksOf(upcoming: UpcomingMatches | null | undefined): Lock[] {
  const lead = (typeof upcoming?.lead_minutes === 'number' && Number.isFinite(upcoming.lead_minutes) ? upcoming.lead_minutes : 30) * MINUTE
  return rowsOf(upcoming)
    .map(m => {
      const lock = time(m.strategy_locks_at)
      const kickoff = time(m.scheduled_at)
      return { key: matchKey(m), lock, kickoff: Number.isFinite(kickoff) ? kickoff : lock + lead, open: m.phase === 'upcoming' }
    })
    .filter(l => Number.isFinite(l.lock))
    .sort((x, y) => x.lock - y.lock)
}

/**
 * The first moment from `t` on that lies inside the active hours (the start of an hour: their edges are whole hours). They
 * begin within a day; a `t` that is no date (a time out of range) is given back, never searched for ever (R0101-1).
 */
function insideHoursFrom(hours: [number, number], t: number): number {
  if (insideActiveHours(hours, new Date(t))) return t
  const next = Math.floor(t / 3600_000) + 1
  for (let h = next; h < next + 24; h++) if (insideActiveHours(hours, new Date(h * 3600_000))) return h * 3600_000
  return t
}

interface Prep {
  /** It opens a match session: no lock of ours in the 2 hours before it. */
  first: boolean
  lock: number
  /** Our matches before it. */
  before: string[]
  /** From when a plan sees them over; -Infinity with none. */
  from: number
  /** The last useful moment for that plan to start. */
  by: number
}

/** The plan each lock of ours still ahead needs. */
function prepsOf(upcoming: UpcomingMatches | null | undefined, hours: [number, number], now: number): Prep[] {
  const all = locksOf(upcoming)
  return all.filter(l => l.open && l.lock > now).flatMap(l => {
    const before = all.filter(x => x.lock < l.lock)
    const last = before.at(-1)
    const by = l.lock - PREP_LATEST_MS
    // Two locks so close that the last useful moment for the second is before the first: one plan prepares both.
    if (last && by <= last.lock) return []
    // Our match before it still running at that moment (kickoffs 30 minutes apart): then at that moment, not after it.
    const from = before.length ? insideHoursFrom(hours, Math.min(by, Math.max(...before.map(x => x.kickoff)) + MATCH_RUNS_MS)) : -Infinity
    return [{ first: !last || l.lock - last.lock > SESSION_GAP_MS, lock: l.lock, before: before.map(x => x.key), from, by }]
  })
}

/** What the last plan knew of our matches. */
export interface LastPlan {
  /** When it started, or was tried and refused. */
  plannedAt: number
  /** Our matches as its snapshot listed them; undefined with none. */
  seen: UpcomingMatches | undefined
}

/** Whether the last plan came in time for this lock: it started once our matches before it are over at the latest, or its snapshot showed them finished sooner. */
function plannedFor(p: Prep, o: LastPlan): boolean {
  if (o.plannedAt >= p.from) return true
  const over = new Set(rowsOf(o.seen).filter(m => m.phase === 'finished').map(matchKey))
  return p.before.every(k => over.has(k))
}

/**
 * When the next preparation plan starts, in ms since the epoch, or null when the cycle's own plan (`cycleAt`) needs no
 * help. One plan per lock of ours, inside the active hours:
 * - the first lock of a match session (no lock of ours in the 2 hours before it) an hour before it, unless that is
 *   within the shortest cycle from now: a plan just ended;
 * - every lock once our match before it is over and at the latest 13 minutes before it, so a plan sees what that match
 *   cost (condition, cards, injuries) while the eleven can still change. It may come sooner than the shortest cycle.
 * A lock the last plan came in time for gets no other, whatever became of that plan. `busy`: another plan runs now; one
 * it holds up past that latest moment still starts up to 10 minutes before the lock, and its actions then run at once.
 */
export function nextPrepAt(upcoming: UpcomingMatches | null | undefined, o: LastPlan & { now: number; cycleAt: number; hours: [number, number]; busy: boolean }): number | null {
  const soonest = o.now + (o.busy ? BUSY_RETRY_MS : 0)
  const due: number[] = []
  for (const p of prepsOf(upcoming, o.hours, o.now)) {
    if (p.first) {
      const hour = p.lock - PREP_BEFORE_LOCK_MS
      const at = insideHoursFrom(o.hours, hour)
      // Moved to the start of the active hours: no plan could have come sooner.
      if (at <= p.by && at > o.now + (at === hour ? MIN_TICK_MINUTES * MINUTE : 0)) {
        due.push(at)
        continue
      }
      // That hour has begun: only when no plan saw our match before it over and the cycle comes too late for it.
      if (o.cycleAt <= p.by) continue
    }
    const at = Math.max(p.from, soonest)
    if (!plannedFor(p, o) && at <= p.lock - LOCK_MARGIN_MS) due.push(at)
  }
  return due.length ? Math.min(...due) : null
}

/**
 * Until when a routine plan (`o`: itself) may spread its actions so that the next lock of ours keeps its
 * own plan: LOCK_MARGIN_MS before the next lock, and the moment our match before a later one is over (the plan that
 * sees it over starts then). Infinity with no lock of ours ahead.
 */
export function planUntil(upcoming: UpcomingMatches | null | undefined, o: LastPlan & { now: number; hours: [number, number] }): number {
  const next = locksOf(upcoming).find(l => l.open && l.lock > o.now)
  let until = next ? next.lock - LOCK_MARGIN_MS : Infinity
  for (const p of prepsOf(upcoming, o.hours, o.now)) {
    if (!p.first && !plannedFor(p, o) && p.from <= p.by) until = Math.min(until, p.from > o.now ? p.from : p.by)
  }
  return until
}

/** What tells one match of ours from another: FoxLeague's public id, or its tournament and kickoff when a row has none. */
export function matchKey(m: UpcomingMatch): string {
  return typeof m.tournament_match_id === 'string' && m.tournament_match_id ? m.tournament_match_id : `${m.tournament_id}@${m.scheduled_at}`
}

export const matchKeys = (upcoming: UpcomingMatches): Set<string> => new Set(rowsOf(upcoming).map(matchKey))

/** The tournament of a row as our own list last showed it; undefined when it is not there (unknown, not "none"). */
const tournamentOf = (own: OwnMatches, id: number) => [...(own.mine?.active ?? []), ...(own.mine?.completed ?? [])].find(t => isRow(t) && t.id === id)

/** The rounds whose loser is out of the tournament; a semi-final's loser can have the third place match. */
const LOSER_OUT = new Set(['Play-off', 'Round of 16', 'Quarterfinal'])

/**
 * Whether no later match of ours can come in this tournament, by what FoxLeague has said: it is over (completed or
 * cancelled), we are proven out of it, it lists every match from its start (a round robin; a 1v1 has one), our last
 * match is the final or the third place match, or it is a knockout tie we lost on goals in a round whose loser is out.
 * Anything unread, a tie level on goals (penalties) and a group we may not have come through are not proof: the watch
 * goes on, and its 90 minutes end it.
 */
function noMatchLeft(own: OwnMatches, id: number, last: UpcomingMatch): boolean {
  if (own.out.includes(id) || last.group_name === '3rd Place' || (last.round_label === 'Final' && last.group_name === null)) return true
  const t = tournamentOf(own, id)
  if (!t) return false
  if (t.status === 'completed' || t.status === 'cancelled' || t.max_teams === 2 || t.format === 'round_robin') return true
  const knockout = (t.format === 'knockout' || t.format === 'groups_knockout') && last.group_name === null
  if (!knockout || last.phase !== 'finished' || typeof last.home_score !== 'number' || typeof last.away_score !== 'number' || typeof last.is_home !== 'boolean') return false
  const [ours, theirs] = last.is_home ? [last.home_score, last.away_score] : [last.away_score, last.home_score]
  return ours < theirs && (t.has_third_place_match === false || LOSER_OUT.has(String(last.round_label)))
}

/**
 * When to read our coming matches next for a match not drawn yet, or null when nothing of ours waits for one: from the
 * moment our last known match in a tournament has aired, every 3 minutes and for at most 90. `readAt`: the last time
 * they were read or asked for.
 */
export function nextFixtureRead(own: OwnMatches, now: number, readAt: number): number | null {
  const last = new Map<number, UpcomingMatch>()
  for (const m of rowsOf(own.upcoming)) {
    const at = time(m.scheduled_at)
    const kept = last.get(m.tournament_id)
    if (Number.isFinite(at) && (!kept || at > time(kept.scheduled_at))) last.set(m.tournament_id, m)
  }
  let next: number | null = null
  for (const [id, m] of last) {
    if (noMatchLeft(own, id, m)) continue
    const aired = time(m.scheduled_at) + MATCH_AIRED_MS
    const at = Math.max(aired, readAt + WATCH_EVERY_MS, now)
    if (at <= aired + WATCH_FOR_MS && (next === null || at < next)) next = at
  }
  return next
}

/**
 * The matches of ours the last plan did not see, in a tournament where we have played already: what a knockout or a
 * Swiss round drawn since then adds. Only those whose lineup is still open. `seen`: our matches as that plan's snapshot
 * listed them.
 */
export function newMatches(own: OwnMatches, seen: UpcomingMatches, now: number): UpcomingMatch[] {
  const known = matchKeys(seen)
  const rows = rowsOf(own.upcoming)
  const begun = new Set(rows.filter(m => time(m.scheduled_at) <= now).map(m => m.tournament_id))
  return rows.filter(m => m.phase === 'upcoming' && !m.locked && time(m.strategy_locks_at) > now && begun.has(m.tournament_id) && !known.has(matchKey(m)) && tournamentOf(own, m.tournament_id)?.max_teams !== 2)
}
