// What cards sell for: FoxLeague's public sales (GET /api/marketplace/recent-sales), turned into a market price per
// rarity that one sell-off or one odd sale moves little (owner, 2026-10-23: never pay more than the market).

/** A row of GET /api/marketplace/recent-sales (newest first; price in whole FOXSY). */
export interface MarketSale {
  id: number
  nft_nonce: number
  player_name: string
  position: string
  rarity: string
  overall: number
  seller_address: string
  buyer_address: string
  price: number
  tx_hash: string
  sold_at: string
}

/** What the market price needs of a sale. The wallets are missing for a sale kept before they were, or listed without. */
export type PricedSale = Pick<MarketSale, 'rarity' | 'price' | 'sold_at'> & { seller_address?: string | null; buyer_address?: string | null }

export interface MarketPrice {
  /** The median of the daily median sale prices, whole FOXSY. */
  price: number
  tradingDays: number
  windowDays: number
}

/** Sales kept across ticks (the store's market_sales), so each plan reads only the new ones. */
export interface MarketSalesCache {
  /** Kept, and nothing of it left to read (its wallets). */
  has(id: number): boolean
  put(rows: MarketSale[]): void
  since(iso: string): PricedSale[]
  /** Whether a first read went back to the end of the list (or 120 days): until then every plan reads it all. */
  complete(): boolean
  markComplete(): void
  /** A later page failed after newer sales were kept: the next plan reads on past them (re-review of PR #21). */
  markIncomplete(): void
}

/** A rarity needs at least this many trading days in its window to have a market price. */
export const MIN_TRADING_DAYS = 5
/** The windows tried in turn, in days: a rarity that trades little looks further back. */
export const MARKET_WINDOWS = [30, 60, 90] as const
export const RARITIES = ['Common', 'Uncommon', 'Rare', 'Epic', 'Legendary'] as const

function median(values: number[]): number {
  const v = [...values].sort((a, b) => a - b)
  const m = (v.length - 1) / 2
  return (v[Math.floor(m)]! + v[Math.ceil(m)]!) / 2
}

/** The two wallets of a sale, the same in either direction; null when one is unknown. */
const pairOf = (s: PricedSale): string | null => (s.seller_address && s.buyer_address ? [s.seller_address, s.buyer_address].sort().join() : null)

/**
 * The sales of one rarity in one window with each pair of wallets counted once, by its newest sale (of two in the same
 * moment, the lower): one player's two wallets that sell a card back and forth are one opinion, not a market (SEC-24).
 * A pair known to have made every sale is left as it is: there is no other sale to hold it against. A sale whose
 * wallets are unknown always counts, and shows that the pair was not alone.
 */
function pairsOnce(sales: PricedSale[]): PricedSale[] {
  if (new Set(sales.map(pairOf)).size < 2) return sales
  const newest = new Map<string, PricedSale>()
  for (const s of sales) {
    const pair = pairOf(s)
    const kept = pair === null ? undefined : newest.get(pair)
    if (pair !== null && (!kept || s.sold_at > kept.sold_at || (s.sold_at === kept.sold_at && s.price < kept.price))) newest.set(pair, s)
  }
  return [...sales.filter(s => pairOf(s) === null), ...newest.values()]
}

/**
 * The market price of each rarity: the median of the daily median sale prices in the last 30 days, so a day of a
 * hundred cheap sales counts once, like a day of one, and so does a pair of wallets (pairsOnce); with fewer than 5
 * trading days, 60 days, then 90; with still fewer, none (null): unknown, never a guess.
 */
export function marketPrices(sales: PricedSale[], now: Date): Record<string, MarketPrice | null> {
  const out: Record<string, MarketPrice | null> = {}
  for (const rarity of RARITIES) {
    out[rarity] = null
    for (const windowDays of MARKET_WINDOWS) {
      const from = new Date(now.getTime() - windowDays * 86_400_000).toISOString()
      const days = new Map<string, number[]>()
      for (const s of pairsOnce(sales.filter(s => s.rarity === rarity && s.price > 0 && s.sold_at >= from))) {
        const d = s.sold_at.slice(0, 10)
        days.set(d, [...(days.get(d) ?? []), s.price])
      }
      if (days.size < MIN_TRADING_DAYS) continue
      out[rarity] = { price: Math.round(median([...days.values()].map(median))), tradingDays: days.size, windowDays }
      break
    }
  }
  return out
}
