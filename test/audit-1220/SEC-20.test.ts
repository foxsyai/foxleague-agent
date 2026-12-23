// SEC-20 (audit 2026-12-20): a sync's data field comes whole from FoxLeague and was checked only up to the endpoint's
// name. Every byte of it is paid at the full gas price (1,500 gas), so a padded field raised the network fee far over an
// honest sync's, and the second prepare, the one signed, was never held to the fee booked from the first.
// The layout is docs/FOXLEAGUE-INTEGRATION.md 7.1: after syncMyStats a timestamp (16 hex), the game server's signature
// (64 bytes), then each card's nonce (16 hex) and encoded attributes (their length is not documented).

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Address } from '@multiversx/sdk-core'
import { MAINNET } from '../../src/config.ts'
import { maxFeeAtomic, syncTx, type SyncPrep } from '../../src/executor/tx.ts'
import { hexOfString, numberToHex, u64Hex, wholeToAtomic } from '../../src/util/encoding.ts'
import { ADDR, dryWallet, liveWallet, setup, snapshot, withLive } from '../fixtures.ts'

const PLAYERS_HEX = Address.newFromBech32(MAINNET.playersContract).toHex()
/** A card's attributes as FoxLeague encodes them (41 bytes, FoxLeague's own vector in test/foxleague-1113/mint-fixture.ts). */
const ATTRS = '00000007436172642035310000010001000000000f0c120d0e10116400000014000000000000000000'

interface Over { count?: string; foxsyNonce?: string; amount?: string; cardNonce?: string; cardAmount?: string; tail?: string[]; attrs?: string }
/** FoxLeague's answer of /api/sync/prepare for these cards, whole, with parts of it replaced. */
function prepare(nonces: number[], o: Over = {}): SyncPrep & { player_count: number; wait_seconds: number } {
  const foxsy = wholeToAtomic(10 * nonces.length)
  const data = [
    'MultiESDTNFTTransfer', PLAYERS_HEX, o.count ?? numberToHex(nonces.length + 1),
    hexOfString(MAINNET.foxsyToken), o.foxsyNonce ?? '00', o.amount ?? numberToHex(foxsy),
    ...nonces.flatMap(n => [hexOfString(MAINNET.playerCollection), o.cardNonce ?? numberToHex(n), o.cardAmount ?? '01']),
    hexOfString('syncMyStats'),
    ...(o.tail ?? [u64Hex(1_797_000_000), 'ab'.repeat(64), ...nonces.flatMap(n => [u64Hex(n), o.attrs ?? ATTRS])]),
  ].join('@')
  // FoxLeague's limit with no card below 10%, under its 600M ceiling (sync.rs `sync_gas_limit`; ROY-1).
  return { sc_call_data: data, receiver: MAINNET.playersContract, gas_limit: Math.min(18_000_000 + 3_000_000 * nonces.length, 600_000_000), foxsy_cost: foxsy.toString(), nonces, player_count: nonces.length, wait_seconds: 0 }
}
const TIME = u64Hex(1_797_000_000)
const SIG = 'ab'.repeat(64)

test('SEC-20: a sync payload padded anywhere is not signed', () => {
  const cases: [string, Over][] = [
    ['parts after the last card', { tail: [TIME, SIG, u64Hex(2), ATTRS, '00'.repeat(10_000)] }],
    ['thousands of parts', { tail: [TIME, SIG, u64Hex(2), ATTRS, ...Array.from({ length: 5_000 }, () => '00')] }],
    ['a padded timestamp', { tail: ['0'.repeat(20_000) + TIME, SIG, u64Hex(2), ATTRS] }],
    ['a signature that is not 64 bytes', { tail: [TIME, SIG.repeat(100), u64Hex(2), ATTRS] }],
    ['a padded nonce of an update', { tail: [TIME, SIG, '0'.repeat(20_000) + u64Hex(2), ATTRS] }],
    ['the update of a card that is not sent', { tail: [TIME, SIG, u64Hex(3), ATTRS] }],
    ['attributes of 10 KB', { attrs: '00'.repeat(10_000) }],
    ['attributes that are no hex', { attrs: 'zz'.repeat(41) }],
    ['a padded number of transfers', { count: '0'.repeat(20_000) + '02' }],
    ['text after the number of transfers', { count: `02${'z'.repeat(20_000)}` }],
    ['a padded FOXSY nonce', { foxsyNonce: '0'.repeat(20_000) }],
    ['a padded FOXSY amount', { amount: '0'.repeat(20_000) + numberToHex(wholeToAtomic(10)) }],
    ['a padded card nonce', { cardNonce: '0'.repeat(20_000) + '02' }],
    ['a padded card amount', { cardAmount: '0'.repeat(20_000) + '01' }],
  ]
  for (const [name, o] of cases) assert.throws(() => syncTx(ADDR, prepare([2], o), 10), /sync payload/, name)
})

test('SEC-20 (control): a whole sync as FoxLeague documents it is signed, for 1 card and for 200, with long names too', () => {
  for (const n of [1, 5, 200]) {
    const p = prepare(Array.from({ length: n }, (_, i) => i + 250))
    const { spec, foxsy } = syncTx(ADDR, p, 10)
    assert.equal(spec.data, p.sc_call_data, 'byte for byte')
    assert.equal(foxsy, wholeToAtomic(10 * n))
  }
  // The timestamp and the nonces of the updates written without their leading zeros cost less, so they are no padding.
  assert.ok(syncTx(ADDR, prepare([2], { tail: [numberToHex(1_797_000_000), SIG, '02', ATTRS] }), 10), 'minimal numbers')
  assert.ok(syncTx(ADDR, prepare([2], { attrs: ATTRS + '41'.repeat(300) }), 10), 'attributes several times the usual length')
})

test('SEC-20: the sync signed never costs more network fee than the one booked', async () => {
  const s = snapshot()
  s.players[1]!.dirty = true
  const run = async (answers: SyncPrep[]) => {
    let asked = 0
    let sent = 0
    const m = setup({
      chain: { send: async () => { sent++; return 'sync1' } },
      fox: { syncPrepare: async () => answers[Math.min(asked++, answers.length - 1)], syncConfirm: async () => ({ confirmed: true, players_synced: 1 }) },
    })
    const [r] = await withLive(m.store, () => m.exec.run(m.agent(), liveWallet, structuredClone(s), [{ action: { type: 'sync' }, reason: '' }]))
    const booked = (m.store.db.prepare('SELECT egld_atomic FROM spend WHERE dry_run = 0').all() as { egld_atomic: string }[]).reduce((sum, x) => sum + BigInt(x.egld_atomic), 0n)
    return { r: r!, sent, booked }
  }
  const usual = prepare([2])
  const dearer = prepare([2], { attrs: ATTRS + '41'.repeat(400) })
  const fee = (p: SyncPrep) => maxFeeAtomic(syncTx(ADDR, p, 10).spec)
  assert.ok(fee(dearer) > fee(usual))
  const raised = await run([usual, dearer])
  assert.equal(raised.sent, 0, `signed at a fee of ${fee(dearer)}, booked ${raised.booked}`)
  assert.notEqual(raised.r.status, 'confirmed')
  assert.match(raised.r.summary, /network fee/)
  assert.equal(raised.booked, 0n, 'nothing was signed: the booking is released')
  // The same answer twice, or a cheaper second one, is signed as before.
  for (const answers of [[usual], [dearer, usual]]) {
    const ok = await run(answers)
    assert.equal(ok.r.status, 'confirmed', ok.r.summary)
    assert.equal(ok.sent, 1)
    assert.ok(ok.booked >= fee(usual))
  }
})

test('SEC-20 (control): a dry run of a whole sync passes', async () => {
  const s = snapshot()
  s.players[1]!.dirty = true
  const m = setup({ fox: { syncPrepare: async () => prepare([2]) } })
  const [r] = await m.exec.run(m.agent(), dryWallet, s, [{ action: { type: 'sync' }, reason: '' }])
  assert.equal(r!.status, 'dry_run', r!.summary)
})
