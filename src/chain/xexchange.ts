// EGLD or WEGLD -> FOXSY on the xExchange FOXSY/WEGLD pair, the same trades the FoxLeague onboarding and
// Dashboard swap sign. Encoders and amount maths are ported from the web app's pure module
// (next-foxleague frontend/src/lib/xexchangeSwap.ts, pinned there against mainnet transactions).

import { MAINNET } from './mainnet.ts'
import { b64ToBigInt, hexOfString, nestedHex, numberToHex } from '../util/encoding.ts'
import type { Chain } from './gateway.ts'
import { PAIR_PAUSED, poolState } from './pool.ts'

/** The pool reads, here as before for every module that reads them from here (src/chain/pool.ts). */
export { PAIR_PAUSED, pairAmountOut, poolState } from './pool.ts'

export const DEX_SLIPPAGE_BPS_DEFAULT = 100
/** Refuse a quote more than 5 percent over the pool's spot price. */
const PRICE_IMPACT_LIMIT_PERCENT = 105n
/** EGLD kept back on the EGLD path for network fees (web app: 0.01 EGLD). */
export const EGLD_GAS_RESERVE_WEI = 10_000_000_000_000_000n

const TASK_WRAP_EGLD = 0
const TASK_SWAP = 2

export function clampSlippageBps(raw: unknown): number {
  if (typeof raw !== 'number' || !Number.isInteger(raw)) return DEX_SLIPPAGE_BPS_DEFAULT
  return Math.min(300, Math.max(10, raw))
}

export function applySlippage(amountIn: bigint, bps: number): bigint {
  return (amountIn * BigInt(10_000 + clampSlippageBps(bps))) / 10_000n
}

export function priceImpactOk(p: { amountIn: bigint; out: bigint; reserveFoxsy: bigint; reserveWegld: bigint }): boolean {
  if (p.reserveFoxsy <= 0n || p.reserveWegld <= 0n || p.out <= 0n || p.amountIn <= 0n) return false
  return p.amountIn * p.reserveFoxsy * 100n <= p.reserveWegld * p.out * PRICE_IMPACT_LIMIT_PERCENT
}

function topEncodeU8(n: number): string {
  return n === 0 ? '' : n.toString(16).padStart(2, '0')
}

/**
 * `composeTasks` data for the EGLD path (fixed input, min out = `foxsyOut`); the transaction value
 * is the EGLD paid. Wrap and swap happen inside the Composable Tasks contract.
 */
export function composeTasksEgldToFoxsyData(foxsyOut: bigint): string {
  if (foxsyOut <= 0n) throw new Error('swap output must be positive')
  const token = hexOfString(MAINNET.foxsyToken)
  const amount = numberToHex(foxsyOut)
  const minExpected = nestedHex(token) + '0'.repeat(16) + nestedHex(amount)
  const swapArgs = nestedHex(hexOfString('swapTokensFixedInput')) + nestedHex(token) + nestedHex(amount)
  return `composeTasks@${minExpected}@${topEncodeU8(TASK_WRAP_EGLD)}@@${topEncodeU8(TASK_SWAP)}@${swapArgs}`
}

/**
 * `ESDTTransfer` data for the WEGLD path: at most `maxIn` WEGLD goes to the pair for exactly `foxsyOut`
 * FOXSY, and the pair sends the WEGLD it did not need back.
 */
export function swapWegldToFoxsyData(foxsyOut: bigint, maxIn: bigint): string {
  if (foxsyOut <= 0n || maxIn <= 0n) throw new Error('swap amounts must be positive')
  return `ESDTTransfer@${hexOfString(MAINNET.wegldToken)}@${numberToHex(maxIn)}@${hexOfString('swapTokensFixedOutput')}@${hexOfString(MAINNET.foxsyToken)}@${numberToHex(foxsyOut)}`
}

export interface SwapQuote {
  foxsyOut: bigint
  /** EGLD the pair wants for exactly `foxsyOut`. */
  amountIn: bigint
  /** What the transaction pays: amountIn plus slippage, rounded down. */
  maxIn: bigint
  slippageBps: number
  reserveFoxsy: bigint
  reserveWegld: bigint
  /** EGLD per FOXSY at spot, for USD valuation. */
  spotEgldPerFoxsy: number
}

export async function quoteEgldForFoxsy(chain: Chain, foxsyOut: bigint, slippageBps: number): Promise<SwapQuote> {
  const pool = await poolState(chain)
  if (!pool.active) throw new Error(PAIR_PAUSED)
  const [amountInB64] = await chain.query(MAINNET.foxsyWegldPair, 'getAmountIn', [hexOfString(MAINNET.foxsyToken), numberToHex(foxsyOut)])
  const amountIn = b64ToBigInt(amountInB64)
  if (amountIn <= 0n) throw new Error('pair returned no quote')
  if (!priceImpactOk({ amountIn, out: foxsyOut, reserveFoxsy: pool.reserveFoxsy, reserveWegld: pool.reserveWegld })) {
    throw new Error('quote more than 5% over spot: pool drained or moving, refusing')
  }
  return { foxsyOut, amountIn, maxIn: applySlippage(amountIn, slippageBps), slippageBps: clampSlippageBps(slippageBps), ...pool }
}
