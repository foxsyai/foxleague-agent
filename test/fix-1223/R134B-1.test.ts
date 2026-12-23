// R134B-1 (review of PR #134, 2026-12-23): three parts of fusionSignedCheck (src/executor/tx.ts, SEC-21) were pinned by no
// test. Each of these changes kept the 9 SEC-21 tests green: the new card's floors read the other way round
// ([b.at(-1), b.at(-2)]), the average floor's lift rounded down (Math.floor for Math.ceil) and an unread live stat taken
// as 0 (`?? 0` for `?? Number.NaN`). The code is right; these tests fail on each of the three changes. Three Commons
// signed and live at 20 in six stats and 5 in stamina give raw stats of 36 and 9 for the new Uncommon.

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fusionSignedCheck } from '../../src/executor/tx.ts'
import { commons, mint } from './fusion-signed.ts'

const STATS7 = [20, 20, 20, 20, 20, 20, 5]
const of = (six: number, stamina: number) => [six, six, six, six, six, six, stamina]
const check = (floors: [number, number], preview: number[], inputs = commons(STATS7)) => () => fusionSignedCheck(mint({ stats: STATS7, floors, preview }), inputs)
const NOT_PLANNED = /not the fusion planned .*nothing signed/

test('R134B-1: the per-stat minimum is the last byte of the new card, the average the one before it', () => {
  // Average 0, minimum 22: stamina rises from 9 to 22. Read the other way round (average 22, minimum 0) it stays at 9.
  assert.doesNotThrow(check([0, 22], of(36, 22)))
  assert.throws(check([0, 22], of(36, 9)), NOT_PLANNED)
})

test('R134B-1: the average floor lifts every stat by its shortfall rounded up', () => {
  // Average 37: 7 x 37 = 259 against 6 x 36 + 9 = 225, a shortfall of 34 over 7 stats, 4.86 rounded up to 5.
  assert.doesNotThrow(check([37, 0], of(41, 14)))
  assert.throws(check([37, 0], of(40, 13)), NOT_PLANNED)
})

test('R134B-1: an input whose live stat cannot be read holds the signed stat to nothing: refused', () => {
  const inputs = commons(STATS7)
  delete inputs[1]!.live.stamina
  assert.throws(check([0, 22], of(36, 22), inputs), NOT_PLANNED)
})
