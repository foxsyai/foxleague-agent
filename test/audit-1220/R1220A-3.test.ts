// R1220A-3 (review of SEC-22, 2026-12-20): FOXSY and WEGLD are read by token, but the snapshot still read them in one
// call with the cards, so a refused answer of the public MultiversX API (where the cards come from when the gateway's
// whole list is too long) left the snapshot without both balances: every paid action refused. The snapshot needs the
// cards only for a count. The two balances are read apart now; cards unread give an unknown count with a warning, never
// zero. The refunds keep the read that throws (src/executor/refunds.ts).

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Chain } from '../../src/chain/gateway.ts'
import { MAINNET } from '../../src/config.ts'
import { renderDigest } from '../../src/snapshot/digest.ts'
import { takeSnapshot } from '../../src/snapshot/snapshot.ts'
import { wholeToAtomic } from '../../src/util/encoding.ts'
import { ADDR, dryWallet, snapshot } from '../fixtures.ts'

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } })
const ok = (data: unknown) => json({ data, error: '', code: 'successful' })
const token = (tokenIdentifier: string, balance: string) => ok({ tokenData: { tokenIdentifier, balance, properties: '' } })
const nft = (nonce: number) => ({ identifier: `${MAINNET.playerCollection}-${nonce.toString(16).padStart(4, '0')}`, collection: MAINNET.playerCollection, nonce })
const FOXSY = wholeToAtomic(12_345)

/** A snapshot of a wallet strangers filled (the gateway's whole list over 8 MB); `cards` answers the public API. */
async function snapOf(cards: () => Response) {
  const real = globalThis.fetch
  globalThis.fetch = (async (input: string | URL) => {
    const path = String(input).replace(/^http:\/\/(gw|api)\.test/, '')
    if (path === `/address/${ADDR}`) return ok({ account: { nonce: 7, balance: wholeToAtomic(2).toString() } })
    if (path === `/address/${ADDR}/esdt/${MAINNET.foxsyToken}`) return token(MAINNET.foxsyToken, FOXSY.toString())
    if (path === `/address/${ADDR}/esdt/${MAINNET.wegldToken}`) return token(MAINNET.wegldToken, '5')
    if (path === `/address/${ADDR}/esdt`) return json({}, 200, { 'content-length': String(9 * 1024 * 1024) })
    if (path.startsWith(`/accounts/${ADDR}/nfts?`)) return cards()
    return json({ data: null, error: 'internal error', code: 'internal_issue' }, 500)
  }) as typeof fetch
  try {
    const chain = new Chain({ gatewayUrl: 'http://gw.test', apiUrl: 'http://api.test', gatewayRps: 100, apiRps: 100 })
    const fox = new Proxy({ config: async () => snapshot().config, user: async () => snapshot().profile, team: async () => snapshot().team, players: async () => [] } as Record<string, unknown>, { get: (t, k: string) => t[k] ?? (async () => { throw new Error('not in this test') }) })
    return { s: await takeSnapshot({ chain, fox } as never, { wallet: dryWallet }), chain }
  } finally {
    globalThis.fetch = real
  }
}

const refused = () => json({ statusCode: 429, message: 'ThrottlerException: Too Many Requests' }, 429, { 'retry-after': '120' })

test('R1220A-3: cards that cannot be read leave FOXSY and WEGLD in the snapshot, with an unknown card count', async () => {
  const { s } = await snapOf(refused)
  assert.ok(s.chain, 'both balances were read from the gateway')
  assert.equal(s.chain.foxsy, FOXSY)
  assert.equal(s.chain.wegld, 5n)
  assert.equal(s.chain.nftCount, null, 'unknown, never zero')
  assert.ok(s.warnings.some(w => w.startsWith('cards')), s.warnings.join(' | '))
  assert.match(renderDigest(s), /Wallet: .* cards unknown/)
})

test('R1220A-3 control: cards read give their count, and the refunds still refuse on cards unread', async () => {
  const { s, chain } = await snapOf(() => json([nft(2), nft(375)]))
  assert.equal(s.chain?.nftCount, 2)
  assert.ok(!s.warnings.some(w => w.startsWith('cards')))
  const real = globalThis.fetch
  globalThis.fetch = (async () => refused()) as typeof fetch
  try {
    await assert.rejects(chain.esdts(ADDR), 'the whole read used by the refunds still throws')
  } finally {
    globalThis.fetch = real
  }
})
