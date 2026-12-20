// SEC-13 (audit 2026-12-20, F-ab2ece1f95): an open challenge names no opponent when it is created, so the 1v1s a rival
// played by taking our open challenges were never counted in its two a week: the agent then challenged or joined the
// same rival as if it had not met it.

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { oneVOnesThisWeek } from '../../src/executor/rivals.ts'
import { liveWallet, setup, snapshot, STRANGER, tournament, withLive } from '../fixtures.ts'

const RIVAL = 50
type Detail = { status: string; takers: number[] } | null

/**
 * A live targeted 1v1 against the rival after our open challenges of this week (tournament id to what FoxLeague shows of
 * it now, null: unreadable). `named` more 1v1s against the rival are in the log with their opponent.
 */
async function challengeAfter(open: Record<number, Detail>, named = 0) {
  const asked: number[] = []
  const seats: { user_id: number }[] = []
  const m = setup({
    fox: {
      user: async () => ({ id: RIVAL, wallet_address: STRANGER, elo_rating: 1190 }),
      createTournament: async () => ({ id: 990 }),
      joinTournament: async () => (seats.push({ user_id: 100 }), {}),
      tournament: async (id: number) => {
        if (id === 990) return tournament(990, { max_teams: 2, min_teams: 2, creator_user_id: 100, target_user_id: RIVAL }, [...seats])
        asked.push(id)
        const d = open[id]
        if (!d) throw new Error('502')
        return tournament(id, { max_teams: 2, min_teams: 2, creator_user_id: 100, status: d.status }, [{ user_id: 100 }, ...d.takers.map(user_id => ({ user_id }))])
      },
    },
  })
  for (const id of Object.keys(open).map(Number)) m.store.log({ agentIndex: 0, kind: 'create_challenge', status: 'confirmed', summary: 'create silver 1v1, stake 1000 (open)', txHash: `h${id}`, detail: { action: { type: 'create_challenge', target_user_id: null }, createdTournamentId: id } })
  for (let i = 0; i < named; i++) m.store.log({ agentIndex: 0, kind: 'join_tournament', status: 'confirmed', summary: 'join', txHash: `n${i}`, detail: { action: { type: 'join_tournament', tournament_id: 700 + i }, opponentUserId: RIVAL } })
  const s = snapshot()
  s.leaderboardNeighbours = [{ id: RIVAL, wallet_address: STRANGER, team_name: 'Rival', elo_rating: 1190, league: 'Bronze', accepted7d: 0 }]
  const run = () => withLive(m.store, async () => (await m.exec.run(m.agent(), liveWallet, s, [{ action: { type: 'create_challenge', tier: 'silver', stake_foxsy: 1000, target_user_id: RIVAL, deadline_minutes: 60 }, reason: '' }]))[0]!)
  return { m, run, r: await run(), asked }
}

test('SEC-13: two open challenges the rival took this week count toward its two 1v1s', async () => {
  const { m, r, run, asked } = await challengeAfter({ 801: { status: 'completed', takers: [RIVAL] }, 802: { status: 'active', takers: [RIVAL] } })
  assert.equal(r.status, 'refused', `a third 1v1 against the same rival this week: ${r.summary}`)
  assert.match(r.summary, /already 2 1v1s against user 50 in the last 7 days/)
  assert.equal(oneVOnesThisWeek(m.store, 0, false, new Date()).get(RIVAL)?.length, 2, 'the plan request reads the same count')
  assert.equal((await run()).status, 'refused')
  assert.deepEqual([...asked].sort(), [801, 802], 'who took a challenge never changes: asked once')
})

test('SEC-13: one it took and one it was challenged to by name make two', async () => {
  const { r } = await challengeAfter({ 801: { status: 'completed', takers: [RIVAL] } }, 1)
  assert.match(r.summary, /already 2 1v1s against user 50 in the last 7 days/)
})

test('SEC-13: who took an open challenge unread is unknown, never "another team"', async () => {
  const { r } = await challengeAfter({ 801: { status: 'completed', takers: [RIVAL] }, 802: null })
  assert.equal(r.status, 'refused', r.summary)
  assert.match(r.summary, /who took 1 of your open 1v1s this week could not be read/)
  const started = await challengeAfter({ 801: { status: 'completed', takers: [RIVAL] }, 802: { status: 'completed', takers: [] } })
  assert.equal(started.r.status, 'refused', 'a played 1v1 whose other team the answer leaves out is unread too')
})

test('SEC-13 control: challenges other teams took, that nobody took or that were cancelled do not count', async () => {
  for (const open of [
    { 801: { status: 'completed', takers: [60] }, 802: { status: 'completed', takers: [61] } },
    { 801: { status: 'cancelled', takers: [] }, 802: { status: 'cancelled', takers: [] } },
    { 801: { status: 'completed', takers: [RIVAL] }, 802: { status: 'cancelled', takers: [] } },
    { 801: null },
  ] as Record<number, Detail>[]) {
    const { r } = await challengeAfter(open)
    assert.equal(r.status, 'confirmed', `${JSON.stringify(open)}: ${r.summary}`)
  }
})
