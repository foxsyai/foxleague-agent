// SEC-14 (audit 2026-12-20, F-5d42dabc54): a targeted 1v1 compares the two teams once, when it is created, and waits up to
// 240 minutes. Only open challenges were held to their strength test meanwhile (R54A-3): a ranked start, a training
// session or another eleven could take ours below the bar, and the rival then accepts against the weaker team.

import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Action } from '../../src/executor/actions.ts'
import { dryWallet, rivalSquad, setup, snapshot, STRANGER, tournament } from '../fixtures.ts'

const ranked = { type: 'play_match', match_type: 'ranked' } as const
const train = (player_nonce: number) => ({ type: 'train', player_nonce, attribute: 'defense' }) as const
const EVEN = [1, 14, 3, 4, 5, 6, 7, 8, 9, 10, 11]
const WEAKER = [1, 13, 3, 4, 5, 6, 7, 8, 9, 10, 11]
const lineup = (eleven: number[]) => ({ type: 'set_lineup', lineup: eleven, substitutes: [12, 2, 13, 14, 15, 16, 17, 18].filter(n => !eleven.includes(n)) }) as const

interface Wait {
  /** The condition of our eleven (cards of OVR 20) while the challenge waits. */
  condition: number
  /** The 1v1 that waits; null for none. */
  challenge?: Record<string, unknown> | null
  /** What the rival (OVR 18 at full condition, ELO 1190) answers instead. */
  fox?: Record<string, unknown>
  /** Cards changed in our snapshot. */
  cards?: Record<number, object>
}

/** One action in dry run while our targeted 1v1 T950 against user 50 waits. Returns the refusal, '' when it passes. */
async function whileWaiting(action: Action, o: Wait): Promise<string> {
  const m = setup({ fox: { user: async () => ({ id: 50, wallet_address: STRANGER, elo_rating: 1190 }), ...rivalSquad(18), ...o.fox } })
  const s = snapshot()
  for (const n of s.team!.lineup) s.players.find(p => p.nonce === n)!.condition = o.condition
  for (const [n, more] of Object.entries(o.cards ?? {})) Object.assign(s.players.find(p => p.nonce === Number(n))!, more)
  s.leaderboardNeighbours = [{ id: 50, wallet_address: STRANGER, team_name: 'Rival', elo_rating: 1190, league: 'Bronze', accepted7d: 0 }]
  if (o.challenge !== null) s.auth!.myTournaments = { active: [{ ...(tournament(950, { max_teams: 2, min_teams: 2, creator_user_id: s.profile!.id, target_user_id: 50, targeted: true, participant_count: 1, ...o.challenge }) as { tournament: object }).tournament }], completed: [] } as never
  const [r] = await m.exec.run(m.agent(), dryWallet, s, [{ action, reason: '' }])
  return r!.status === 'refused' ? r!.summary : ''
}

test('SEC-14: while our targeted 1v1 waits, a ranked start that takes the win chance under the floor is refused', async () => {
  assert.match(await whileWaiting(ranked, { condition: 90 }), /your 1v1 T950 waits for user 50: after this ranked game/, 'the rival would take it against the tired eleven')
})

test('SEC-14: so is training a starter, and a weaker eleven', async () => {
  assert.match(await whileWaiting(train(2), { condition: 86 }), /your 1v1 T950 waits for user 50: after this training/)
  assert.match(await whileWaiting(lineup(WEAKER), { condition: 92, cards: { 13: { syncedTotal: 70 } } }), /your 1v1 T950 waits for user 50: after this lineup/)
})

test('SEC-14: a rival that cannot be read is unknown, never weak enough', async () => {
  const gone = async () => { throw new Error('502') }
  assert.match(await whileWaiting(ranked, { condition: 100, fox: { players: gone } }), /T950.*could not be read/)
  assert.match(await whileWaiting(ranked, { condition: 100, challenge: { target_user_id: null } }), /T950.*could not be read/, 'the target left out of the answer')
})

test('SEC-14 control: what keeps the eleven good enough, or makes it no weaker, passes while it waits', async () => {
  assert.equal(await whileWaiting(ranked, { condition: 100, fox: rivalSquad(16) }), '', 'a fresh eleven still well above the rival after the game')
  assert.equal(await whileWaiting(train(13), { condition: 86 }), '', 'a bench card trains freely')
  assert.equal(await whileWaiting(lineup(EVEN), { condition: 70 }), '', 'a fresher eleven, even below the bar')
  assert.equal(await whileWaiting(ranked, { condition: 90, challenge: null }), '', 'no 1v1 waits')
  assert.equal(await whileWaiting(ranked, { condition: 90, challenge: { creator_user_id: 900 } }), '', 'a 1v1 of another team is not ours to judge here')
})

test('SEC-14: with our tournaments unread, a targeted 1v1 created in the last 4 hours may still wait', async () => {
  const blind = async (log: boolean) => {
    const m = setup({ fox: { user: async () => ({ id: 50, wallet_address: STRANGER, elo_rating: 1190 }) } })
    if (log) m.store.log({ agentIndex: 0, kind: 'create_challenge', status: 'dry_run', summary: 'create silver 1v1', detail: { action: { type: 'create_challenge', target_user_id: 50 }, opponentUserId: 50 } })
    const s = snapshot()
    s.auth!.myTournaments = null
    return (await m.exec.run(m.agent(), dryWallet, s, [{ action: lineup(WEAKER), reason: '' }]))[0]!
  }
  assert.match((await blind(true)).summary, /your current tournaments could not be read and a targeted challenge of yours may still wait/)
  assert.doesNotMatch((await blind(false)).summary, /may still wait/)
})

test('SEC-14: a starter who cannot play is replaced while it waits, by a weaker card too and whatever the rival answers', async () => {
  const until = new Date(Date.now() + 3 * 86_400_000).toISOString()
  const gone = async () => { throw new Error('502') }
  const out: [string, object][] = [['injured', { injuredUntil: until }], ['listed for sale', { listed: true }], ['in a transfer cooldown', { transferLockedUntil: until }]]
  for (const [name, state] of out) {
    const cards = { 2: state, 13: { syncedTotal: 70 } }
    // The card that left the eleven sits on the bench here; one listed or in a cooldown may not, which is another refusal.
    const waits = async (o: Partial<Wait>) => /T950/.exec(await whileWaiting(lineup(WEAKER), { condition: 92, cards, ...o }))?.[0] ?? ''
    assert.equal(await waits({}), '', `the eleven cannot be repaired: a starter is ${name}`)
    assert.equal(await waits({ fox: { players: gone } }), '', `the same with the rival unread: a starter is ${name}`)
    assert.equal(await waits({ challenge: { target_user_id: undefined, targeted: false, ovr_min: 1, ovr_max: 22 } }), '', `an open challenge: a starter is ${name}`)
  }
  assert.equal(await whileWaiting(lineup(WEAKER), { condition: 92, cards: { 2: { injuredUntil: until }, 13: { syncedTotal: 70 } } }), '', 'the injured one goes to the bench and the new eleven is saved')
})

test('SEC-14: an injured starter is no cover for a weaker eleven', async () => {
  const until = new Date(Date.now() + 3 * 86_400_000).toISOString()
  const cards = { 5: { injuredUntil: until }, 13: { syncedTotal: 70 } }
  assert.match(await whileWaiting(lineup(WEAKER), { condition: 92, cards }), /your 1v1 T950 waits for user 50: after this lineup/, 'the injured one stays and a healthy one makes room for a weaker card')
})
