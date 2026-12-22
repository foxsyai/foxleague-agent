// R122A-3 (the agent review of PR #122, low): wearJudge read two unknowns as an answer. The schedule rule
// (rules.ts scheduleRefusal) answers null without the team or FoxLeague's game settings, so every start was listed as
// one that "passes the executor's schedule rule" although nothing was judged; a roster that could not be read
// (snapshot.ts: `players: []` with a "players: " warning) is no card at all, so every start was skipped "for wear" and
// each shape read all three windows of FoxLeague's calendar (9 reads instead of 3). Neither reached a signature: the
// create is judged again from the snapshot taken before it runs and refused (no settings: checkAction's first line;
// no team: squadLegal; no roster: scheduleRefusal, then squadLegal).
// Now none of them offers a start: one line says which could not be read (unknown, not free) and that the executor
// refuses every create until then. The reads stop after one window a shape (as R122A-2 for unread tournaments).
// A roster read whole and empty is no unknown: the schedule rule judges it as before (WEAR1-8).
// R122A3-1 to R122A3-4 failed on 5cd9a07; R122A3-5 guards the empty roster read.
// R123A-2 (the agent review of PR #123, a note on the tests): the executor half of R122A3-1 to R122A3-3 held only that
// the create is refused; it now holds the refusal named above as well. A guard: it passed on 1e2e4d7 too.
// WEAR-5 (11 Dec 2026): with the roster unread the create rule now refuses before the schedule rule, in its own words;
// R122A3-3's executor half holds those in place of the schedule rule's.
// WEAR-6 (11 Dec 2026): a roster read whole and empty is offered no start in one line of its own (no card to field)
// in place of every start skipped for wear; R122A3-5 holds that line.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseAction } from '../../src/executor/actions.ts'
import { CALENDAR_SHAPES } from '../../src/snapshot/calendar.ts'
import { renderDigest } from '../../src/snapshot/digest.ts'
import { takeSnapshot, type AgentSnapshot } from '../../src/snapshot/snapshot.ts'
import { ADDR, dryWallet, setup, snapshot } from '../fixtures.ts'

const DAY = 86_400_000
const MIN = 60_000
const iso = (ms: number) => new Date(ms).toISOString()
const minute = (ms: number) => `${new Date(Math.ceil(ms / MIN) * MIN).toISOString().slice(0, 16)}Z`

const POS = ['GK', 'DEF', 'DEF', 'DEF', 'DEF', 'MID', 'MID', 'MID', 'MID', 'FWD', 'FWD', 'GK', 'DEF', 'DEF', 'MID', 'MID', 'FWD', 'FWD']
const STATS = ['speed', 'accuracy', 'defense', 'power', 'control', 'vision', 'stamina']
const roster = () => POS.map((position, i) => ({
  nft_nonce: i + 1, name: `P${i + 1}`, position, rarity: 'Common', condition: 100, stats_dirty: false, competitive_matches: 20, listed_for_sale: false,
  created_at: iso(Date.now() - DAY), ...Object.fromEntries(STATS.flatMap(k => [[k, 20], [`${k}_synced`, 20], [`${k}_xp`, 0]])),
}))
const fails = async () => { throw new Error('HTTP 502') }

/** A planning snapshot of the agent with these FoxLeague routes replaced; the calendar reads it asked for. */
async function planning(over: Record<string, unknown>) {
  const base = snapshot()
  const asked: { format: string; teams: number; days?: number }[] = []
  const fox: Record<string, unknown> = {
    config: async () => base.config, user: async (a: string) => (a === ADDR ? base.profile : null), team: async () => base.team,
    players: async (a: string) => (a === ADDR ? roster() : []),
    tournaments: async () => [], leaderboard: async () => ({ users: [], total: 0, limit: 200, offset: 0 }), floorPrices: async () => [], listings: async () => [],
    shopStatus: async () => base.auth!.shop, dailyAllowance: async () => base.auth!.allowance, activeMatch: async () => null,
    myTournaments: async () => ({ active: [], completed: [] }), upcomingMatches: async () => ({ lead_minutes: 30, my_team_name: 'Agent', matches: [] }),
    challengesForMe: async () => [], matchHistory: async () => [], leagueInvitations: async () => [], recentSales: async () => [],
    // FoxLeague's calendar free over each window it is asked for.
    tournamentAvailability: async (q: { format: string; teams: number; days?: number; from?: string }) => {
      asked.push(q)
      const from = Date.parse(q.from ?? iso(Date.now()))
      return { from: iso(from), to: iso(from + (q.days ?? 7) * DAY), busy: [], free: [{ first: iso(from), last: iso(from + (q.days ?? 7) * DAY) }], from_refusal: null, conflict: null, next_free: iso(from) }
    },
    ...over,
  }
  const chain = { account: async () => ({ balance: 0n, nonce: 1 }), esdts: async () => [], egldUsd: async () => 25, query: async () => { throw new Error('no pool in this test') } }
  const s = await takeSnapshot({ chain, fox } as never, { wallet: { ...dryWallet, address: ADDR } }, new Date(), { matchFacts: { get: () => undefined, put: () => undefined } })
  return { s, asked }
}

/** The lines of the plan about the agent's own starts: the head, a line a shape and the wear note. */
function startLines(s: AgentSnapshot): string[] {
  return renderDigest(s).split('\n').filter(l => l.startsWith('Your own starts for a new tournament') || CALENDAR_SHAPES.some(c => l.startsWith(`  ${c.format} of ${c.teams} (`)) || /skipped for wear/.test(l))
}

/** At most one 14-day read a shape, as R122A-2 holds for tournaments that could not be read. */
function assertOneReadAShape(asked: { format: string; teams: number; days?: number }[]): void {
  for (const c of CALENDAR_SHAPES) {
    const reads = asked.filter(q => q.format === c.format && q.teams === c.teams).map(q => q.days)
    assert.ok(reads.length <= 1, `${c.format} of ${c.teams}: ${reads.length} reads (${reads.join(', ')} days) while no start can be judged`)
  }
}

/** No start offered, the unknown named, nothing said to pass the schedule rule or to be skipped for wear. */
function assertUnknown(lines: string[], what: RegExp, until: string): void {
  const all = lines.join('\n')
  assert.equal(lines.length, 1, `one line, no start listed by shape:\n${all}`)
  assert.match(lines[0]!, /^Your own starts for a new tournament: none offered: /, all)
  assert.match(lines[0]!, what, all)
  assert.match(lines[0]!, /\(unknown, not free\)/, all)
  assert.match(lines[0]!, new RegExp(`the executor refuses every create until ${until} read$`), all)
  assert.doesNotMatch(all, /starts_at|\d{4}-\d\d-\d\dT\d\d:\d\dZ/, all)
  assert.doesNotMatch(all, /passes the executor's schedule rule/, all)
  assert.doesNotMatch(all, /skipped for wear|no start the schedule rule accepts/, all)
  // Text for people: no em dash, no Oxford comma, never the word for an automated player.
  assert.doesNotMatch(all, /\u2014|\bbots?\b|, (?:and|or) /i, all)
}

/**
 * What the executor does with a create at a start 5 days ahead on this snapshot (dry run): the line's "refuses every
 * create until it is read" must hold. The untouched fixture takes the same create (WEAR1-2's own round robin of 3).
 */
async function createOn(s: AgentSnapshot) {
  // Its top is the fixture's best XI OVR of 20, read at the create (CREATE-TOP, 22 Dec 2026).
  const create = parseAction({ type: 'create_tournament', title: 'Evening Cup', format: 'round_robin', tier: 'silver', max_teams: 3, min_teams: 3, entry_fee_foxsy: 1000, registration_closes_minutes_before: 60, round_interval_minutes: 60, starts_at: minute(Date.now() + 5 * DAY), ovr_max: 20 })
  const m = setup({ fox: { bestXiOvr: async () => ({ best_xi_ovr: 20 }) } })
  const [r] = await m.exec.run(m.agent(), dryWallet, s, [{ action: create, reason: '' }])
  return r!
}

test('R122A3-0 the create the cases below are held to goes through on the untouched snapshot', async () => {
  const r = await createOn(snapshot())
  assert.equal(r.status, 'dry_run', r.summary)
})

test('R122A3-1 a team that could not be read offers no start and says so; the executor refuses the create', async () => {
  const { s, asked } = await planning({ team: fails })
  assert.equal(s.team, null, 'the team must be unread in this case')
  assert.ok(s.warnings.some(w => w.startsWith('team: ')), s.warnings.join('; '))
  assert.equal(s.players.length, 18, s.warnings.join('; '))
  assertOneReadAShape(asked)
  assertUnknown(startLines(s), /: your team could not be read \(/, 'it is')
  const unread = snapshot()
  unread.team = null
  unread.warnings.push('team: HTTP 502')
  const r = await createOn(unread)
  assert.equal(r.status, 'refused', r.summary)
  // squadLegal: the schedule rule answers nothing without the team.
  assert.match(r.summary, /: no team$/, r.summary)
})

test('R122A3-2 game settings that could not be read offer no start and say so; the executor refuses the create', async () => {
  const { s, asked } = await planning({ config: fails })
  assert.equal(s.config, null, 'the game settings must be unread in this case')
  assert.ok(s.team, 'the team is read in this case')
  assertOneReadAShape(asked)
  assertUnknown(startLines(s), /: FoxLeague's game settings could not be read \(/, 'it is')
  const unread = snapshot()
  unread.config = null
  unread.warnings.push('config: HTTP 502')
  const r = await createOn(unread)
  assert.equal(r.status, 'refused', r.summary)
  // checkAction's first line: nothing is judged without the game settings.
  assert.match(r.summary, /: live config unavailable \(GET \/api\/config failed\): refusing to act blind$/, r.summary)
})

test('R122A3-3 a roster that could not be read is unknown, never worn: no start offered, one read a shape; the executor refuses the create', async () => {
  const { s, asked } = await planning({ players: fails })
  assert.deepEqual(s.players, [], 'the roster must be unread in this case')
  assert.ok(s.warnings.some(w => w.startsWith('players: ')), s.warnings.join('; '))
  assertOneReadAShape(asked)
  assertUnknown(startLines(s), /: your roster could not be read \(/, 'it is')
  const unread = snapshot()
  unread.players = []
  unread.warnings.push('players: HTTP 502')
  const r = await createOn(unread)
  assert.equal(r.status, 'refused', r.summary)
  // The create rule's own refusal before the schedule rule (WEAR-5, 11 Dec 2026): it was scheduleRefusal's "the squad
  // has ~0 above 30", the words of wear for a roster that was never read.
  assert.match(r.summary, /: your roster could not be read \(unknown, never empty\): nothing is judged blind, so no tournament is created until it is read$/, r.summary)
})

test('R122A3-4 the team, the game settings and the roster unread together are named in one line', async () => {
  const { s, asked } = await planning({ team: fails, config: fails, players: fails })
  assertOneReadAShape(asked)
  assertUnknown(startLines(s), /: your team, FoxLeague's game settings and your roster could not be read \(/, 'they are')
})

test('R122A3-5 a roster read whole and empty is no unknown: no start; the line says there is no card to field', async () => {
  // FoxLeague answers the roster with no card (every card sold, sent away or in an auction): read, not unknown.
  const { s } = await planning({ players: async () => [] })
  assert.deepEqual(s.players, [])
  assert.ok(!s.warnings.some(w => w.startsWith('players: ')), s.warnings.join('; '))
  const all = startLines(s).join('\n')
  assert.doesNotMatch(all, /could not be read/, all)
  assert.doesNotMatch(all, /starts_at/, all)
  // WEAR-6 (11 Dec 2026): one line in place of the schedule rule's "starts skipped for wear" at every start.
  assert.match(all, /^Your own starts for a new tournament: none: your wallet has no card of your saved eleven and bench to field /, all)
})
