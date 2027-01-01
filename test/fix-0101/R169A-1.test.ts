// R169A-1 (medium, agent review of PR #169): what FoxLeague needs to fill every open place of the 18 (18 cards outside
// auctions, a card outside the 18 in no transfer cooldown for each place) was asked only when the listed or fused card was
// itself one of the 18. With a place open already, a later listing or fusion of spare cards left FoxLeague with too few
// and the matches drawn were forfeited. The places open after the action decide now, whatever card it takes.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { dryWallet, setup } from '../fixtures.ts'
import type { AgentSnapshot, PlayerView } from '../../src/snapshot/snapshot.ts'
import { AFTER, LIVE, NONE, change, flat, fuse, gone, list, said, spares, squad } from './squad.ts'

const LOCKED = { transferLockedUntil: new Date(AFTER.getTime() + 5 * 86_400_000).toISOString() }
/** The 18 with the place of #14 open and `n` weak spares from #101, which is the weakest: 18 cards are stronger, so it may be listed. */
const open = (how: 'listed' | 'gone' | 'unread', n: number, sw: unknown = LIVE): AgentSnapshot => {
  const s = change(squad(spares(n, flat(10)), sw), [101], flat(9))
  return how === 'gone' ? gone(s, 14) : change(s, [14], { listed: how === 'listed' ? true : (undefined as unknown as boolean) })
}
const PLACES = ['listed', 'gone', 'unread'] as const

test('R169A-1 three spares are not fused when fewer than 18 cards would stay outside auctions for the open place', () => {
  for (const how of PLACES) {
    assert.match(said(fuse(101, 102, 103), open(how, 3)), /#14 of your 18 is in an auction or gone and only 17 of your cards would be outside an auction.*set a squad without it first/, how)
    assert.equal(said(fuse(101, 102, 103), open(how, 4)), 'ok', `${how}: 18 stay`)
  }
})

test('R169A-1 in one plan: a card of the 18 listed, then three spares fused', async () => {
  const run = async (n: number) => {
    const m = setup({ fox: { canList: async () => ({ can_list: true }), floorPrices: async () => [], canFuse: async () => ({ can_fuse: true }) }, chain: { query: async () => ['05'] } })
    const s = change(squad(spares(n)), [14], flat(10))
    return (await m.exec.run(m.agent(), dryWallet, s, [list(14), fuse(101, 102, 103)].map(action => ({ action, reason: '' })))).map(r => `${r.status} ${r.summary}`)
  }
  const [listed, fused] = await run(3)
  assert.match(listed!, /^dry_run /)
  assert.match(fused!, /^refused .*#14 of your 18 is in an auction or gone and only 17 of your cards would be outside an auction/)
  assert.deepEqual((await run(4)).map(x => x.split(' ')[0]), ['dry_run', 'dry_run'], 'a card more: 18 stay')
})

test('R169A-1 the last spare that may take the open place is neither listed nor fused', () => {
  for (const how of PLACES) {
    // Every spare but #101 is in its transfer cooldown.
    const held = (n: number) => change(open(how, n), Array.from({ length: n - 1 }, (_, i) => 102 + i), LOCKED)
    assert.match(said(list(101), held(3)), /#14 of your 18 is in an auction or gone and only 0 of your cards outside the 18 may take its place.*set a squad without it first/, how)
    assert.equal(said(list(101), change(held(3), [102], { transferLockedUntil: null })), 'ok', `${how}: #102 may take it`)
  }
  // Two places open, two free spares among those left: one more listed leaves one for both.
  const two = change(change(open('listed', 4), [15], { listed: true }), [103, 104], LOCKED)
  assert.match(said(list(101), two), /#14, #15 of your 18 are in an auction or gone and only 1 of your cards outside the 18 may take the 2 places/)
  // A fusion of the free ones with enough cards left.
  const fused = change(open('gone', 7), [104, 105, 106, 107], LOCKED)
  assert.match(said(fuse(101, 102, 103), fused), /#14 of your 18 is in an auction or gone and only 0 of your cards outside the 18 may take its place/)
})

test('R169A-1 guard: with the 18 whole spare cards keep their rule, as do all before the switch', () => {
  const whole = (n: number, more: Partial<PlayerView> = {}, sw: unknown = LIVE) => squad(spares(n, { ...flat(10), ...more }), sw)
  assert.equal(said(fuse(101, 102, 103), whole(3)), 'ok', 'the new card counts')
  assert.equal(said(list(101), whole(1)), 'ok', '18 stay')
  assert.equal(said(list(101), change(whole(3), [102, 103], LOCKED)), 'ok', 'no place to fill')
  for (const sw of [NONE, { live: false, live_from: null }]) {
    assert.equal(said(fuse(101, 102, 103), open('listed', 3, sw)), 'ok')
    assert.equal(said(list(101), change(open('listed', 3, sw), [102, 103], LOCKED)), 'ok')
  }
})
