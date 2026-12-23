// R134B-2 (review of PR #134, 2026-12-23, info): fusionSignedCheck (SEC-21) held each signed stat of an input to at least
// its live one and never to at most the cap of its rarity. Commons at 20 signed with 255 in every stat and a preview of
// 55 passed fusionMintTx, fusionPreviewCheck and fusionSignedCheck. The players contract refuses such inputs, so only the
// gas was lost. A signed stat above the cap of the inputs' rarity (RARITY_CAP) is now refused before anything is signed.

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { checkAction, type RulesContext } from '../../src/executor/rules.ts'
import { fusionSignedCheck } from '../../src/executor/tx.ts'
import { STATS } from '../../src/foxleague/types.ts'
import { wholeToAtomic } from '../../src/util/encoding.ts'
import { TEST_SETTINGS } from '../fixtures.ts'
import { fuse, prepared, spares } from '../foxleague-1113/mint-fixture.ts'
import { commons, mint, newCard, signed } from './fusion-signed.ts'

const all = (n: number) => STATS.map(() => n)
const NOT_PLANNED = /not the fusion planned .*nothing signed/

test('R134B-2: inputs signed above the cap of their rarity are not signed', () => {
  for (const over of [255, 31]) {
    assert.throws(() => fusionSignedCheck(mint({ stats: all(over), floors: [0, 22], preview: all(55) }), commons(all(20))), NOT_PLANNED, `signed ${over}`)
  }
  // Through the rules, as a plan's fusion meets it: Commons at 20 signed with 255.
  const prep = { ...prepared({ cost: wholeToAtomic(100), attrs: signed(all(255), all(255), all(255)), output: newCard(0, 22) }) }
  const v = checkAction(fuse, spares(), { settings: { ...TEST_SETTINGS }, now: new Date(), canFuse: null, fusionPool: 0, fusionPrepared: { ...prep, preview: { ...prep.preview, stats: STATS.map(stat => ({ stat, value: 55, input_values: [255, 255, 255], scaled_value: 55 })) } } } as RulesContext)
  assert.equal(v.ok, false, 'signed with 255 for cards at 20')
  assert.match(v.refusal!, NOT_PLANNED)
})

test('R134B-2 control: inputs signed at the cap give the new cap', () => {
  assert.doesNotThrow(() => fusionSignedCheck(mint({ stats: all(30), floors: [0, 22], preview: all(55) }), commons(all(20))))
})
