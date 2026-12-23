// A shop payment booked live whose confirm got no final answer yet, for the tests of the review of PR #134 (SEC-16):
// `rig.mark` is what the players contract answers for its hash (getShopPaymentSettled), `rig.answer` FoxLeague's confirm.
import assert from 'node:assert/strict'
import { MAINNET } from '../../src/config.ts'
import type { Action } from '../../src/executor/actions.ts'
import { retryPendingPayments } from '../../src/executor/pending.ts'
import { creditRefunds } from '../../src/executor/refunds.ts'
import { ApiRefusal } from '../../src/foxleague/api.ts'
import { liveWallet, setup, snapshot, withLive } from '../fixtures.ts'

export const HASH = 'a1'.repeat(32)
export const OPEN = ['']
export const USED = ['AQ==']
export const REFUNDED = ['Ag==']
export const ALREADY = 'This payment was already refunded and cannot be used for a purchase.'
const PENDING = () => new ApiRefusal('Could not verify the payment state right now. Please retry in a moment.', 'tx_pending')
export const says = (words: string) => (): never => { throw new ApiRefusal(words) }

export async function paid(action: Action = { type: 'buy', product: 'common_pack' }) {
  const rig = { mark: (() => OPEN) as () => string[], asked: 0, answer: (() => { throw PENDING() }) as () => { message: string } }
  const query = async (sc: string, fn: string, args: string[]) => {
    if (fn !== 'getShopPaymentSettled') return []
    assert.deepEqual([sc, args], [MAINNET.playersContract, [HASH]], 'the mark of this very payment')
    rig.asked++
    return rig.mark()
  }
  const m = setup({ chain: { query, send: async () => HASH }, fox: { user: async () => null, shopConfirm: async () => rig.answer() } })
  const s = snapshot()
  s.players[0]!.condition = 50 // something for a condition recovery to do
  const [r] = await withLive(m.store, () => m.exec.run(m.agent(), liveWallet, s, [{ action, reason: '' }]))
  assert.equal(r!.status, 'unconfirmed', r!.summary)
  const told: string[] = []
  return {
    rig, m, told,
    counts: () => m.store.openSpend(0, 'shop:', false).length,
    retry: (inMinutes = 0) => retryPendingPayments({ store: m.store, fox: m.exec['d'].fox, chain: { query }, notify: (t: string) => void told.push(t) } as never, 0, liveWallet, Date.now() + inMinutes * 60_000),
    tick: (inMinutes = 0) => creditRefunds({ store: m.store, chain: { query, esdts: async () => [] } as never }, m.agent(), false, Date.now() + inMinutes * 60_000),
  }
}
