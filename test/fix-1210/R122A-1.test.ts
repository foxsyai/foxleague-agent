// R122A-1 (the agent review of PR #122, low): the line "starts skipped for wear ... from X to Y" kept only the first and
// the last start the schedule rule refused for a shape. An agent with two wear windows, accepted starts between them, was
// told a range that held a start it was offered as its own, so the plan read its own start as one the rule refuses. Each
// run of refused starts on the grid, ended by an offered one, is now named as it is: at most two a shape, then "and more".
// R122A-1a and R122A-1b failed on 30b2a42.

import { test } from 'node:test'
import assert from 'node:assert/strict'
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

/** A home-and-away round robin of 8 the team sits in, not started: 14 matches of its own over 55 hours. */
const league = (id: number, startsInDays: number): Tournament =>
  (tournament(id, {
    format: 'round_robin', max_teams: 8, min_teams: 8, home_and_away: true, round_interval_minutes: 60, status: 'open', started_at: null,
    creator_user_id: 1, deadline: iso(Date.now() + (startsInDays - 0.5) * DAY), starts_at: iso(Date.now() + startsInDays * DAY),
  }) as TournamentDetail).tournament

/** A round robin of 12 the team sits in, not started: 11 matches of its own over about 33 hours. */
const short = (id: number, startsInDays: number): Tournament =>
  (tournament(id, {
    format: 'round_robin', max_teams: 12, min_teams: 12, round_interval_minutes: 30, status: 'open', started_at: null,
    creator_user_id: 1, deadline: iso(Date.now() + (startsInDays - 0.5) * DAY), starts_at: iso(Date.now() + startsInDays * DAY),
  }) as TournamentDetail).tournament

/** Agent `index` in `mine`, FoxLeague's calendar free throughout. */
function agentSees(index: number, mine: Tournament[]): AgentSnapshot {
  const s = snapshot()
  s.agent = { ...s.agent, index }
  s.auth!.myTournaments = { active: mine, completed: [] }
  s.market.calendar = CALENDAR_SHAPES.map(c => ({ ...c, free: [{ first: ceilMin(Date.now() + H), last: Date.now() + 40 * DAY }] }))
  return s
}

const at = (x: string) => Date.parse(x)
/** A shape's part of the wear line: from its name to the next "; ". */
const partOf = (d: string, shape: string) => {
  const note = d.split('\n').find(l => /skipped for wear/.test(l)) ?? ''
  const p = note.split('; ').find(x => x.includes(`${shape} from `)) ?? ''
  return p.slice(p.indexOf(`${shape} from `))
}
/** The ranges the wear line names for a shape: each "from X to Y" of its part. */
function namedRuns(d: string, shape: string): { first: number; last: number }[] {
  const part = partOf(d, shape)
  return [...part.matchAll(/from (\S+Z) to (\S+Z)/g)].map(m => ({ first: at(m[1]!), last: at(m[2]!) }))
}
/** No range named for a shape holds a start offered for it. */
function noOfferedInside(mine: () => Tournament[], d: string, shape: string) {
  const starts = offered(mine, shape)
  for (const r of namedRuns(d, shape)) {
    const inside = starts.filter(t => t >= r.first && t <= r.last)
    assert.deepEqual(inside.map(t => iso(t)), [], `${shape}: the range from ${iso(r.first)} to ${iso(r.last)} holds starts it is offered`)
  }
}
/** Every start the agents of one install are offered for a shape: agents 0 to 9 take the 10 starts listed in turn. */
function offered(mine: () => Tournament[], shape: string): number[] {
  const out = new Set<number>()
  for (let i = 0; i < 10; i++) {
    const line = renderDigest(agentSees(i, mine())).split('\n').find(l => l.startsWith(`  ${shape} (`)) ?? ''
    for (const m of line.matchAll(/starts_at (\S+?Z)/g)) out.add(at(m[1]!))
    for (const m of (/the next free ones[^:]*: (.*)$/.exec(line)?.[1] ?? '').matchAll(/\S+Z/g)) out.add(at(m[0]))
  }
  return [...out].sort((a, b) => a - b)
}

test('R122A-1a two wear windows with offered starts between them: no range the plan is told holds a start it is offered', () => {
  // One league from 2 days ahead (the earliest start offered is 3 days ahead), another from 5.5 days ahead.
  const mine = () => [league(501, 2), league(502, 5.5)]
  const d = renderDigest(agentSees(0, mine()))
  // A round robin of 3 is offered starts between the two windows (a larger shape, judged from 3 teams up, may not be).
  const runs = namedRuns(d, 'round_robin of 3')
  assert.ok(runs.length > 0, `no range named:\n${d}`)
  assert.ok(offered(mine, 'round_robin of 3').some(t => t > runs[0]!.first && t < Math.max(...runs.map(r => r.last))), 'no start offered between the two windows: the case is not built')
  for (const c of CALENDAR_SHAPES) {
    const shape = `${c.format} of ${c.teams}`
    assert.ok(namedRuns(d, shape).length > 0, `no range named for ${shape}:\n${d}`)
    noOfferedInside(mine, d, shape)
  }
  const note = d.split('\n').find(l => /skipped for wear/.test(l)) ?? ''
  assert.doesNotMatch(note, /—|\bbots?\b|, and |, or /i, note)
})

test('R122A-1b one window is one range; more than two runs a shape are cut to two and "and more"', () => {
  const one = renderDigest(agentSees(0, [league(501, 2)]))
  assert.equal(namedRuns(one, 'round_robin of 3').length, 1, one)
  // Three shorter leagues close together: three wear windows for a round robin of 3, with starts offered between them
  // (the wear of each league counts against the starts after it, so the gaps are short). 25 hours later than on 30b2a42
  // (2, 3.8 and 6.95 days): the first start offered moved from 3 days to 97 hours ahead (CREATE-96, 22 Dec 2026).
  const SHIFT = 25 / 24
  const mine = () => [short(601, 2 + SHIFT), short(602, 3.8 + SHIFT), short(603, 6.95 + SHIFT)]
  const many = renderDigest(agentSees(0, mine()))
  const note = many.split('\n').find(l => /skipped for wear/.test(l)) ?? ''
  const part = partOf(many, 'round_robin of 3')
  assert.equal(namedRuns(many, 'round_robin of 3').length, 2, part)
  assert.match(part, /^round_robin of 3 from \S+Z to \S+Z, from \S+Z to \S+Z and more$/, part)
  assert.match(note, /your other tournaments \(T601, T602, T603\)/, note)
  noOfferedInside(mine, many, 'round_robin of 3')
})
