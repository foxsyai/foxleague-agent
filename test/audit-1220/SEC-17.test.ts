// SEC-17 (audit 2026-12-20, X-b5c8a39ad0): a live sync asks FoxLeague for its payload twice, once for the checks and once
// for the signature. The second answer was held to the FOXSY of the first, never to its network fee: a higher gas limit or
// longer data was signed above the fee the caps, the EGLD check and the ledger had seen.

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Address } from '@multiversx/sdk-core'
import { MAINNET } from '../../src/config.ts'
import { liveWallet, setup, snapshot, withLive } from '../fixtures.ts'

const playersHex = Address.newFromBech32(MAINNET.playersContract).toHex()
const PREP = {
  sc_call_data: `MultiESDTNFTTransfer@${playersHex}@02@464f5853592d356435663365@00@8ac7230489e80000@46584c502d366632386535@02@01@73796e634d795374617473@${'00'.repeat(8)}`,
  receiver: MAINNET.playersContract as string, gas_limit: 18_000_000, foxsy_cost: '10000000000000000000', nonces: [2], player_count: 1, wait_seconds: 0,
}

/** A live sync whose second prepare answers `second`; the first one (the checks, the caps, the booking) is PREP. */
async function syncWith(second: Partial<typeof PREP>) {
  let asked = 0
  let signed = 0
  const m = setup({
    fox: { syncPrepare: async () => (++asked === 1 ? PREP : { ...PREP, ...second }), syncConfirm: async () => ({ players_synced: 1 }) },
  })
  const s = snapshot()
  s.players[1]!.dirty = true
  const r = await withLive(m.store, async () => (await m.exec.run(m.agent(), { ...liveWallet, signTransaction: () => void signed++ }, s, [{ action: { type: 'sync' }, reason: '' }]))[0]!)
  return { r, signed, asked, spent: m.store.spentUsd(0, { category: 'play', dryRun: false }) }
}

test('SEC-17: a second sync payload with a higher gas limit than the one checked is never signed', async () => {
  const { r, signed, asked, spent } = await syncWith({ gas_limit: 23_000_000 })
  assert.equal(asked, 2, 'the payload is asked again right before the signature')
  assert.equal(signed, 0, `signed above the network fee that was checked and booked: ${r.summary}`)
  assert.equal(r.status, 'error', r.summary)
  assert.match(r.summary, /network fee/)
  assert.equal(spent, 0, 'nothing was signed, so nothing stays booked')
})

test('SEC-17: nor one whose data grew, which the network charges by the byte at the full gas price', async () => {
  const { r, signed, spent } = await syncWith({ sc_call_data: `${PREP.sc_call_data}@${'00'.repeat(2000)}` })
  assert.equal(signed, 0, `signed above the network fee that was checked and booked: ${r.summary}`)
  assert.equal(r.status, 'error', r.summary)
  assert.equal(spent, 0, 'nothing was signed, so nothing stays booked')
})

test('SEC-17 control: the same payload twice, or a cheaper second one, is signed once and confirmed', async () => {
  for (const second of [{}, { gas_limit: 17_000_000 }]) {
    const { r, signed, spent } = await syncWith(second)
    assert.equal(signed, 1, r.summary)
    assert.equal(r.status, 'confirmed', r.summary)
    assert.ok(spent > 0, 'and it stays booked')
  }
})
