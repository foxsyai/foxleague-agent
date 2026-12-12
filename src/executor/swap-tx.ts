// The two swaps of EGLD or WEGLD for FOXSY on xExchange, as transactions to sign. Apart from the other builders
// (tx.ts) so that the rules and the builders a hosted team uses never load a swap: a team FoxLeague hosts has none
// (test/hosted/A2-module-graph.test.ts). Only the executor of a self-hosted install builds them.

import { GAS, MAINNET } from '../chain/mainnet.ts'
import { composeTasksEgldToFoxsyData, swapWegldToFoxsyData } from '../chain/xexchange.ts'
import type { TxSpec } from './tx.ts'

/** EGLD path swap: value = maxIn EGLD, at least `foxsyOut` FOXSY comes back (surplus included). */
export function swapEgldTx(foxsyOut: bigint, maxInAtomic: bigint): TxSpec {
  return {
    label: 'composeTasks swap',
    receiver: MAINNET.composableTasks,
    value: maxInAtomic,
    data: composeTasksEgldToFoxsyData(foxsyOut),
    gasLimit: GAS.swapEgldPath,
    version: 2,
  }
}

/** WEGLD path swap: at most `maxIn` WEGLD goes to the pair, exactly `foxsyOut` FOXSY comes back with the unused WEGLD. */
export function swapWegldTx(foxsyOut: bigint, maxInAtomic: bigint): TxSpec {
  return {
    label: 'pair swap (WEGLD)',
    receiver: MAINNET.foxsyWegldPair,
    value: 0n,
    data: swapWegldToFoxsyData(foxsyOut, maxInAtomic),
    gasLimit: GAS.swapWegldPath,
    version: 2,
  }
}
