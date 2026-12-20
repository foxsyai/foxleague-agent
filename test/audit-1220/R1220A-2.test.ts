// R1220A-2 (review of SEC-2, 2026-12-20): the readings the swap guard compares with were each dropped after two days.
// After two silent days (a pause, the kill switch, a wallet without funds, a paused pool) the guard had no reference
// and a swap at twice the usual price passed. The newest reading is never dropped now: the last price seen stays the
// reference however old. An agent that has seen no price at all still makes its first swap (open, as SEC-2 says).

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { decimalToAtomic, numberToHex, wholeToAtomic } from '../../src/util/encoding.ts'
import { dryWallet, setup, snapshot } from '../fixtures.ts'

const b64 = (n: bigint) => Buffer.from(numberToHex(n), 'hex').toString('base64')
const USUAL = 0.00225

/** A swap of 1,000 FOXSY while the pool asks `times` the usual price; `seen`: [hours ago, USD] readings kept before. */
async function swap(times: number, seen: [number, number][], frozen = false) {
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
  store.setKv('foxsy_usd_seen', JSON.stringify(seen.map(([h, p]) => ({ t: Date.now() - h * 3_600_000, p }))))
  const s = snapshot()
  s.prices = { egldUsd: 4.5, egldPerFoxsy: 0.0005 * times, foxsyUsd: USUAL * times, ...(frozen ? { frozen: true } : {}) }
  s.chain!.wegld = decimalToAtomic('0')
  const [r] = await exec.run(agent(), dryWallet, s, [{ action: { type: 'swap_egld_for_foxsy', foxsy: 1000 }, reason: '' }])
  return { r: r!, kept: JSON.parse(store.getKv('foxsy_usd_seen') ?? '[]') as { t: number; p: number }[] }
}

// 144 readings, one every 20 minutes, the newest `ago` hours old: an agent that ran for two days and then stood still.
const ranUntil = (ago: number) => Array.from({ length: 144 }, (_, i): [number, number] => [ago + i / 3, USUAL])

test('R1220A-2: after two days without a reading the last price seen is still the reference', async () => {
  for (const ago of [49, 24 * 10]) {
    const { r } = await swap(2, ranUntil(ago))
    assert.equal(r.status, 'refused', `last reading ${ago} h ago, pool at twice the price: ${r.summary}`)
    assert.match(r.summary, /last price seen/)
  }
})

test('R1220A-2: the newest reading is kept when the readings of two days are dropped', async () => {
  const { kept } = await swap(1, [[50, USUAL], [60, USUAL * 0.9]])
  assert.ok(kept.some(o => Math.abs(Date.now() - 50 * 3_600_000 - o.t) < 60_000 && o.p === USUAL), JSON.stringify(kept))
  assert.ok(!kept.some(o => o.p === USUAL * 0.9), 'only the newest of the old readings stays')
})

test('R1220A-2: a paused pool takes no reading and the old one stays the reference', async () => {
  const { r } = await swap(2, ranUntil(72), true)
  assert.notEqual(r.status, 'dry_run', r.summary)
})

test('R1220A-2 control: an ordinary price after days of silence is paid, and a fresh install still swaps', async () => {
  assert.equal((await swap(1.1, ranUntil(49))).r.status, 'dry_run')
  assert.equal((await swap(2, [])).r.status, 'dry_run', 'no price seen yet: its first swap is bounded by the allowances alone')
})
