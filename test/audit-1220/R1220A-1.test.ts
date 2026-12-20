// R1220A-1 (review of SEC-14, 2026-12-20): while a targeted 1v1 of ours waits, a ranked start, training a starter or a
// weaker eleven must keep the 55 percent win chance of the create against its rival. A challenge created at the bar left
// no ranked start until it was played or expired (up to 240 minutes), and the plan learned it only from the refusals.
// The snapshot now says so in one line while one waits: the rival, the deadline and the bar (prompt.ts stays as it is).

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { renderDigest } from '../../src/snapshot/digest.ts'
import { snapshot, STRANGER, tournament } from '../fixtures.ts'

function waiting(challenge: Record<string, unknown> | null) {
  const s = snapshot()
  s.leaderboardNeighbours = [{ id: 50, wallet_address: STRANGER, team_name: 'Rival', elo_rating: 1190, league: 'Bronze', accepted7d: 0 }] as never
  if (challenge) s.auth!.myTournaments = { active: [{ ...(tournament(950, { max_teams: 2, min_teams: 2, creator_user_id: s.profile!.id, target_user_id: 50, targeted: true, participant_count: 1, deadline: '2026-12-20T18:30:00.000Z', ...challenge }) as { tournament: object }).tournament }], completed: [] } as never
  return renderDigest(s).split('\n')
}

test('R1220A-1: a targeted 1v1 of ours that waits is told with its rival, its deadline and the 55 percent bar', () => {
  const lines = waiting({}).filter(l => /T950 waits/.test(l))
  assert.equal(lines.length, 1, 'one line while it waits')
  const line = lines[0]!
  assert.match(line, /user 50/, 'the rival')
  assert.match(line, /2026-12-20T18:30/, 'the deadline')
  assert.match(line, /55 percent/, 'the win chance it must keep')
  assert.match(line, /ranked/)
  assert.match(line, /train/)
  assert.match(line, /until it is played or expires/)
})

test('R1220A-1 control: no line for an open challenge, a 1v1 of another team or none', () => {
  for (const c of [{ target_user_id: null, targeted: false }, { creator_user_id: 900 }, null]) {
    assert.ok(!waiting(c).some(l => /waits for user|T950 waits/.test(l)), JSON.stringify(c))
  }
})

test('R1220A-1: a targeted 1v1 whose rival the answer leaves out says that nothing that tires the eleven passes', () => {
  const line = waiting({ target_user_id: null }).find(l => /T950 waits/.test(l))
  assert.ok(line, 'still told')
  assert.match(line, /not named|could not be read/)
})
