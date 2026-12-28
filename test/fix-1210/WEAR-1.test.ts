// WEAR-1 (the owner's 10 agents, 2 to 9 Dec 2026): about 50 creates of a tournament were refused by the schedule rule
// (rules.ts scheduleRefusal): "the schedule would wear the squad down: up to 20 matches (3 here plus 17 still owed to
// your other tournaments at the same time) in about 5.0 h ... need ~2200 condition, the squad has ~1440 above 30 at its
// start ...". 9 of the 10 sit in Champions FoxLeague Edition I (T4122, a League + Knockout), whose 17 matches a team may
// play run in the second half of December. The snapshot offered each agent its own start and the next free ones from
// FoxLeague's calendar (src/snapshot/calendar.ts), checked only against the time slots of other tournaments, so the
// agents kept picking starts inside that window or just after it, where the squad is projected drained ("need ~220, the
// squad has ~72 above 30 at its start in 412 h"). No money was lost (refused before booking), but each plan repeated
// the refused idea with a new title or size.
// Now every start offered for a shape is one scheduleRefusal itself, unchanged, accepts for this agent's own squad and
// tournaments, judged for every field from 3 teams up to the shape's size at one match every 60 min. The starts it
// refuses are skipped and the plan is told why; when the agent's tournaments could not be read no start is offered
// (unknown is never free). WEAR1-1 to WEAR1-5, WEAR1-7 and WEAR1-8 failed on 943319e; WEAR1-6 guards an agent with nothing
// owed.
// WEAR-6 (11 Dec 2026): a squad with no card read is offered no start in one line of its own; WEAR1-8 holds that line
// in place of every shape's "no start the schedule rule accepts".

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseAction } from '../../src/executor/actions.ts'
import { scheduleRefusal } from '../../src/executor/rules.ts'
import { CALENDAR_SHAPES, START_SPACING_MS } from '../../src/snapshot/calendar.ts'
import { renderDigest } from '../../src/snapshot/digest.ts'
import { takeSnapshot, type AgentSnapshot } from '../../src/snapshot/snapshot.ts'
import type { Tournament, TournamentDetail } from '../../src/foxleague/types.ts'
import { ADDR, dryWallet, setup, snapshot, tournament } from '../fixtures.ts'

const H = 3600_000
const MIN = 60_000
const DAY = 86_400_000
const ceilMin = (ms: number) => Math.ceil(ms / MIN) * MIN
const minute = (ms: number) => `${new Date(ms).toISOString().slice(0, 16)}Z`
const iso = (ms: number) => new Date(ms).toISOString()

/**
 * Champions FoxLeague as the agent's own tournaments list it before its start: 36 seats, one match every 90 minutes
 * from 2 days ahead, so its 190 matches run for about 12 days and a team owes up to 17 of them (8 league, 9 knockout).
 */
function champions(more: Record<string, unknown> = {}): Tournament {
  const now = Date.now()
  return (tournament(4122, {
    title: 'Champions FoxLeague', format: 'league_knockout', tier: 'gold', max_teams: 36, min_teams: 24, entry_fee_foxsy: 5000,
    round_interval_minutes: 90, has_third_place_match: false, status: 'open', started_at: null, creator_user_id: 1,
    deadline: iso(now + 1.5 * DAY), starts_at: iso(now + 2 * DAY), ...more,
  }) as TournamentDetail).tournament
}

/** Agent `index` with these tournaments of its own (null: the list could not be read), FoxLeague's calendar free throughout. */
function agentSees(index: number, mine: Tournament[] | null, free = [{ first: ceilMin(Date.now() + H), last: Date.now() + 40 * DAY }]): AgentSnapshot {
  const s = snapshot()
  s.agent = { ...s.agent, index }
  s.auth!.myTournaments = mine === null ? null : { active: mine, completed: [] }
  s.market.calendar = CALENDAR_SHAPES.map(c => ({ ...c, free }))
  return s
}

const shapeLine = (d: string, shape: string) => d.split('\n').find(l => l.startsWith(`  ${shape} (`)) ?? ''
/** Every start a shape's line offers: the agent's own and the next free ones. */
const offered = (line: string) => [...line.matchAll(/\d{4}-\d\d-\d\dT\d\d:\d\dZ/g)].map(m => m[0])
const ownStart = (line: string) => /your start for this shape: starts_at (\S+?)(;|$)/.exec(line)?.[1]

/** The create a start is judged as: every field from 3 teams up to the shape's size, one match every 60 minutes. */
const judged = (c: { format: string; teams: number }, at: string) => ({ format: c.format, max_teams: c.teams, min_teams: 3, round_interval_minutes: 60, has_third_place_match: false, starts_at: iso(Date.parse(at)) })

test('WEAR1-1 every start offered to an agent in Champions FoxLeague is one the schedule rule accepts for its shape', () => {
  const s = agentSees(1, [champions()])
  const d = renderDigest(s)
  for (const c of CALENDAR_SHAPES) {
    const line = shapeLine(d, `${c.format} of ${c.teams}`)
    const starts = offered(line)
    assert.ok(starts.length > 0, `no start offered at all: ${line}`)
    for (const at of starts) {
      const worn = scheduleRefusal(s, judged(c, at), new Date())
      assert.equal(worn, null, `${c.format} of ${c.teams} at ${at} is offered and the executor refuses it: ${worn}`)
    }
  }
})

test('WEAR1-2 the create an agent in Champions FoxLeague makes at its own start goes through the executor', async () => {
  const s = agentSees(1, [champions()])
  const d = renderDigest(s)
  // A round robin of 3 and one of 8 that may start with 4 teams (the field the live refusals judged): both at 60 min.
  for (const [max, min, shape] of [[3, 3, 'round_robin of 3'], [8, 4, 'round_robin of 8']] as const) {
    const at = ownStart(shapeLine(d, shape))
    assert.ok(at, `no own start for ${shape}`)
    // Its top is the fixture's best XI OVR of 20, read at the create (CREATE-TOP, 22 Dec 2026).
    const create = parseAction({ type: 'create_tournament', title: 'Evening Cup', format: 'round_robin', tier: 'silver', max_teams: max, min_teams: min, entry_fee_foxsy: 1000, registration_closes_minutes_before: 60, round_interval_minutes: 60, starts_at: at, ovr_max: 20 })
    const m = setup({ fox: { bestXiOvr: async () => ({ best_xi_ovr: 20 }) } })
    const [r] = await m.exec.run(m.agent(), dryWallet, s, [{ action: create, reason: '' }])
    assert.equal(r!.status, 'dry_run', `${shape} at its own start ${at}: ${r!.summary}`)
  }
})

test('WEAR1-3 the plan is told the size and interval a start was judged for and why the earlier starts are skipped', () => {
  const d = renderDigest(agentSees(1, [champions()]))
  const head = d.split('\n').find(l => l.startsWith('Your own starts for a new tournament')) ?? ''
  assert.match(head, /one match every 60 min/, head)
  assert.match(head, /from 3 teams/, head)
  assert.match(head, /can still be refused/, head)
  const note = d.split('\n').find(l => /skipped for wear/.test(l)) ?? ''
  assert.ok(note, `no line says why the earlier starts are not offered:\n${d}`)
  assert.match(note, /still owe[sd]? matches to your other tournaments \(T4122\)/, note)
  assert.match(note, /from \d{4}-\d\d-\d\dT\d\d:\d\dZ to \d{4}-\d\d-\d\dT\d\d:\d\dZ/, note)
  // Text for people: no em dash, no Oxford comma, never the word for an automated player.
  const own = [head, note, ...CALENDAR_SHAPES.map(c => shapeLine(d, `${c.format} of ${c.teams}`))].join('\n')
  assert.doesNotMatch(own, /—|\bbots?\b/i)
  assert.doesNotMatch(own, /, and |, or /, 'no Oxford comma')
})

test('WEAR1-4 tournaments that could not be read are unknown, never free of wear: no start is offered and the plan is told why', () => {
  // GET /api/tournaments/my failed.
  const unread = renderDigest(agentSees(1, null))
  // A tournament under way whose upcoming matches could not be read (what it still owes is unknown, MON-1). A round
  // robin: a League + Knockout under way closes every create before the schedule rule is asked (WEAR-2).
  const s = agentSees(1, [champions({ format: 'round_robin', max_teams: 8, min_teams: 4, status: 'active', started_at: iso(Date.now() - DAY), starts_at: iso(Date.now() - DAY) })])
  s.auth!.upcoming = null
  const blind = renderDigest(s)
  for (const d of [unread, blind]) {
    for (const c of CALENDAR_SHAPES) {
      const line = shapeLine(d, `${c.format} of ${c.teams}`)
      assert.ok(line, `the shape is not listed:\n${d}`)
      assert.deepEqual(offered(line), [], `a start is offered while the wear cannot be judged: ${line}`)
      assert.match(line, /could not be read/, line)
      assert.match(line, /no start offered/, line)
    }
  }
})

test('WEAR1-5 the pick by agent number works on the accepted starts: ten agents in Champions FoxLeague get ten different starts, each accepted', t => {
  // One moment for all ten plans: a minute that passed between two of them moved a start by a minute (seen once, 28 Dec 2026).
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() })
  const d0 = renderDigest(agentSees(0, [champions()]))
  const line0 = shapeLine(d0, 'round_robin of 3')
  // Agent 0 takes the first accepted start; its next free ones are the second to the fourth, which agents 1 to 3 take.
  const [first, ...next] = offered(line0)
  assert.equal(ownStart(line0), first)
  const own = Array.from({ length: 10 }, (_, i) => ownStart(shapeLine(i === 0 ? d0 : renderDigest(agentSees(i, [champions()])), 'round_robin of 3')))
  assert.deepEqual(own.slice(1, 4), next.slice(0, 3), 'agents 1 to 3 take the starts after agent 0\'s')
  assert.equal(new Set(own).size, 10, own.join(', '))
  const s = agentSees(0, [champions()])
  for (const at of own) assert.equal(scheduleRefusal(s, judged({ format: 'round_robin', teams: 3 }, at!), new Date()), null, `agent start ${at} is refused`)
})

test('WEAR1-6 an agent with nothing owed elsewhere is offered the same starts as before, with no line about wear', () => {
  // FoxLeague's calendar free from 5 days ahead: the first start is that minute, the next ones a booking apart.
  const first = ceilMin(Date.now() + 5 * DAY)
  const free = [{ first, last: first + 20 * DAY }]
  for (const index of [0, 3, 9]) {
    const d = renderDigest(agentSees(index, [], free))
    assert.equal(ownStart(shapeLine(d, 'round_robin of 3')), minute(first + index * START_SPACING_MS))
    assert.doesNotMatch(d, /skipped for wear/)
  }
})

test('WEAR1-7 a planning snapshot reads FoxLeague\'s next 14 days when the wear rule refuses every start of the first and offers a start that passes', async () => {
  const base = snapshot()
  const POS = ['GK', 'DEF', 'DEF', 'DEF', 'DEF', 'MID', 'MID', 'MID', 'MID', 'FWD', 'FWD', 'GK', 'DEF', 'DEF', 'MID', 'MID', 'FWD', 'FWD']
  const STATS = ['speed', 'accuracy', 'defense', 'power', 'control', 'vision', 'stamina']
  const raw = (n: number, position: string) => ({
    nft_nonce: n, name: `P${n}`, position, rarity: 'Common', condition: 100, stats_dirty: false, competitive_matches: 20, listed_for_sale: false,
    created_at: iso(Date.now() - DAY), ...Object.fromEntries(STATS.flatMap(k => [[k, 20], [`${k}_synced`, 20], [`${k}_xp`, 0]])),
  })
  const asked: { format: string; teams: number; days?: number }[] = []
  const fox: Record<string, unknown> = {
    config: async () => base.config, user: async (a: string) => (a === ADDR ? base.profile : null), team: async () => base.team,
    players: async (a: string) => (a === ADDR ? POS.map((p, i) => raw(i + 1, p)) : []),
    tournaments: async () => [], leaderboard: async () => ({ users: [], total: 0, limit: 200, offset: 0 }), floorPrices: async () => [], listings: async () => [],
    shopStatus: async () => base.auth!.shop, dailyAllowance: async () => base.auth!.allowance, activeMatch: async () => null,
    myTournaments: async () => ({ active: [champions()], completed: [] }), upcomingMatches: async () => ({ lead_minutes: 30, my_team_name: 'Agent', matches: [] }),
    challengesForMe: async () => [], matchHistory: async () => [], leagueInvitations: async () => [], recentSales: async () => [],
    leagueInvitationsView: async () => ({ seats_lock_at: iso(Date.now() + DAY), invitations: [] }),
    // FoxLeague's calendar free over each window it is asked for.
    tournamentAvailability: async (q: { format: string; teams: number; days?: number; from?: string }) => {
      asked.push(q)
      const from = Date.parse(q.from ?? iso(Date.now()))
      return { from: iso(from), to: iso(from + (q.days ?? 7) * DAY), busy: [], free: [{ first: iso(from), last: iso(from + (q.days ?? 7) * DAY) }], from_refusal: null, conflict: null, next_free: iso(from) }
    },
  }
  const chain = { account: async () => ({ balance: 0n, nonce: 1 }), esdts: async () => [], egldUsd: async () => 25, query: async () => { throw new Error('no pool in this test') } }
  const facts = { get: () => undefined, put: () => undefined }
  const s = await takeSnapshot({ chain, fox } as never, { wallet: { ...dryWallet, address: ADDR } }, new Date(), { matchFacts: facts })
  assert.equal(s.players.length, 18, s.warnings.join('; '))
  // Champions FoxLeague plays until about 14 days ahead: no start of the first 14 days passes, so each shape reads on.
  for (const c of CALENDAR_SHAPES) {
    const reads = asked.filter(q => q.format === c.format && q.teams === c.teams).map(q => q.days)
    assert.ok(reads.length >= 2, `${c.format} of ${c.teams} read only ${reads.join(', ')} days: its starts of the first 14 days are all refused for wear`)
  }
  const line = shapeLine(renderDigest(s), 'round_robin of 3')
  const at = ownStart(line)
  assert.ok(at, `no start offered: ${line}`)
  assert.equal(scheduleRefusal(s, judged({ format: 'round_robin', teams: 3 }, at), new Date()), null)
})

test('WEAR1-8 a squad with no card read passes no start: the schedule rule refuses every create, so none is offered', () => {
  const s = agentSees(1, [])
  s.players = []
  const d = renderDigest(s)
  const own = d.split('\n').filter(l => l.startsWith('Your own starts') || CALENDAR_SHAPES.some(c => l.startsWith(`  ${c.format} of ${c.teams} (`)) || /skipped for wear/.test(l))
  assert.deepEqual(offered(own.join('\n')), [], `a start is offered to a squad the schedule rule cannot field:\n${own.join('\n')}`)
  // WEAR-6 (11 Dec 2026): one line says why in place of the shapes and their starts skipped for wear.
  assert.equal(own.length, 1, own.join('\n'))
  assert.match(own[0]!, /^Your own starts for a new tournament: none: your wallet has no card of your saved eleven and bench to field /, own[0])
})
