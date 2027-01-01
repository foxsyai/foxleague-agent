// SQUAD-REPL-4 (found while SQUAD-REPL-2 was written): a listing and a fusion left our eleven as it was, so nothing held them to
// the bar of a 1v1 of ours that waits (SEC-14, R54A-3). Once they may take a starter a weaker card takes its shirt: the
// rival could accept against an eleven the create would have refused. Both are held to that bar now, the rival read
// at that moment; a card that weakens nothing passes as before.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Action } from '../../src/executor/actions.ts'
import { STRANGER, dryWallet, rivalSquad, setup, tournament } from '../fixtures.ts'
import { change, flat, fuse, gone, list, spares, squad } from './squad.ts'

interface Wait { away?: 'listed' | 'gone'; fox?: Record<string, unknown>; challenge?: Record<string, unknown> | null; cover?: number; condition?: number; blind?: boolean }

/**
 * One action in dry run while our targeted 1v1 T950 against user 50 (OVR 18, ELO 1190) waits; '' when it passes. Our
 * eleven plays at condition 92; the two defenders of the bench (OVR `cover`) would take the shirt of #2 (OVR 19, so 18
 * other cards are stronger and it may be listed).
 */
async function whileWaiting(action: Action, o: Wait = {}): Promise<string> {
  const m = setup({ fox: { canList: async () => ({ can_list: true }), floorPrices: async () => [], canFuse: async () => ({ can_fuse: true }), user: async () => ({ id: 50, wallet_address: STRANGER, elo_rating: 1190 }), ...rivalSquad(18), ...o.fox }, chain: { query: async () => ['05'] } })
  const s = change(change(change(squad(spares(4)), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], { condition: o.condition ?? 92 }), [2], flat(19)), [13, 14], flat(o.cover ?? 10))
  if (o.away === 'listed') change(s, [2], { listed: true })
  if (o.away === 'gone') gone(s, 2)
  s.takenAt = new Date().toISOString()
  s.leaderboardNeighbours = [{ id: 50, wallet_address: STRANGER, team_name: 'Rival', elo_rating: 1190, league: 'Bronze', accepted7d: 0 }] as never
  if (o.challenge !== null) s.auth!.myTournaments = { active: [{ ...(tournament(950, { max_teams: 2, min_teams: 2, creator_user_id: s.profile!.id, target_user_id: 50, targeted: true, participant_count: 1, ...o.challenge }) as { tournament: object }).tournament }], completed: [] } as never
  if (o.blind) {
    m.store.log({ agentIndex: 0, kind: 'create_challenge', status: 'dry_run', summary: 'create silver 1v1', detail: { action: { type: 'create_challenge', target_user_id: 50 }, opponentUserId: 50 } })
    s.auth!.myTournaments = null
  }
  const [r] = await m.exec.run(m.agent(), dryWallet, s, [{ action, reason: '' }])
  return r!.status === 'refused' ? r!.summary : ''
}

test('SQUAD-REPL-4 a starter that a weaker card would replace is neither listed nor fused while our targeted 1v1 waits', async () => {
  assert.match(await whileWaiting(list(2)), /your 1v1 T950 waits for user 50: after this listing your eleven would play at lineup strength/)
  assert.match(await whileWaiting(fuse(2, 101, 102)), /your 1v1 T950 waits for user 50: after this fusion your eleven would play at lineup strength/)
})

test('SQUAD-REPL-4 an open challenge is held to the top of its range the same way', async () => {
  const open = { target_user_id: undefined, targeted: false, ovr_min: 1, ovr_max: 21 }
  assert.match(await whileWaiting(list(2), { challenge: open }), /your open challenge T950 waits for an opponent \(up to OVR 21\): after this listing/)
})

test('SQUAD-REPL-4 a rival that cannot be read is unknown, never weak enough; nor are tournaments that cannot be read', async () => {
  const unread = async () => { throw new Error('502') }
  assert.match(await whileWaiting(list(2), { fox: { players: unread } }), /T950.*could not be read/)
  assert.match(await whileWaiting(fuse(2, 101, 102), { fox: { players: unread } }), /T950.*could not be read/)
  assert.match(await whileWaiting(list(2), { blind: true }), /your current tournaments could not be read and a targeted challenge of yours may still wait: no listing blind/)
})

test('SQUAD-REPL-4 a training while a starter is in an auction is judged by the eleven with the card in its shirt', async () => {
  const train = (player_nonce: number) => ({ type: 'train', player_nonce, attribute: 'defense' }) as const
  for (const away of ['listed', 'gone'] as const) {
    // #13, the best defender of the bench, wears the shirt of #2: training it tires the eleven that plays.
    assert.match(await whileWaiting(train(13), { away, cover: 19, condition: 86 }), /your 1v1 T950 waits for user 50: after this training/, `${away}: the card that comes in`)
    assert.equal(await whileWaiting(train(3), { away, cover: 19, condition: 100 }), '', `${away}: eleven play, not ten`)
  }
})

test('SQUAD-REPL-4 control: what weakens nothing passes, whatever the rival answers', async () => {
  const unread = async () => { throw new Error('502') }
  assert.equal(await whileWaiting(list(2), { cover: 19 }), '', 'a cover as strong, at full condition')
  assert.equal(await whileWaiting(list(13), { fox: { players: unread } }), '', 'a substitute')
  assert.equal(await whileWaiting(fuse(13, 101, 102), { fox: { players: unread } }), '', 'a substitute and spares')
  assert.equal(await whileWaiting(list(2), { challenge: null }), '', 'no 1v1 waits')
  assert.equal(await whileWaiting(list(2), { condition: 100, fox: rivalSquad(15) }), '', 'still well above the rival')
})
