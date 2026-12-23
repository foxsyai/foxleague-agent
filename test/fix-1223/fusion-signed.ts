// A prepared fusionMint with chosen signed stats, floors and preview, for the tests of the review of PR #134 (SEC-21).
import { STATS } from '../../src/foxleague/types.ts'
import { prepared } from '../foxleague-1113/mint-fixture.ts'

/** The signed attributes of three cards with these 7 stats each (FoxLeague's layout, fusion_mint.rs encode). */
export const signed = (...cards: number[][]): string[] => cards.map((c, i) => {
  const name = Buffer.from(`Card 10${i + 1}`)
  const size = Buffer.alloc(4)
  size.writeUInt32BE(name.length)
  return Buffer.concat([size, name, Buffer.from([2, 0, 7, 0, 1, 0, 0, 0, 0]), Buffer.from(c), Buffer.from([100, 0, 0, 0, 20, 0, 0, 0, 0, 0, 0, 0, 0, 5])]).toString('hex')
})

/** FoxLeague's vector of a signed new card, with these floors (average, per-stat minimum) as its last two bytes. */
export const newCard = (average: number, minimum: number): string => prepared().sc_call_data.split('@')[19]!.slice(0, -4) + Buffer.from([average, minimum]).toString('hex')

/** A prepared fusion of three Commons signed with `stats`, the new card's floors and a preview of these 7 values. */
export function mint(o: { stats: number[]; floors: [number, number]; preview: number[] }) {
  const p = prepared({ attrs: signed(o.stats, o.stats, o.stats), output: newCard(...o.floors) })
  return { ...p, preview: { ...p.preview, stats: STATS.map((stat, k) => ({ stat, value: o.preview[k]!, input_values: [0, 0, 0], scaled_value: o.preview[k]! })) } }
}

/** Three Commons with these live stats (STATS order). */
export const commons = (live: number[]) => [0, 1, 2].map(() => ({ rarity: 'Common', live: Object.fromEntries(STATS.map((stat, k) => [stat, live[k]!])) as Record<string, number> }))
