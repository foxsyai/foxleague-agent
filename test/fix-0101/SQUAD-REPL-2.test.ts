// SQUAD-REPL-2 (the owner's decision of 1 Jan 2027, after SQUAD-REPL-1 of SYNC-12): while FoxLeague's `squad_replacement`
// is live the game puts another card in the place of one of the saved 18 that is in an auction at a lock or left for good,
// as long as 18 cards of the wallet are outside auctions. The agent refused to list or fuse any card of its 18 all the
// same. Now list_card and fuse take one while the wallet keeps 18 cards outside auctions after it (the new card of a
// fusion not counted) and enough cards outside the 18 may come in (none in a transfer cooldown, FoxLeague's manual
// "Auto-subs and forfeit"). Not live, not yet live or unreadable: refused as before.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { RULED_SWITCHES, NOT_RULE_SWITCHES } from '../../src/foxleague/config-watch.ts'
import * as levels from '../../src/foxleague/levels.ts'
import { STRANGER, dryWallet, setup, tournament } from '../fixtures.ts'
import { AFTER, FROM, LIVE, NONE, change, flat, fuse, list, said, spares, squad } from './squad.ts'

const OLD = /is in the lineup or on the bench: set a squad without it first$/
/** #14 (bench) and #2 (starter) are weaker than the spares, so the 18 strongest cards do not hold them. */
const weak = (extra: number, switched: unknown = LIVE) => change(squad(spares(extra), switched), [2, 14], flat(10))

test('SQUAD-REPL-2 list_card takes a card of the 18 while 18 cards stay outside auctions', () => {
  assert.equal(said(list(14), weak(2)), 'ok', 'a substitute')
  assert.equal(said(list(2), weak(2)), 'ok', 'a starter')
  // 19 cards: 18 stay, with #14 alone outside the 18 strongest.
  assert.equal(said(list(14), change(squad(spares(1)), [14], flat(10))), 'ok')
  // 18 cards, or 19 with one in an auction already: 17 would stay.
  assert.match(said(list(14), change(squad([]), [14], flat(10))), /^listing would leave fewer than 18 cards; a match needs 18$/)
  assert.match(said(list(14), change(change(squad(spares(1)), [14], flat(10)), [101], { listed: true })), /^listing would leave fewer than 18 cards/)
})

test('SQUAD-REPL-2 fuse takes cards of the 18 while 18 cards stay outside auctions, the new card not counted', () => {
  assert.equal(said(fuse(14, 101, 102), squad(spares(3))), 'ok', '21 cards: 18 stay')
  assert.equal(said(fuse(2, 14, 101), squad(spares(3))), 'ok', 'a starter and a substitute')
  assert.match(said(fuse(14, 101, 102), squad(spares(2))), /#14 is in the lineup or on the bench and only 17 of your cards would be outside an auction.*set a squad without it first/, '20 cards: 17 stay before the new one')
  assert.match(said(fuse(14, 101, 102), change(squad(spares(3)), [103], { listed: true })), /only 17 of your cards would be outside an auction/)
  // Spare cards alone keep their rule: the new card counts.
  assert.equal(said(fuse(101, 102, 103), squad(spares(3))), 'ok')
  assert.equal(said(fuse(14, 15, 101), squad(spares(1))), 'fusion would leave 17 cards; a match needs 18')
  // The fusion that mints its result asks FoxLeague only after the same check.
  const mint = (n: number) => {
    const s = squad(spares(n))
    s.config!.fusion_mint = { live: true, live_from: '2026-12-01T14:00:00Z', paused: false } as never
    return s
  }
  assert.match(said(fuse(14, 101, 102), mint(2)), /only 17 of your cards would be outside an auction/)
  assert.doesNotMatch(said(fuse(14, 101, 102), mint(3)), /lineup or on the bench/)
})

test('SQUAD-REPL-2 a card in a transfer cooldown never comes in: with nobody for the place the card stays in the 18', () => {
  const until = new Date(AFTER.getTime() + 5 * 86_400_000).toISOString()
  // 20 cards, 19 stay outside auctions, but both spares are in their transfer cooldown.
  const locked = change(weak(2), [101, 102], { transferLockedUntil: until })
  assert.match(said(list(14), locked), /#14 is in the lineup or on the bench and only 0 of your cards outside the 18 may take its place/)
  assert.equal(said(list(14), change(weak(2), [101], { transferLockedUntil: until })), 'ok', 'one of them may')
  // #15 is in an auction already: two places for one card.
  const two = change(change(weak(3), [101], { transferLockedUntil: until }), [15], { listed: true })
  assert.equal(said(list(14), two), 'ok', 'two cards for two places')
  assert.match(said(list(14), change(two, [102], { transferLockedUntil: until })), /only 1 of your cards outside the 18 may take the 2 places/)
})

test('SQUAD-REPL-2 before the switch, with the switch off and with it unreadable the old refusal stays', () => {
  const served: [string, unknown][] = [
    ['no such setting', NONE],
    ['off', { live: false, live_from: null }],
    ['not live yet', { live: false, live_from: '2027-01-02T14:00:00Z' }],
    ['said live before its own moment', { live: true, live_from: '2027-01-02T14:00:00Z' }],
    ['FoxLeague says not live after the moment', { live: false, live_from: FROM }],
    ['no flag', { live_from: FROM }],
    ['a text for a flag', { live: 'true', live_from: FROM }],
    ['its moment is no time', { live: true, live_from: 'soon' }],
    ['null', null],
    ['a bare true', true],
  ]
  for (const [why, sw] of served) {
    assert.match(said(list(14), weak(5, sw)), OLD, why)
    assert.match(said(fuse(14, 101, 102), weak(5, sw)), OLD, why)
  }
  assert.equal(levels.squadReplacementLive(null, AFTER), false)
  assert.equal(levels.squadReplacementLive(weak(1).config, AFTER), true)
  assert.equal(levels.squadReplacementLive(weak(1, { live: true, live_from: null }).config, AFTER), true, 'live with no moment given')
})

test('SQUAD-REPL-2 every other check of both actions stays', () => {
  assert.match(said(list(14), squad(spares(5))), /#14 is among the 18 strongest cards: the agent sells only spares/)
  assert.match(said(list(14), change(weak(5), [14], { competitiveMatches: 2 })), /needs 5 competitive matches/)
  assert.match(said(list(14), change(weak(5), [14], { dirty: true })), /unsynced stats/)
  assert.match(said(list(14), weak(5), { canList: null }), /pre-check is unavailable/)
  assert.match(said(list(14), change(weak(5), [14], { listed: undefined as unknown as boolean })), /could not be read: not acting blind/)
  assert.match(said(fuse(14, 101, 102), change(weak(5), [14], { injuredUntil: '2027-01-04T00:00:00Z' })), /an injured card cannot be fused/)
  assert.match(said(fuse(14, 101, 102), change(weak(5), [14], { competitiveMatches: 2 })), /must really play 5/)
  const unread = weak(5)
  unread.team = null
  assert.match(said(list(14), unread), /the team could not be read/)
})

test('SQUAD-REPL-2 an entry, a challenge and a match still refuse while the listed card is in the saved 18', async () => {
  const challenge = { type: 'create_challenge', tier: 'silver', stake_foxsy: 1000, target_user_id: 900, deadline_minutes: 60 } as never
  const ranked = { type: 'play_match', match_type: 'ranked' } as never
  const join = { type: 'join_tournament', tournament_id: 77 } as never
  const day = (n: number) => new Date(AFTER.getTime() + n * 86_400_000).toISOString()
  const create = { type: 'create_tournament', title: 'Open cup', format: 'round_robin', tier: 'silver', max_teams: 4, min_teams: 3, entry_fee_foxsy: 1000, starts_at: day(8), registration_closes_minutes_before: 60, round_interval_minutes: 60, ovr_max: 20 } as never
  const more = { tournament: tournament(77, { deadline: day(8), starts_at: day(9) }) as never, field: [], bestXiOvr: 20 }
  const all = [challenge, ranked, join, create]
  assert.deepEqual(all.map(a => said(a, weak(5), more)), ['ok', 'ok', 'ok', 'ok'], 'with the 18 whole each runs')
  const s = change(weak(5), [14], { listed: true })
  for (const a of all) assert.match(said(a, s, more), /^#14 is listed for sale$/)
  s.players = s.players.filter(p => p.nonce !== 14)
  for (const a of all) assert.match(said(a, s, more), /^#14 in the squad is not in the wallet$/)
  // In one plan: the listing first, then the challenge is refused until an 18 without the card is saved.
  const m = setup({ fox: { canList: async () => ({ can_list: true }), floorPrices: async () => [], user: async () => ({ id: 900, wallet_address: STRANGER, elo_rating: 1190 }) } })
  const fresh = weak(5)
  fresh.leaderboardNeighbours = [{ id: 900, wallet_address: STRANGER, team_name: 'Rival', elo_rating: 1190, league: 'Bronze', accepted7d: 0 }] as never
  const saved = { type: 'set_lineup', lineup: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], substitutes: [12, 13, 101, 15, 16, 17, 18] } as never
  const r = await m.exec.run(m.agent(), dryWallet, fresh, [list(14), challenge, saved, challenge].map(action => ({ action, reason: '' })))
  assert.deepEqual(r.map(x => x.status), ['dry_run', 'refused', 'dry_run', 'dry_run'], r.map(x => x.summary).join('\n'))
  assert.match(r[1]!.summary, /#14 is listed for sale/)
})

test('SQUAD-REPL-2 the switch is one the agent has a rule for', () => {
  assert.ok(RULED_SWITCHES.has('squad_replacement'))
  assert.ok(!NOT_RULE_SWITCHES.has('squad_replacement'))
})
