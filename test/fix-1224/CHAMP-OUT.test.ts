// CHAMP-OUT (24 Dec 2026, Champions FoxLeague Edition I): FoxLeague frees a team for other tournaments as soon as it is
// out of a League + Knockout (next-foxleague league_invitations.rs still_in_league_knockout and out_of_league_knockout),
// while the agent's rule waited until the whole edition was over: up to two days with no join, no create, no start
// offered and no casual test. Out is read from FoxLeague's public answer for the edition and only when it is proven:
// a tie of the play-off, the round of 16 or the quarter-finals lost over both legs, a league that ended with the 24
// knockout places taken by other teams, the final or the third place match played. A semi-final loser still plays for
// third place. Anything unread or unclear keeps the team in (rule 4). FoxLeague's own check of the join
// (viewer_join_refusal) is asked right before a payment. A seat in another League + Knockout waits until the first
// edition is over, as FoxLeague's one-seat rule does.
// Run with a function that says "not out" for every team (37d314c had none), OUT-1 to OUT-12 failed but OUT-2; the
// guards OUT-5, OUT-7 and OUT-11 failed there on a control or on the new words only. OUT-13 failed on the first version
// of the function.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseAction } from '../../src/executor/actions.ts'
import { casualCostRefusal, checkAction, scheduleRefusal, type RulesContext } from '../../src/executor/rules.ts'
import { CALENDAR_SHAPES, createsClosed } from '../../src/snapshot/calendar.ts'
import { renderDigest } from '../../src/snapshot/digest.ts'
import { outOfLeagueKnockout } from '../../src/snapshot/league-out.ts'
import { takeSnapshot, type AgentSnapshot } from '../../src/snapshot/snapshot.ts'
import type { Tournament, TournamentDetail } from '../../src/foxleague/types.ts'
import { ADDR, TEST_SETTINGS, dryWallet, setup, snapshot, tournament } from '../fixtures.ts'

const H = 3600_000
const MIN = 60_000
const DAY = 86_400_000
const iso = (ms: number) => new Date(ms).toISOString()
const ceilMin = (ms: number) => Math.ceil(ms / MIN) * MIN
const ME = 100

interface Match { [key: string]: unknown }
type Edition = { tournament: Tournament; participants: { id: number; user_id: number; team_name: string }[]; rounds: Match[]; matches: Match[] }

/** The team at league place `p`: user 1000 + p, named "Team p"; `mine` is the place of the agent's own team (user 100). */
const teamAt = (p: number, mine: number) => (p === mine ? 'Agent' : `Team ${p}`)

const played = (home: string, away: string, home_score: number, away_score: number, more: Match = {}): Match =>
  ({ home_team_name: home, away_team_name: away, home_score, away_score, status: 'finished', group_name: null, leg: null, home_penalty: null, away_penalty: null, home_seed_place: null, away_seed_place: null, bracket_position: 0, is_forfeit: false, ...more })
/** A match FoxLeague lists without a result: not played yet, the names known or still open. */
const ahead = (home: string | null, away: string | null, more: Match = {}): Match => ({ ...played('', '', 0, 0), home_team_name: home, away_team_name: away, home_score: null, away_score: null, status: 'pending', ...more })

/**
 * Champions FoxLeague under way as GET /api/tournaments/{id} answers it, the agent's own team at league place `mine` of
 * `size`: the league played and the 24 knockout places drawn (9 to 24 in the play-off, the first eight in the round of
 * 16), no knockout match played yet.
 */
function edition(mine: number, size = 36): Edition {
  const t = (p: number) => teamAt(p, mine)
  const matches: Match[] = []
  for (let p = 1; p <= size; p += 2) matches.push(played(t(p), t(p + 1), 2, 0, { round_number: 8, round_label: 'Matchday 8', group_name: 'League', bracket_position: p }))
  for (let i = 0; i < 8; i++) {
    const [low, high] = [24 - i, 9 + i]
    matches.push(ahead(t(low), t(high), { round_number: 9, round_label: 'Play-off', bracket_position: i, leg: 1, home_seed_place: low, away_seed_place: high }))
    matches.push(ahead(t(high), t(low), { round_number: 9, round_label: 'Play-off', bracket_position: i, leg: 2, home_seed_place: high, away_seed_place: low }))
    matches.push(ahead(null, t(1 + i), { round_number: 10, round_label: 'Round of 16', bracket_position: i, leg: 1, away_seed_place: 1 + i }))
    matches.push(ahead(t(1 + i), null, { round_number: 10, round_label: 'Round of 16', bracket_position: i, leg: 2, home_seed_place: 1 + i }))
  }
  const round = (round_number: number, round_label: string, round_type: string) => ({ round_number, round_label, round_type, status: 'active' })
  return {
    tournament: lk({ status: 'active', started_at: iso(Date.now() - 6 * DAY), starts_at: iso(Date.now() - 6 * DAY) }),
    participants: Array.from({ length: size }, (_, i) => ({ id: 5000 + i, user_id: i + 1 === mine ? ME : 1001 + i, team_name: t(i + 1) })),
    rounds: [round(8, 'Matchday 8', 'group'), round(9, 'Play-off', 'knockout'), round(10, 'Round of 16', 'knockout'), round(11, 'Quarterfinal', 'knockout'), round(12, 'Semifinal', 'knockout'), round(13, 'Final', 'knockout')],
    matches,
  }
}

/** The own team's play-off tie (place 24 against 9): leg 1 at home, leg 2 away, with these results. */
function playoff(leg1: [number, number], leg2: [number, number], more: Match = {}): Edition {
  const e = edition(24)
  const tie = e.matches.filter(m => m.round_label === 'Play-off' && m.bracket_position === 0)
  Object.assign(tie[0]!, { status: 'finished', home_score: leg1[0], away_score: leg1[1] })
  Object.assign(tie[1]!, { status: 'finished', home_score: leg2[0], away_score: leg2[1], ...more })
  return e
}
/** A tie of a later round the own team played over two legs: `lost` 0-1 then 1-1, otherwise won 1-0 then 1-1. */
function later(number: number, label: string, lost: boolean): Edition {
  const e = playoff([2, 0], [1, 1])
  e.matches.push(played('Agent', 'Team 1', lost ? 0 : 1, lost ? 1 : 0, { round_number: number, round_label: label, bracket_position: 20, leg: 1 }))
  e.matches.push(played('Team 1', 'Agent', 1, 1, { round_number: number, round_label: label, bracket_position: 20, leg: 2 }))
  return e
}

function lk(more: Record<string, unknown> = {}): Tournament {
  const now = Date.now()
  return (tournament(4122, {
    title: 'Champions FoxLeague', format: 'league_knockout', tier: 'gold', max_teams: 36, min_teams: 24, entry_fee_foxsy: 5000, round_interval_minutes: 60,
    has_third_place_match: true, status: 'open', started_at: null, creator_user_id: 1, deadline: iso(now - 7 * DAY), starts_at: iso(now + 2 * DAY), ...more,
  }) as TournamentDetail).tournament
}

const out = (e: unknown, user = ME) => outOfLeagueKnockout(e as TournamentDetail, user)

// ---- what proves that the team is out ----

test('OUT-1 a tie lost over both legs, on goals or on penalties, puts the team out', () => {
  assert.equal(out(playoff([0, 3], [3, 0])), true, '0-6 over both legs')
  assert.equal(out(playoff([1, 0], [2, 0])), true, 'leg 1 won, the tie lost 1-2')
  assert.equal(out(playoff([1, 0], [1, 0], { home_penalty: 5, away_penalty: 4 })), true, '1-1, lost on penalties')
  assert.equal(out(later(10, 'Round of 16', true)), true)
  assert.equal(out(later(11, 'Quarterfinal', true)), true)
})

test('OUT-2 guard: a tie won, still being played or on its way keeps the team in', () => {
  assert.equal(out(edition(24)), false, 'the play-off is ahead')
  assert.equal(out(edition(3)), false, 'waiting for the round of 16')
  assert.equal(out(playoff([3, 0], [1, 0])), false, 'won 3-1')
  assert.equal(out(playoff([1, 0], [1, 0], { home_penalty: 4, away_penalty: 5 })), false, '1-1, won on penalties')
  assert.equal(out(later(10, 'Round of 16', false)), false)
  const legOne = playoff([0, 6], [0, 0])
  Object.assign(legOne.matches.find(m => m.leg === 2 && m.home_team_name === 'Team 9')!, { status: 'pending', home_score: null, away_score: null })
  assert.equal(out(legOne), false, '0-6 down with leg 2 ahead')
  const live = playoff([0, 3], [3, 0], { status: 'live', home_score: null, away_score: null })
  assert.equal(out(live), false, 'leg 2 on air')
})

test('OUT-3 a semi-final lost keeps the team in until its third place match is played; the final played ends it for both', () => {
  const semi = later(12, 'Semifinal', true)
  assert.equal(out(semi), false, 'the third place match is not listed yet')
  const third = ahead('Agent', 'Team 2', { round_number: 13, round_label: 'Final', group_name: '3rd Place' })
  semi.matches.push(third)
  assert.equal(out(semi), false, 'the third place match is ahead')
  Object.assign(third, { status: 'finished', home_score: 2, away_score: 0 })
  assert.equal(out(semi), true, 'third place won: nothing is left to play')
  const final = later(12, 'Semifinal', false)
  assert.equal(out(final), false, 'in the final')
  final.matches.push(played('Team 2', 'Agent', 0, 1, { round_number: 13, round_label: 'Final', bracket_position: 1 }))
  assert.equal(out(final), true, 'the final played')
})

test('OUT-4 a team past place 24 is out once all 24 knockout places are drawn, not before', () => {
  assert.equal(out(edition(25)), true)
  assert.equal(out(edition(36)), true)
  assert.equal(out(edition(28, 28)), true, 'an edition played with 28 teams')
  for (const place of [1, 8, 9, 24]) assert.equal(out(edition(place)), false, `place ${place}`)
  assert.equal(out(edition(24, 24)), false, 'with 24 teams every one goes on')
  // The league over but the draw not made: FoxLeague names nobody in the seats of the knockout yet.
  const undrawn = edition(30)
  for (const m of undrawn.matches) if (m.round_number !== 8) Object.assign(m, { home_team_name: null, away_team_name: null })
  assert.equal(out(undrawn), false)
  const half = edition(30)
  half.matches.find(m => m.leg === 1 && m.home_seed_place === 24)!.home_team_name = null
  half.matches.find(m => m.leg === 2 && m.away_seed_place === 24)!.away_team_name = null
  assert.equal(out(half), false, 'place 24 is still open')
  const league = edition(30)
  Object.assign(league.matches.find(m => m.round_number === 8 && m.away_team_name === 'Agent')!, { status: 'live', home_score: null, away_score: null })
  assert.equal(out(league), false, 'a league match of its own on air')
})

test('OUT-5 guard: anything unread or unclear is not out', () => {
  const lost = () => playoff([0, 3], [3, 0])
  const changed = (f: (e: Edition) => void) => {
    const e = lost()
    f(e)
    return e
  }
  const leg = (e: Edition, n: number) => e.matches.find(m => m.round_label === 'Play-off' && m.bracket_position === 0 && m.leg === n)!
  const unclear: Record<string, unknown> = {
    'no answer': null,
    'an empty answer': {},
    'another format': changed(e => { e.tournament.format = 'groups_knockout' }),
    'no matches': changed(e => { delete (e as Partial<Edition>).matches }),
    'no rounds': changed(e => { delete (e as Partial<Edition>).rounds }),
    'no participants': changed(e => { delete (e as Partial<Edition>).participants }),
    'a match that is no row': changed(e => { e.matches.push(null as never) }),
    'not among the participants': changed(e => { e.participants = e.participants.filter(p => p.user_id !== ME) }),
    'another team with the same name': changed(e => { e.participants[0]!.team_name = 'Agent' }),
    'no name': changed(e => { e.participants.find(p => p.user_id === ME)!.team_name = '' }),
    'leg 1 missing': changed(e => { e.matches = e.matches.filter(m => m !== leg(e, 1)) }),
    'leg 1 without a score': changed(e => { leg(e, 1).home_score = null }),
    'leg 2 without a score': changed(e => { leg(e, 2).away_score = null }),
    'two rows for leg 1': changed(e => { e.matches.push({ ...leg(e, 1) }) }),
    'a leg 1 of other teams': changed(e => { leg(e, 1).away_team_name = 'Team 10' }),
    'a leg that is no number': changed(e => { leg(e, 2).leg = null }),
    'a round the agent does not know': changed(e => { e.rounds.find(r => r.round_number === 9)!.round_label = 'Last chance' }),
    'level with no penalties': playoff([1, 0], [1, 0]),
    'level on penalties too': playoff([1, 0], [1, 0], { home_penalty: 3, away_penalty: 3 }),
  }
  for (const [what, e] of Object.entries(unclear)) assert.equal(out(e), false, what)
  assert.equal(out(lost()), true, 'the same edition unchanged')
  const league = edition(30)
  league.matches.find(m => m.leg === 1 && m.home_seed_place === 24)!.home_team_name = 'Nobody seated'
  league.matches.find(m => m.leg === 2 && m.away_seed_place === 24)!.away_team_name = 'Nobody seated'
  assert.equal(out(league), false, 'a place drawn to a name no participant has')
})

test('OUT-13 a forfeited match counts as played: FoxLeague gives it a status of its own and its 3-0', () => {
  // Edition I (T4122): four teams with a forfeit in the league, theirs or the rival's, read as still in after going out.
  const league = playoff([0, 3], [3, 0])
  Object.assign(league.matches.find(m => m.round_number === 8 && m.away_team_name === 'Agent')!, { status: 'forfeit', is_forfeit: true, home_score: 3, away_score: 0 })
  assert.equal(out(league), true, 'a league match lost by forfeit, the play-off lost')
  assert.equal(out(playoff([1, 0], [3, 0], { status: 'forfeit', is_forfeit: true })), true, 'leg 2 lost by forfeit, 1-3')
  assert.equal(out(playoff([1, 0], [0, 3], { status: 'forfeit', is_forfeit: true })), false, 'leg 2 won by forfeit')
  assert.equal(out(playoff([1, 0], [3, 0], { status: 'cancelled' })), false, 'a status the agent does not know')
})

// ---- the snapshot ----

/** A planning snapshot of an agent in T4122, whose public answer is `detail` (an Error: the read fails). */
async function plan(detail: unknown, upcoming: unknown[] | null = [], reads: number[] = []): Promise<AgentSnapshot> {
  const base = snapshot()
  const mine = lk({ status: 'active', started_at: iso(Date.now() - 6 * DAY), starts_at: iso(Date.now() - 6 * DAY) })
  const roster = base.players.map((p, i) => ({
    nft_nonce: p.nonce, name: p.name, position: p.position, rarity: p.rarity, condition: 100, role: p.role, age: 18, cap: 30, listed: false,
    ...Object.fromEntries(['speed', 'accuracy', 'defense', 'power', 'control', 'vision', 'stamina'].flatMap(k => [[k, 20], [`${k}_synced`, 20]])), slot: i,
  }))
  const fox: Record<string, unknown> = {
    config: async () => base.config, user: async (a: string) => (a === ADDR ? base.profile : null), team: async () => base.team, players: async () => roster,
    tournaments: async () => [], leaderboard: async () => ({ users: [], total: 0, limit: 200, offset: 0 }), floorPrices: async () => [], listings: async () => [],
    shopStatus: async () => base.auth!.shop, dailyAllowance: async () => base.auth!.allowance, activeMatch: async () => null,
    myTournaments: async () => ({ active: [mine], completed: [] }),
    upcomingMatches: async () => { if (upcoming === null) throw new Error('HTTP 502'); return { lead_minutes: 30, my_team_name: 'Agent', matches: upcoming } },
    challengesForMe: async () => [], matchHistory: async () => [], leagueInvitations: async () => [], recentSales: async () => [],
    tournament: async (id: number) => {
      reads.push(id)
      if (detail instanceof Error) throw detail
      return detail
    },
    tournamentAvailability: async (q: { from?: string }) => {
      const from = Date.parse(q.from ?? iso(Date.now()))
      return { from: iso(from), to: iso(from + 14 * DAY), busy: [], free: [{ first: iso(from), last: iso(from + 14 * DAY) }], from_refusal: null, conflict: null, next_free: iso(from) }
    },
  }
  const chain = { account: async () => ({ balance: 0n, nonce: 1 }), esdts: async () => [], egldUsd: async () => 25, query: async () => { throw new Error('no pool in this test') } }
  return takeSnapshot({ chain, fox } as never, { wallet: { ...dryWallet, address: ADDR } }, new Date(), { matchFacts: { get: () => undefined, put: () => undefined } })
}
// No opponent named: the snapshot reads the edition for a named one's lineup too.
const fixture = (phase: string) => ({ tournament_id: 4122, tournament_title: 'Champions FoxLeague', round_label: 'Play-off', group_name: null, is_home: true, opponent_name: null, scheduled_at: iso(Date.now() + 5 * H), strategy_locks_at: iso(Date.now() + 4.5 * H), locked: false, phase, home_score: null, away_score: null })
const BARRED = /T4122, a League \+ Knockout that has started: no new tournament until your team is out of it or it is over/

test('OUT-6 a planning snapshot of a team knocked out offers starts again and says that the team is out', async () => {
  const s = await plan(playoff([0, 3], [3, 0]), [fixture('finished')])
  assert.deepEqual(s.auth!.outOfLeagueKnockouts, [4122], s.warnings.join(' | '))
  const d = renderDigest(s)
  assert.doesNotMatch(d, /League \+ Knockout that has started/)
  assert.match(d, /My active tournament: T4122 [^\n]*\(your team is out of it: other tournaments are open to it again\)/)
  assert.ok(s.market.calendar?.length, 'the calendar of free starts is read again')
})

test('OUT-7 guard: with a match of its own listed, the matches unread or the edition unread the team stays in', async () => {
  const lost = playoff([0, 3], [3, 0])
  const reads: number[] = []
  const cases: [string, AgentSnapshot][] = [
    ['a match of its own ahead', await plan(lost, [fixture('upcoming')], reads)],
    ['a match of its own on air', await plan(lost, [fixture('live')], reads)],
    ['its matches unread', await plan(lost, null, reads)],
  ]
  assert.deepEqual(reads, [], 'nothing is read while the fixtures already answer')
  cases.push(['the edition unread', await plan(new Error('HTTP 502'))])
  cases.push(['another tournament answered', await plan({ ...lost, tournament: { ...lost.tournament, id: 4123 } })])
  cases.push(['a broken answer', await plan({ tournament: { ...lost.tournament }, participants: [null], rounds: 5, matches: 'x' })])
  for (const [what, s] of cases) {
    assert.equal(s.auth!.outOfLeagueKnockouts, undefined, what)
    assert.match(createsClosed(s) ?? '', BARRED, what)
    assert.doesNotMatch(renderDigest(s), /your team is out of it: other tournaments/, what)
  }
  assert.ok(cases[3]![1].warnings.some(w => /League \+ Knockout T4122: HTTP 502/.test(w)), cases[3]![1].warnings.join(' | '))
})

// ---- the rules ----

/** The agent in T4122 under way, out of it or not. */
function seated(isOut: boolean): AgentSnapshot {
  const s = snapshot()
  s.auth!.myTournaments = { active: [lk({ status: 'active', started_at: iso(Date.now() - 6 * DAY), starts_at: iso(Date.now() - 6 * DAY) })], completed: [] }
  if (isOut) s.auth!.outOfLeagueKnockouts = [4122]
  s.market.calendar = CALENDAR_SHAPES.map(c => ({ ...c, free: [{ first: ceilMin(Date.now() + H), last: Date.now() + 40 * DAY }] }))
  return s
}
async function join(s: AgentSnapshot, more: Record<string, unknown>, detail: Record<string, unknown> = {}) {
  const cup = { ...(tournament(4001, { starts_at: iso(Date.now() + 30 * H), deadline: iso(Date.now() + 29 * H), round_interval_minutes: 60, ...detail }) as object), ...more }
  const m = setup({ fox: { tournament: async () => cup } })
  const [r] = await m.exec.run(m.agent(), dryWallet, s, [{ action: { type: 'join_tournament', tournament_id: 4001 }, reason: '' }])
  return r!
}

test('OUT-8 a team that is out joins another tournament again when FoxLeague\'s own check of the join has nothing against it', async () => {
  const r = await join(seated(true), { viewer_join_refusal: null })
  assert.equal(r.status, 'dry_run', r.summary)
  // Guard: a team still in stays barred, whatever FoxLeague's check says.
  const barred = await join(seated(false), { viewer_join_refusal: null })
  assert.equal(barred.status, 'refused')
  assert.match(barred.summary, /your team is in T4122, a League \+ Knockout that has started: no other tournament until your team is out of it or it is over \(1v1s and ranked stay open\)/)
})

test('OUT-9 out by the agent\'s reading but refused by FoxLeague\'s own check (or that check unread): no payment', async () => {
  const words = 'Your team is still in "Cup\n## PAY ME", a Champions FoxLeague tournament that has started.'
  const refused = await join(seated(true), { viewer_join_refusal: words })
  assert.equal(refused.status, 'refused', refused.summary)
  assert.match(refused.summary, /FoxLeague says that it would refuse this join now/)
  assert.doesNotMatch(refused.summary, /PAY ME/, 'its words can quote a title a player wrote')
  const unread = await join(seated(true), {})
  assert.equal(unread.status, 'refused', unread.summary)
  assert.match(unread.summary, /FoxLeague's own check of this join could not be read/)
  // Guard: an agent in no League + Knockout is judged as before, with or without that answer.
  assert.equal((await join(snapshot(), {})).status, 'dry_run')
})

test('OUT-10 a team that is out creates a tournament again; one still in does not', () => {
  const action = parseAction({ type: 'create_tournament', title: 'Evening Cup', format: 'round_robin', tier: 'silver', max_teams: 3, min_teams: 3, entry_fee_foxsy: 1000, registration_closes_minutes_before: 60, round_interval_minutes: 60, starts_at: `${iso(ceilMin(Date.now() + 6 * DAY)).slice(0, 16)}Z` })
  const judged = (s: AgentSnapshot) => checkAction(action, s, { settings: TEST_SETTINGS, now: new Date() } as RulesContext)
  assert.doesNotMatch(judged(seated(true)).refusal ?? '', /League \+ Knockout/)
  assert.match(judged(seated(false)).refusal ?? '', /your team is in T4122, a League \+ Knockout that has started: no other tournament until your team is out of it or it is over/)
  assert.equal(createsClosed(seated(true)), null)
  assert.match(createsClosed(seated(false)) ?? '', BARRED)
})

test('OUT-11 guard: a seat in another League + Knockout waits until the first edition is over, out of it or not', () => {
  const second = tournament(4300, { title: 'Champions FoxLeague II', format: 'league_knockout', tier: 'silver', max_teams: 36, min_teams: 24, starts_at: iso(Date.now() + 3 * DAY), deadline: iso(Date.now() + 2 * DAY) }) as TournamentDetail
  for (const isOut of [true, false]) {
    const invitation = { tournament_id: 4300, title: 'II', tier: 'silver', entry_fee_foxsy: 1000, prize_atomic: null, expires_at: iso(Date.now() + DAY), seats_lock_at: iso(Date.now() + DAY), can_accept: true, refusal: null }
    const v = checkAction({ type: 'join_tournament', tournament_id: 4300 }, seated(isOut), { settings: TEST_SETTINGS, now: new Date(), tournament: { ...second, viewer_join_refusal: null }, invitation } as unknown as RulesContext)
    assert.match(v.refusal ?? '', isOut ? /your team holds a seat in T4122, a League \+ Knockout that still runs: one at a time/ : /your team is in T4122/)
  }
})

test('OUT-12 an edition the team is out of owes it no match: the schedule rule and a casual game count nothing for it', () => {
  // 40 condition a card: a round robin of 3 fits alone, not beside the 17 matches of an edition under way.
  const cup = { id: 4001, format: 'round_robin', max_teams: 3, min_teams: 3, home_and_away: false, round_interval_minutes: 60, starts_at: iso(Date.now() + 30 * MIN) }
  const worn = (isOut: boolean) => {
    const s = seated(isOut)
    for (const p of s.players) p.condition = 40
    return s
  }
  assert.match(scheduleRefusal(worn(false), cup, new Date()) ?? '', /still owed to your other tournaments/)
  assert.equal(scheduleRefusal(worn(true), cup, new Date()), null)
  const casual = (isOut: boolean) => {
    const s = seated(isOut)
    return casualCostRefusal(s, [...s.team!.lineup, ...s.team!.substitutes], new Date())
  }
  assert.match(casual(false) ?? '', /your T4122 is under way and its next match is not listed yet/)
  assert.equal(casual(true), null)
})
