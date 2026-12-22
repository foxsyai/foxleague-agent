// WIDEN-1 (medium; production, December 2026, read by the main session): `widen_range` reads a side left out as "keep
// its bound" and `null` as "remove it" (FoxLeague's body, `ovr_range.rs` `widen_refusal`). Four times in December a
// plan meant to lower only the minimum of its own public tournament and sent `"ovr_max": null` next to the new minimum:
// agent 7's T7004 (created 45 to 51, now 20 to any), agent 8's T6963 (its reason said "the top of 55 stays", now 25 to
// any), agent 3's T6721 and agent 9's T6951. The rules let it through, so the top went for good (FoxLeague never puts a
// bound back) and a stronger team could join a small tournament the agent had paid 1,000 FOXSY into.
//
// Since the owner's rule of 22 Dec 2026 (WIDEN-REMOVE) the top of the agent's own tournament is removed only in the last
// 24 hours before registration closes, below its minimum, when the deposit it would keep is at least its entry fee.
// Outside those conditions a null top is refused with the whole action; the words tell the next plan to leave
// ovr_max out to keep the top. Leaving it out lowers the minimum as before.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseAction } from '../../src/executor/actions.ts'
import { checkAction, type RulesContext } from '../../src/executor/rules.ts'
import type { TournamentDetail } from '../../src/foxleague/types.ts'
import { TEST_SETTINGS, liveWallet, setup, snapshot, tournament, withLive } from '../fixtures.ts'

const ME = snapshot().profile!.id
const H = 3600_000
const iso = (t: number) => new Date(t).toISOString()
/** Agent 7's T7004 as the brief gives it: a public round robin of 4 it created, range 40 to 51, 5 days to its deadline. */
const t7004 = (now: number, more: Record<string, unknown> = {}) =>
  tournament(7004, { format: 'round_robin', max_teams: 4, min_teams: 3, entry_fee_foxsy: 1000, creator_user_id: ME, ovr_min: 40, ovr_max: 51, deadline: iso(now + 120 * H), starts_at: iso(now + 121 * H), ...more }, [{ user_id: ME }]) as TournamentDetail
const ctx = (now: number, t: TournamentDetail, more: Partial<RulesContext> = {}): RulesContext => ({ settings: TEST_SETTINGS, now: new Date(now), tournament: t, ownCreation: true, bestXiOvr: 47.3, ...more })
/** The production shape, byte for byte. */
const SLIP = '{"type":"widen_range","tournament_id":7004,"ovr_min":36,"ovr_max":null}'

test('WIDEN-1 the production shape {"ovr_min":36,"ovr_max":null} on a range of 40 to 51 is refused: the top stays and the words say to leave ovr_max out', () => {
  const now = Date.parse('2026-12-22T12:00:00Z')
  const a = parseAction(JSON.parse(SLIP))
  assert.deepEqual(a, { type: 'widen_range', tournament_id: 7004, ovr_min: 36, ovr_max: null }, 'the parse keeps null as FoxLeague reads it')
  const v = checkAction(a, snapshot(), ctx(now, t7004(now)))
  assert.equal(v.ok, false, 'the top of the agent\'s own tournament is not removed by a slip')
  assert.match(v.refusal!, /the top of T7004 stays at 51/)
  assert.match(v.refusal!, /leave ovr_max out to keep the top/)
})

test('WIDEN-1 leaving ovr_max out lowers the minimum and keeps the top, with the best XI OVR read or not', () => {
  const now = Date.parse('2026-12-22T12:00:00Z')
  const a = parseAction({ type: 'widen_range', tournament_id: 7004, ovr_min: 36 })
  for (const bestXiOvr of [47.3, null]) {
    const v = checkAction(a, snapshot(), ctx(now, t7004(now), { bestXiOvr }))
    assert.equal(v.ok, true, v.refusal)
    assert.deepEqual(v.facts, { min: 36, max: 51 })
  }
})

test('WIDEN-1 through the executor: FoxLeague is never asked to remove the top', async () => {
  const sent: Record<string, unknown>[] = []
  const now = Date.now()
  const fox = {
    tournament: async () => t7004(now),
    bestXiOvr: async () => ({ best_xi_ovr: 47.3 }),
    widenOvrRange: async (_w: unknown, id: number, body: Record<string, unknown>) => { sent.push({ id, ...body }); return body },
  }
  const m = setup({ fox })
  m.store.log({ agentIndex: 0, kind: 'create_tournament', status: 'confirmed', summary: 'create (T7004)', detail: { action: { type: 'create_tournament' }, reason: '', createdTournamentId: 7004 } })
  await withLive(m.store, async () => {
    const [r] = await m.exec.run(m.agent(), liveWallet, snapshot(), [{ action: parseAction(JSON.parse(SLIP)), reason: 'lower the minimum to 36, the top of 51 stays' }])
    assert.equal(r!.status, 'refused', r!.summary)
    assert.match(r!.summary, /leave ovr_max out to keep the top/)
  })
  assert.deepEqual(sent, [], 'nothing sent to FoxLeague')
})
