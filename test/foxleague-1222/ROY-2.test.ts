// ROY-2 (FoxLeague's 10% royalty, 2026-12-22): FoxLeague's #844 (next-foxleague a26b7ac66) raised the listing's gas in
// its own app from 17.2M to 19M (frontend/src/lib/gasLimits.ts AUCTION_GAS.list), and its site signs 19M on mainnet
// today. The upgraded players contract (75,471 bytes, 72,036 on mainnet today) reads its owner switch on every listing
// (about 192k at depth 5 of its data trie) and, once the switch is on, moves a card below 10% to 10% while it is
// escrowed: one ESDTMetaDataUpdate of about 1.29M (FoxLeague's testnet estimate). The agent's 17.2M is then about 1.29x
// of the gas a listing uses, under the 1.4x floor of the owner's band (gasBand.test.ts holds 1.4x to 1.8x: MultiversX
// keeps the whole limit at 2x or more).

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { GAS } from '../../src/config.ts'
import { auctionListTx } from '../../src/executor/tx.ts'
import { ADDR } from '../fixtures.ts'

/** The listing measured on mainnet (FoxLeague's gasBand.test.ts: tx 9fdfe297069b, 2026-09-27) on the 59,146-byte contract. */
const LISTED = 10_246_631
const GAS_PER_BYTE = 100
const onContract = (bytes: number): number => LISTED + (bytes - 59_146) * GAS_PER_BYTE
/** gasScheduleV9 DynamicStorageLoad at depth 5: 688 d x d + 31,858 d + 15,287 (FoxLeague's review 2 of 2026-11-27). */
const SWITCH_READ = 688 * 5 * 5 + 31_858 * 5 + 15_287
const GET_GAS_LEFT = 1_000
const ROYALTY_UPDATE = 1_290_000

test('ROY-2: the agent lists a card with FoxLeague\'s 19M', () => {
  assert.equal(SWITCH_READ, 191_777)
  assert.equal(GAS.auctionList, 19_000_000n)
  assert.equal(auctionListTx(ADDR, 5, 500).gasLimit, 19_000_000n)
})

test('ROY-2: the listing\'s limit stays 1.4x to 1.8x of its gas before and after the royalties upgrade', () => {
  const limit = Number(auctionListTx(ADDR, 5, 500).gasLimit)
  const states: [string, number][] = [
    ['on the contract mainnet runs today (72,036 bytes)', onContract(72_036)],
    ['after the upgrade, the switch off or a card at 10% (75,471 bytes, the switch read)', onContract(75_471) + SWITCH_READ],
    ['after the upgrade, a card below 10% with the switch on (the switch read, GetGasLeft, one update)', onContract(75_471) + SWITCH_READ + GET_GAS_LEFT + ROYALTY_UPDATE],
  ]
  const off = states.map(([state, used]) => [state, limit / used] as const).filter(([, r]) => r < 1.4 || r > 1.8).map(([state, r]) => `${r.toFixed(3)}x ${state}`)
  assert.deepEqual(off, [], `${limit} is outside 1.4x to 1.8x`)
})
