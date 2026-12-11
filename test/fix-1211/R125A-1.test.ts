// R125A-1 (low, the agent review of PR #125, 11 Dec 2026): the free gaps line judged a gap only up to its first start
// the schedule rule (wear) accepts and then offered the whole rest of the gap (judgeGaps in calendar.ts, the gaps line
// in digest.ts). With a seat in a League + Knockout that starts some days ahead, the early starts of the gap open now
// pass and the later ones (while the edition's matches are owed) are refused, yet they sat inside the printed range:
// the executor refuses them, at the cost of a plan spent on a refused create, the class WEAR-4 set out to close. Now a
// gap lists only the runs of starts the rule accepts, on the same hourly grid (at most 8 ranges in all, as before), so no
// printed range holds a grid start the rule refuses; the header says so in a few words.
// R125A1-1 and R125A1-2 failed on c4655c3; R125A1-3 is a guard (it passed there too). WEAR4-5 keeps a squad that owes
// nothing on the very gaps of 8e8f056.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { scheduleRefusal } from '../../src/executor/rules.ts'
import { estimateMinutes } from '../../src/executor/slots.ts'
import { CALENDAR_SHAPES } from '../../src/snapshot/calendar.ts'
import { renderDigest } from '../../src/snapshot/digest.ts'
import type { AgentSnapshot } from '../../src/snapshot/snapshot.ts'
import type { Tournament, TournamentDetail } from '../../src/foxleague/types.ts'
import { snapshot, tournament } from '../fixtures.ts'

const H = 3600_000
const MIN = 60_000
const DAY = 86_400_000
const ceilMin = (ms: number) => Math.ceil(ms / MIN) * MIN
const iso = (ms: number) => new Date(ms).toISOString()
const minute = (ms: number) => `${new Date(ms).toISOString().slice(0, 16)}Z`

/** Champions FoxLeague not started yet, its first match `days` ahead: the squad owes it up to 17 matches from then. */
const champions = (days: number): Tournament =>
  (tournament(4122, { title: 'Champions FoxLeague', format: 'league_knockout', tier: 'gold', max_teams: 36, min_teams: 24, entry_fee_foxsy: 5000, round_interval_minutes: 90, has_third_place_match: false, status: 'open', started_at: null, creator_user_id: 1, deadline: iso(Date.now() + (days - 0.5) * DAY), starts_at: iso(Date.now() + days * DAY) }) as TournamentDetail).tournament

/** The agent with these tournaments of its own and one slot taken `slotDays` ahead (3 hours), FoxLeague's calendar free. */
function agentSees(mine: Tournament[], slotDays: number): AgentSnapshot {
  const s = snapshot()
  s.agent = { ...s.agent, index: 1 }
  s.auth!.myTournaments = { active: mine, completed: [] }
  s.market.calendar = CALENDAR_SHAPES.map(c => ({ ...c, free: [{ first: ceilMin(Date.now() + H), last: Date.now() + 40 * DAY }] }))
  const at = ceilMin(Date.now() + slotDays * DAY)
  s.market.slots = [{ id: 870, title: 'Later', start: at, end: at + 3 * H }]
  return s
}

const gapsLine = (d: string) => d.split('\n').find(l => l.startsWith("Free for a new tournament's whole window")) ?? ''
const header = (line: string) => line.slice(0, line.indexOf('): ') + 1)

/** A range of starts the line offers in a gap: its first and its last start; toEnd: "less the estimate" (the gap's end). */
interface Range { gapEnd: number; first: number; last: number; toEnd: boolean }
/** Every range of every gap the line lists, in the line's words: "from A to B less the estimate", "from A to B" or "A". */
function ranges(line: string): Range[] {
  const out: Range[] = []
  for (const g of line.matchAll(/(\S+Z) to (\S+Z) \(starts_at ([^)]*)\)/g)) {
    const gapEnd = Date.parse(g[2]!)
    for (const part of g[3]!.split(', ')) {
      const m = /^from (\S+Z) to (\S+Z)( less the estimate)?$/.exec(part) ?? /^(\S+Z)$/.exec(part)
      assert.ok(m, `a range the test cannot read: "${part}" in ${line}`)
      out.push({ gapEnd, first: Date.parse(m[1]!), last: Date.parse(m[2] ?? m[1]!), toEnd: Boolean(m[3]) })
    }
  }
  return out
}

/** A start some shape that fits the gap takes and the schedule rule accepts, judged as the own starts are (wearJudge). */
const someShapeAccepts = (s: AgentSnapshot, gapEnd: number, t: number) =>
  CALENDAR_SHAPES.some(c => t + estimateMinutes(c.format, c.teams, false) * MIN + H <= gapEnd && scheduleRefusal(s, { format: c.format, max_teams: c.teams, min_teams: 3, home_and_away: false, has_third_place_match: false, round_interval_minutes: 60, starts_at: iso(t) }, new Date()) === null)
/** The smallest field that fits a gap from `t`: the last start "less the estimate" can take. */
const smallestFits = (gapEnd: number, t: number) => CALENDAR_SHAPES.some(c => t + estimateMinutes(c.format, c.teams, false) * MIN + H <= gapEnd)

/** Each grid start of a range: hour by hour from its first start to its last (to the gap's end for "less the estimate"). */
function gridStarts(r: Range): number[] {
  const out: number[] = []
  for (let t = r.first; r.toEnd ? smallestFits(r.gapEnd, t) : t <= r.last; t += H) out.push(t)
  return out
}

test('R125A1-1 a gap with a League + Knockout ahead lists no hourly start the schedule rule refuses: the runs before and after it', () => {
  const lk = Date.now() + 6 * DAY
  const s = agentSees([champions(6)], 25)
  const line = gapsLine(renderDigest(s))
  const listed = ranges(line)
  assert.ok(listed.length > 0, line)
  for (const r of listed) {
    for (const t of gridStarts(r)) assert.ok(someShapeAccepts(s, r.gapEnd, t), `${minute(t)} lies in a printed range from ${minute(r.first)} and the schedule rule refuses it for every size that fits: ${line}`)
  }
  // Cut, not left out: the run before the edition's first match and the one after its weeks are both offered.
  assert.ok(listed.some(r => r.first < lk), `the starts before the League + Knockout are left out: ${line}`)
  assert.ok(listed.some(r => r.first > lk + 7 * DAY), `the starts after the League + Knockout's weeks are left out: ${line}`)
})

test('R125A1-2 the header says the gaps list only the starts the schedule rule accepts, hour by hour', () => {
  const head = header(gapsLine(renderDigest(agentSees([champions(6)], 25))))
  assert.match(head, /hour by hour/, head)
  assert.match(head, /only the starts the schedule rule \(wear\) accepts/, head)
  assert.match(head, /as your own starts/, head)
  assert.match(head, /left out/, head)
  assert.doesNotMatch(head, /a gap's first start/, head)
  assert.doesNotMatch(head, /\u2014|\bbots?\b|, (?:and|or) /i, head)
})

test('R125A1-3 guard: a gap the rule accepts whole is one range to its end less the estimate, as before', () => {
  const s = agentSees([], 8)
  const line = gapsLine(renderDigest(s))
  const listed = ranges(line)
  assert.ok(listed.length >= 2, line)
  for (const r of listed) assert.ok(r.toEnd, `a squad that owes nothing has its gaps cut: ${line}`)
  assert.equal(new Set(listed.map(r => r.gapEnd)).size, listed.length, `one range a gap: ${line}`)
})
