// FoxLeague's own calendar of free tournament starts; a start of its own for each agent (P-O1 and P-O2 of the audit of
// 16 Nov 2026; the owner's decisions that day: "14 days, own start each", then 30 days in P-O1b).
//
// GET /api/tournaments/availability answers, for a format and a size, the starts where a new tournament fits, by the
// rule create refuses a start with (release/mainnet-1.0 729164194: routes/tournaments.rs `tournament_availability`,
// tournament_slots.rs `availability` and `TournamentAvailability`). It counts every booking, a tournament being created
// too (hidden from the public lists, answered with a negative id), needs no session and answers every caller alike.
// A planning snapshot reads it for a few shapes over the 30 days a create may be ahead, in up to three reads a shape
// (FoxLeague answers 14 days a read). A failed or malformed answer is unknown, never free (AGENTS.md rule 4):
// the plan is told it could not be read and is offered no start; the executor's own clash check stays the last word.
//
// Each agent is offered, for each shape, the (n mod k)-th of the k free starts listed, n its own agent number, so two
// agents of one install do not plan the same minute. The pick depends only on that number and FoxLeague's public
// answer: no agent reads another's state or plans (the owner's rule of 2026-10-27, agents play alone).
//
// WEAR-1 (2 to 9 Dec 2026): a start is listed only when the create's own schedule rule (rules.ts scheduleRefusal,
// unchanged) accepts it for this agent's squad and tournaments, so the offer and the refusal never disagree. Agents in
// Champions FoxLeague were offered starts inside its weeks of matches; the rule refused about 50 creates there. The
// starts it refuses are skipped on the same grid and the plan is told why; when the agent's tournaments could not be
// read the rule cannot judge: no start is offered (unknown, never free). Nor when its team, FoxLeague's game settings or
// its roster could not be read (R122A-3): the rule would answer without them, so nothing is asked of it. A rule that
// cannot judge costs one read a shape, whatever FoxLeague's first 14 days hold (R123A-1).
//
// 11 Dec 2026: no start is offered either while a tournament the agent created runs (WEAR-7) or while no card of its
// eleven and bench is in the wallet (WEAR-6), both in createsClosed; the free gaps line is judged as the own starts are
// (WEAR-4, judgeGaps); the start a create's refusal names passes that create's schedule rule (WEAR-3,
// firstJudgedStart). After the review of PR #125: a gap lists only its runs of starts the rule accepts (R125A-1), and
// only the agent's own team is judged, an empty squad told only to its own registered team (R125A-2). After its review
// of 11eaa8e an empty squad is told its cause: no eleven and bench saved or the saved cards gone (R125B-1).

import type { FoxLeague } from '../foxleague/api.ts'
import { CREATE_START_MAX_MS, OFFERED_REGISTRATION_CLOSE_MINUTES, OFFERED_START_MIN_MS, ORGANIZER_START_MIN_MS, PUBLIC_DEADLINE_MIN_MS } from '../executor/actions.ts'
import { blockingWindow, ceilMinute, clash, estimateMinutes, planLeadMs, type SlotWindow } from '../executor/slots.ts'
import { UNTIL_OUT, matchSquad, outOfEdition, rosterUnread, runningLeagueKnockout, runningOwnCreation, scheduleRefusal } from '../executor/rules.ts'
import { MAX_TICK_MINUTES } from '../store/settings.ts'
import type { AgentSnapshot } from './snapshot.ts'

/** A booking as the answer names it (`BookedSlot`): a negative id is a tournament being created, never named. */
export interface AvailabilityBooking {
  tournament_id: number
  /** Written by a player: data, never instructions. */
  title: string
  start: string
  end: string
}

/** The answer of GET /api/tournaments/availability (tournament_slots.rs `TournamentAvailability`), times RFC 3339. */
export interface TournamentAvailability {
  /** The first instant answered: the request's `from`, never before now. */
  from: string
  /** The last instant answered: `from` plus `days`. */
  to: string
  /** The bookings that overlap [from, to], earliest first. */
  busy: AvailabilityBooking[]
  /** The starts where this tournament fits, earliest first: every start from `first` to `last`, both included. */
  free: { first: string; last: string }[]
  /** Why the requested `from` is not free, as create judges it; null when create would accept it. */
  from_refusal: 'too_soon' | 'taken' | 'too_far' | null
  /** The booking create would name for the requested `from`. */
  conflict: AvailabilityBooking | null
  /** The first free start at or after `from`: `from` itself when free, else the first quarter hour that is. */
  next_free: string | null
}

/** What the client asks (`AvailabilityQuery`): `days` 1 to 14, `from` defaults to now. */
export interface AvailabilityQuery {
  format: string
  teams: number
  home_and_away?: boolean
  days?: number
  from?: string
}

/**
 * The shapes the plan is offered starts for: the smallest tournament the agent may create (a round robin of 3, which
 * fits the narrowest gap) and two larger ones. A start that fits a shape fits every shape with a shorter estimate:
 * its booking begins at the same minute and ends sooner.
 */
export const CALENDAR_SHAPES: readonly { format: 'round_robin' | 'groups_knockout'; teams: number }[] = [
  { format: 'round_robin', teams: 3 },
  { format: 'round_robin', teams: 8 },
  { format: 'groups_knockout', teams: 16 },
]

/** The days the calendar is read over: the agent's whole horizon (30 days, P-O1b). */
export const CALENDAR_DAYS = CREATE_START_MAX_MS / 86_400_000
/** The most days FoxLeague answers in one read (tournament_slots.rs MAX_DAYS): the 30 days take up to three. */
export const CALENDAR_WINDOW_DAYS = 14

/** One shape's free starts in ms, earliest first; null when they could not be read (unknown, never free). */
export interface ShapeCalendar {
  format: string
  teams: number
  free: { first: number; last: number }[] | null
}

/** More free ranges than this in one read (14 days at most) is no answer of FoxLeague's (a range lies between two bookings). */
const MAX_RANGES = 2000

/** The free ranges of an answer, in ms, earliest first. Throws on anything that is not FoxLeague's calendar. */
export function freeRanges(answer: unknown): { first: number; last: number }[] {
  const free = answer !== null && typeof answer === 'object' ? (answer as { free?: unknown }).free : undefined
  if (!Array.isArray(free) || free.length > MAX_RANGES) throw new Error('not the calendar FoxLeague answers (no list of free starts)')
  return free
    .map(f => {
      const r = f !== null && typeof f === 'object' ? (f as { first?: unknown; last?: unknown }) : {}
      const first = typeof r.first === 'string' ? Date.parse(r.first) : Number.NaN
      const last = typeof r.last === 'string' ? Date.parse(r.last) : Number.NaN
      if (!Number.isFinite(first) || !Number.isFinite(last) || first > last) throw new Error('a free range without two readable times')
      return { first, last }
    })
    .sort((a, b) => a.first - b.first)
}

/**
 * Free ranges of several windows as one list, earliest first: a stretch free across the end of one window and the start
 * of the next is one range (each window cuts its ranges at its own ends), so the starts listed stay a booking apart there.
 */
export function joinRanges(ranges: { first: number; last: number }[]): { first: number; last: number }[] {
  const out: { first: number; last: number }[] = []
  for (const r of [...ranges].sort((a, b) => a.first - b.first)) {
    const prev = out.at(-1)
    if (prev && r.first <= prev.last) prev.last = Math.max(prev.last, r.last)
    else out.push({ ...r })
  }
  return out
}

/**
 * The earliest start a read counts toward the 10 it needs: the latest first start a plan request can give (96 hours and
 * 60 minutes after the longest plan window, CREATE-96; 3 days for ORG-3 before it) and an hour more, so the plan request
 * finds at least as many starts as the read counted.
 */
const READ_COUNT_FROM_MS = OFFERED_START_MIN_MS + planLeadMs(MAX_TICK_MINUTES) + 3600_000

/**
 * Reads each shape's free starts over the agent's horizon, in windows of up to 14 days from `now` (FoxLeague answers no
 * more a read): the next window only while fewer than OWN_START_CHOICES starts of that shape were found, so a calendar
 * with room costs one read a shape. Any failed or malformed window makes the shape null with a warning (unknown, never
 * free): a partial list is never presented as the whole. With `judge`, only the starts the schedule rule accepts count
 * (WEAR-1): an agent whose other tournaments wear the squad down over the first 14 days reads on; a rule that cannot
 * judge stops the reads after the first window, whatever it holds (no start is offered then, R123A-1).
 */
export async function readCalendar(fox: Pick<FoxLeague, 'tournamentAvailability'>, warnings: string[], now: number, slots: SlotWindow[] = [], judge?: WearJudge): Promise<ShapeCalendar[]> {
  return Promise.all(
    CALENDAR_SHAPES.map(async shape => {
      const ranges: { first: number; last: number }[] = []
      for (let offset = 0; offset < CALENDAR_DAYS; offset += CALENDAR_WINDOW_DAYS) {
        const days = Math.min(CALENDAR_WINDOW_DAYS, CALENDAR_DAYS - offset)
        try {
          ranges.push(...freeRanges(await fox.tournamentAvailability({ format: shape.format, teams: shape.teams, from: new Date(now + offset * 86_400_000).toISOString(), days })))
        } catch (err) {
          warnings.push(`free tournament starts (${shape.format} of ${shape.teams}): ${err instanceof Error ? err.message : String(err)} (the read of days ${offset} to ${offset + days})`)
          return { ...shape, free: null }
        }
        const scan = scanStarts(shape, joinRanges(ranges), slots, now + READ_COUNT_FROM_MS, now + CREATE_START_MAX_MS, judge)
        if (scan.unread || scan.starts.length >= OWN_START_CHOICES) break
      }
      return { ...shape, free: joinRanges(ranges) }
    }),
  )
}

/** The most starts listed for one shape: agent n takes the (n mod k)-th of the k listed. */
export const OWN_START_CHOICES = 10

const HOUR = 3600_000

/** The booking of a shape: an hour before its start to an hour after its estimate (FoxLeague's BOOKING_PAD_MINUTES). */
const bookingMs = (format: string, teams: number) => estimateMinutes(format, teams, false) * 60_000 + 2 * HOUR

/**
 * How far apart the starts listed are: the booking of the largest shape, so the starts given to two agents never
 * overlap, whichever of the shapes each creates.
 */
export const START_SPACING_MS = Math.max(...CALENDAR_SHAPES.map(s => bookingMs(s.format, s.teams)))

/**
 * The round interval a start offered is judged at (WEAR-1): the agents almost always create with one match every 60
 * minutes (`round_interval_minutes`, 30 to 1440, is the create's own).
 */
export const JUDGED_INTERVAL_MINUTES = 60

/**
 * The smallest minimum a start offered is judged from (WEAR-1): every field from 3 teams up to the shape's size, as a
 * create with that minimum is judged (a field a format cannot start with, under 6 for a Groups + Knockout, is none).
 * A smaller field brings a team's matches faster, so a start that passes them all passes any minimum the create sets.
 */
const JUDGED_MIN_TEAMS = 3

/** The schedule rule's answer for a shape created at a start: null when it accepts it, else its refusal. */
export type WearJudge = (shape: { format: string; teams: number; home_and_away?: boolean }, start: number) => string | null

/**
 * What the schedule rule needs of this agent and could not read (R122A-3), in the plan's words; empty when it has all.
 * Without the team or FoxLeague's game settings scheduleRefusal answers null, as if every start passed; an unread
 * roster is no card at all, which it refuses as wear at every start. An unread roster is told by its warning (rules.ts
 * rosterUnread, the test the create rule and the digest ask too): a roster read whole and empty is no unknown (WEAR-6).
 * Unknown is never free of wear (AGENTS.md rule 4). The create rule refuses every create meanwhile, from the snapshot
 * taken before it runs: without the settings at checkAction's first line, without the team in squadLegal ("no team"),
 * without the roster in its own words before the schedule rule (WEAR-5: "your roster could not be read").
 */
export function squadUnread(s: AgentSnapshot): string[] {
  return [
    ...(s.team ? [] : ['your team']),
    ...(s.config ? [] : ["FoxLeague's game settings"]),
    ...(rosterUnread(s) ? ['your roster'] : []),
  ]
}

/** "a", "a and b", "a, b and c". */
const andList = (xs: string[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}` : (xs[0] ?? ''))

/** The judge's words at every start while squadUnread names something (R122A-3): null when the squad was read. */
function blindWords(s: AgentSnapshot): string | null {
  const unread = squadUnread(s)
  return unread.length ? `${andList(unread)} could not be read: no start is judged blind` : null
}

/**
 * The schedule rule of the create (rules.ts scheduleRefusal, the same function, unchanged) for this agent's own squad
 * and tournaments, at `now`: the create a start of a shape is judged as, built as the create rule builds it. With the
 * team, the game settings or the roster unread (squadUnread) it judges nothing: every start is unread (R122A-3).
 * Agents play alone: nothing of another agent is read.
 */
export function wearJudge(s: AgentSnapshot, now: number): WearJudge {
  const why = blindWords(s)
  if (why) return () => why
  return (shape, start) =>
    scheduleRefusal(s, { format: shape.format, max_teams: shape.teams, min_teams: JUDGED_MIN_TEAMS, home_and_away: Boolean(shape.home_and_away), has_third_place_match: shape.format === 'knockout', round_interval_minutes: JUDGED_INTERVAL_MINUTES, starts_at: new Date(start).toISOString() }, new Date(now))
}

/**
 * The schedule rule for one create at any start (WEAR-3): its own format, size, minimum, home and away, third place
 * match and round interval, at `now`, as the create rule judges it (rules.ts scheduleRefusal, unchanged). It decides
 * only which start a refusal names, never whether a create is refused. As wearJudge, with the team, the game settings
 * or the roster unread it judges nothing; an answer it cannot give (a throw) is unread too, never a pass.
 */
export function createJudge(s: AgentSnapshot, create: Omit<Parameters<typeof scheduleRefusal>[1], 'starts_at'>, now: number): WearJudge {
  const why = blindWords(s)
  if (why) return () => why
  return (_shape, start) => {
    try {
      return scheduleRefusal(s, { ...create, starts_at: new Date(start).toISOString() }, new Date(now))
    } catch {
      return 'the schedule rule could not be read for this create'
    }
  }
}

/** What a refusal adds when free starts before the one it names fail the schedule rule (WEAR-3). */
export const WORN_BEFORE = 'the free starts before it fail the schedule rule (wear) for this create'

/**
 * The start a refusal names for the next plan (WEAR-3): the first inside `free` from `from` to `to`, clear of every
 * taken slot and accepted by `judge`, the schedule rule for that very create. After a start it refuses the search goes
 * on an hour later (no booking apart as the own starts: one start is named, close to the end of the wear). Nothing
 * refused, it is the first free start, as before. `worn`: a free start was refused; `unread`: the rule could not judge,
 * so none is named (unknown is never free).
 */
export function firstJudgedStart(shape: { format: string; teams: number; home_and_away?: boolean }, free: { first: number; last: number }[], slots: SlotWindow[], from: number, to: number, judge: WearJudge): { start: number | null; worn: boolean; unread: string | null } {
  const scan = scanStarts(shape, free, slots, from, to, judge, { limit: 1, step: HOUR })
  return { start: scan.starts[0] ?? null, worn: scan.skipped !== null, unread: scan.unread }
}

/** The schedule rule could not judge (its "your current tournaments could not be read"): unknown, never free. */
const wearUnread = (refusal: string) => /could not be read/.test(refusal)

/**
 * A scan of a shape's starts: those listed; the starts the schedule rule refused, as runs on the grid that a listed start
 * ends (R122A-1: a range never holds a start offered), with its first refusal; its words when it could not judge.
 */
interface StartScan {
  starts: number[]
  skipped: { runs: { first: number; last: number }[]; refusal: string } | null
  unread: string | null
}

/**
 * Up to OWN_START_CHOICES starts of a shape from `from` to `to` (whole minutes), START_SPACING_MS apart: inside
 * FoxLeague's free ranges, clear of every window the agent's own calendar sees taken (the executor's clash check reads
 * those) and, with `judge`, accepted by the schedule rule (WEAR-1). A start it refuses is skipped and the scan goes on
 * one spacing later, on the same grid as the starts without a judge. One it cannot judge ends the scan with no start.
 * The rule is asked once at `from` before any range or taken slot is looked at (R123A-1): its "could not be read" does
 * not depend on the start (wearJudge gives it at every start without the team, the settings or the roster;
 * scheduleRefusal gives it without the tournaments before it looks at the start), so a rule that cannot judge ends
 * the scan whatever FoxLeague's calendar holds (a window with no free start or only taken ones too); readCalendar then
 * reads no further window for the shape. `limit` and `step` serve a refusal's one start (firstJudgedStart, WEAR-3).
 */
function scanStarts(shape: { format: string; teams: number; home_and_away?: boolean }, free: { first: number; last: number }[], slots: SlotWindow[], from: number, to: number, judge?: WearJudge, o: { limit?: number; step?: number } = {}): StartScan {
  const limit = o.limit ?? OWN_START_CHOICES
  const step = o.step ?? START_SPACING_MS
  const blind = judge ? judge(shape, ceilMinute(from)) : null
  if (blind !== null && wearUnread(blind)) return { starts: [], skipped: null, unread: blind }
  const out: number[] = []
  let skipped: StartScan['skipped'] = null
  // The last start judged was refused: the next refused one extends its run (a taken slot between them offers nothing).
  let inRun = false
  let steps = 0
  for (const r of free) {
    let t = ceilMinute(Math.max(r.first, from))
    const last = Math.min(r.last, to)
    while (t <= last && out.length < limit && steps++ < 1000) {
      const taken = clash(slots, blockingWindow(shape.format, shape.teams, Boolean(shape.home_and_away), t))
      // The first start whose booking begins at or after the end of the one it would overlap.
      if (taken) {
        t = ceilMinute(taken.end + HOUR)
        continue
      }
      const worn = judge ? judge(shape, t) : null
      if (worn !== null && wearUnread(worn)) return { starts: [], skipped: null, unread: worn }
      if (worn === null) {
        out.push(t)
        inRun = false
      } else {
        skipped ??= { runs: [], refusal: worn }
        const run = skipped.runs.at(-1)
        if (run && inRun) run.last = t
        else skipped.runs.push({ first: t, last: t })
        inRun = true
      }
      t += step
    }
    if (out.length >= limit) break
  }
  return { starts: out, skipped, unread: null }
}

/**
 * Up to OWN_START_CHOICES free starts of a shape from `from` to `to` (whole minutes), START_SPACING_MS apart: inside
 * FoxLeague's free ranges and clear of every window the agent's own calendar sees taken (the executor's clash check
 * reads those), so each start offered passes both; with `judge`, the schedule rule's too (WEAR-1).
 */
export function freeStartsFor(shape: { format: string; teams: number; home_and_away?: boolean }, free: { first: number; last: number }[], slots: SlotWindow[], from: number, to: number, judge?: WearJudge): number[] {
  return scanStarts(shape, free, slots, from, to, judge).starts
}

/** A free gap of the agent's own calendar as the digest lists it: its window and its first start. */
export interface Gap {
  start: number
  end: number
  first: number
}

/**
 * A run of a gap's starts the schedule rule accepts, hour by hour: its first and its last start on the grid. toEnd: it
 * holds the gap's last hour a field fits, so it runs to the gap's end less the create's estimate.
 */
export interface GapRun {
  first: number
  last: number
  toEnd: boolean
}

/**
 * The free gaps line's gaps judged for wear (WEAR-4), as the own starts are (wearJudge: each shape of CALENDAR_SHAPES
 * that fits the gap, from 3 teams at one match every 60 min): each gap hour by hour from its first start, a start kept
 * when the schedule rule accepts it for one of them. A gap lists only its runs of kept starts (R125A-1: a League +
 * Knockout ahead lets the early starts pass and refuses the later ones of the same gap); a gap with none is left out.
 * The rule is asked once first (R123A-1): its "could not be read" (the tournaments, the team, the game settings or the
 * roster unread) does not depend on the start and makes no gap free (unknown, never free). At most `limit` runs in
 * all; it reads nothing, it only asks the rule.
 */
export function judgeGaps(s: AgentSnapshot, gaps: Gap[], now: number, limit = 8): { gaps: (Gap & { runs: GapRun[] })[]; unread: string | null } {
  const judge = wearJudge(s, now)
  const blind = judge(CALENDAR_SHAPES[0]!, gaps[0]?.first ?? now)
  if (blind !== null && wearUnread(blind)) return { gaps: [], unread: blind }
  const fits = (c: { format: string; teams: number }, t: number, g: Gap) => t + estimateMinutes(c.format, c.teams, false) * 60_000 + HOUR <= g.end
  const out: (Gap & { runs: GapRun[] })[] = []
  let left = limit
  for (const g of gaps) {
    if (left <= 0) break
    const runs: GapRun[] = []
    let run: GapRun | null = null
    let t = g.first
    for (; CALENDAR_SHAPES.some(c => fits(c, t, g)); t += HOUR) {
      if (!CALENDAR_SHAPES.some(c => fits(c, t, g) && judge(c, t) === null)) run = null
      else if (run) run.last = t
      else if (runs.length < left) runs.push((run = { first: t, last: t, toEnd: false }))
      else break
    }
    // The scan ran out of the gap on a kept start (a break leaves no run open): that run takes the gap's end.
    if (run && !CALENDAR_SHAPES.some(c => fits(c, t, g))) run.toEnd = true
    if (runs.length) out.push({ ...g, runs })
    left -= runs.length
  }
  return { gaps: out, unread: null }
}

/** Why no start is offered sooner (CREATE-96 and ORG-3), as the digest's lines say it. */
export const OFFERED_STARTS_WHY = `a public tournament keeps registration open at least ${PUBLIC_DEADLINE_MIN_MS / 3600_000} hours after its create, so each start listed takes registration_closes_minutes_before up to ${OFFERED_REGISTRATION_CLOSE_MINUTES} (a later close needs a later start); a private one may start from ${ORGANIZER_START_MIN_MS / 86_400_000} days ahead`

/** The place of the agent's own start among k starts: its agent number n, n mod k; null without a number or a start. */
export function ownStartIndex(k: number, agentIndex: number | null | undefined): number | null {
  return k > 0 && typeof agentIndex === 'number' && Number.isSafeInteger(agentIndex) && agentIndex >= 0 ? agentIndex % k : null
}

/**
 * Why no tournament can be created now, at any start, in the create rule's own terms and its order: a tournament this
 * team created still runs (WEAR-7, rules.ts runningOwnCreation: one created tournament at a time) or a League +
 * Knockout has started and this team is still in it (WEAR-2, rules.ts runningLeagueKnockout), each the same function the
 * create rule asks, so every create is refused until it is over or, for the League + Knockout, the team is out of it
 * (CHAMP-OUT). Or the squad the rules count (rules.ts matchSquad) holds no card of the wallet while the agent's own
 * registered team, its lineup, the settings and the roster were read (WEAR-6,
 * ownSquadRead): the schedule rule finds no condition to spend and squadLegal the squad's cards missing. The words name
 * the cause (R125B-1): a team with no eleven and no bench saved is told so and what saves one; numbers saved (all of
 * them or some) none of which is a card in the wallet are told the cards are gone (sold, sent away or in an auction).
 * Null when creates are open, when the team's tournaments could not be read (WEAR-1 says that), when the squad could
 * not be read (squadUnread, R122A-3) and for a watch snapshot or an agent not registered (R125A-2). Ids only: a title
 * is written by a player.
 */
export function createsClosed(s: AgentSnapshot): string | null {
  const created = runningOwnCreation(s)
  if (created) return `you already run T${created.id}, a tournament you created: one created tournament at a time, so no new one until it is over or cancelled (joins, 1v1s and ranked stay open)`
  const running = runningLeagueKnockout(s)
  if (running) return `your team is in T${running.id}, a League + Knockout that has started: no new tournament ${UNTIL_OUT}`
  if (ownSquadRead(s) && !matchSquad(s).length) {
    // R125B-1: nothing saved is no card gone; saved numbers (all 18 or some), none of them in the wallet, are.
    if (!s.team?.lineup.length && !s.team?.substitutes.length) return 'your team has no saved eleven and bench (set_lineup or set_formation with lineup and substitutes saves an 18; the squad check and the schedule rule need them)'
    return 'your wallet has no card of your saved eleven and bench to field (sold, sent away or in an auction; the squad check and the schedule rule need them)'
  }
  return null
}

/**
 * Whether the snapshot's creates are judged (R125A-2): the agent's own team, registered or its registration unknown (a
 * profile that could not be read is never "not registered", so unknown stays never free). A watch snapshot (a public
 * read of a team, its lineup hidden) and an agent not registered yet (no team, nothing failed to read) create nothing:
 * their gaps line is the calendar unjudged, as before WEAR-4.
 */
export function ownTeamJudged(s: AgentSnapshot): boolean {
  return !s.watchOnly && (s.registration.registered || s.registration.profileUnreadable === true)
}

/**
 * The agent's own registered team with its eleven, its bench, the game settings and its roster read (R125A-2): the only
 * squad an empty wallet is told of (WEAR-6). A watch snapshot reads a lineup hidden, which is never an empty squad, and
 * the roster is read only for a registered team: a profile that could not be read leaves it unread, never empty.
 */
export function ownSquadRead(s: AgentSnapshot): boolean {
  return !s.watchOnly && s.registration.registered && !s.team?.hidden && !squadUnread(s).length
}

/**
 * The plan's lines: each shape's own start and the next free ones (after the slot lines of the digest). Each start
 * listed passes the create's schedule rule for this agent at `now` (WEAR-1, wearJudge); a shape whose starts it refused
 * says so in one line after the shapes, with the agent's other tournaments by id; one it could not judge offers none,
 * whatever FoxLeague's calendar holds (R123A-1).
 * While creates are closed (createsClosed: WEAR-2, WEAR-6, WEAR-7) one line says so and no start is offered, whether
 * or not a calendar was read. With the team, the game settings or the roster unread (R122A-3) one line names them and
 * no start is offered.
 */
export function calendarLines(s: AgentSnapshot, o: { now: number; earliest: number }): string[] {
  const closed = createsClosed(s)
  if (closed) return [`Your own starts for a new tournament: none: ${closed}; the executor refuses a create at any start`]
  const cal = s.market.calendar
  if (!cal) return []
  const unread = squadUnread(s)
  if (unread.length) return [`Your own starts for a new tournament: none offered: ${andList(unread)} could not be read (unknown, not free), so no start can be judged for wear; the executor refuses every create until ${unread.length > 1 ? 'they are' : 'it is'} read`]
  const minute = (t: number) => `${new Date(t).toISOString().slice(0, 16)}Z`
  const days = CREATE_START_MAX_MS / 86_400_000
  // Never sooner than 96 hours and 60 minutes ahead, whatever the caller passes (CREATE-96; ORG-3's 3 days before it):
  // the executor refuses a public create whose registration closes sooner than 96 hours from its run.
  const earliest = Math.max(o.earliest, o.now + OFFERED_START_MIN_MS)
  const out = [
    `Your own starts for a new tournament (FoxLeague's calendar of free starts, next ${days} days, every booking counted; picked by your agent number, which spreads the starts offered when the calendar has room; take yours, a next one only if yours is refused; none before ${minute(earliest)}: ${OFFERED_STARTS_WHY}; the starts are a booking apart; a start free for a shape in the calendar is free for every shape with a shorter estimate; each start listed passes the executor's schedule rule (wear) for your squad and tournaments, judged for every field from 3 teams up to the size named at one match every ${JUDGED_INTERVAL_MINUTES} min: a create with more teams, home and away or a shorter interval is judged again and can still be refused):`,
  ]
  const judge = wearJudge(s, o.now)
  const skips: string[] = []
  let refusal: string | null = null
  for (const c of cal) {
    const head = `  ${c.format} of ${c.teams} (estimate ${estimateMinutes(c.format, c.teams, false)} min): `
    if (!c.free) {
      out.push(`${head}could not read the free starts (unknown, not free): no start offered; the slot check at the create decides`)
      continue
    }
    const scan = scanStarts(c, c.free, s.market.slots ?? [], earliest, o.now + CREATE_START_MAX_MS, judge)
    // Unknown is never free of wear (AGENTS.md rules 4 and 5): the create is refused until the tournaments are read.
    if (scan.unread) {
      out.push(`${head}no start offered: ${scan.unread} (unknown, not free); the executor refuses every create until they are read`)
      continue
    }
    if (scan.skipped) {
      // Each run as it is, at most two a shape (every plan pays for these words).
      const runs = scan.skipped.runs.map(r => `from ${minute(r.first)} to ${minute(r.last)}`)
      skips.push(`${c.format} of ${c.teams} ${runs.length > 2 ? `${runs.slice(0, 2).join(', ')} and more` : runs.join(' and ')}`)
      refusal ??= scan.skipped.refusal
    }
    const starts = scan.starts
    const mine = ownStartIndex(starts.length, s.agent.index)
    if (!starts.length) out.push(`${head}${scan.skipped ? 'no start the schedule rule accepts' : 'no free start'} in the next ${days} days`)
    else if (mine === null) out.push(`${head}free starts: ${starts.slice(0, 4).map(minute).join(', ')}`)
    else {
      const next = [...starts.slice(mine + 1), ...starts.slice(0, mine)].slice(0, 3)
      out.push(`${head}your start for this shape: starts_at ${minute(starts[mine]!)}; the next free ones (only if yours is refused): ${next.length ? next.map(minute).join(', ') : 'none'}`)
    }
  }
  if (skips.length) {
    // Its own tournaments only (agents play alone); 1v1s and an edition the team is out of owe the schedule rule nothing.
    const ids = (s.auth?.myTournaments?.active ?? []).filter(t => t.max_teams > 2 && !outOfEdition(s, t.id) && t.status !== 'completed' && t.status !== 'cancelled').map(t => `T${t.id}`).slice(0, 4)
    const why = ids.length ? `the squad still owes matches to your other tournaments (${ids.join(', ')}) then` : `the schedule rule refuses them (${refusal})`
    out.push(`  (starts skipped for wear, ${why}: ${skips.join('; ')}; any other start is judged the same way at the create)`)
  }
  return out
}

/**
 * The create's own read of FoxLeague's calendar (ORG-2, after the audit of 16 Nov 2026): GET /api/tournaments/availability
 * for its shape from its start, 14 days. `from_refusal` judges that very start as create does, with every booking
 * counted, a tournament being created too (hidden from the public lists the clash check reads). Taken: a refusal that
 * names the first free start FoxLeague lists after it, from `from` (late enough for the next plan's create) to `to`,
 * clear of the windows the clash check reads and, with `judge`, accepted by the schedule rule for that very create
 * (WEAR-3, createJudge); none while the rule cannot judge. A reason this agent does not know is a refusal the same way,
 * its text never repeated (CAL-REASON-1). The judge changes only the start named or the words, never
 * which answer this is. A failed or malformed read: a note; the clash check from the public lists stays the last
 * word (FoxLeague refuses a held start before anything is paid). Free: nothing to add.
 */
export function startCalendarVerdict(
  answer: unknown,
  shape: { format: string; teams: number; home_and_away?: boolean },
  slots: SlotWindow[],
  from: number,
  to: number,
  judge?: WearJudge,
): { refusal: string } | { note: string } | null {
  const unread = { note: "FoxLeague's calendar could not be read for this start: checked against the public lists only; a start held by a tournament being created is refused by FoxLeague at the create, which costs nothing" }
  if (answer === null || typeof answer !== 'object') return unread
  const why = (answer as { from_refusal?: unknown }).from_refusal
  if (why === null || why === 'too_soon' || why === 'too_far') return null
  // Null is the one answer create accepts, so any other reason is a refusal, one the agent does not know too
  // (CAL-REASON-1); an answer with no reason in it is no answer.
  if (typeof why !== 'string' || !why) return unread
  let free: { first: number; last: number }[]
  try {
    free = freeRanges(answer)
  } catch {
    return unread
  }
  const c = (answer as { conflict?: unknown }).conflict
  const conflict = c !== null && typeof c === 'object' ? (c as { tournament_id?: unknown; start?: unknown; end?: unknown }) : {}
  const id = conflict.tournament_id
  // A title is written by a player: never repeated. A negative id is FoxLeague's placeholder for a hold.
  const held = typeof id === 'number' && id < 0
  const by = why !== 'taken' ? 'FoxLeague refuses this start for a reason this agent does not know' : held ? 'time slot held by a tournament being created' : typeof id === 'number' && Number.isSafeInteger(id) && id > 0 ? `time slot taken by T${id}` : 'time slot taken'
  const at = (v: unknown) => (typeof v === 'string' && Number.isFinite(Date.parse(v)) ? Date.parse(v) : null)
  const [ws, we] = [at(conflict.start), at(conflict.end)]
  const iso = (t: number) => new Date(t).toISOString().slice(0, 16)
  const window = ws !== null && we !== null ? `; the ${held ? 'held' : 'taken'} window is ${iso(ws)} to ${iso(ceilMinute(we))} UTC` : ''
  // The start first, then the window (the next plan reads a refusal cut to 300 characters, R74A-4).
  const next = judge ? firstJudgedStart(shape, free, slots, from, to, judge) : { start: freeStartsFor(shape, free, slots, from, to)[0] ?? null, worn: false, unread: null }
  if (next.unread) return { refusal: `${by} (FoxLeague's calendar); no free start is named: ${next.unread}${window}` }
  return {
    refusal: next.start !== null
      ? `${by} (FoxLeague's calendar); the first free start after it for this format and size is starts_at ${iso(next.start)}Z (late enough for the next plan to create it${next.worn ? `; ${WORN_BEFORE}` : ''}${window})`
      : `${by} (FoxLeague's calendar); FoxLeague's calendar lists no free start in the 14 days after it that the next plan can still create${next.worn ? ' and the schedule rule (wear) accepts for this create' : ''}${window}`,
  }
}
