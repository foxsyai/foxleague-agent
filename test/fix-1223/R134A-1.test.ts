// R134A-1 (review of PR #134, 2026-12-23): a condition recovery FoxLeague applied in part comes back in part, the part
// not applied, under the same mark 02 of the players contract (docs/FOXLEAGUE-INTEGRATION.md 12.1: the mark says no
// amount). Its confirm retry answered "already refunded" with the mark 02 took the whole payment out of the caps, at once
// or at a later tick, so the part delivered no longer counted. A payment given up on already kept it (pending.ts, the
// give-up branch). Now FoxLeague's answer closes such a row and it keeps counting: no mark can prove it came back whole.

import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Action } from '../../src/executor/actions.ts'
import { ALREADY, REFUNDED, paid, says } from './shop-paid.ts'

const recovery: Action = { type: 'buy', product: 'condition_recovery', player_nonces: [1] }

test('R134A-1: a condition recovery FoxLeague calls refunded keeps counting when the mark is 02, which says no amount', async () => {
  const p = await paid(recovery)
  p.rig.answer = says(ALREADY)
  p.rig.mark = () => REFUNDED
  await p.retry()
  assert.equal(p.m.store.pending(0).length, 0, 'the answer is final: FoxLeague is not asked again')
  assert.equal(p.counts(), 1, 'credited whole on a mark that stands for the part not applied too')
  assert.equal(p.m.store.pending(0, 'refund_due').length, 0, 'nothing a later tick could prove')
  assert.match(p.told.join(' '), /keeps counting/)
  assert.doesNotMatch(p.told.join(' '), /no longer counts|until the players contract shows the refund/)
})

test('R134A-1: the same through the refund checks: the mark open first, 02 later, is no credit', async () => {
  for (const words of [ALREADY, 'Our support team is handling this payment and will return it to you, so it cannot be used here.']) {
    const p = await paid(recovery)
    p.rig.answer = says(words)
    await p.retry()
    p.rig.mark = () => REFUNDED
    assert.equal(await p.tick(), 0, `credited at a later tick: ${words}`)
    assert.equal(p.counts(), 1, words)
  }
})

test('R134A-1 control: a pack FoxLeague calls refunded is still credited once the mark is 02', async () => {
  const p = await paid()
  p.rig.answer = says(ALREADY)
  p.rig.mark = () => REFUNDED
  await p.retry()
  assert.equal(p.counts(), 0)
})
