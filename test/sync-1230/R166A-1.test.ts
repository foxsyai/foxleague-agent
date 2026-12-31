// R166A-1 (the agent review of PR #166, low): since FoxLeague's version of 30 Dec 2026 its shop status may answer
// `training: null` (openapi.json, ShopStatus.training is oneOf TrainingQuota or null and no longer required). Our
// ShopStatus type allowed the field to be left out only, so a null answer was outside the type. The type says null now;
// a null quota reads as unknown, as an absent one: a session and a slot purchase are refused, never counted as zero
// used or zero banked. Before the fix this file failed the type check (`npm run typecheck` reads test/).

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { checkAction, type RulesContext } from '../../src/executor/rules.ts'
import type { ShopStatus } from '../../src/foxleague/types.ts'
import { TEST_SETTINGS, snapshot } from '../fixtures.ts'

const ctx: RulesContext = { settings: { ...TEST_SETTINGS, paidTrainingPerDay: 10 }, now: new Date() }
const why = (a: unknown, s: ReturnType<typeof snapshot>): string => {
  const v = checkAction(a as never, s, ctx)
  return v.ok ? '' : (v as { refusal: string }).refusal
}

test('R166A-1 a shop status with training null is in the type and reads as unknown: no session, no slot bought', () => {
  const s = snapshot()
  const answer: ShopStatus = { ...s.auth!.shop!, training: null }
  s.auth!.shop = answer
  assert.match(why({ type: 'train', player_nonce: 12, attribute: 'defense' }, s), /^training quota unknown/)
  assert.match(why({ type: 'buy', product: 'training_slot', quantity: 1 }, s), /training quota unknown/)
  // The same squad with its quota read trains: the refusal above is the null alone.
  assert.equal(why({ type: 'train', player_nonce: 12, attribute: 'defense' }, snapshot()), '')
})
