// WEAR-5 (an open item of the WEAR section, 11 Dec 2026): with the roster unread (snapshot.ts: `players: []` with its
// `players: ` warning, as digest.ts and squadUnread in calendar.ts tell it) the create was refused by the schedule rule
// in its wear words ("the schedule would wear the squad down ... the squad has ~0 above 30"): the plan's line said the
// roster could not be read, the refusal the next plan reads said wear. Now the create rule refuses before the schedule
// rule, in plain words: the roster could not be read and nothing is judged blind. scheduleRefusal is unchanged. It only
// words a case that was already refused: the warning comes only from a failed read, which leaves no card; with no
// card the squad check (squadLegal) refuses every create at the latest.
// WEAR5-1 and WEAR5-2 failed on 8e8f056; WEAR5-3 is the guard that no create's status changed (it passed there too).

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseAction } from '../../src/executor/actions.ts'
import { renderDigest } from '../../src/snapshot/digest.ts'
import { takeSnapshot, type AgentSnapshot } from '../../src/snapshot/snapshot.ts'
import type { TournamentDetail } from '../../src/foxleague/types.ts'
import { ADDR, dryWallet, setup, snapshot, tournament } from '../fixtures.ts'

const H = 3600_000
const MIN = 60_000
const DAY = 86_400_000
const iso = (ms: number) => new Date(ms).toISOString()
const minute = (ms: number) => `${new Date(Math.ceil(ms / MIN) * MIN).toISOString().slice(0, 16)}Z`
const ROSTER_UNREAD = /: your roster could not be read \(unknown, never empty\): nothing is judged blind, so no tournament is created until it is read$/

/** The fixture with the roster unread, as takeSnapshot leaves it after a failed read. */
function rosterUnread(s = snapshot()): AgentSnapshot {
  s.players = []
  s.warnings.push('players: HTTP 502')
  return s
}

async function createOn(s: AgentSnapshot, at = minute(Date.now() + 5 * DAY)) {
  // Its top is the fixture's best XI OVR of 20, read at the create (CREATE-TOP, 22 Dec 2026).
  const create = parseAction({ type: 'create_tournament', title: 'Evening Cup', format: 'round_robin', tier: 'silver', max_teams: 3, min_teams: 3, entry_fee_foxsy: 1000, registration_closes_minutes_before: 60, round_interval_minutes: 60, starts_at: at, ovr_max: 20 })
  const m = setup({ fox: { bestXiOvr: async () => ({ best_xi_ovr: 20 }) } })
  const [r] = await m.exec.run(m.agent(), dryWallet, s, [{ action: create, reason: '' }])
  return r!
}

test('WEAR5-1 a create with the roster unread is refused as unread, never in the words of wear', async () => {
  const r = await createOn(rosterUnread())
  assert.equal(r.status, 'refused', r.summary)
  assert.match(r.summary, ROSTER_UNREAD, r.summary)
  assert.doesNotMatch(r.summary, /wear|above 30/, r.summary)
  assert.doesNotMatch(r.summary, /\u2014|\bbots?\b|, (?:and|or) /i, r.summary)
})

test('WEAR5-2 the same through a planning snapshot whose roster read failed: the plan line and the refusal both say unread', async () => {
  const base = snapshot()
  const fox: Record<string, unknown> = {
    config: async () => base.config, user: async (a: string) => (a === ADDR ? base.profile : null), team: async () => base.team,
    players: async () => { throw new Error('HTTP 502') },
    tournaments: async () => [], leaderboard: async () => ({ users: [], total: 0, limit: 200, offset: 0 }), floorPrices: async () => [], listings: async () => [],
    shopStatus: async () => base.auth!.shop, dailyAllowance: async () => base.auth!.allowance, activeMatch: async () => null,
    myTournaments: async () => ({ active: [], completed: [] }), upcomingMatches: async () => ({ lead_minutes: 30, my_team_name: 'Agent', matches: [] }),
    challengesForMe: async () => [], matchHistory: async () => [], leagueInvitations: async () => [], recentSales: async () => [],
    tournamentAvailability: async (q: { from?: string; days?: number }) => {
      const from = Date.parse(q.from ?? iso(Date.now()))
      return { from: iso(from), to: iso(from + 14 * DAY), busy: [], free: [{ first: iso(from), last: iso(from + 14 * DAY) }], from_refusal: null, conflict: null, next_free: iso(from) }
    },
  }
  const chain = { account: async () => ({ balance: 0n, nonce: 1 }), esdts: async () => [], egldUsd: async () => 25, query: async () => { throw new Error('no pool in this test') } }
  const s = await takeSnapshot({ chain, fox } as never, { wallet: { ...dryWallet, address: ADDR } }, new Date(), { matchFacts: { get: () => undefined, put: () => undefined } })
  assert.deepEqual(s.players, [])
  assert.ok(s.warnings.some(w => w.startsWith('players: ')), s.warnings.join('; '))
  assert.match(renderDigest(s), /Your own starts for a new tournament: none offered: your roster could not be read \(unknown, not free\)/)
  const r = await createOn(s)
  assert.equal(r.status, 'refused', r.summary)
  assert.match(r.summary, ROSTER_UNREAD, r.summary)
})

test('WEAR5-3 guard: every create refused with the roster unread is still refused, the others answer as on 8e8f056', async () => {
  const slot = (s: AgentSnapshot) => {
    const at = Math.ceil((Date.now() + 5 * DAY) / MIN) * MIN
    s.market.slots = [{ id: 950, title: 'Taken', start: at - 2 * H, end: at + 2 * H }]
    return s
  }
  const ownRunning = (s: AgentSnapshot) => {
    s.auth!.myTournaments = { active: [(tournament(812, { format: 'round_robin', max_teams: 8, min_teams: 4, creator_user_id: 100, status: 'open', starts_at: iso(Date.now() + 4 * DAY), deadline: iso(Date.now() + 3.9 * DAY) }) as TournamentDetail).tournament], completed: [] }
    return s
  }
  const empty = () => {
    const s = snapshot()
    s.players = []
    return s
  }
  const cases: { name: string; s: () => AgentSnapshot; at?: string; status: 'refused' | 'dry_run'; words?: RegExp }[] = [
    { name: 'roster unread, a free start', s: () => rosterUnread(), status: 'refused' },
    { name: 'roster and team unread', s: () => { const s = rosterUnread(); s.team = null; s.warnings.push('team: HTTP 502'); return s }, status: 'refused' },
    { name: 'roster unread, a start in a taken slot (the clash check comes first)', s: () => slot(rosterUnread()), status: 'refused', words: /: time slot taken by T950; / },
    { name: 'roster unread, a start under 3 days ahead', s: () => rosterUnread(), at: minute(Date.now() + 2 * DAY), status: 'refused', words: /less than 3 days from now/ },
    { name: 'roster unread, a tournament it created running (that closure comes first)', s: () => ownRunning(rosterUnread()), status: 'refused', words: /: already running T812: one created tournament at a time$/ },
    { name: 'roster read whole', s: () => snapshot(), status: 'dry_run' },
    // Read whole and empty is no unknown: the schedule rule judges it, unchanged (WEAR-6 is the snapshot's line).
    { name: 'roster read whole and empty', s: empty, status: 'refused', words: /: the schedule would wear the squad down: .*the squad has ~0 above 30 / },
  ]
  for (const c of cases) {
    const r = await createOn(c.s(), c.at)
    assert.equal(r.status, c.status, `${c.name}: ${r.summary}`)
    if (c.words) assert.match(r.summary, c.words, `${c.name}: ${r.summary}`)
  }
})
