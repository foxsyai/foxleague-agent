// SEC-1 (audit 2026-12-20): FoxLeague leaves the cards a team has listed for sale out of its public roster, so a rival
// that lists its best cards read weaker than it plays. Its public best XI OVR counts every card it owns.

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { rivalStrength } from '../../src/foxleague/api.ts'
import { STRANGER, dryWallet, rivalSquad, setup, snapshot, tournament } from '../fixtures.ts'

const act = (a: Record<string, unknown>) => [{ action: a as never, reason: '' }]
const STARTERS_X_STATS = 11 * 7

/** The public profile of every rival, with the best XI OVR FoxLeague serves on it. */
const profile = (best_xi_ovr: number) => ({
  user: async (a: string) => (a === dryWallet.address ? null : { id: 900, wallet_address: a, elo_rating: 1200, best_xi_ovr }),
})
const oneVOne = { tournament: async () => tournament(555, { max_teams: 2, min_teams: 2, creator_user_id: 900 }, [{ user_id: 900, wallet_address: STRANGER }]) }

test('SEC-1: the strength of a rival is never under its public best XI OVR, which counts the cards it has listed', async () => {
  assert.equal(await rivalStrength({ ...rivalSquad(18), ...profile(40) } as never, STRANGER), 40 * STARTERS_X_STATS)
  assert.equal(await rivalStrength({ ...rivalSquad(18), ...profile(10) } as never, STRANGER), 18 * STARTERS_X_STATS, 'a lower public number never lowers what the roster shows')
})

test('SEC-1: a 1v1 against a rival that hides its best cards on the marketplace is refused, joined or created', async () => {
  const join = async (ovr: number) => {
    const m = setup({ fox: { ...oneVOne, ...rivalSquad(18), ...profile(ovr) } })
    return (await m.exec.run(m.agent(), dryWallet, snapshot(), act({ type: 'join_tournament', tournament_id: 555 })))[0]!
  }
  const hidden = await join(40)
  assert.equal(hidden.status, 'refused', hidden.summary)
  assert.match(hidden.summary, /squad is stronger/)
  assert.equal((await join(18)).status, 'dry_run', 'nothing hidden: played as before')
  const s = snapshot()
  s.leaderboardNeighbours = [{ id: 50, wallet_address: STRANGER, team_name: 'Rival', elo_rating: 1190, league: 'Bronze', accepted7d: 3 }]
  const aimed = setup({ fox: { ...rivalSquad(18), ...profile(40) } })
  const [c] = await aimed.exec.run(aimed.agent(), dryWallet, s, act({ type: 'create_challenge', tier: 'silver', stake_foxsy: 1000, target_user_id: 50, deadline_minutes: 60 }))
  assert.equal(c!.status, 'refused', c!.summary)
  assert.match(c!.summary, /squad is stronger/)
})

test('SEC-1: a tournament field of rivals that hide their best cards is judged at their full strength', async () => {
  const seats = [901, 902, 903, 904].map(id => ({ user_id: id, wallet_address: `erd1seat${id}` }))
  const join = async (ovr: number) => {
    const m = setup({ fox: { tournament: async () => tournament(570, {}, seats), ...rivalSquad(18), ...profile(ovr) } })
    return (await m.exec.run(m.agent(), dryWallet, snapshot(), act({ type: 'join_tournament', tournament_id: 570 })))[0]!
  }
  const hidden = await join(40)
  assert.equal(hidden.status, 'refused', hidden.summary)
  assert.match(hidden.summary, /clearly stronger/)
  assert.equal((await join(18)).status, 'dry_run', 'nothing hidden: entered as before')
})

test('SEC-1: each seated rival\'s profile is read once, for its ELO and its strength together', async () => {
  const seats = [901, 902, 903, 904].map(id => ({ user_id: id, wallet_address: `erd1seat${id}` }))
  const read: string[] = []
  const answer = profile(18).user as (...a: unknown[]) => Promise<unknown>
  const m = setup({ fox: { tournament: async () => tournament(570, {}, seats), ...rivalSquad(18), user: async (...a: unknown[]) => { read.push(String(a[0])); return answer(...a) } } })
  assert.equal((await m.exec.run(m.agent(), dryWallet, snapshot(), act({ type: 'join_tournament', tournament_id: 570 })))[0]!.status, 'dry_run')
  assert.deepEqual(read.filter(a => a.startsWith('erd1seat')).sort(), seats.map(s => s.wallet_address))
})

test('SEC-1: a rival whose public profile cannot be read is unknown, never as weak as its roster', async () => {
  const fox = { ...oneVOne, ...rivalSquad(18), user: async () => { throw new Error('HTTP 502') } }
  await assert.rejects(rivalStrength(fox as never, STRANGER))
  const s = snapshot()
  s.leaderboardNeighbours = [{ id: 50, wallet_address: STRANGER, team_name: 'Rival', elo_rating: 1190, league: 'Bronze', accepted7d: 3 }]
  const m = setup({ fox })
  const [c] = await m.exec.run(m.agent(), dryWallet, s, act({ type: 'create_challenge', tier: 'silver', stake_foxsy: 1000, target_user_id: 50, deadline_minutes: 60 }))
  assert.equal(c!.status, 'refused', c!.summary)
  assert.match(c!.summary, /squad could not be read/)
})

test('SEC-1: a rival that lists so many cards that fewer than eleven are left to see stays unknown, whatever its public number', async () => {
  const left = { players: async () => (await rivalSquad(18).players()).slice(0, 7) }
  for (const ovr of [10, 40]) assert.equal(await rivalStrength({ ...left, ...profile(ovr) } as never, STRANGER), null)
})

test('SEC-1: the public number already holds the unsynced training, so it is never counted twice', async () => {
  const stats = ['speed', 'accuracy', 'defense', 'power', 'control', 'vision', 'stamina']
  const trained = { players: async () => Array.from({ length: 11 }, (_, i) => ({ nft_nonce: i + 1, ...Object.fromEntries(stats.flatMap(k => [[k, 25], [`${k}_synced`, 18]])) })) }
  assert.equal(await rivalStrength({ ...trained, ...profile(25) } as never, STRANGER), 25 * STARTERS_X_STATS, 'nothing hidden: the live stats, as before')
  assert.equal(await rivalStrength({ ...trained, ...profile(18) } as never, STRANGER), 25 * STARTERS_X_STATS, 'a lower public number never lowers the live stats')
  assert.equal(await rivalStrength({ ...trained, ...profile(40) } as never, STRANGER), 40 * STARTERS_X_STATS, 'hidden cards: the public number, nothing on top')
})
