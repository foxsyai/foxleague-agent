// R125A-2 (low, the agent review of PR #125, 11 Dec 2026): the free gaps line (WEAR-4) and the closure for a wallet
// without the squad's cards (WEAR-6) judged every snapshot as the agent's own registered team. An agent not registered
// yet (no team, nothing failed to read) read "your team could not be read ... (unknown, not free)" in its gaps line,
// and a watch snapshot (a public read of a team, its lineup hidden) read "your wallet has no card of your saved eleven
// and bench" twice: absent or hidden reported as unread or sold. A profile that could not be read was told the same
// "no card" words, although its roster was never read. Now the gaps are judged only for the agent's own team (not a
// watch snapshot, registered or its registration unknown) and the WEAR-6 closure only for its own registered team with
// its lineup read (calendar.ts ownTeamJudged and ownSquadRead): an agent not registered and a watch snapshot keep the
// gaps line of 8e8f056, a hidden lineup is never an empty squad and unknown stays never free for the agent's own team.
// The snapshots are taken by takeSnapshot from a FoxLeague that answers as its client does (api.ts user and team).
// R125A2-1 to R125A2-4 failed on c4655c3; R125A2-5 is a guard (it passed there too).

import { mock, test } from 'node:test'
import assert from 'node:assert/strict'
import { CREATE_START_MAX_MS, OFFERED_START_MIN_MS } from '../../src/executor/actions.ts'
import { freeGaps, planLeadMs, SMALLEST_ESTIMATE_MIN, type SlotWindow } from '../../src/executor/slots.ts'
import { createsClosed } from '../../src/snapshot/calendar.ts'
import { renderDigest } from '../../src/snapshot/digest.ts'
import { takeSnapshot, type AgentSnapshot } from '../../src/snapshot/snapshot.ts'
import { MAX_TICK_MINUTES } from '../../src/store/settings.ts'
import type { TournamentDetail } from '../../src/foxleague/types.ts'
import { wholeToAtomic } from '../../src/util/encoding.ts'
import { ADDR, dryWallet, snapshot, tournament } from '../fixtures.ts'

const H = 3600_000
const MIN = 60_000
const DAY = 86_400_000
const ceilMin = (ms: number) => Math.ceil(ms / MIN) * MIN
const floorMin = (ms: number) => Math.floor(ms / MIN) * MIN
const iso = (ms: number) => new Date(ms).toISOString()
const minute = (ms: number) => `${new Date(ms).toISOString().slice(0, 16)}Z`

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

/** FoxLeague's error for an address it does not know, as api.ts reads it ("not found": null). */
class NotFound extends Error {}

/**
 * A FoxLeague with one open tournament 8 days ahead (a slot taken, so the gaps line is written) that answers `user` and
 * `team` as given; a route not named fails (a warning in the snapshot), as an unreachable one would.
 */
function fox(o: { user: () => Promise<unknown>; team: (addr: string, wallet?: unknown) => Promise<unknown>; players?: () => Promise<unknown> }) {
  const base = snapshot()
  const open = (tournament(880, { format: 'round_robin', max_teams: 8, min_teams: 4, status: 'open', starts_at: iso(Date.now() + 8 * DAY), deadline: iso(Date.now() + 7.9 * DAY) }) as TournamentDetail).tournament
  const routes: Record<string, unknown> = {
    config: async () => base.config,
    user: o.user,
    team: o.team,
    players: o.players ?? (async () => cards()),
    tournaments: async (q: { status?: string }) => (q.status === 'open' ? [open] : []),
  }
  const down = async () => { throw new Error('not read in this test') }
  return new Proxy(routes, { get: (t, k) => (typeof k === 'string' && k in t ? t[k] : down) }) as never
}
const chain = { account: async () => ({ nonce: 1, balance: wholeToAtomic(10) }), esdts: async () => [], egldUsd: async () => 4.5, query: async () => { throw new Error('off') } } as never
const profile = () => snapshot().profile
/** The team as FoxLeague answers it: its lineup to its own session only, anyone else's hidden (api.ts team). */
const team = async (_addr: string, wallet?: unknown) => (wallet ? snapshot().team : { ...snapshot().team, formation: '', lineup: [], substitutes: [], team_overall: 0, hidden: true })

/**
 * The gaps line exactly as 8e8f056 wrote it (digest.ts), from the same clock and slots, with the earliest start and its
 * words of CREATE-96 (22 Dec 2026: a public tournament the agent creates keeps registration open 96 hours).
 */
function gapsLineOf8e8f056(slots: SlotWindow[], now: number): string {
  const earliest = ceilMin(now + OFFERED_START_MIN_MS + planLeadMs(MAX_TICK_MINUTES))
  const gaps = freeGaps(slots.filter(w => w.end > now), now + H, now + CREATE_START_MAX_MS)
    .map(g => ({ start: ceilMin(g.start), end: floorMin(g.end) }))
    .map(g => ({ ...g, first: Math.max(g.start + H, earliest) }))
    .filter(g => g.end - g.first >= H + SMALLEST_ESTIMATE_MIN * MIN)
  return `Free for a new tournament's whole window (next ${CREATE_START_MAX_MS / DAY} days; a start fits a gap when its window, from 1 h before it to 1 h after its estimated end, is inside; no start is given before ${minute(earliest)}, 96 hours and an hour after the latest moment this plan's actions run: a public tournament keeps registration open at least 96 hours after its create, so each start listed takes registration_closes_minutes_before up to 60 (a later close needs a later start); a private one may start from 3 days ahead): ${gaps.slice(0, 8).map(g => `${minute(g.start)} to ${minute(g.end)} (starts_at from ${minute(g.first)} to ${minute(g.end - H)} less the estimate)`).join('; ') || 'none'}`
}

const gapsLine = (d: string) => d.split('\n').find(l => l.startsWith("Free for a new tournament's whole window")) ?? ''
const ownStarts = (d: string) => d.split('\n').filter(l => l.startsWith('Your own starts for a new tournament'))

/** A snapshot taken and rendered at one frozen clock, so the expected line is computed from the same moment. */
async function atOneClock(take: () => Promise<AgentSnapshot>): Promise<{ s: AgentSnapshot; d: string; now: number }> {
  mock.timers.enable({ apis: ['Date'], now: Date.now() })
  try {
    const s = await take()
    return { s, d: renderDigest(s), now: Date.now() }
  } finally {
    mock.timers.reset()
  }
}

test('R125A2-1 an agent not registered yet keeps the gaps line of 8e8f056: no unread words, no closure', async () => {
  const { s, d, now } = await atOneClock(() => takeSnapshot({ chain, fox: fox({ user: async () => null, team: async () => null }) }, { wallet: dryWallet }))
  assert.equal(s.registration.registered, false)
  assert.equal(s.registration.profileUnreadable, false, 'nothing failed to read: the profile route answered "not found"')
  assert.equal(s.team, null)
  assert.ok(s.market.slots.length > 0, 'the open tournament takes a slot, so the gaps line is written')
  const line = gapsLine(d)
  assert.equal(line, gapsLineOf8e8f056(s.market.slots, now), line)
  assert.doesNotMatch(line, /could not be read|unknown, not free|your wallet has no card/, line)
  assert.deepEqual(ownStarts(d), [], 'no own starts line, as on 8e8f056')
})

test('R125A2-2 a watch snapshot (lineup hidden) is no empty squad: no closure line and the gaps line of 8e8f056', async () => {
  const { s, d, now } = await atOneClock(() => takeSnapshot({ chain, fox: fox({ user: async () => profile(), team }) }, { watch: ADDR }))
  assert.equal(s.watchOnly, true)
  assert.equal(s.registration.registered, true)
  assert.equal(s.team?.hidden, true, 'FoxLeague answers a team without its session hidden')
  assert.equal(s.players.length, 18, 'the watched roster is read whole')
  assert.doesNotMatch(d, /your wallet has no card/, d)
  assert.deepEqual(ownStarts(d), [], 'no own starts line, as on 8e8f056')
  const line = gapsLine(d)
  assert.equal(line, gapsLineOf8e8f056(s.market.slots, now), line)
  assert.equal(createsClosed(s), null)
})

test('R125A2-3 a hidden lineup is never an empty squad, whoever holds the snapshot', () => {
  const s = snapshot()
  s.team = { ...s.team!, formation: '', lineup: [], substitutes: [], team_overall: 0, hidden: true }
  assert.equal(createsClosed(s), null)
  assert.doesNotMatch(renderDigest(s), /your wallet has no card/)
})

test('R125A2-4 a profile that could not be read is unknown: never free and never "no card", its roster unread', async () => {
  const { s, d } = await atOneClock(() => takeSnapshot({ chain, fox: fox({ user: async () => { throw new Error('HTTP 502') }, team }) }, { wallet: dryWallet }))
  assert.equal(s.registration.profileUnreadable, true)
  assert.equal(s.registration.registered, false)
  assert.ok(s.team && !s.team.hidden, 'its team was read with its lineup')
  assert.deepEqual(s.players, [], 'its roster was never read: the profile decides whether it is')
  assert.doesNotMatch(d, /your wallet has no card/, d)
  const line = gapsLine(d)
  assert.match(line, /^Free for a new tournament's whole window: none: /, line)
  assert.match(line, /\(unknown, not free\)$/, line)
  assert.doesNotMatch(line, /starts_at from/, line)
})

test('R125A2-5 guard: for the agent\'s own registered team unknown stays never free and no card still closes creates', async () => {
  // Its roster unread.
  const unread = snapshot()
  unread.players = []
  unread.warnings.push('players: HTTP 502')
  unread.market.slots = [{ id: 870, title: 'Later', start: ceilMin(Date.now() + 8 * DAY), end: ceilMin(Date.now() + 8 * DAY) + 3 * H }]
  assert.equal(gapsLine(renderDigest(unread)), "Free for a new tournament's whole window: none: your roster could not be read: no start is judged blind (unknown, not free)")
  // Its lineup answered hidden to its own session: the team is unreadable (snapshot.ts), never an empty squad.
  const { s: hidden, d: hiddenDigest } = await atOneClock(() => takeSnapshot({ chain, fox: fox({ user: async () => profile(), team: async () => ({ ...snapshot().team, lineup: undefined, hidden: true }) }) }, { wallet: dryWallet }))
  assert.equal(hidden.team, null)
  assert.match(gapsLine(hiddenDigest), /^Free for a new tournament's whole window: none: your team could not be read: no start is judged blind \(unknown, not free\)$/)
  // Read whole and none of the eleven and the bench in the wallet: creates closed (WEAR-6), the gaps none.
  const empty = snapshot()
  empty.players = []
  empty.market.slots = unread.market.slots
  const d = renderDigest(empty)
  assert.match(ownStarts(d).join('\n'), /^Your own starts for a new tournament: none: your wallet has no card of your saved eleven and bench to field /)
  assert.match(gapsLine(d), /^Free for a new tournament's whole window: none: your wallet has no card of your saved eleven and bench to field /)
})
