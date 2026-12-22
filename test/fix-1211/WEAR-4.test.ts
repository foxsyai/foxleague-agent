// WEAR-4 (an open item of the WEAR section, 11 Dec 2026): the free gaps line of the snapshot ("Free for a new
// tournament's whole window", digest.ts) listed every gap of the agent's own calendar as free for a new tournament:
// (a) while its tournaments, team, game settings or roster could not be read, although the own starts line said no
// start can be judged and the executor refuses every create until then; (b) with no regard to wear, so an agent in
// Champions FoxLeague was shown gaps in which the schedule rule refuses every start of every size. Now (a) the line
// says none, unknown and not free, in the judge's own words (squadUnread and the tournaments-unread answer, as the own
// starts line); (b) each gap is judged as the own starts are (wearJudge: every shape of CALENDAR_SHAPES that fits, from
// 3 teams at one match every 60 min), listed from its first start, hour by hour, the schedule rule accepts; a gap with
// none is left out. The header says so in a few words. The list of time slots taken is unchanged.
// WEAR4-1 to WEAR4-4 failed on 8e8f056; WEAR4-5 and WEAR4-6 are guards (they passed there too).

import { mock, test } from 'node:test'
import assert from 'node:assert/strict'
import { CREATE_START_MAX_MS, OFFERED_START_MIN_MS } from '../../src/executor/actions.ts'
import { scheduleRefusal } from '../../src/executor/rules.ts'
import { estimateMinutes, freeGaps, planLeadMs, SMALLEST_ESTIMATE_MIN } from '../../src/executor/slots.ts'
import { CALENDAR_SHAPES } from '../../src/snapshot/calendar.ts'
import { renderDigest } from '../../src/snapshot/digest.ts'
import type { AgentSnapshot } from '../../src/snapshot/snapshot.ts'
import { MAX_TICK_MINUTES } from '../../src/store/settings.ts'
import type { Tournament, TournamentDetail } from '../../src/foxleague/types.ts'
import { snapshot, tournament } from '../fixtures.ts'

const H = 3600_000
const MIN = 60_000
const DAY = 86_400_000
const ceilMin = (ms: number) => Math.ceil(ms / MIN) * MIN
const floorMin = (ms: number) => Math.floor(ms / MIN) * MIN
const iso = (ms: number) => new Date(ms).toISOString()
const minute = (ms: number) => `${new Date(ms).toISOString().slice(0, 16)}Z`

/** Champions FoxLeague before its start, as WEAR-1 has it: the squad owes up to 17 matches until about 14 days ahead. */
const champions = (): Tournament =>
  (tournament(4122, { title: 'Champions FoxLeague', format: 'league_knockout', tier: 'gold', max_teams: 36, min_teams: 24, entry_fee_foxsy: 5000, round_interval_minutes: 90, has_third_place_match: false, status: 'open', started_at: null, creator_user_id: 1, deadline: iso(Date.now() + 1.5 * DAY), starts_at: iso(Date.now() + 2 * DAY) }) as TournamentDetail).tournament

/** The agent with these tournaments of its own and one slot taken `slotDays` ahead (3 hours), FoxLeague's calendar free. */
function agentSees(mine: Tournament[], slotDays = 8): AgentSnapshot {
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
/** Each gap the line lists: its window and its first and last start (the last less the estimate). */
const listed = (line: string) => [...line.matchAll(/(\S+Z) to (\S+Z) \(starts_at from (\S+Z) to (\S+Z) less the estimate\)/g)].map(m => ({ start: Date.parse(m[1]!), end: Date.parse(m[2]!), first: Date.parse(m[3]!) }))

/** A start of a shape the schedule rule accepts as the own starts are judged (wearJudge): from 3 teams, every 60 min. */
const accepts = (s: AgentSnapshot, c: { format: string; teams: number }, t: number) =>
  scheduleRefusal(s, { format: c.format, max_teams: c.teams, min_teams: 3, home_and_away: false, has_third_place_match: false, round_interval_minutes: 60, starts_at: iso(t) }, new Date()) === null
/** A start some shape that fits the gap takes and the schedule rule accepts. */
const someShapeAccepts = (s: AgentSnapshot, g: { end: number }, t: number) => CALENDAR_SHAPES.some(c => t + estimateMinutes(c.format, c.teams, false) * MIN + H <= g.end && accepts(s, c, t))

test('WEAR4-1 while the tournaments, the team, the game settings or the roster could not be read, no gap is free: none, unknown', () => {
  const kinds: { name: string; s: () => AgentSnapshot; why: RegExp }[] = [
    { name: 'tournaments', s: () => { const s = agentSees([]); s.auth!.myTournaments = null; return s }, why: /your current tournaments could not be read/ },
    { name: 'upcoming matches of one under way', s: () => { const s = agentSees([(tournament(901, { format: 'round_robin', max_teams: 8, min_teams: 4, status: 'active', started_at: iso(Date.now() - DAY), starts_at: iso(Date.now() - DAY) }) as TournamentDetail).tournament]); s.auth!.upcoming = null; return s }, why: /your current tournaments could not be read/ },
    { name: 'team', s: () => { const s = agentSees([]); s.team = null; s.warnings.push('team: HTTP 502'); return s }, why: /your team could not be read/ },
    { name: 'settings', s: () => { const s = agentSees([]); s.config = null; s.warnings.push('config: HTTP 502'); return s }, why: /FoxLeague's game settings could not be read/ },
    { name: 'roster', s: () => { const s = agentSees([]); s.players = []; s.warnings.push('players: HTTP 502'); return s }, why: /your roster could not be read/ },
  ]
  for (const k of kinds) {
    const d = renderDigest(k.s())
    const gaps = gapsLine(d)
    assert.match(gaps, /^Free for a new tournament's whole window: none: /, `${k.name}: ${gaps}`)
    assert.match(gaps, k.why, `${k.name}: ${gaps}`)
    assert.match(gaps, /\(unknown, not free\)$/, `${k.name}: ${gaps}`)
    assert.doesNotMatch(gaps, /starts_at from/, `${k.name}: ${gaps}`)
    // The own starts line says the same: no start offered while it is unread.
    assert.doesNotMatch(d.split('\n').filter(l => l.startsWith('Your own starts') || /^ {2}(round_robin|groups_knockout) of \d+ \(/.test(l)).join('\n'), /starts_at/, k.name)
  }
})

test('WEAR4-2 an agent in Champions FoxLeague is shown no gap in which the schedule rule refuses every start of every size', () => {
  const s = agentSees([champions()])
  const line = gapsLine(renderDigest(s))
  const gaps = listed(line)
  assert.ok(gaps.length > 0, `the gap after the edition's weeks is listed: ${line}`)
  for (const g of gaps) assert.ok(someShapeAccepts(s, g, g.first), `${minute(g.start)} to ${minute(g.end)} from ${minute(g.first)} is listed and the schedule rule refuses its first start for every size: ${line}`)
  // The gap before T870 (8 days ahead) lies inside the weeks it wears the squad down: left out.
  assert.ok(gaps.every(g => g.start > Date.now() + 8 * DAY), `a gap of the worn weeks is listed: ${line}`)
})

test('WEAR4-3 a gap that opens inside the worn weeks is listed from its first hour the schedule rule accepts', () => {
  const s = agentSees([champions()], 20)
  const line = gapsLine(renderDigest(s))
  const first = listed(line)[0]
  assert.ok(first, line)
  // The gap open now runs to T870, 20 days ahead: its starts until about 14 days ahead are worn.
  assert.ok(first.start < Date.now() + 2 * H, `the gap open now: ${line}`)
  assert.ok(someShapeAccepts(s, first, first.first), `${minute(first.first)}: ${line}`)
  assert.ok(!someShapeAccepts(s, first, first.first - H), `an hour before ${minute(first.first)} is accepted too: the gap is cut too late: ${line}`)
  assert.ok(first.first > Date.now() + 8 * DAY, line)
})

test('WEAR4-4 the header says in a few words how the gaps are judged', () => {
  const head = header(gapsLine(renderDigest(agentSees([]))))
  assert.match(head, /schedule rule \(wear\)/, head)
  assert.match(head, /as your own starts/, head)
  assert.match(head, /left out/, head)
  assert.doesNotMatch(head, /\u2014|\bbots?\b|, (?:and|or) /i, head)
})

test('WEAR4-5 guard: an agent that owes nothing is shown the very gaps of 8e8f056, the time slots taken unchanged', () => {
  mock.timers.enable({ apis: ['Date'], now: Date.now() })
  try {
    const now = Date.now()
    const s = agentSees([])
    // Ten slots, two days apart from 4 days ahead: more gaps than the 8 listed.
    s.market.slots = Array.from({ length: 10 }, (_, i) => ({ id: 880 + i, title: `Slot ${i}`, start: ceilMin(now + (4 + 2 * i) * DAY), end: ceilMin(now + (4 + 2 * i) * DAY) + 3 * H }))
    const d = renderDigest(s)
    // The gaps as 8e8f056 computed them (digest.ts), from the same clock, from the earliest start of CREATE-96 (22 Dec
    // 2026: a public tournament the agent creates keeps registration open 96 hours).
    const earliest = ceilMin(now + OFFERED_START_MIN_MS + planLeadMs(MAX_TICK_MINUTES))
    const before = freeGaps(s.market.slots, now + H, now + CREATE_START_MAX_MS)
      .map(g => ({ start: ceilMin(g.start), end: floorMin(g.end) }))
      .map(g => ({ ...g, first: Math.max(g.start + H, earliest) }))
      .filter(g => g.end - g.first >= H + SMALLEST_ESTIMATE_MIN * MIN)
      .slice(0, 8)
      .map(g => `${minute(g.start)} to ${minute(g.end)} (starts_at from ${minute(g.first)} to ${minute(g.end - H)} less the estimate)`)
      .join('; ')
    const line = gapsLine(d)
    assert.equal(line.slice(line.indexOf('): ') + 3), before, line)
    const taken = d.split('\n').filter(l => /^ {2}T88\d "Slot \d" /.test(l))
    assert.equal(taken.length, 10, 'every slot taken is listed')
    assert.match(d, /Tournament time slots taken \(UTC; a created tournament reserves 1 h before its start to 1 h after start \+ FoxLeague's estimate, ~3 min per match; it may not overlap these\): /)
  } finally {
    mock.timers.reset()
  }
})

test('WEAR4-6 guard: the time slots taken are listed as before while creates are closed or the squad is unread', () => {
  const closed = agentSees([(tournament(812, { format: 'round_robin', max_teams: 8, min_teams: 4, creator_user_id: 100, status: 'open', starts_at: iso(Date.now() + 4 * DAY), deadline: iso(Date.now() + 3.9 * DAY) }) as TournamentDetail).tournament])
  const unread = agentSees([])
  unread.auth!.myTournaments = null
  for (const s of [closed, unread, agentSees([champions()])]) {
    const d = renderDigest(s)
    assert.match(d, /\n {2}T870 "Later" \d\d-\d\d \d\d:\d\d to \d\d-\d\d \d\d:\d\d\n/, d)
  }
})
