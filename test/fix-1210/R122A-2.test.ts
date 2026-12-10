// R122A-2 (the agent review of PR #122, low, coverage): readCalendar stops reading FoxLeague's calendar for a shape once
// the schedule rule cannot judge its starts (WEAR-1: the agent's own tournaments could not be read, so no start is
// offered); no test held that stop. A planning snapshot whose tournaments could not be read reads each shape once.
// A guard, not a bug: it passed on 30b2a42; without the stop each shape reads all three windows (0 to 14, 14 to 28 and
// 28 to 30 days), since no start of an unread squad counts.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { CALENDAR_SHAPES } from '../../src/snapshot/calendar.ts'
import { renderDigest } from '../../src/snapshot/digest.ts'
import { takeSnapshot } from '../../src/snapshot/snapshot.ts'
import { ADDR, dryWallet, snapshot } from '../fixtures.ts'

const DAY = 86_400_000
const iso = (ms: number) => new Date(ms).toISOString()

test('R122A-2 a planning snapshot whose own tournaments could not be read reads each shape of the calendar once and offers no start', async () => {
  const base = snapshot()
  const POS = ['GK', 'DEF', 'DEF', 'DEF', 'DEF', 'MID', 'MID', 'MID', 'MID', 'FWD', 'FWD', 'GK', 'DEF', 'DEF', 'MID', 'MID', 'FWD', 'FWD']
  const STATS = ['speed', 'accuracy', 'defense', 'power', 'control', 'vision', 'stamina']
  const asked: { format: string; teams: number; days?: number }[] = []
  const fox: Record<string, unknown> = {
    config: async () => base.config, user: async (a: string) => (a === ADDR ? base.profile : null), team: async () => base.team,
    players: async (a: string) => (a === ADDR ? POS.map((position, i) => ({
      nft_nonce: i + 1, name: `P${i + 1}`, position, rarity: 'Common', condition: 100, stats_dirty: false, competitive_matches: 20, listed_for_sale: false,
      created_at: iso(Date.now() - DAY), ...Object.fromEntries(STATS.flatMap(k => [[k, 20], [`${k}_synced`, 20], [`${k}_xp`, 0]])),
    })) : []),
    tournaments: async () => [], leaderboard: async () => ({ users: [], total: 0, limit: 200, offset: 0 }), floorPrices: async () => [], listings: async () => [],
    shopStatus: async () => base.auth!.shop, dailyAllowance: async () => base.auth!.allowance, activeMatch: async () => null,
    // GET /api/tournaments/my fails: what the squad still owes elsewhere is unknown.
    myTournaments: async () => { throw new Error('HTTP 502') },
    upcomingMatches: async () => ({ lead_minutes: 30, my_team_name: 'Agent', matches: [] }),
    challengesForMe: async () => [], matchHistory: async () => [], leagueInvitations: async () => [], recentSales: async () => [],
    // FoxLeague's calendar free over each window it is asked for.
    tournamentAvailability: async (q: { format: string; teams: number; days?: number; from?: string }) => {
      asked.push(q)
      const from = Date.parse(q.from ?? iso(Date.now()))
      return { from: iso(from), to: iso(from + (q.days ?? 7) * DAY), busy: [], free: [{ first: iso(from), last: iso(from + (q.days ?? 7) * DAY) }], from_refusal: null, conflict: null, next_free: iso(from) }
    },
  }
  const chain = { account: async () => ({ balance: 0n, nonce: 1 }), esdts: async () => [], egldUsd: async () => 25, query: async () => { throw new Error('no pool in this test') } }
  const s = await takeSnapshot({ chain, fox } as never, { wallet: { ...dryWallet, address: ADDR } }, new Date(), { matchFacts: { get: () => undefined, put: () => undefined } })
  assert.equal(s.auth?.myTournaments, null, 'the tournaments must be unread in this case')
  assert.equal(s.players.length, 18, s.warnings.join('; '))
  for (const c of CALENDAR_SHAPES) {
    const reads = asked.filter(q => q.format === c.format && q.teams === c.teams).map(q => q.days)
    assert.deepEqual(reads, [14], `${c.format} of ${c.teams}: ${reads.length} reads while no start can be judged`)
  }
  const d = renderDigest(s)
  for (const c of CALENDAR_SHAPES) {
    const line = d.split('\n').find(l => l.startsWith(`  ${c.format} of ${c.teams} (`)) ?? ''
    assert.match(line, /no start offered: your current tournaments could not be read/, line)
    assert.doesNotMatch(line, /starts_at/, line)
  }
})
