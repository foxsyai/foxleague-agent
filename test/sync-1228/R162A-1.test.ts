// R162A-1 (agent review of PR #162, medium): since WALLET-1 a 1v1 may be created with the eleventh match-fit shirt on a
// card outside the saved 18. The challenge waits up to 240 minutes and FoxLeague counts the wallet again when it fills,
// so a card that is listed, fused or tired in that time can leave 10 and the match is forfeited 3-0, the stake with it.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Action } from '../../src/executor/actions.ts'
import { checkAction, type RulesContext } from '../../src/executor/rules.ts'
import type { AgentSnapshot, PlayerView } from '../../src/snapshot/snapshot.ts'
import { TEST_SETTINGS, card, dryWallet, setup, snapshot, tournament } from '../fixtures.ts'

const list: Action = { type: 'list_card', nonce: 30, reserve_foxsy: 5000 }
const fuse = { type: 'fuse', player_nonces: [30, 31, 32], position_of: 0 } as Action
const train = (player_nonce: number) => ({ type: 'train', player_nonce, attribute: 'defense' }) as Action
const ranked = { type: 'play_match', match_type: 'ranked' } as Action
const spare = (nonce: number, more: Partial<PlayerView> = {}) => card(nonce, 'MID', 'reserve', more)
const ctx: RulesContext = {
  settings: TEST_SETTINGS, now: new Date(), canList: { can_list: true } as never, floorPrice: 700,
  waitingRivals: new Map([[950, { userId: 900, elo: 900, strength: 400 }]]) as never,
}
/**
 * Our own 1v1 T950 waits (null: none does). Seven outfield starters are tired, the six outfield cards of the bench fit;
 * its keeper is tired too, so no last resort covers the seventh shirt (KEEPER-1 of SYNC-12, FoxLeague of 30 Dec 2026).
 */
const waits = (extra: PlayerView[], challenge: object | null = {}): AgentSnapshot => {
  const s = snapshot(extra)
  for (const p of s.players) if ((p.nonce >= 2 && p.nonce <= 8) || p.nonce === 12) p.condition = 20
  if (challenge) s.auth!.myTournaments = { active: [{ ...(tournament(950, { max_teams: 2, min_teams: 2, creator_user_id: s.profile!.id, target_user_id: 900, targeted: true, participant_count: 1, ...challenge }) as { tournament: object }).tournament }], completed: [] } as never
  return s
}
const said = (a: Action, s: AgentSnapshot, c = ctx) => checkAction(a, s, c).refusal ?? ''
const HELD = /your 1v1 T950 waits for its opponent: after this .* only 10 match-fit players/

test('R162A-1 the card the count leans on is not listed, fused or trained below the minimum while our 1v1 waits', () => {
  assert.match(said(list, waits([spare(30)])), HELD)
  assert.match(said(fuse, waits([spare(30), spare(31), spare(32)])), HELD)
  assert.match(said(train(30), waits([spare(30, { condition: 32 })])), HELD)
  // A card of the bench too, which no rule held before.
  const bench = waits([spare(30)])
  bench.players.find(p => p.nonce === 14)!.condition = 32
  bench.players.find(p => p.nonce === 30)!.condition = 10
  bench.players.find(p => p.nonce === 8)!.condition = 100
  assert.match(said(train(14), bench), HELD)
})

test('R162A-1 nor does a ranked game tire the eleven below the count', () => {
  const s = waits([spare(30)])
  s.players.find(p => p.nonce === 9)!.condition = 32
  assert.match(said(ranked, s), HELD)
})

test('R162A-1 an open challenge is held the same way; so is one that may wait while our tournaments are unread', () => {
  assert.match(said(list, waits([spare(30)], { target_user_id: null, targeted: false, ovr_max: 20 })), HELD)
  const blind = waits([spare(30)], null)
  blind.auth!.myTournaments = null as never
  assert.match(said(list, blind, { ...ctx, openChallengeRecent: true }), /a 1v1 of yours may wait for its opponent: after this listing only 10 match-fit players/)
  assert.doesNotMatch(said(list, blind), /match-fit players/)
})

test('R162A-1 control: with 11 left, with no 1v1 waiting or with the count short already and no shorter, nothing is held', () => {
  assert.equal(said(list, waits([spare(30), spare(31)])), '', 'another fit card covers the shirt')
  assert.equal(said(list, waits([spare(30)], null)), '', 'no 1v1 waits')
  assert.equal(said(train(30), waits([spare(30, { condition: 40 })])), '', 'still fit after the session')
  const short = waits([spare(30, { condition: 10 })])
  assert.equal(said(list, short), '', 'a tired card counted for nothing')
})

test('R162A-1 the executor tells the listing and the fusion that a challenge of the last 4 hours may still wait', async () => {
  const m = setup({ fox: { canList: async () => ({ can_list: true }), floorPrices: async () => [] } })
  m.store.log({ agentIndex: 0, kind: 'create_challenge', status: 'dry_run', summary: 'create silver 1v1', detail: { action: { type: 'create_challenge', target_user_id: 900 }, opponentUserId: 900 } })
  const s = waits([spare(30)], null)
  s.auth!.myTournaments = null as never
  const [r] = await m.exec.run(m.agent(), dryWallet, s, [{ action: list, reason: '' }])
  assert.match(r!.summary, /a 1v1 of yours may wait for its opponent/)
})
