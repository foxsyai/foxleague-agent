// MultiversX mainnet identifiers and the gas limits of the transactions the agent builds: public values, no key and
// no environment. Apart from config.ts (which re-exports them) so that a module that builds or reads transactions
// never loads the module that reads the recovery phrase and keys (hosted mode, test/hosted/A2-module-graph.test.ts).

/** MultiversX mainnet identifiers (docs/FOXLEAGUE-INTEGRATION.md section 1.2). */
export const MAINNET = {
  chainId: '1',
  playersContract: 'erd1qqqqqqqqqqqqqpgq0r72lj3ja9xj78zf52x0etdk3tvxqd3lutes0058um',
  tournamentsContract: 'erd1qqqqqqqqqqqqqpgqfw3nadv3z7hj6c2x7alndtw03y5ang43utesz8nmg9',
  foxsyToken: 'FOXSY-5d5f3e',
  playerCollection: 'FXLP-6f28e5',
  wegldToken: 'WEGLD-bd4d79',
  foxsyWegldPair: 'erd1qqqqqqqqqqqqqpgq5jnjpsukhl295ry3wjrd3gtff0amrgux2jpsz3reum',
  composableTasks: 'erd1qqqqqqqqqqqqqpgqsytkvnexypp7argk02l0rasnj57sxa542jpshkl7df',
  gameServer: 'erd1cnunps5g2x4crulxxn6fhje06yuwyepdtdm0pj2fps0s65jmcynqetfgz0',
  gasPrice: 1_000_000_000n,
} as const

/**
 * Gas limits the FoxLeague web app signs (frontend/src/lib/gasLimits.ts, xexchangeSwapTx.ts). The players contract's
 * fusionMint upgrade (mainnet 2026-11-13 21:32:50 UTC, 72,036 bytes) adds about 834,300 gas to every call of it:
 * its limits are FoxLeague's for that contract, each about 1.5x of the gas the call uses (test/foxleague-1113).
 */
export const GAS = {
  // FoxLeague's app for the fusionMint players contract (9,410,367 used: 1.49x).
  shopPay: 14_000_000n,
  // FoxLeague's app since its audit of 2026-11-22 (#813, live on mainnet 2026-11-25): 1.50x of the heaviest join
  // (7,682,119 used); 8,400,000 had kept only 9% to 16% (JG-2).
  joinTournament: 11_500_000n,
  // FoxLeague's app since the same audit: 6,500,000 sat at 0.97x to 1.01x of a one-refundee refund (JG-2).
  claimRefund: 10_100_000n,
  // Bound by the relay's ceiling (relayer_max_gas_limit, 12.5M served): FoxLeague's app signs the same 12M.
  registerAndPayMax: 12_000_000n,
  registerAndPayLegacy: 9_900_000n,
  swapEgldPath: 40_000_000n,
  swapWegldPath: 24_000_000n,
  // The old fusion that draws from the pool, signed only before the fusionMint live time (15,262,575 used: 1.49x).
  fusion: 22_800_000n,
  auctionList: 17_200_000n,
  auctionBid: 15_800_000n,
  auctionCancel: 13_900_000n,
  fusionWaiver: 17_500_000n,
} as const
