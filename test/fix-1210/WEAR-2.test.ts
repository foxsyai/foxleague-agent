// WEAR-2 (found while fixing WEAR-1, 10 Dec 2026): once a League + Knockout the team sits in has started, the create rule
// refuses every create until it is over (rules.ts runningLeagueKnockout: "your team is in T..., a League + Knockout that
// has started: no other tournament until it is over (1v1s and ranked stay open)"). The snapshot still offered starts
// (after WEAR-1 those past the edition's matches) and the free gaps of the calendar, with nothing saying creates are
// closed. Champions FoxLeague Edition I (T4122) seats 9 of the owner's 10 agents; FoxLeague marked it started at its
// deadline (started_at 9 Dec 14:00 UTC) and its matches run from 16 Dec 14:00 to 24 Dec 11:40 UTC: until then those
// agents would repeat refused creates. Now the plan is told, in the
// create rule's own terms, that no new tournament is created until it is over; no start is offered, the gaps line says
// the same and a planning snapshot reads no calendar meanwhile. The same function decides both (exported, unchanged).
// Since CHAMP-OUT (24 Dec 2026) the words say until the team is out of it or it is over: a team out is free again.
// WEAR2-1, WEAR2-2 and WEAR2-5 failed on 9928207; WEAR2-3 and WEAR2-4 guard WEAR-1's starts and its unknown case.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseAction } from '../../src/executor/actions.ts'
import { scheduleRefusal } from '../../src/executor/rules.ts'
import { CALENDAR_SHAPES } from '../../src/snapshot/calendar.ts'
import { renderDigest } from '../../src/snapshot/digest.ts'
import { takeSnapshot, type AgentSnapshot } from '../../src/snapshot/snapshot.ts'
import type { Tournament, TournamentDetail } from '../../src/foxleague/types.ts'
import { ADDR, dryWallet, setup, snapshot, tournament } from '../fixtures.ts'

const H = 3600_000
const MIN = 60_000
const DAY = 86_400_000
const ceilMin = (ms: number) => Math.ceil(ms / MIN) * MIN
const iso = (ms: number) => new Date(ms).toISOString()

/** Champions FoxLeague as the agent's own tournaments list it: 36 seats, one match every 60 minutes. */
function champions(more: Record<string, unknown> = {}): Tournament {
  const now = Date.now()
  return (tournament(4122, {
    title: 'Champions FoxLeague', format: 'league_knockout', tier: 'gold', max_teams: 36, min_teams: 24, entry_fee_foxsy: 5000,
    round_interval_minutes: 60, has_third_place_match: false, status: 'open', started_at: null, creator_user_id: 1,
    deadline: iso(now + 1.5 * DAY), starts_at: iso(now + 2 * DAY), ...more,
  }) as TournamentDetail).tournament
}
/** The edition under way: it started 6 hours ago. */
const started = () => champions({ status: 'active', started_at: iso(Date.now() - 6 * H), starts_at: iso(Date.now() - 6 * H) })

/** Agent `index` with these tournaments of its own (null: unread), FoxLeague's calendar free throughout. */
function agentSees(index: number, mine: Tournament[] | null): AgentSnapshot {
  const s = snapshot()
  s.agent = { ...s.agent, index }
  s.auth!.myTournaments = mine === null ? null : { active: mine, completed: [] }
  s.market.calendar = CALENDAR_SHAPES.map(c => ({ ...c, free: [{ first: ceilMin(Date.now() + H), last: Date.now() + 40 * DAY }] }))
  return s
}

const lines = (d: string) => d.split('\n')
/** The lines about a start for a create: the own starts, each shape and the wear line. */
const startLines = (d: string) => lines(d).filter(l => l.startsWith('Your own starts') || /^ {2}(round_robin|groups_knockout) of \d+ \(/.test(l) || /skipped for wear/.test(l))
const starts = (text: string) => [...text.matchAll(/starts_at (\d{4}-\d\d-\d\dT\d\d:\d\dZ)/g)].map(m => m[1]!)
const create = (at: string) => parseAction({ type: 'create_tournament', title: 'Evening Cup', format: 'round_robin', tier: 'silver', max_teams: 3, min_teams: 3, entry_fee_foxsy: 1000, registration_closes_minutes_before: 60, round_interval_minutes: 60, starts_at: at })

test('WEAR2-1 an agent whose League + Knockout has started is offered no start for a new tournament and is told why', async () => {
  const s = agentSees(1, [started()])
  const d = renderDigest(s)
  // Every start offered must be one the create goes through with: the running League + Knockout refuses them all.
  for (const at of starts(startLines(d).join('\n'))) {
    const m = setup()
    const [r] = await m.exec.run(m.agent(), dryWallet, s, [{ action: create(at), reason: '' }])
    assert.equal(r!.status, 'dry_run', `offered ${at}, refused: ${r!.summary}`)
  }
  assert.deepEqual(starts(startLines(d).join('\n')), [])
  const closed = lines(d).find(l => /League \+ Knockout that has started/.test(l) && /starts? for a new tournament/.test(l)) ?? ''
  assert.match(closed, /T4122/, d)
  assert.match(closed, /no new tournament until your team is out of it or it is over \(1v1s and ranked stay open\)/, closed)
  assert.doesNotMatch(closed, /—|\bbots?\b|, and |, or /i)
})

test('WEAR2-2 the free gaps line invites no create while the League + Knockout runs', () => {
  const s = agentSees(1, [started()])
  // One tournament on the public calendar, so the gaps line is written.
  const day8 = ceilMin(Date.now() + 8 * DAY)
  s.market.slots = [{ id: 870, title: 'Later', start: day8, end: day8 + 3 * H }]
  const gaps = lines(renderDigest(s)).find(l => l.startsWith("Free for a new tournament's whole window")) ?? ''
  assert.ok(gaps, 'the gaps line is missing')
  assert.match(gaps, /T4122, a League \+ Knockout that has started: no new tournament until your team is out of it or it is over/, gaps)
  assert.doesNotMatch(gaps, /starts_at from/, gaps)
})

test('WEAR2-3 an agent in a League + Knockout that has not started yet or is over still gets WEAR-1\'s judged starts', () => {
  for (const lk of [champions(), started()].map((t, i) => (i === 0 ? t : { ...t, status: 'completed' }))) {
    const s = agentSees(1, [lk])
    const d = renderDigest(s)
    const offered = starts(startLines(d).join('\n'))
    assert.ok(offered.length >= 3, `${lk.status}: no start offered:\n${startLines(d).join('\n')}`)
    for (const at of offered) assert.equal(scheduleRefusal(s, { format: 'round_robin', max_teams: 3, min_teams: 3, round_interval_minutes: 60, starts_at: iso(Date.parse(at)) }, new Date()), null)
    assert.doesNotMatch(d, /a League \+ Knockout that has started/)
  }
})

test('WEAR2-4 tournaments that could not be read stay unknown: no start offered and said why, no claim that one has started', () => {
  const d = renderDigest(agentSees(1, null))
  assert.deepEqual(starts(startLines(d).join('\n')), [])
  assert.match(d, /no start offered: your current tournaments could not be read/)
  assert.doesNotMatch(d, /a League \+ Knockout that has started/)
})

test('WEAR2-5 a planning snapshot reads no calendar of free starts while creates are closed', async () => {
  const base = snapshot()
  const asked: unknown[] = []
  const fox: Record<string, unknown> = {
    config: async () => base.config, user: async (a: string) => (a === ADDR ? base.profile : null), team: async () => base.team, players: async () => [],
    tournaments: async () => [], leaderboard: async () => ({ users: [], total: 0, limit: 200, offset: 0 }), floorPrices: async () => [], listings: async () => [],
    shopStatus: async () => base.auth!.shop, dailyAllowance: async () => base.auth!.allowance, activeMatch: async () => null,
    myTournaments: async () => ({ active: [started()], completed: [] }), upcomingMatches: async () => ({ lead_minutes: 30, my_team_name: 'Agent', matches: [] }),
    challengesForMe: async () => [], matchHistory: async () => [], leagueInvitations: async () => [], recentSales: async () => [],
    tournamentAvailability: async (q: { from?: string; days?: number }) => {
      asked.push(q)
      const from = Date.parse(q.from ?? iso(Date.now()))
      return { from: iso(from), to: iso(from + 14 * DAY), busy: [], free: [{ first: iso(from), last: iso(from + 14 * DAY) }], from_refusal: null, conflict: null, next_free: iso(from) }
    },
  }
  const chain = { account: async () => ({ balance: 0n, nonce: 1 }), esdts: async () => [], egldUsd: async () => 25, query: async () => { throw new Error('no pool in this test') } }
  const s = await takeSnapshot({ chain, fox } as never, { wallet: { ...dryWallet, address: ADDR } }, new Date(), { matchFacts: { get: () => undefined, put: () => undefined } })
  assert.equal(asked.length, 0, `FoxLeague's calendar was read ${asked.length} times while no create can pass`)
  assert.match(renderDigest(s), /T4122, a League \+ Knockout that has started: no new tournament until your team is out of it or it is over/)
})
