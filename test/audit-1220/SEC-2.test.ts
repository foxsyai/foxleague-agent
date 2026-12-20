// SEC-2 (audit 2026-12-20): a swap quote was compared only with the same pool's own spot price, so a FOXSY/WEGLD pool
// pushed up for a moment passed and the agent paid the pushed price. It is now also held to the price of the last two
// days that the executor has seen (kv foxsy_usd_seen).

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { decimalToAtomic, numberToHex, wholeToAtomic } from '../../src/util/encoding.ts'
import { dryWallet, setup, snapshot } from '../fixtures.ts'

const b64 = (n: bigint) => Buffer.from(numberToHex(n), 'hex').toString('base64')
const USUAL = 0.00225

/** A swap of 1,000 FOXSY while the pool asks `times` the usual price, with the prices `seen` before (minutes ago, USD). */
async function swap(times: number, seen: [number, number][], wegld = '0') {
  const milliEgld = BigInt(Math.round(times * 500))
  const answers: Record<string, string[]> = {
    getState: [b64(1n)],
    getFirstTokenId: [Buffer.from('FOXSY-5d5f3e').toString('base64')],
    getSecondTokenId: [Buffer.from('WEGLD-bd4d79').toString('base64')],
    getReservesAndTotalSupply: [b64(wholeToAtomic(1_000_000)), b64(wholeToAtomic(1) * milliEgld), b64(1n)],
    getAmountIn: [b64((wholeToAtomic(1) * milliEgld) / 1000n)],
  }
  const { exec, agent, store } = setup({ chain: { query: async (_sc: string, fn: string) => answers[fn] ?? assert.fail(`unexpected query ${fn}`) } })
  store.updateSettings(0, { dailyCapUsd: 50, monthlyBudgetUsd: 100 })
  store.setKv('foxsy_usd_seen', JSON.stringify(seen.map(([min, p]) => ({ t: Date.now() - min * 60_000, p }))))
  const s = snapshot()
  s.prices = { egldUsd: 4.5, egldPerFoxsy: 0.0005 * times, foxsyUsd: USUAL * times }
  s.chain!.wegld = decimalToAtomic(wegld)
  const [r] = await exec.run(agent(), dryWallet, s, [{ action: { type: 'swap_egld_for_foxsy', foxsy: 1000 }, reason: '' }])
  return r!
}
const twoDays = Array.from({ length: 24 }, (_, i): [number, number] => [60 * (i + 1), USUAL])

test('SEC-2: a pool pushed far over the price of the last two days is not paid, with EGLD or with WEGLD', async () => {
  for (const wegld of ['0', '5']) {
    const r = await swap(2, twoDays, wegld)
    assert.equal(r.status, 'refused', r.summary)
    assert.match(r.summary, /over its usual price of the last two days/)
  }
})

test('SEC-2: an ordinary rise is paid, as before', async () => {
  for (const times of [0.8, 1, 1.1]) {
    const r = await swap(times, twoDays)
    assert.equal(r.status, 'dry_run', r.summary)
  }
})

test('SEC-2: the price read for this very swap is never its own reference', async () => {
  const r = await swap(2, [[90, USUAL]])
  assert.equal(r.status, 'refused', r.summary)
})

test('SEC-2: an agent that has seen no price yet still makes its first swap', async () => {
  const r = await swap(2, [])
  assert.equal(r.status, 'dry_run', r.summary)
})

test('SEC-2: with few prices seen, a pushed price read at an earlier try does not become the usual one', async () => {
  const r = await swap(2, [[90, USUAL], [30, USUAL * 2]])
  assert.equal(r.status, 'refused', r.summary)
})
