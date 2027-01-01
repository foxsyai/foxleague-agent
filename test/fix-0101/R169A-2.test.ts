// R169A-2 (medium, agent review of PR #169): while a starter is in an auction or gone FoxLeague brings on a card for it,
// often a spare outside the 18. Listing or fusing that spare changes the eleven that would play our waiting 1v1, but the
// bar of that 1v1 was asked only for a card of the lineup or bench and the executor read no rival for it. The eleven
// before and after the action decides now, a stand-in included.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Action } from '../../src/executor/actions.ts'
import { STRANGER, card, dryWallet, rivalSquad, setup, tournament } from '../fixtures.ts'
import { change, flat, fuse, gone, list, spares, squad } from './squad.ts'

interface Wait { starter?: 'listed' | 'gone' | 'tired' | 'plays'; fox?: Record<string, unknown>; challenge?: Record<string, unknown> | null; bench?: number; blind?: boolean }

/**
 * One action in dry run while our targeted 1v1 T950 against user 50 (OVR 18, ELO 1190) waits; '' when it passes. #2 is
 * away, so #111, a spare defender (OVR 18), would take its shirt; without it a defender of the bench (OVR `bench`).
 */
async function whileWaiting(action: Action, o: Wait = {}): Promise<{ said: string; reads: number }> {
  let reads = 0
  const rival = rivalSquad(18) as Record<string, (...a: unknown[]) => Promise<unknown>>
  const counted = Object.fromEntries(Object.entries(rival).map(([k, f]) => [k, async (...a: unknown[]) => { reads++; return f(...a) }]))
  const m = setup({ fox: { canList: async () => ({ can_list: true }), floorPrices: async () => [], canFuse: async () => ({ can_fuse: true }), user: async () => ({ id: 50, wallet_address: STRANGER, elo_rating: 1190 }), ...counted, ...o.fox }, chain: { query: async () => ['05'] } })
  const s = change(change(change(squad([...spares(6), card(111, 'DEF', 'reserve', flat(18))]), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], { condition: 92 }), [2], flat(19)), [13, 14], flat(o.bench ?? 10))
  const starter = o.starter ?? 'listed'
  if (starter === 'listed') change(s, [2], { listed: true })
  if (starter === 'gone') gone(s, 2)
  if (starter === 'tired') change(s, [2], { condition: 20 })
  s.takenAt = new Date().toISOString()
  s.leaderboardNeighbours = [{ id: 50, wallet_address: STRANGER, team_name: 'Rival', elo_rating: 1190, league: 'Bronze', accepted7d: 0 }] as never
  if (o.challenge !== null) s.auth!.myTournaments = { active: [{ ...(tournament(950, { max_teams: 2, min_teams: 2, creator_user_id: s.profile!.id, target_user_id: 50, targeted: true, participant_count: 1, ...o.challenge }) as { tournament: object }).tournament }], completed: [] } as never
  if (o.blind) {
    m.store.log({ agentIndex: 0, kind: 'create_challenge', status: 'dry_run', summary: 'create silver 1v1', detail: { action: { type: 'create_challenge', target_user_id: 50 }, opponentUserId: 50 } })
    s.auth!.myTournaments = null
  }
  const [r] = await m.exec.run(m.agent(), dryWallet, s, [{ action, reason: '' }])
  return { said: r!.status === 'refused' ? r!.summary : '', reads }
}
const STAND_IN = 111
const unread = async () => { throw new Error('502') }

test('R169A-2 the spare that stands in for a starter is neither listed nor fused when a weaker card would play our waiting 1v1', async () => {
  for (const starter of ['listed', 'gone'] as const) {
    assert.match((await whileWaiting(list(STAND_IN), { starter })).said, /your 1v1 T950 waits for user 50: after this listing your eleven would play at lineup strength/, starter)
    assert.match((await whileWaiting(fuse(STAND_IN, 101, 102), { starter })).said, /your 1v1 T950 waits for user 50: after this fusion your eleven would play at lineup strength/, starter)
  }
})

test('R169A-2 an open challenge, a rival that cannot be read and tournaments that cannot be read hold it too', async () => {
  const open = { target_user_id: undefined, targeted: false, ovr_min: 1, ovr_max: 21 }
  assert.match((await whileWaiting(list(STAND_IN), { challenge: open })).said, /your open challenge T950 waits for an opponent \(up to OVR 21\): after this listing/)
  assert.match((await whileWaiting(list(STAND_IN), { fox: { players: unread } })).said, /T950.*could not be read/)
  assert.match((await whileWaiting(fuse(STAND_IN, 101, 102), { fox: { players: unread } })).said, /T950.*could not be read/)
  assert.match((await whileWaiting(list(STAND_IN), { blind: true })).said, /a targeted challenge of yours may still wait: no listing blind/)
})

test('R169A-2 the spare that FoxLeague would bring on for a tired starter is held the same way', async () => {
  assert.match((await whileWaiting(list(STAND_IN), { starter: 'tired' })).said, /your 1v1 T950 waits for user 50: after this listing your eleven would play at lineup strength/)
  assert.match((await whileWaiting(fuse(STAND_IN, 101, 102), { starter: 'tired' })).said, /your 1v1 T950 waits for user 50: after this fusion/)
})

test('R169A-2 control: a card that would not play our 1v1 passes and no rival is read for it', async () => {
  for (const starter of ['listed', 'gone'] as const) {
    assert.deepEqual(await whileWaiting(fuse(101, 102, 103), { starter, fox: { players: unread } }), { said: '', reads: 0 }, 'midfielders')
    assert.equal((await whileWaiting(list(13), { starter, fox: { players: unread } })).said, '', 'a substitute behind it')
    assert.equal((await whileWaiting(list(STAND_IN), { starter, bench: 18 })).said, '', 'a card as strong takes the shirt')
    assert.equal((await whileWaiting(list(STAND_IN), { starter, challenge: null })).said, '', 'no 1v1 waits')
  }
  assert.deepEqual(await whileWaiting(list(STAND_IN), { starter: 'plays', fox: { players: unread } }), { said: '', reads: 0 }, 'the starter plays: it stands in for nobody')
})
