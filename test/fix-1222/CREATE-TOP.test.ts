// CREATE-TOP (the owner's rule, 22 Dec 2026): a public tournament the agent creates starts with a top only. Its
// `ovr_max` is the agent's own best XI OVR rounded up, exactly as an open challenge already needs (OP-4), so only teams
// of its strength or weaker can join. No `ovr_min` is needed; one may still be set (it only keeps weaker teams out).
// Before, the prompt asked for "about 10 percent either way" (PR #36) and nothing held the top: agent 8 created with a
// top of 55 while its own best XI OVR was 41.5: a stronger team could join a small tournament it paid 1,000 FOXSY
// into. A public create without ovr_max or with one above that value is refused; an unread best XI OVR is refused as
// any range already was. Unchanged: a private tournament and a targeted challenge (no range), an open challenge (its
// own rule) and a create the owner asks for (Telegram /do with an action, `byOwner`).

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseAction } from '../../src/executor/actions.ts'
import { checkAction, type RulesContext } from '../../src/executor/rules.ts'
import { renderDigest } from '../../src/snapshot/digest.ts'
import { TEST_SETTINGS, dryWallet, setup, snapshot } from '../fixtures.ts'

const DAY = 86_400_000
const NOW = Date.parse('2026-12-22T12:00:00Z')
const minute = (t: number) => `${new Date(t).toISOString().slice(0, 16)}Z`
const cup = (more: Record<string, unknown> = {}) =>
  parseAction({ type: 'create_tournament', title: 'Winter Cup', format: 'round_robin', tier: 'silver', max_teams: 4, min_teams: 3, entry_fee_foxsy: 1000, starts_at: minute(NOW + 5 * DAY), registration_closes_minutes_before: 30, round_interval_minutes: 30, ...more })
const ctx = (more: Partial<RulesContext> = {}): RulesContext => ({ settings: { ...TEST_SETTINGS }, now: new Date(NOW), bestXiOvr: 41.5, ...more })

test('CREATE-TOP a public tournament the agent creates needs ovr_max, its best XI OVR rounded up; the refusal names it', () => {
  const s = snapshot()
  s.auth!.bestXiOvr = 41.5
  const none = checkAction(cup(), s, ctx({ bestXiOvr: undefined }))
  assert.equal(none.ok, false, 'no range: any team could join')
  assert.match(none.refusal!, /a public tournament you create needs ovr_max 42 \(your best XI OVR 41\.5, rounded up\)/)
  const minOnly = checkAction(cup({ ovr_min: 38 }), s, ctx())
  assert.equal(minOnly.ok, false, 'a minimum alone leaves the top open')
  assert.match(minOnly.refusal!, /needs ovr_max 42/)
})

test('CREATE-TOP agent 8: a top of 55 over a best XI OVR of 41.5 is refused; 42, with or without a minimum, passes', () => {
  const s = snapshot()
  const high = checkAction(cup({ ovr_min: 37, ovr_max: 55 }), s, ctx())
  assert.equal(high.ok, false)
  assert.match(high.refusal!, /a public tournament you create takes ovr_max 42 at most \(your best XI OVR 41\.5, rounded up\)/)
  assert.equal(checkAction(cup({ ovr_max: 43 }), s, ctx()).ok, false, 'one over the rounded up value')
  for (const range of [{ ovr_max: 42 }, { ovr_min: 37, ovr_max: 42 }]) {
    const v = checkAction(cup(range), s, ctx())
    assert.equal(v.ok, true, v.refusal)
  }
  // A whole best XI OVR is its own top.
  assert.equal(checkAction(cup({ ovr_max: 41 }), s, ctx({ bestXiOvr: 41 })).ok, true)
  assert.equal(checkAction(cup({ ovr_max: 42 }), s, ctx({ bestXiOvr: 41 })).ok, false)
})

test('CREATE-TOP an unread best XI OVR refuses the create (fail closed)', () => {
  const r = checkAction(cup({ ovr_max: 42 }), snapshot(), ctx({ bestXiOvr: null }))
  assert.equal(r.ok, false)
  assert.match(r.refusal!, /your best XI OVR could not be read/)
  const bare = checkAction(cup(), snapshot(), ctx({ bestXiOvr: null }))
  assert.equal(bare.ok, false)
  assert.match(bare.refusal!, /a public tournament you create needs ovr_max/)
})

test('CREATE-TOP unchanged: a private tournament takes no range, the owner\'s own create keeps today\'s rules', () => {
  const s = snapshot()
  const priv = checkAction(cup({ invite_user_ids: [201, 202] }), s, ctx())
  assert.equal(priv.ok, true, priv.refusal)
  assert.match(checkAction(cup({ invite_user_ids: [201, 202], ovr_max: 42 }), s, ctx()).refusal!, /no OVR range on a private tournament/)
  for (const range of [{}, { ovr_min: 37, ovr_max: 55 }]) {
    const v = checkAction(cup(range), s, ctx({ byOwner: true }))
    assert.equal(v.ok, true, v.refusal)
  }
})

test('CREATE-TOP unchanged: an open challenge still takes exactly its own top, a targeted one no range', () => {
  const s = snapshot()
  const challenge = (more: Record<string, unknown>) => parseAction({ type: 'create_challenge', tier: 'silver', stake_foxsy: 1000, deadline_minutes: 60, ...more })
  const c = (bestXiOvr: number) => ({ settings: TEST_SETTINGS, now: new Date(), bestXiOvr }) as RulesContext
  assert.equal(checkAction(challenge({ target_user_id: null, ovr_min: 18, ovr_max: 20 }), s, c(19.6)).ok, true)
  assert.match(checkAction(challenge({ target_user_id: null, ovr_min: 18, ovr_max: 21 }), s, c(19.6)).refusal!, /an open challenge takes ovr_max 20/)
  assert.match(checkAction(challenge({ target_user_id: 4242, ovr_max: 20 }), s, c(19.6)).refusal!, /no OVR range on a targeted challenge/)
})

test('CREATE-TOP the executor refuses a plan\'s public create without a top before anything is paid', async () => {
  const m = setup({ fox: { bestXiOvr: async () => ({ best_xi_ovr: 41.5 }) } })
  const start = minute(Date.now() + 5 * DAY)
  const [r] = await m.exec.run(m.agent(), dryWallet, snapshot(), [{ action: cup({ starts_at: start }), reason: '' }])
  assert.equal(r!.status, 'refused', r!.summary)
  assert.match(r!.summary, /needs ovr_max/)
  const [high] = await m.exec.run(m.agent(), dryWallet, snapshot(), [{ action: cup({ starts_at: start, ovr_min: 37, ovr_max: 55 }), reason: '' }])
  assert.equal(high!.status, 'refused', high!.summary)
  assert.match(high!.summary, /takes ovr_max 42 at most/)
})

test('CREATE-TOP the snapshot suggests only a top (the best XI OVR rounded up) and never "10 percent either way"', () => {
  const s = snapshot()
  s.auth!.bestXiOvr = 41.5
  s.market.boardOvrs = { all: [30, 40, 42, 43, 50], takers: [41, 44] }
  const d = renderDigest(s)
  const line = d.split('\n').find(l => l.startsWith('Your best XI OVR')) ?? ''
  assert.match(line, /a public tournament you create takes ovr_max 42 \(your best XI OVR rounded up: only teams of your strength or weaker can join\), no ovr_min needed/)
  assert.match(line, /\(under its top: 3 of the 5 leaderboard teams read, 1 of the 2 that took a 1v1 in 7 days they had not arranged\)/)
  assert.doesNotMatch(d, /either way/)
})
