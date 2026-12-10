// R123A-1 (the agent review of PR #123, low): readCalendar stopped reading a shape's calendar after one window only when
// that window held a start for the schedule rule to judge. With the agent's tournaments, its team, FoxLeague's game
// settings or its roster unread and FoxLeague's first 14 days full for a shape (`free: []` or every free start clashing
// with a slot the agent sees taken), the rule was never asked and the shape still cost 2 or 3 reads, all thrown away:
// no start is offered while the rule cannot judge (WEAR-1, R122A-3). Nothing was signed; it wasted reads only.
// Now a rule that cannot judge is asked before any start is looked at: its "could not be read" does not depend on the
// start (R123A1-5 holds that), so each shape costs one read whatever the first window holds. The plan's line is the one
// R122A-2 (tournaments) and R122A-3 (team, settings, roster) hold; with the tournaments unread and all 30 days full it
// said "no free start in the next 30 days" after 3 reads, which one read cannot tell, so R122A-2's line says it now.
// R123A1-1 to R123A1-4 failed on 1e2e4d7 (2 or 3 reads a shape); R123A1-5 and R123A1-6 are guards and passed there too.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { scheduleRefusal } from '../../src/executor/rules.ts'
import { CALENDAR_SHAPES } from '../../src/snapshot/calendar.ts'
import { renderDigest } from '../../src/snapshot/digest.ts'
import { takeSnapshot, type AgentSnapshot } from '../../src/snapshot/snapshot.ts'
import type { Tournament, TournamentDetail } from '../../src/foxleague/types.ts'
import { ADDR, dryWallet, snapshot, tournament } from '../fixtures.ts'

const DAY = 86_400_000
const MIN = 60_000
const iso = (ms: number) => new Date(ms).toISOString()

const POS = ['GK', 'DEF', 'DEF', 'DEF', 'DEF', 'MID', 'MID', 'MID', 'MID', 'FWD', 'FWD', 'GK', 'DEF', 'DEF', 'MID', 'MID', 'FWD', 'FWD']
const STATS = ['speed', 'accuracy', 'defense', 'power', 'control', 'vision', 'stamina']
const roster = () => POS.map((position, i) => ({
  nft_nonce: i + 1, name: `P${i + 1}`, position, rarity: 'Common', condition: 100, stats_dirty: false, competitive_matches: 20, listed_for_sale: false,
  created_at: iso(Date.now() - DAY), ...Object.fromEntries(STATS.flatMap(k => [[k, 20], [`${k}_synced`, 20], [`${k}_xp`, 0]])),
}))
const fails = async () => { throw new Error('HTTP 502') }

/** A public open tournament 7 days ahead: a slot every agent's calendar sees taken. */
const TAKEN_AT = Math.ceil((Date.now() + 7 * DAY) / MIN) * MIN
const taken = (): Tournament => (tournament(900, { format: 'round_robin', max_teams: 8, min_teams: 4, status: 'open', starts_at: iso(TAKEN_AT), deadline: iso(TAKEN_AT - DAY) }) as TournamentDetail).tournament

/**
 * What FoxLeague's calendar holds in its first 14 days, for every shape: nothing free ('full'), only an hour around the
 * taken slot ('clash') or room throughout ('room'). `later` is the same for the windows after it.
 */
type Window = 'full' | 'clash' | 'room'
const freeOf = (w: Window, from: number, days: number) =>
  w === 'full' ? [] : w === 'clash' ? [{ first: iso(TAKEN_AT - 30 * MIN), last: iso(TAKEN_AT + 30 * MIN) }] : [{ first: iso(from), last: iso(from + days * DAY) }]

/** A planning snapshot of the agent with these FoxLeague routes replaced and this calendar; the calendar reads it asked for. */
async function planning(over: Record<string, unknown>, first: Window, later: Window) {
  const base = snapshot()
  const t0 = Date.now()
  const asked: { format: string; teams: number; days?: number; from?: string }[] = []
  const fox: Record<string, unknown> = {
    config: async () => base.config, user: async (a: string) => (a === ADDR ? base.profile : null), team: async () => base.team,
    players: async (a: string) => (a === ADDR ? roster() : []),
    tournaments: async (q: { status?: string; kind?: string }) => (q.status === 'open' && first === 'clash' ? [taken()] : []),
    leaderboard: async () => ({ users: [], total: 0, limit: 200, offset: 0 }), floorPrices: async () => [], listings: async () => [],
    shopStatus: async () => base.auth!.shop, dailyAllowance: async () => base.auth!.allowance, activeMatch: async () => null,
    myTournaments: async () => ({ active: [], completed: [] }), upcomingMatches: async () => ({ lead_minutes: 30, my_team_name: 'Agent', matches: [] }),
    challengesForMe: async () => [], matchHistory: async () => [], leagueInvitations: async () => [], recentSales: async () => [],
    tournamentAvailability: async (q: { format: string; teams: number; days?: number; from?: string }) => {
      asked.push(q)
      const from = Date.parse(q.from ?? iso(Date.now()))
      const days = q.days ?? 7
      const free = freeOf(from < t0 + DAY ? first : later, from, days)
      return { from: iso(from), to: iso(from + days * DAY), busy: [], free, from_refusal: null, conflict: null, next_free: free[0]?.first ?? null }
    },
    ...over,
  }
  const chain = { account: async () => ({ balance: 0n, nonce: 1 }), esdts: async () => [], egldUsd: async () => 25, query: async () => { throw new Error('no pool in this test') } }
  const s = await takeSnapshot({ chain, fox } as never, { wallet: { ...dryWallet, address: ADDR } }, new Date(), { matchFacts: { get: () => undefined, put: () => undefined } })
  return { s, asked }
}

const readsOf = (asked: { format: string; teams: number; days?: number }[], c: { format: string; teams: number }) => asked.filter(q => q.format === c.format && q.teams === c.teams).map(q => q.days)

/** At most one read a shape (the first 14 days): none of the rest can make a start the rule judges. */
function assertOneReadAShape(asked: { format: string; teams: number; days?: number }[], what: string): void {
  for (const c of CALENDAR_SHAPES) {
    const reads = readsOf(asked, c)
    assert.ok(reads.length <= 1, `${what}: ${c.format} of ${c.teams} cost ${reads.length} reads (${reads.join(', ')} days) while no start can be judged`)
  }
}

/** The lines of the plan about the agent's own starts: the head, a line a shape and the wear note. */
function startLines(s: AgentSnapshot): string[] {
  return renderDigest(s).split('\n').filter(l => l.startsWith('Your own starts for a new tournament') || CALENDAR_SHAPES.some(c => l.startsWith(`  ${c.format} of ${c.teams} (`)) || /skipped for wear/.test(l))
}

/** R122A-2's line for each shape: no start offered, the rule's own words, unknown and not free. */
function assertTournamentsUnread(lines: string[], what: string): void {
  const all = lines.join('\n')
  for (const c of CALENDAR_SHAPES) {
    const line = lines.find(l => l.startsWith(`  ${c.format} of ${c.teams} (`)) ?? ''
    assert.match(line, /^ {2}\S+ of \d+ \(estimate \d+ min\): no start offered: your current tournaments could not be read: not taking on another schedule blind \(unknown, not free\); the executor refuses every create until they are read$/, `${what}:\n${all}`)
  }
  assert.doesNotMatch(all, /starts_at|skipped for wear|no free start|no start the schedule rule accepts/, `${what}:\n${all}`)
}

/** R122A-3's one line: no start offered, the unknown named, nothing said to pass the schedule rule or to be skipped. */
function assertSquadUnread(lines: string[], named: string, until: string, what: string): void {
  const all = lines.join('\n')
  assert.deepEqual(lines, [`Your own starts for a new tournament: none offered: ${named} could not be read (unknown, not free), so no start can be judged for wear; the executor refuses every create until ${until} read`], `${what}:\n${all}`)
}

const KINDS = [
  { kind: 'tournaments', over: { myTournaments: fails }, check: (l: string[], w: string) => assertTournamentsUnread(l, w), unread: (s: AgentSnapshot) => s.auth?.myTournaments === null },
  { kind: 'team', over: { team: fails }, check: (l: string[], w: string) => assertSquadUnread(l, 'your team', 'it is', w), unread: (s: AgentSnapshot) => s.team === null },
  { kind: 'settings', over: { config: fails }, check: (l: string[], w: string) => assertSquadUnread(l, "FoxLeague's game settings", 'it is', w), unread: (s: AgentSnapshot) => s.config === null },
  { kind: 'roster', over: { players: fails }, check: (l: string[], w: string) => assertSquadUnread(l, 'your roster', 'it is', w), unread: (s: AgentSnapshot) => s.warnings.some(x => x.startsWith('players: ')) },
] as const

/** One unread kind with this calendar: at most one read a shape and the line of R122A-2 or R122A-3. */
async function oneKind(k: (typeof KINDS)[number], first: Window, later: Window): Promise<void> {
  const what = `${k.kind} unread, first 14 days ${first}, then ${later}`
  const { s, asked } = await planning(k.over, first, later)
  assert.ok(k.unread(s), `${what}: the ${k.kind} must be unread in this case (${s.warnings.join('; ')})`)
  assert.ok(asked.length > 0, `${what}: the calendar is read in this case`)
  if (first === 'clash') assert.ok(s.market.slots.some(w => w.id === 900), `${what}: the agent's calendar must see the slot taken`)
  assertOneReadAShape(asked, what)
  k.check(startLines(s), what)
}

const CASES = [
  { id: 'R123A1-1', first: 'full', later: 'room', says: "FoxLeague's first 14 days full for every shape" },
  { id: 'R123A1-2', first: 'full', later: 'full', says: "FoxLeague's 30 days full for every shape" },
  { id: 'R123A1-3', first: 'clash', later: 'room', says: 'the first 14 days hold only starts that clash with a taken slot' },
] as const

for (const c of CASES) {
  for (const k of KINDS) {
    test(`${c.id} ${c.says}, the ${k.kind} unread: one read a shape and the line that says so`, async () => {
      await oneKind(k, c.first, c.later)
    })
  }
}

test('R123A1-4 a tournament under way whose upcoming matches could not be read: one read a shape over a full first window', async () => {
  // What it still owes is unknown (MON-1): the schedule rule answers that the tournaments could not be read (WEAR1-4).
  const running = (tournament(901, { format: 'round_robin', max_teams: 8, min_teams: 4, status: 'active', started_at: iso(Date.now() - DAY), starts_at: iso(Date.now() - DAY) }) as TournamentDetail).tournament
  for (const later of ['room', 'full'] as const) {
    const what = `upcoming matches unread, first 14 days full, then ${later}`
    const { s, asked } = await planning({ myTournaments: async () => ({ active: [running], completed: [] }), upcomingMatches: fails }, 'full', later)
    assert.equal(s.auth?.upcoming, null, `${what}: the upcoming matches must be unread in this case`)
    assertOneReadAShape(asked, what)
    assertTournamentsUnread(startLines(s), what)
  }
})

test('R123A1-5 the schedule rule\'s "could not be read" does not depend on the start or the shape: one start asked tells every start', () => {
  const unread = snapshot()
  unread.auth!.myTournaments = null
  const blind = snapshot()
  blind.auth!.myTournaments = { active: [(tournament(901, { format: 'round_robin', max_teams: 8, min_teams: 4, status: 'active', started_at: iso(Date.now() - DAY), starts_at: iso(Date.now() - DAY) }) as TournamentDetail).tournament], completed: [] }
  blind.auth!.upcoming = null
  const now = new Date()
  for (const s of [unread, blind]) {
    for (const c of CALENDAR_SHAPES) {
      for (const days of [0, 3, 3.2, 7, 14, 20.5, 29, 30]) {
        const at = iso(Math.ceil((now.getTime() + days * DAY) / MIN) * MIN)
        assert.equal(scheduleRefusal(s, { format: c.format, max_teams: c.teams, min_teams: 3, has_third_place_match: false, round_interval_minutes: 60, starts_at: at }, now), 'your current tournaments could not be read: not taking on another schedule blind', `${c.format} of ${c.teams} at ${at}`)
      }
    }
  }
})

test('R123A1-6 a squad the rule can judge reads as before: one read a shape when the first 14 days have room, on past a full first window', async () => {
  const room = await planning({}, 'room', 'room')
  for (const c of CALENDAR_SHAPES) assert.deepEqual(readsOf(room.asked, c), [14], `${c.format} of ${c.teams}`)
  assert.match(startLines(room.s).join('\n'), /round_robin of 3 \(estimate \d+ min\): your start for this shape: starts_at /)
  const full = await planning({}, 'full', 'room')
  for (const c of CALENDAR_SHAPES) assert.deepEqual(readsOf(full.asked, c), [14, 14], `${c.format} of ${c.teams}`)
  const lines = startLines(full.s).join('\n')
  // The first start offered lies past the first 14 days, read in the second window.
  const own = /round_robin of 3 \(estimate \d+ min\): your start for this shape: starts_at (\S+?);/.exec(lines)?.[1]
  assert.ok(own && Date.parse(own) >= Date.now() + 14 * DAY - MIN, lines)
})
