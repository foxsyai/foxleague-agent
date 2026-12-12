// The FOXSY/WEGLD pool of xExchange, read only: its state, reserves and spot price (FOXSY's value in the caps) and the
// pair's own amount maths. Apart from the swaps (xexchange.ts) so that a module that values FOXSY never loads a swap
// (hosted mode, test/hosted/A2-module-graph.test.ts).

import { MAINNET } from './mainnet.ts'
import { b64ToBigInt, b64ToString } from '../util/encoding.ts'
import type { Chain } from './gateway.ts'

const PAIR_FEE_BASE = 100_000n
const PAIR_FEE = 300n

/** Said when xExchange has paused the pair: swaps fail on chain with "Swap is not enabled". */
export const PAIR_PAUSED = 'xExchange has paused the FOXSY/WEGLD pair: no swap until it is active again (FOXSY is valued at the last pool price)'

/**
 * Reads the pool; throws when the pair is not the FOXSY/WEGLD pool or empty. `active` is false while xExchange has
 * paused the pair (on 2026-10-13 xExchange paused every pool at once): nobody can swap then, so its reserves hold
 * the price of the last trade and still value FOXSY, but no swap is quoted.
 */
export async function poolState(chain: Chain): Promise<{ active: boolean; reserveFoxsy: bigint; reserveWegld: bigint; spotEgldPerFoxsy: number }> {
  const pair = MAINNET.foxsyWegldPair
  const [state] = await chain.query(pair, 'getState')
  const active = b64ToBigInt(state) === 1n
  const [first] = await chain.query(pair, 'getFirstTokenId')
  const [second] = await chain.query(pair, 'getSecondTokenId')
  if (b64ToString(first) !== MAINNET.foxsyToken || b64ToString(second) !== MAINNET.wegldToken) {
    throw new Error(`unexpected pair tokens ${b64ToString(first)}/${b64ToString(second)}`)
  }
  const [rf, rw] = await chain.query(pair, 'getReservesAndTotalSupply')
  const reserveFoxsy = b64ToBigInt(rf)
  const reserveWegld = b64ToBigInt(rw)
  if (reserveFoxsy <= 0n || reserveWegld <= 0n) throw new Error('empty pool')
  return { active, reserveFoxsy, reserveWegld, spotEgldPerFoxsy: Number(reserveWegld) / Number(reserveFoxsy) }
}

/** Mirror of the pair's getAmountOut (estimates only). */
export function pairAmountOut(p: { reserveIn: bigint; reserveOut: bigint; amountIn: bigint }): bigint {
  const inWithFee = p.amountIn * (PAIR_FEE_BASE - PAIR_FEE)
  const denominator = p.reserveIn * PAIR_FEE_BASE + inWithFee
  return denominator === 0n ? 0n : (inWithFee * p.reserveOut) / denominator
}
