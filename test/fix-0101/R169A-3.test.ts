// R169A-3 (low, found while R169A-2 was fixed; older than PR #169): while a 1v1 of ours waits, training was judged by the
// saved eleven with a stand-in for a starter in an auction or gone only. A tired starter gives its shirt to another card at
// the lock too and the 1v1 is judged by the weaker of both elevens (elevenFor1v1), so training that card, or another
// starter next to it, was held to a stronger eleven than the one that would play or to none. Training is judged by the
// elevens before and after it now, by the rule of a listing and a fusion (elevenChanges).

import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Action } from '../../src/executor/actions.ts'
import { elevenFor1v1 } from '../../src/executor/rules.ts'
import type { AgentSnapshot } from '../../src/snapshot/snapshot.ts'
import { card } from '../fixtures.ts'
import { AFTER, LIVE, NONE, change, flat, said, spares, squad, waiting } from './squad.ts'

const COVER = 111
const train = (player_nonce: number): Action => ({ type: 'train', player_nonce, attribute: 'defense' })
/** The waiting rival of T950 at this lineup strength, its ELO ours less 100. */
const rival = (strength: number) => ({ waitingRivals: new Map([[950, { elo: 900, strength }]]) })

/**
 * Our 1v1 T950 waits. #2 (OVR 19) is at condition `starter` and #111, a spare defender of OVR `ovr` at condition `cover`,
 * is the best card for its shirt: under 30 FoxLeague brings it on. The defenders of the bench are far weaker (OVR 5).
 */
const s = (o: { starter?: number; ovr?: number; cover?: number; sw?: unknown; challenge?: object } = {}): AgentSnapshot =>
  waiting(change(change(squad([...spares(1), card(COVER, 'DEF', 'reserve', { ...flat(o.ovr ?? 11), condition: o.cover ?? 100 })], o.sw ?? LIVE), [2], { ...flat(19), condition: o.starter ?? 29 }), [13, 14], flat(5)), o.challenge)
const judged = (x: AgentSnapshot) => elevenFor1v1(x, AFTER)

test('R169A-3 the card that would play for a tired starter is not trained under the bar of our waiting 1v1', () => {
  for (const sw of [LIVE, NONE]) {
    assert.ok(judged(s({ sw })).lineup!.includes(COVER), 'the 1v1 is judged with it')
    assert.match(said(train(COVER), s({ sw }), rival(1600)), /your 1v1 T950 waits for user 900: after this training your eleven would play at lineup strength 1475 against 1600/, String(sw))
  }
  assert.match(said(train(COVER), s()), /T950 waits for user 900, whose strength or ELO .* could not be read: no training while it waits/)
  const open = { target_user_id: undefined, targeted: false, ovr_min: 1, ovr_max: 22 }
  assert.match(said(train(COVER), s({ challenge: open })), /your open challenge T950 waits for an opponent \(up to OVR 22\): after this training/)
})

test('R169A-3 a session that takes that card under 30 is judged by the next one', () => {
  // At 32 a session leaves it at 27: a defender of OVR 5 would play.
  assert.match(said(train(COVER), s({ cover: 32 }), rival(1420)), /after this training your eleven would play at lineup strength 1435 against 1420/)
  assert.equal(said(train(COVER), s({ cover: 42 }), rival(1420)), 'ok', 'it still plays')
  // So is one that takes a starter under 30: #111 would play for it.
  assert.match(said(train(2), s({ starter: 32 }), rival(1447)), /after this training your eleven would play at lineup strength 1477 against 1447/)
})

test('R169A-3 another starter is trained by the eleven that would play, never by a stronger one', () => {
  assert.match(said(train(3), s(), rival(1447)), /after this training your eleven would play at lineup strength 1474 against 1447/)
  assert.equal(said(train(3), s(), rival(1400)), 'ok')
})

test('R169A-3 control: a session that changes nothing of that eleven passes, whatever the rival', () => {
  assert.equal(said(train(COVER), s(), rival(1400)), 'ok', 'still well above the rival')
  assert.equal(said(train(101), s(), rival(9000)), 'ok', 'a spare that would not play')
  assert.equal(said(train(13), s(), rival(9000)), 'ok', 'a substitute that would not play')
  assert.equal(said(train(COVER), s({ starter: 100 }), rival(9000)), 'ok', 'nobody is tired')
  // A cover stronger than the tired starter: the 1v1 counts the starter as it is, never as more than itself (WALLET-3).
  assert.equal(said(train(COVER), s({ ovr: 18 }), rival(9000)), 'ok', 'the 1v1 is not judged with it')
  const none = s()
  none.auth!.myTournaments = { active: [], completed: [] } as never
  assert.equal(said(train(COVER), none), 'ok', 'no 1v1 waits')
})
