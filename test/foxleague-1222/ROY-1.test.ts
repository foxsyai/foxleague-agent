// ROY-1 (FoxLeague's 10% royalty, 2026-12-22): FoxLeague's #844 (next-foxleague a26b7ac66, on its mainnet branches since
// 19 Dec) prepares a 10% creator royalty on every card. Behind an owner switch (off from the players contract upgrade,
// whose date is not announced), the upgraded contract moves a card still below 10% to 10% during a sync, one
// ESDTMetaDataUpdate it gives 2M gas, and refuses the sync when the gas left cannot pay it ("Not enough gas for the
// royalty update"). The backend's limit (backend/src/routes/sync.rs `sync_gas_limit`) is then
// min(18M + 3M per card + 2M per card below 10%, 600M); a failed switch read counts as on and a card with no royalty read
// as below, so any number of the cards, up to all, may be counted. The agent signed at most 20M + 3M per card: once the
// switch is on, a sync of 2 or more cards below 10% was refused, and the training gains of those cards never reached a
// match. The cap now counts every card as below 10%, plus the 2M spare it had, never above FoxLeague's 600M plus it.

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Address } from '@multiversx/sdk-core'
import { MAINNET } from '../../src/config.ts'
import { syncTx, type SyncPrep } from '../../src/executor/tx.ts'
import { hexOfString, numberToHex, u64Hex, wholeToAtomic } from '../../src/util/encoding.ts'
import { ADDR, dryWallet, setup, snapshot } from '../fixtures.ts'

const PLAYERS_HEX = Address.newFromBech32(MAINNET.playersContract).toHex()
/** A card's attributes as FoxLeague encodes them (41 bytes, as in test/audit-1220/SEC-20.test.ts). */
const ATTRS = '00000007436172642035310000010001000000000f0c120d0e10116400000014000000000000000000'

/** FoxLeague's `sync_gas_limit(cards, royalty_updates)` (sync.rs, origin/main 5918c7084). */
const served = (cards: number, belowTen: number): number => Math.min(18_000_000 + 3_000_000 * cards + 2_000_000 * belowTen, 600_000_000)
/** The most the agent signs for `cards` cards: every one below 10%, the 2M spare, FoxLeague's ceiling plus that spare. */
const most = (cards: number): number => Math.min(18_000_000 + 5_000_000 * cards, 600_000_000) + 2_000_000

/** FoxLeague's answer of /api/sync/prepare for these cards, with the gas limit given. */
function prepare(nonces: number[], gasLimit: number): SyncPrep & { player_count: number; wait_seconds: number } {
  const foxsy = wholeToAtomic(10 * nonces.length)
  const data = [
    'MultiESDTNFTTransfer', PLAYERS_HEX, numberToHex(nonces.length + 1),
    hexOfString(MAINNET.foxsyToken), '00', numberToHex(foxsy),
    ...nonces.flatMap(n => [hexOfString(MAINNET.playerCollection), numberToHex(n), '01']),
    hexOfString('syncMyStats'), u64Hex(1_797_000_000), 'ab'.repeat(64),
    ...nonces.flatMap(n => [u64Hex(n), ATTRS]),
  ].join('@')
  return { sc_call_data: data, receiver: MAINNET.playersContract, gas_limit: gasLimit, foxsy_cost: foxsy.toString(), nonces, player_count: nonces.length, wait_seconds: 0 }
}
const cards = (n: number): number[] => Array.from({ length: n }, (_, i) => i + 250)

test('ROY-1: a sync of 2 cards below 10% with FoxLeague\'s switch on, served 28M, is signed', () => {
  assert.equal(served(2, 2), 28_000_000)
  const { spec } = syncTx(ADDR, prepare([2, 3], served(2, 2)), 10)
  assert.equal(spec.gasLimit, 28_000_000n)
})

test('ROY-1: the dry run of that sync passes the executor, so the training gains reach the chain', async () => {
  const s = snapshot()
  s.players[1]!.dirty = true
  s.players[2]!.dirty = true
  const m = setup({ fox: { syncPrepare: async () => prepare([2, 3], served(2, 2)) } })
  const [r] = await m.exec.run(m.agent(), dryWallet, s, [{ action: { type: 'sync' }, reason: '' }])
  assert.equal(r!.status, 'dry_run', r!.summary)
})

test('ROY-1: every limit FoxLeague can serve is signed, whatever number of the cards it counts below 10%', () => {
  for (const n of [1, 2, 3, 7, 15, 46, 93, 116, 117, 200]) {
    for (const k of new Set([0, 1, 2, Math.floor(n / 2), n - 1, n])) {
      if (k < 0 || k > n) continue
      assert.equal(syncTx(ADDR, prepare(cards(n), served(n, k)), 10).spec.gasLimit, BigInt(served(n, k)), `${n} cards, ${k} below 10%`)
    }
  }
})

test('ROY-1: today\'s limits, no card counted below 10% (the switch off or no upgrade yet), are still signed with their 2M spare', () => {
  for (const n of [1, 2, 15, 93]) {
    const today = 18_000_000 + 3_000_000 * n
    assert.equal(syncTx(ADDR, prepare(cards(n), today), 10).spec.gasLimit, BigInt(today), `${n} cards`)
    assert.equal(syncTx(ADDR, prepare(cards(n), today + 2_000_000), 10).spec.gasLimit, BigInt(today + 2_000_000), `${n} cards and the spare`)
  }
})

test('ROY-1: still a cap: the most for n cards is signed, one gas more is not, and FoxLeague\'s 600M ceiling holds', () => {
  for (const n of [1, 2, 3, 15, 46, 93, 116, 117, 200]) {
    assert.equal(syncTx(ADDR, prepare(cards(n), most(n)), 10).spec.gasLimit, BigInt(most(n)), `${n} cards at the most`)
    assert.throws(() => syncTx(ADDR, prepare(cards(n), most(n) + 1), 10), /sync gas limit .* is above/, `${n} cards, one gas over`)
  }
  assert.equal(most(1), 25_000_000)
  assert.equal(most(2), 30_000_000)
  assert.equal(most(200), 602_000_000, 'never above FoxLeague\'s 600M ceiling and the spare')
  for (const bad of [0, -1, 18_000_000.5, Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.throws(() => syncTx(ADDR, prepare([2], bad), 10), /sync gas limit/, String(bad))
  }
})
