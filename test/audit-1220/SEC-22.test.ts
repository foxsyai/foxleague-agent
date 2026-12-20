// SEC-22 (audit 2026-12-20): the agent read its FOXSY and WEGLD out of the list of every token its wallet holds, and
// anyone can make that list longer: a wallet stuffed with strangers' tokens answers past the 8 MB an answer may hold, the
// read failed and every paid action stopped until the owner emptied the wallet. FOXSY and WEGLD are read by their token
// (the gateway's GET /address/<address>/esdt/<token>, "0" for one not held), the cards by their collection (the
// MultiversX API's GET /accounts/<address>/nfts?collections=...). A read that fails is still unknown, never zero.

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Chain } from '../../src/chain/gateway.ts'
import { MAINNET } from '../../src/config.ts'
import { neverUsedOrWhy } from '../../src/delete-agent.ts'
import { takeSnapshot } from '../../src/snapshot/snapshot.ts'
import { Store } from '../../src/store/db.ts'
import { wholeToAtomic } from '../../src/util/encoding.ts'
import { ADDR, dryWallet, snapshot } from '../fixtures.ts'

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } })
const ok = (data: unknown) => json({ data, error: '', code: 'successful' })
const down = () => json({ data: null, error: 'internal error', code: 'internal_issue' }, 500)
const token = (tokenIdentifier: string, balance: unknown) => ok({ tokenData: { tokenIdentifier, balance, properties: '' } })
const nft = (nonce: number) => ({ identifier: `${MAINNET.playerCollection}-${nonce.toString(16).padStart(4, '0')}`, collection: MAINNET.playerCollection, nonce })
/** The whole list as the gateway serves it. */
const list = (...held: [string, string, number?][]) => ok({ esdts: Object.fromEntries(held.map(([tokenIdentifier, balance, nonce]) => [tokenIdentifier, { tokenIdentifier, balance, ...(nonce ? { nonce } : {}) }])) })
/** The whole list of a wallet strangers filled: over the most an answer may hold. */
const stuffed = () => json({}, 200, { 'content-length': String(9 * 1024 * 1024) })

interface Answers { foxsy?: () => Response; wegld?: () => Response; cards?: () => Response; all?: () => Response }
const FOXSY = wholeToAtomic(12_345)
async function withWallet<T>(a: Answers, fn: (chain: Chain, asked: string[]) => Promise<T>): Promise<T> {
  const real = globalThis.fetch
  const asked: string[] = []
  globalThis.fetch = (async (input: string | URL) => {
    const url = String(input)
    asked.push(url)
    const path = url.replace(/^http:\/\/(gw|api)\.test/, '')
    if (path === `/address/${ADDR}`) return ok({ account: { nonce: 7, balance: wholeToAtomic(2).toString() } })
    if (path === `/address/${ADDR}/esdt/${MAINNET.foxsyToken}`) return (a.foxsy ?? (() => token(MAINNET.foxsyToken, FOXSY.toString())))()
    if (path === `/address/${ADDR}/esdt/${MAINNET.wegldToken}`) return (a.wegld ?? (() => token(MAINNET.wegldToken, '0')))()
    if (path === `/address/${ADDR}/esdt`) return (a.all ?? stuffed)()
    if (path.startsWith(`/accounts/${ADDR}/nfts?`)) {
      const q = new URL(url).searchParams
      assert.equal(q.get('collections'), MAINNET.playerCollection, 'the cards are asked for by their collection')
      return (a.cards ?? (() => json([nft(2), nft(375)])))()
    }
    return down()
  }) as typeof fetch
  try {
    return await fn(new Chain({ gatewayUrl: 'http://gw.test', apiUrl: 'http://api.test', gatewayRps: 100, apiRps: 100 }), asked)
  } finally {
    globalThis.fetch = real
  }
}

test('SEC-22: a wallet strangers filled with tokens still shows its FOXSY, its WEGLD and its cards', async () => {
  await withWallet({ wegld: () => token(MAINNET.wegldToken, '5') }, async chain => {
    assert.deepEqual(await chain.esdts(ADDR), [
      { tokenIdentifier: MAINNET.foxsyToken, balance: FOXSY, nonce: 0 },
      { tokenIdentifier: MAINNET.wegldToken, balance: 5n, nonce: 0 },
      { tokenIdentifier: `${MAINNET.playerCollection}-0002`, balance: 1n, nonce: 2 },
      { tokenIdentifier: `${MAINNET.playerCollection}-0177`, balance: 1n, nonce: 375 },
    ])
  })
})

test('SEC-22: the snapshot of such a wallet has its balances, so the agent goes on playing', async () => {
  await withWallet({}, async chain => {
    const fox = new Proxy({ config: async () => snapshot().config, user: async () => snapshot().profile, team: async () => snapshot().team, players: async () => [] } as Record<string, unknown>, { get: (t, k: string) => t[k] ?? (async () => { throw new Error('not in this test') }) })
    const s = await takeSnapshot({ chain, fox } as never, { wallet: dryWallet })
    assert.deepEqual(s.chain, { egld: wholeToAtomic(2), nonce: 7, foxsy: FOXSY, wegld: 0n, nftCount: 2 }, s.warnings.join('; '))
  })
})

test('SEC-22: a token the wallet does not hold is no holding', async () => {
  await withWallet({ foxsy: () => token(MAINNET.foxsyToken, '0'), cards: () => json([]) }, async chain => assert.deepEqual(await chain.esdts(ADDR), []))
})

test('SEC-22: a balance that could not be read is unknown, never zero', async () => {
  const bad: [string, () => Response][] = [
    ['the gateway\'s error', down],
    ['no token in the answer', () => ok({})],
    ['no balance', () => token(MAINNET.foxsyToken, undefined)],
    ['an empty balance', () => token(MAINNET.foxsyToken, '')],
    ['a balance that is no whole number', () => token(MAINNET.foxsyToken, '1.5')],
    ['a balance that is no text', () => token(MAINNET.foxsyToken, 0)],
    ['another token', () => token('OTHER-123456', '0')],
  ]
  for (const [name, foxsy] of bad) await withWallet({ foxsy }, async chain => assert.rejects(chain.esdts(ADDR), Error, name))
  await withWallet({ wegld: down }, async chain => assert.rejects(chain.esdts(ADDR), Error, 'WEGLD'))
})

test('SEC-22: cards the API does not give are read from the whole list, and are unknown when that fails too', async () => {
  const bad: [string, () => Response][] = [
    ['the API\'s error', () => json({ statusCode: 500, message: 'Internal server error' }, 500)],
    ['an answer that is no list', () => json({ error: 'maintenance' })],
    ['a card without its nonce', () => json([{ identifier: `${MAINNET.playerCollection}-0002` }])],
    ['a full page, so maybe not all of them', () => json(Array.from({ length: 10_000 }, (_, i) => nft(i + 1)))],
  ]
  const whole = () => list([MAINNET.foxsyToken, '1'], ['JUNK-123456', '9'], ['JUNKNFT-123456-01', '1', 1], [`${MAINNET.playerCollection}-0009`, '1', 9])
  for (const [name, cards] of bad) {
    await withWallet({ cards, all: whole }, async chain => {
      const held = await chain.esdts(ADDR)
      assert.deepEqual(held.map(h => [h.tokenIdentifier, h.balance, h.nonce]), [[MAINNET.foxsyToken, FOXSY, 0], [`${MAINNET.playerCollection}-0009`, 1n, 9]], name)
    })
    await withWallet({ cards }, async chain => assert.rejects(chain.esdts(ADDR), Error, `${name}, the whole list too long`))
  }
  // A list that is not only this collection's: the cards are told by their identifier.
  await withWallet({ cards: () => json([nft(2), { identifier: 'JUNKNFT-123456-01', collection: 'JUNKNFT-123456', nonce: 1 }]) }, async chain => assert.equal((await chain.esdts(ADDR)).length, 2))
})

test('SEC-22: an agent is deleted only when its wallet holds no token at all, any token', async () => {
  const deps = (chain: Chain) => {
    const store = new Store('', ':memory:')
    store.addAgent(0, ADDR)
    const empty = { account: async (address: string) => ({ address, nonce: 0, balance: 0n }), esdts: (...a: Parameters<Chain['esdts']>) => chain.esdts(...a) }
    return { store, chain: empty, fox: { user: async () => null }, agentCount: 0 } as never
  }
  const none = { foxsy: () => token(MAINNET.foxsyToken, '0'), cards: () => json([]) }
  await withWallet({ ...none, all: () => list(['JUNK-123456', '9']) }, async chain => assert.rejects(neverUsedOrWhy(deps(chain), 0), /holds tokens or cards/))
  await withWallet({ ...none, all: () => list() }, async chain => assert.equal((await neverUsedOrWhy(deps(chain), 0)).address, ADDR))
})
