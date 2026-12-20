// R1220A-5 (review of SEC-13, 2026-12-20): readOpenTakers counted every tournament read that failed as "taker unread"
// and never kept that answer. An open challenge of ours that FoxLeague no longer has (deleted by its creator or an
// administrator while open, every seat refunded) answers "Tournament not found" and counted against every rival for 7
// days: two of them refused every 1v1 join and every targeted create.
//
// FoxLeague's get_tournament (backend/src/routes/tournaments.rs) answers a missing tournament with HTTP 200 and its
// envelope `success: false`, error "Tournament not found". It gives a stranger the same text for a row that is still
// hidden (create-and-join), which only its creator sees. So that answer counts as 0 (nobody played it, like a cancelled
// one) only for a read with the agent's own session, of a challenge the agent created. Every other error stays unread.

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ApiRefusal } from '../../src/foxleague/api.ts'
import { readOpenTakers } from '../../src/executor/rivals.ts'
import type { AgentWallet } from '../../src/wallet/wallet.ts'
import { liveWallet, setup, snapshot, STRANGER, tournament, withLive } from '../fixtures.ts'

const RIVAL = 50
/** FoxLeague's answer to a tournament it does not have, as FoxLeague.call throws it: HTTP 200, success false. */
const notFound = () => new ApiRefusal('Tournament not found', undefined, undefined, 200)

function withOpen(ids: number[], answer: (id: number) => unknown) {
  const reads: { id: number; wallet: AgentWallet | undefined }[] = []
  const seats: { user_id: number }[] = []
  const fox = {
    user: async () => ({ id: RIVAL, wallet_address: STRANGER, elo_rating: 1190 }),
    createTournament: async () => ({ id: 990 }),
    joinTournament: async () => (seats.push({ user_id: 100 }), {}),
    tournament: async (id: number, wallet?: AgentWallet) => {
      if (id === 990) return tournament(990, { max_teams: 2, min_teams: 2, creator_user_id: 100, target_user_id: RIVAL }, [...seats])
      reads.push({ id, wallet })
      const a = answer(id)
      if (a instanceof Error) throw a
      return a
    },
  }
  const m = { ...setup({ fox }), fox }
  for (const id of ids) m.store.log({ agentIndex: 0, kind: 'create_challenge', status: 'confirmed', summary: 'create silver 1v1, stake 1000 (open)', txHash: `h${id}`, detail: { action: { type: 'create_challenge', target_user_id: null }, createdTournamentId: id } })
  return { m, reads }
}

test('R1220A-5: an open challenge of ours FoxLeague no longer has counts as nobody played it, and is noted once', async () => {
  const { m, reads } = withOpen([801, 802], notFound)
  assert.equal(await readOpenTakers(m.store, m.fox as never, liveWallet, 0, new Date()), 0)
  assert.deepEqual(JSON.parse(m.store.getKv('open_1v1_takers') ?? '{}'), { 801: 0, 802: 0 })
  assert.ok(reads.every(r => r.wallet === liveWallet), "read with the agent's own session, as the creator")
  assert.equal(await readOpenTakers(m.store, m.fox as never, liveWallet, 0, new Date()), 0)
  assert.equal(reads.length, 2, 'not asked again')
})

test('R1220A-5: two deleted open challenges of the week no longer refuse a 1v1 against a team never met', async () => {
  const { m } = withOpen([801, 802], notFound)
  const s = snapshot()
  s.leaderboardNeighbours = [{ id: RIVAL, wallet_address: STRANGER, team_name: 'Rival', elo_rating: 1190, league: 'Bronze', accepted7d: 0 }] as never
  const r = await withLive(m.store, async () => (await m.exec.run(m.agent(), liveWallet, s, [{ action: { type: 'create_challenge', tier: 'silver', stake_foxsy: 1000, target_user_id: RIVAL, deadline_minutes: 60 }, reason: '' }]))[0]!)
  assert.equal(r.status, 'confirmed', r.summary)
})

test('R1220A-5 control: every other failed read stays unread and is asked again', async () => {
  const others: [string, () => unknown][] = [
    ['the same words at another status', () => new ApiRefusal('Tournament not found', undefined, undefined, 404)],
    ['the same words outside the envelope', () => new ApiRefusal('Tournament not found')],
    ['another refusal', () => new ApiRefusal('Internal error', undefined, undefined, 500)],
    ['no answer', () => new Error('502')],
  ]
  for (const [name, answer] of others) {
    const { m, reads } = withOpen([801], answer)
    assert.equal(await readOpenTakers(m.store, m.fox as never, liveWallet, 0, new Date()), 1, name)
    assert.equal(await readOpenTakers(m.store, m.fox as never, liveWallet, 0, new Date()), 1, name)
    assert.equal(reads.length, 2, `${name}: asked again`)
  }
})
