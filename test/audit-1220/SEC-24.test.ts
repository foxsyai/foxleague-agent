// SEC-24 (audit 2026-12-20): two wallets of one player that sell a card back and forth moved the market price of its
// rarity: each trading day counted once, whoever traded, so 7 fake sales at 40,000 outvoted 6 real ones at 11,000 and
// the plan and the dashboard showed 40,000. Within a window a pair of wallets now counts once for a rarity (its newest
// sale), as soon as anyone else sold that rarity in it. The wallets are kept with each sale; a sale without them counts
// as before.

import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { marketPrices, type MarketPrice, type MarketSale } from '../../src/snapshot/market.ts'
import { takeSnapshot } from '../../src/snapshot/snapshot.ts'
import { Store } from '../../src/store/db.ts'
import { raw, webService } from '../audit-1116/web-helpers.ts'
import { dryWallet, snapshot } from '../fixtures.ts'

const day = (daysAgo: number) => new Date(Date.now() - daysAgo * 86_400_000).toISOString()
/** One sale as FoxLeague lists it. */
const sale = (daysAgo: number, price: number, seller: unknown, buyer: unknown, id = 1000 - daysAgo): MarketSale =>
  ({ id, nft_nonce: 1, player_name: 'X', position: 'FWD', rarity: 'Epic', overall: 60, seller_address: seller, buyer_address: buyer, price, tx_hash: 'h', sold_at: day(daysAgo) }) as MarketSale
/** Real sales: every one between two wallets of its own. */
const real = (days: number[], price = 11_000) => days.map(d => sale(d, price, `s${d}`, `b${d}`))
/** One player's two wallets, the card going back and forth. */
const fake = (days: number[], price = 40_000) => days.map((d, i) => sale(d, price, i % 2 ? 'w1' : 'w2', i % 2 ? 'w2' : 'w1'))
const epic = (sales: MarketSale[]) => marketPrices(sales, new Date()).Epic
/** The audit's case: 6 real sales at 11,000 and 7 fake ones at 40,000, newest first. */
const MEASURED = [...real([1, 4, 7, 10, 13, 16]), ...fake([2, 3, 5, 6, 8, 9, 11])].sort((a, b) => b.sold_at.localeCompare(a.sold_at))
const FAIR = { price: 11_000, tradingDays: 7, windowDays: 30 }

/** FoxLeague with these sales; every other read fails, as the snapshot allows. */
function foxWith(sales: () => MarketSale[]) {
  const asked: number[] = []
  const fox = new Proxy({
    config: async () => snapshot().config, user: async () => snapshot().profile, team: async () => snapshot().team, players: async () => [],
    recentSales: async (limit: number, offset: number) => { asked.push(offset); return sales().slice(offset, offset + limit) },
  } as Record<string, unknown>, { get: (t, k: string) => t[k] ?? (async () => { throw new Error('not in this test') }) })
  return { fox, asked }
}
const chain = { account: async () => ({ balance: 0n, nonce: 1 }), esdts: async () => [], egldUsd: async () => 25, query: async () => { throw new Error('no pool') } }

/** The sales read and the prices of one plan over this store. */
async function plan(store: Store, fox: unknown): Promise<MarketPrice | null | undefined> {
  const marketSales = { has: (id: number) => store.hasSale(id), put: (rows: MarketSale[]) => store.putSales(rows), since: (iso: string) => store.salesSince(iso), complete: () => store.salesComplete, markComplete: () => store.markSalesComplete(), markIncomplete: () => store.markSalesIncomplete() }
  const s = await takeSnapshot({ chain, fox } as never, { wallet: dryWallet }, new Date(), { marketSales })
  assert.deepEqual(s.warnings.filter(w => w.startsWith('marketplace sales')), [], 'the sales were read')
  return s.market.prices?.Epic
}

test('SEC-24: fake sales between two wallets of one player do not move the price, in the plan and on the dashboard', async () => {
  const w = await webService()
  try {
    Object.assign(w.svc, { fox: foxWith(() => MEASURED).fox, chain })
    const planned = await (w.svc as unknown as { snapshot(index: number, plan: boolean): Promise<{ market: { prices?: Record<string, MarketPrice | null> } }> }).snapshot(0, true)
    assert.deepEqual(planned.market.prices?.Epic, FAIR, 'the price the plan sees')
    const res = await raw(w.port, { method: 'GET', path: '/api/state', headers: { cookie: `foxagent_session=${w.cookie}` } })
    assert.equal(res.status, 200)
    assert.deepEqual((JSON.parse(res.body) as { instance: { marketPrices: Record<string, MarketPrice | null> } }).instance.marketPrices.Epic, FAIR, 'the price the dashboard shows')
  } finally {
    w.close()
  }
})

test('SEC-24: a pair counts once in either direction, with its newest sale, whatever the order of the rows', () => {
  for (const rows of [MEASURED, [...MEASURED].reverse()]) assert.deepEqual(epic(rows), FAIR, 'both directions are one pair')
  // The pair's newest sale is the one that counts; of two in the same moment, the lower.
  const others = [sale(1, 10_000, 's1', 'b1'), sale(4, 11_000, 's4', 'b4'), sale(7, 12_000, 's7', 'b7'), sale(10, 13_000, 's10', 'b10')]
  const at = day(2)
  const pair = [sale(8, 100, 'w1', 'w2'), sale(5, 90_000, 'w2', 'w1'), { ...sale(2, 90_000, 'w1', 'w2'), sold_at: at }, { ...sale(2, 11_500, 'w2', 'w1', 2000), sold_at: at }]
  for (const rows of [[...others, ...pair], [...pair, ...others].reverse(), [...pair, ...others]]) assert.deepEqual(epic(rows), { price: 11_500, tradingDays: 5, windowDays: 30 })
  // Two wallets that each trade with others too are no pair: every one of those sales counts.
  assert.deepEqual(epic([1, 2, 3, 4, 5].map(d => sale(d, 11_000, 'shop', `b${d}`))), { price: 11_000, tradingDays: 5, windowDays: 30 })
})

test('SEC-24: with too few trading days left the price looks further back, or there is none', () => {
  // 3 real days and one pair on 6: 9 trading days before the rule, 4 after it.
  const thin = [...real([1, 10, 20]), ...fake([2, 3, 5, 6, 8, 9])]
  assert.equal(epic(thin), null, 'no price, never the pair\'s')
  assert.deepEqual(epic([...thin, ...real([40, 50])]), { price: 11_000, tradingDays: 6, windowDays: 60 }, 'two more real days within 60')
})

test('SEC-24: one pair that made every sale of the window, and sales without wallets, count as before', () => {
  assert.deepEqual(epic(fake([2, 3, 5, 6, 8, 9])), { price: 40_000, tradingDays: 6, windowDays: 30 }, 'nobody else sold one: stays open')
  // Each window and each rarity on its own: others who sold one 40 days ago, or a Rare, do not stand beside it.
  assert.deepEqual(epic([...fake([2, 3, 5, 6, 8, 9]), ...real([40, 50])]), { price: 40_000, tradingDays: 6, windowDays: 30 }, 'alone in the last 30 days')
  assert.deepEqual(epic([...fake([2, 3, 5, 6, 8, 9]), ...real([1, 4]).map(s => ({ ...s, rarity: 'Rare' }))]), { price: 40_000, tradingDays: 6, windowDays: 30 }, 'alone in its rarity')
  const unknown = (days: number[], price: number) => days.map(d => ({ rarity: 'Epic', price, sold_at: day(d) }))
  assert.deepEqual(marketPrices(unknown([1, 2, 3, 4, 5], 11_000), new Date()).Epic, { price: 11_000, tradingDays: 5, windowDays: 30 })
  // A sale whose wallets are unknown is not known to be the pair's: the pair is not alone, and it counts once.
  assert.deepEqual(marketPrices([...unknown([1, 4, 7, 10, 13, 16], 11_000), ...fake([2, 3, 5, 6, 8, 9, 11])], new Date()).Epic, FAIR)
  // One wallet of the two is no pair either.
  for (const half of [['w1', ''], ['', 'w1'], [null, 'w1']]) assert.deepEqual(epic([1, 2, 3, 4, 5].map(d => sale(d, 11_000, half[0], half[1])).concat(real([6]))), { price: 11_000, tradingDays: 6, windowDays: 30 })
})

/** 250 sales on 13 days, newest first: two wallets on the 7 fake days, everyone else on the 6 real ones. */
const PAGES = MEASURED.flatMap((m, i) => Array.from({ length: i < 3 ? 20 : 19 }, (_, n) => ({ ...m, id: 10_000 - i * 100 - n, ...(m.price === 40_000 ? {} : { seller_address: `s${i}-${n}`, buyer_address: `b${i}-${n}` }) })))

/** A database as the version before this one left it: the sales without their wallets, the first read done. */
function oldDatabase(dir: string, rows: MarketSale[]): void {
  const db = new DatabaseSync(join(dir, 'agent.db'))
  db.exec(`CREATE TABLE market_sales (id INTEGER PRIMARY KEY, rarity TEXT NOT NULL, price REAL NOT NULL, sold_at TEXT NOT NULL);
    CREATE TABLE kv (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    INSERT INTO kv (key, value) VALUES ('market_sales_complete', '1');`)
  for (const r of rows) oldInsert(db, r)
  db.close()
}
/** The older code's own statements, word for word: it reads the same database after an undo. */
const oldInsert = (db: DatabaseSync, r: MarketSale) => db.prepare('INSERT INTO market_sales (id, rarity, price, sold_at) VALUES (?, ?, ?, ?) ON CONFLICT(id) DO NOTHING').run(r.id, r.rarity, r.price, r.sold_at)
const oldSince = (db: DatabaseSync, iso: string) => db.prepare('SELECT rarity, price, sold_at FROM market_sales WHERE sold_at >= ?').all(iso)

test('SEC-24: an old database gets the wallets of its sales by reading them once more, and that reading ends', async () => {
  const rows = PAGES
  assert.equal(rows.length, 250)
  for (const [given, sales] of [['with the wallets', rows], ['without wallets', rows.map(({ seller_address: _s, buyer_address: _b, ...r }) => r as MarketSale)], ['with odd wallets', rows.map(r => ({ ...r, seller_address: null, buyer_address: { a: 1 } }) as unknown as MarketSale)]] as const) {
    const dir = mkdtempSync(join(tmpdir(), 'foxagent-sec24-'))
    try {
      oldDatabase(dir, rows)
      new Store(dir).db.close()
      const store = new Store(dir) // opened twice: the columns are added once
      assert.deepEqual(marketPrices(store.salesSince(day(90)), new Date()).Epic, { price: 40_000, tradingDays: 13, windowDays: 30 }, 'until they are read again the old rows count as before')
      const { fox, asked } = foxWith(() => sales)
      const price = await plan(store, fox)
      assert.deepEqual(asked, [0, 100, 200], `${given}: every page once more`)
      assert.deepEqual(price, given === 'with the wallets' ? FAIR : { price: 40_000, tradingDays: 13, windowDays: 30 }, given)
      asked.length = 0
      assert.deepEqual(await plan(store, fox), price)
      assert.deepEqual(asked, [0], `${given}: then one page a plan`)

      // An undo and the next update: the older code keeps a sale without wallets, the newer one fills them in.
      const late = sale(0, 11_000, 's-late', 'b-late', 20_000)
      oldInsert(store.db, late)
      assert.equal(oldSince(store.db, day(90)).length, 251, 'the older code reads what is kept')
      assert.equal(store.hasSale(late.id), false, 'kept without wallets: read once more')
      store.putSales([{ ...late, price: 99_999 }])
      assert.equal(store.hasSale(late.id), true)
      assert.deepEqual({ ...store.salesSince(late.sold_at)[0] }, { rarity: 'Epic', price: 11_000, sold_at: late.sold_at, seller_address: 's-late', buyer_address: 'b-late' }, 'the wallets are filled in, the price stays as first read')
      store.db.close()
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }
})

test('SEC-24: a service stopped in the middle of that reading reads the rest at its next plan', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'foxagent-sec24-'))
  try {
    oldDatabase(dir, PAGES)
    const first = new Store(dir)
    first.putSales(PAGES.slice(0, 100)) // the first page was kept, then the service stopped
    first.db.close()
    const store = new Store(dir)
    const { fox, asked } = foxWith(() => PAGES)
    assert.deepEqual(await plan(store, fox), FAIR)
    assert.deepEqual(asked, [0, 100, 200])
    store.db.close()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
