// WEAR-6 (an open item of the WEAR section, 11 Dec 2026): a roster read whole and empty (FoxLeague leaves out every
// card in an auction, R122A3-5) was judged by the schedule rule like any squad: every start skipped "for wear" and up
// to three reads of FoxLeague's calendar a shape, all thrown away. With no card of the saved eleven and bench in the
// wallet (rules.ts matchSquad, the squad the schedule rule counts, empty) the executor refuses every create at any
// start: the schedule rule finds no condition to spend and the squad check (squadLegal) finds its cards missing.
// Now the snapshot offers no start and says so in one line, like a closure (createsClosed): the gaps line says none
// and a planning snapshot reads no calendar of free starts. A roster that could not be read stays R122A-3's unknown.
// WEAR6-1 to WEAR6-3 failed on 8e8f056; WEAR6-4 to WEAR6-6 are guards (they passed there too).

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseAction } from '../../src/executor/actions.ts'
import { CALENDAR_SHAPES } from '../../src/snapshot/calendar.ts'
import { renderDigest } from '../../src/snapshot/digest.ts'
import { takeSnapshot, type AgentSnapshot } from '../../src/snapshot/snapshot.ts'
import { ADDR, card, dryWallet, setup, snapshot } from '../fixtures.ts'

const H = 3600_000
const MIN = 60_000
const DAY = 86_400_000
const ceilMin = (ms: number) => Math.ceil(ms / MIN) * MIN
const iso = (ms: number) => new Date(ms).toISOString()
const minute = (ms: number) => `${new Date(ceilMin(ms)).toISOString().slice(0, 16)}Z`
const NO_CARD = /your wallet has no card of your saved eleven and bench to field \(sold, sent away or in an auction; the squad check and the schedule rule need them\)/

/** The agent's own snapshot with FoxLeague's calendar free throughout and one slot taken 8 days ahead. */
function agentSees(players: AgentSnapshot['players']): AgentSnapshot {
  const s = snapshot()
  s.agent = { ...s.agent, index: 1 }
  s.players = players
  s.market.calendar = CALENDAR_SHAPES.map(c => ({ ...c, free: [{ first: ceilMin(Date.now() + H), last: Date.now() + 40 * DAY }] }))
  const day8 = ceilMin(Date.now() + 8 * DAY)
  s.market.slots = [{ id: 870, title: 'Later', start: day8, end: day8 + 3 * H }]
  return s
}
/** Three cards the agent holds outside its saved eleven and bench (the fixture's squad is 1 to 18). */
const others = () => [card(41, 'GK', 'reserve'), card(42, 'DEF', 'reserve'), card(43, 'FWD', 'reserve')]

const lines = (d: string) => d.split('\n')
const startLines = (d: string) => lines(d).filter(l => l.startsWith('Your own starts') || /^ {2}(round_robin|groups_knockout) of \d+ \(/.test(l) || /skipped for wear/.test(l))
const gapsLine = (d: string) => lines(d).find(l => l.startsWith("Free for a new tournament's whole window")) ?? ''

/** A planning snapshot whose roster route answers `players`; the calendar reads it asked for. */
async function planning(players: () => Promise<unknown>) {
  const base = snapshot()
  const asked: { format: string; teams: number; days?: number }[] = []
  const fox: Record<string, unknown> = {
    config: async () => base.config, user: async (a: string) => (a === ADDR ? base.profile : null), team: async () => base.team, players,
    tournaments: async () => [], leaderboard: async () => ({ users: [], total: 0, limit: 200, offset: 0 }), floorPrices: async () => [], listings: async () => [],
    shopStatus: async () => base.auth!.shop, dailyAllowance: async () => base.auth!.allowance, activeMatch: async () => null,
    myTournaments: async () => ({ active: [], completed: [] }), upcomingMatches: async () => ({ lead_minutes: 30, my_team_name: 'Agent', matches: [] }),
    challengesForMe: async () => [], matchHistory: async () => [], leagueInvitations: async () => [], recentSales: async () => [],
    tournamentAvailability: async (q: { format: string; teams: number; days?: number; from?: string }) => {
      asked.push(q)
      const from = Date.parse(q.from ?? iso(Date.now()))
      return { from: iso(from), to: iso(from + (q.days ?? 7) * DAY), busy: [], free: [{ first: iso(from), last: iso(from + (q.days ?? 7) * DAY) }], from_refusal: null, conflict: null, next_free: iso(from) }
    },
  }
  const chain = { account: async () => ({ balance: 0n, nonce: 1 }), esdts: async () => [], egldUsd: async () => 25, query: async () => { throw new Error('no pool in this test') } }
  const s = await takeSnapshot({ chain, fox } as never, { wallet: { ...dryWallet, address: ADDR } }, new Date(), { matchFacts: { get: () => undefined, put: () => undefined } })
  return { s, asked }
}

/** One line, no start, the reason named; nothing said to be skipped for wear or unread. */
function assertNoCard(own: string[]): void {
  const all = own.join('\n')
  assert.equal(own.length, 1, `one line, no start listed by shape:\n${all}`)
  assert.match(own[0]!, /^Your own starts for a new tournament: none: /, all)
  assert.match(own[0]!, NO_CARD, all)
  assert.match(own[0]!, /the executor refuses a create at any start$/, all)
  assert.doesNotMatch(all, /starts_at|\d{4}-\d\d-\d\dT\d\d:\d\dZ/, all)
  assert.doesNotMatch(all, /skipped for wear|no start the schedule rule accepts|could not be read/, all)
  assert.doesNotMatch(all, /\u2014|\bbots?\b|, (?:and|or) /i, all)
}

test('WEAR6-1 a roster read whole and empty: no start offered, one line that says there is no card to field, no calendar read', async () => {
  const { s, asked } = await planning(async () => [])
  assert.deepEqual(s.players, [])
  assert.ok(!s.warnings.some(w => w.startsWith('players: ')), `read whole, not unread: ${s.warnings.join('; ')}`)
  for (const c of CALENDAR_SHAPES) {
    const reads = asked.filter(q => q.format === c.format && q.teams === c.teams).length
    assert.ok(reads <= 1, `${c.format} of ${c.teams}: ${reads} reads of FoxLeague's calendar for a plan offered no start`)
  }
  assertNoCard(startLines(renderDigest(s)))
})

test('WEAR6-2 cards in the wallet but none of the saved eleven and bench: the same line (the squad the rules count is empty)', () => {
  assertNoCard(startLines(renderDigest(agentSees(others()))))
})

test('WEAR6-3 the free gaps line invites no create when there is no card to field', () => {
  for (const players of [[], others()]) {
    const gaps = gapsLine(renderDigest(agentSees(players)))
    assert.match(gaps, /^Free for a new tournament's whole window: none: /, gaps)
    assert.match(gaps, NO_CARD, gaps)
    assert.doesNotMatch(gaps, /starts_at from/, gaps)
  }
})

test('WEAR6-4 guard: the executor refuses a create at any start on such a squad, as on 8e8f056 (the schedule rule first)', async () => {
  for (const players of [[], others()]) {
    // From 4.5 days: a public create keeps registration open 96 hours since 22 Dec 2026 (CREATE-96), so 3.5 days is
    // refused for that first; its top is the fixture's best XI OVR of 20, read at the create (CREATE-TOP).
    for (const days of [4.5, 5, 12, 29]) {
      const create = parseAction({ type: 'create_tournament', title: 'Evening Cup', format: 'round_robin', tier: 'silver', max_teams: 3, min_teams: 3, entry_fee_foxsy: 1000, registration_closes_minutes_before: 60, round_interval_minutes: 60, starts_at: minute(Date.now() + days * DAY), ovr_max: 20 })
      const m = setup({ fox: { bestXiOvr: async () => ({ best_xi_ovr: 20 }) } })
      const [r] = await m.exec.run(m.agent(), dryWallet, agentSees(players), [{ action: create, reason: '' }])
      assert.equal(r!.status, 'refused', `${players.length} cards, ${days} days: ${r!.summary}`)
      assert.match(r!.summary, /: the schedule would wear the squad down: .*the squad has ~0 above 30 /, r!.summary)
    }
  }
})

test('WEAR6-5 guard: a roster that could not be read stays unknown (R122A-3), never "no card"', () => {
  const s = agentSees([])
  s.warnings.push('players: HTTP 502')
  const own = startLines(renderDigest(s))
  assert.deepEqual(own, ['Your own starts for a new tournament: none offered: your roster could not be read (unknown, not free), so no start can be judged for wear; the executor refuses every create until it is read'])
})

test('WEAR6-6 guard: a squad with some of its cards in the wallet is judged as before, starts offered', () => {
  // 15 of the 18: three bench cards sold.
  const s = agentSees(snapshot().players.filter(p => p.nonce <= 15))
  const all = startLines(renderDigest(s)).join('\n')
  assert.doesNotMatch(all, NO_CARD, all)
  assert.match(all, /round_robin of 3 \(estimate 9 min\): your start for this shape: starts_at /, all)
})
