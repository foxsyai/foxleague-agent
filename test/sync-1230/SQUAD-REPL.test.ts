// SQUAD-REPL: from Fri 1 Jan 2027, 14:00 UTC (`squad_replacement` in FoxLeague's settings, #980 and #993) the game puts
// another card in the place of a card of the saved 18 that is in an auction at the lock or left the wallet for good,
// while 18 of the wallet's cards are not in an auction. Until 1 Jan 2027 the agent stayed stricter and listed or fused no
// card of its 18 at all; the owner lifted that on that day for the time the rule is live (test/fix-0101/SQUAD-REPL-2).
// It still starts no match, 1v1 or entry while one of the 18 is listed or gone, as FoxLeague itself refuses them.
//   SQUAD-REPL-1  the new switch is decided: no generic "a FoxLeague rule your instructions do not cover yet" line in a
//                 plan and nothing told to the owner when its moment comes within 7 days (as R119A-1 for android_play).
//   SQUAD-REPL-2  guard: before the moment no card of the 18 is listed or fused, and after it no 1v1 starts with one in an
//                 auction.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { unknownSwitches } from '../../src/foxleague/config-watch.ts'
import { checkAction } from '../../src/executor/rules.ts'
import { renderDigest } from '../../src/snapshot/digest.ts'
import { TEST_SETTINGS, card, snapshot } from '../fixtures.ts'
import { HOUR, MIN, liveConfig, mcp, watch } from '../audit-1116/watch-helpers.ts'

const BEFORE = '2026-12-31T12:00:00Z'
const AFTER = '2027-01-01T14:00:00Z'
const squad_replacement = { live: false, live_from: '2027-01-01T14:00:00Z' }
const at = (takenAt: string, more: Record<string, unknown> = { squad_replacement }) => {
  const s = snapshot()
  s.takenAt = takenAt
  s.config = { ...s.config, ...more } as typeof s.config
  return s
}

test('SQUAD-REPL-1 squad_replacement is no rule switch the agents lack a rule for: no generic line, nothing told to the owner', async () => {
  const served = { ...liveConfig(), squad_replacement }
  assert.deepEqual(unknownSwitches(served).switches.map(sw => sw.key), [])
  assert.deepEqual(unknownSwitches({ ...served, squad_replacement: { live: true, live_from: '2027-01-01T14:00:00Z' } }).switches, [])
  assert.doesNotMatch(renderDigest(at(BEFORE, served)), /squad_replacement|Rule switches your instructions do not cover/)
  const w = watch(mcp())
  const now = Date.parse(BEFORE)
  await w.observeConfig(liveConfig(), now)
  await w.observeConfig(served, now + 2 * HOUR + 50 * MIN)
  assert.deepEqual(w.told.filter(t => /rule switch the agents do not know/.test(t)), [], w.told.join('\n'))
})

test('SQUAD-REPL-2 guard: before the moment a card of the 18 is neither listed nor fused, and after it no 1v1 starts with one in an auction', () => {
  const said = (takenAt: string, live: boolean, a: unknown, listed = false) => {
    const s = at(takenAt, { squad_replacement: { live, live_from: '2027-01-01T14:00:00Z' } })
    for (const n of [101, 102, 103, 104, 105]) s.players.push(card(n, 'DEF', 'reserve'))
    s.players.find(p => p.nonce === 14)!.listed = listed
    return checkAction(a as never, s, { settings: TEST_SETTINGS, now: new Date(takenAt), canList: { can_list: true } as never, floorPrice: 700, canFuse: { can_fuse: true } as never, fusionPool: 5, opponent: { userId: 900, elo: 900, strength: 400 }, oneVOneWithOpponentThisWeek: 0 }).refusal ?? ''
  }
  const list = { type: 'list_card', nonce: 14, reserve_foxsy: 5000 }
  const fuse = { type: 'fuse', player_nonces: [14, 101, 102], position_of: 0 }
  const challenge = { type: 'create_challenge', tier: 'silver', stake_foxsy: 1000, target_user_id: 900, deadline_minutes: 60 }
  assert.match(said(BEFORE, false, list), /#14 is in the lineup or on the bench/)
  assert.match(said(BEFORE, false, fuse), /#14 is in the lineup or on the bench/)
  assert.match(said(BEFORE, false, challenge, true), /#14 is listed for sale/)
  assert.match(said(AFTER, true, challenge, true), /#14 is listed for sale/)
})
