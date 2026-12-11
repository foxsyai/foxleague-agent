// R125B-1 (low, the agent review of 11eaa8e on PR #125; wording only, no money): the WEAR-6 closure (calendar.ts
// createsClosed) told every empty squad the rules count (rules.ts matchSquad) that the wallet holds no card of the
// saved eleven and bench "(sold, sent away or in an auction ...)". That squad is empty in two states: one with no
// eleven and no bench saved at all (lineup and bench both empty) while the cards are still in the wallet; the other
// with numbers saved of which none is a card in the wallet. The first was told the cause of the second. Now a team with nothing saved reads that
// it has no saved eleven and bench and what saves one, in the words the snapshot uses for set_lineup elsewhere; numbers
// saved (all of them or some) keep the words of WEAR-6. The create is refused in both states as before (squadLegal
// and the schedule rule): only the plan's words change.
// R125B1-1 to R125B1-3 failed on 11eaa8e; R125B1-4 is a guard (it passed there too).

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { CALENDAR_SHAPES, createsClosed } from '../../src/snapshot/calendar.ts'
import { renderDigest } from '../../src/snapshot/digest.ts'
import { takeSnapshot, type AgentSnapshot } from '../../src/snapshot/snapshot.ts'
import { ADDR, dryWallet, snapshot } from '../fixtures.ts'

const H = 3600_000
const MIN = 60_000
const DAY = 86_400_000
const ceilMin = (ms: number) => Math.ceil(ms / MIN) * MIN
const iso = (ms: number) => new Date(ms).toISOString()
const NOTHING_SAVED = 'your team has no saved eleven and bench (set_lineup or set_formation with lineup and substitutes saves an 18; the squad check and the schedule rule need them)'
const NO_CARD = 'your wallet has no card of your saved eleven and bench to field (sold, sent away or in an auction; the squad check and the schedule rule need them)'

const STATS = ['speed', 'accuracy', 'defense', 'power', 'control', 'vision', 'stamina']
const each = (suffix: string, v: number) => Object.fromEntries(STATS.map(k => [`${k}${suffix}`, v]))
/** The fixture's 18 cards in FoxLeague's card shape. */
const cards = () => {
  const at = new Date().toISOString()
  return snapshot().players.map(p => ({
    id: p.nonce, nft_nonce: p.nonce, owner_address: ADDR, name: p.name, position: p.position, rarity: p.rarity, shirt_number: 1, level: 1, experience: 0,
    ...each('', 20), ...each('_synced', 20), ...each('_xp', 0), condition: 100, condition_updated_at: at, stats_dirty: false, matches_played: 20, competitive_matches: 20, fusion_match_credit: 0,
    fusion_ready_at: null, goals: 0, assists: 0, listed_for_sale: false, sale_price: null, transferred_at: null, transfer_cooldown_hours: null, minted_at: at, created_at: at,
  }))
}

/** The fixture's team as its own session reads it, with nothing saved: no eleven and no bench. */
const unsaved = () => ({ ...snapshot().team!, lineup: [], substitutes: [] })

/**
 * A planning snapshot from a FoxLeague that answers the team and the roster as given; the calendar reads it asked for.
 * FoxLeague's calendar is free throughout.
 */
async function planning(team: () => Promise<unknown>, players: () => Promise<unknown>) {
  const base = snapshot()
  const asked: { format: string; teams: number }[] = []
  const fox: Record<string, unknown> = {
    config: async () => base.config, user: async (a: string) => (a === ADDR ? base.profile : null), team, players,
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

/** The agent's own snapshot with the given team and roster, FoxLeague's calendar free and one slot taken 8 days ahead. */
function agentSees(team: AgentSnapshot['team'], players: AgentSnapshot['players']): AgentSnapshot {
  const s = snapshot()
  s.agent = { ...s.agent, index: 1 }
  s.team = team
  s.players = players
  s.market.calendar = CALENDAR_SHAPES.map(c => ({ ...c, free: [{ first: ceilMin(Date.now() + H), last: Date.now() + 40 * DAY }] }))
  const day8 = ceilMin(Date.now() + 8 * DAY)
  s.market.slots = [{ id: 870, title: 'Later', start: day8, end: day8 + 3 * H }]
  return s
}
/** The fixture's 18 cards as a team with nothing saved holds them: none in an eleven or on a bench. */
const reserves = () => snapshot().players.map(({ slot: _slot, ...p }) => ({ ...p, role: 'reserve' as const }))

const lines = (d: string) => d.split('\n')
const ownStarts = (d: string) => lines(d).filter(l => l.startsWith('Your own starts') || /^ {2}(round_robin|groups_knockout) of \d+ \(/.test(l) || /skipped for wear/.test(l))
const gapsLine = (d: string) => lines(d).find(l => l.startsWith("Free for a new tournament's whole window")) ?? ''

/** One line, no start, the cause named in `words`; never the other cause. */
function assertOwnStarts(own: string[], words: string, not: string): void {
  const all = own.join('\n')
  assert.deepEqual(own, [`Your own starts for a new tournament: none: ${words}; the executor refuses a create at any start`], all)
  assert.ok(!all.includes(not), all)
  assert.doesNotMatch(all, /\u2014|\bbots?\b|, (?:and|or) /i, all)
}

test('R125B1-1 no eleven and bench saved, the 18 cards in the wallet: the own starts line says nothing is saved and what saves it, not "sold"', async () => {
  const { s, asked } = await planning(async () => unsaved(), async () => cards())
  assert.equal(s.players.length, 18, `the 18 cards are in the wallet: ${s.warnings.join('; ')}`)
  assert.ok(s.players.every(p => p.role === 'reserve'), 'none of them in an eleven or on a bench')
  assert.deepEqual(asked, [], 'creates are closed: no calendar read')
  assert.equal(createsClosed(s), NOTHING_SAVED)
  assertOwnStarts(ownStarts(renderDigest(s)), NOTHING_SAVED, 'sold, sent away or in an auction')
})

test('R125B1-2 no eleven and bench saved: the free gaps line says the same', () => {
  const gaps = gapsLine(renderDigest(agentSees(unsaved(), reserves())))
  assert.equal(gaps, `Free for a new tournament's whole window: none: ${NOTHING_SAVED}`)
})

test('R125B1-3 no eleven and bench saved and no card in the wallet: nothing was saved, so nothing is said to be sold from it', () => {
  const s = agentSees(unsaved(), [])
  assert.equal(createsClosed(s), NOTHING_SAVED)
  assertOwnStarts(ownStarts(renderDigest(s)), NOTHING_SAVED, 'sold, sent away or in an auction')
  assert.equal(gapsLine(renderDigest(s)), `Free for a new tournament's whole window: none: ${NOTHING_SAVED}`)
})

test('R125B1-4 guard: numbers saved (only some of the 18, a bench without an eleven) and none of them in the wallet keep the words of WEAR-6', () => {
  // A bench of 12 to 18 saved, no eleven; the wallet holds 1 to 11 only, none of them saved.
  const team = { ...snapshot().team!, lineup: [], substitutes: [12, 13, 14, 15, 16, 17, 18] }
  const s = agentSees(team, reserves().filter(p => p.nonce <= 11))
  assert.equal(createsClosed(s), NO_CARD)
  assertOwnStarts(ownStarts(renderDigest(s)), NO_CARD, 'no saved eleven and bench (')
  assert.equal(gapsLine(renderDigest(s)), `Free for a new tournament's whole window: none: ${NO_CARD}`)
})
