// SEC-21 (audit 2026-12-20): a fusionMint burns three cards for a new one that FoxLeague serves, and the agent signed it
// without a look at that card: its preview was only written into the notes. The preview is now held to what the fusion
// planned gives (docs/ECONOMY-AND-RULES.md 10): the next rarity, the position chosen, and each of the 7 stats at least
// (a + b + c) x new cap / (3 x old cap), rounded down, from the cards' live stats in the snapshot. At least, never
// exactly: a stat may have grown since the snapshot and FoxLeague's floors only raise it.
// The preview is not what is signed. The players contract computes the new card itself, from the 7 stats of each input
// FoxLeague signed, and compares those with nothing (player_nft.rs fusion_mint): lower ones burn the cards for the floor of
// the rarity under an honest preview. So the signed stats are held to the live ones too, and the preview to what the
// contract makes of exactly these bytes. The rest of them (cards, position, rarity, floors, cost, expiry) it checks itself.

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { checkAction, type RulesContext } from '../../src/executor/rules.ts'
import { STATS } from '../../src/foxleague/types.ts'
import type { AgentSnapshot } from '../../src/snapshot/snapshot.ts'
import { wholeToAtomic } from '../../src/util/encoding.ts'
import { TEST_SETTINGS, liveWallet, setup, withLive } from '../fixtures.ts'
import { fuse, prepared, spares } from '../foxleague-1113/mint-fixture.ts'

type Preview = NonNullable<ReturnType<typeof prepared>['preview']>
const preview = (value: number, more: Partial<Preview> = {}): Preview => ({ ...prepared().preview, stats: STATS.map(stat => ({ stat, value, input_values: [20, 20, 20], scaled_value: value })), ...more })
/** The signed attributes of three cards with these stats, one number for all 7 or the 7 (FoxLeague's layout, fusion_mint.rs encode). */
const signed = (...cards: (number | number[])[]): string[] => cards.map((c, i) => {
  const name = Buffer.from(`Card 10${i + 1}`)
  const size = Buffer.alloc(4)
  size.writeUInt32BE(name.length)
  return Buffer.concat([size, name, Buffer.from([2, 0, 7, 0, 1, 0, 0, 0, 0]), Buffer.from(typeof c === 'number' ? STATS.map(() => c) : c), Buffer.from([100, 0, 0, 0, 20, 0, 0, 0, 0, 0, 0, 0, 0, 5])]).toString('hex')
})
/** FoxLeague's vector of a signed new card, with these floors (average, per-stat minimum) as its last two bytes. */
const newCard = (average: number, minimum: number): string => prepared().sc_call_data.split('@')[19]!.slice(0, -4) + Buffer.from([average, minimum]).toString('hex')
const live = (s: AgentSnapshot): number[] => [101, 102, 103].map(n => Math.min(30, s.players.find(p => p.nonce === n)!.live.speed ?? 0))
/** The checks on a prepared fusion that shows this preview; it signs the cards' live stats unless told otherwise. */
const check = (p: unknown, s: AgentSnapshot = spares(), fee = 100, over: Parameters<typeof prepared>[0] = {}) =>
  checkAction(fuse, s, { settings: { ...TEST_SETTINGS }, now: new Date(), canFuse: null, fusionPool: 0, fusionPrepared: { ...prepared({ cost: wholeToAtomic(fee), attrs: signed(...live(s)), ...over }), preview: p } } as RulesContext)
/** The three spares with every live stat at these values. */
const at = (...live: number[]): AgentSnapshot => {
  const s = spares()
  for (const [i, n] of [101, 102, 103].entries()) s.players.find(p => p.nonce === n)!.live = Object.fromEntries(STATS.map(k => [k, live[i]!]))
  return s
}

test('SEC-21: a fusion whose preview is worse than the fusion planned gives is not signed', () => {
  const stats = preview(36).stats
  const cases: [string, unknown][] = [
    ['the rarity of the inputs', preview(36, { rarity: 'Common' })],
    ['another position', preview(36, { position: 'GK' })],
    ['every stat one lower', preview(35)],
    ['one stat lower', { ...preview(36), stats: stats.map(x => (x.stat === 'vision' ? { ...x, value: 22 } : x)) }],
    ['a stat left out', { ...preview(36), stats: stats.slice(1) }],
    ['a stat twice, the second lower', { ...preview(36), stats: [...stats, { ...stats[0]!, value: 1 }] }],
    ['a stat that is no number', { ...preview(36), stats: stats.map(x => ({ ...x, value: '36' })) }],
    ['no list of stats', { ...preview(36), stats: null }],
    ['no preview', undefined],
  ]
  for (const [name, p] of cases) {
    const v = check(p)
    assert.equal(v.ok, false, `${name}: allowed`)
    assert.match(v.refusal!, /not the fusion planned .*nothing signed/, name)
  }
})

test('SEC-21: a preview as good as the formula gives or better is signed, one point under it is not', () => {
  // Trained since the snapshot: FoxLeague signs the cards as they are now.
  for (const [value, now] of [[36, [20, 20, 20]], [37, [20, 20, 21]], [55, [30, 30, 30]]] as const) {
    const v = check(preview(value), spares(), 100, { attrs: signed(...now) })
    assert.equal(v.ok, true, `${value}: ${v.refusal}`)
  }
  // FoxLeague's own example: Commons at 30, 5 and 5 give 24.
  assert.equal(check(preview(24), at(30, 5, 5)).ok, true)
  assert.equal(check(preview(23), at(30, 5, 5)).ok, false)
  // Three capped Commons give the new cap, 55; a live stat over the old cap asks for no more than that.
  assert.equal(check(preview(55), at(30, 30, 30)).ok, true)
  assert.equal(check(preview(55), at(45, 30, 30)).ok, true)
  assert.equal(check(preview(54), at(30, 30, 30)).ok, false)
  // Weak inputs land on the floor of the new rarity (Uncommon 22), above what the sum gives.
  assert.equal(check(preview(22), at(5, 5, 5)).ok, true)
})

test('SEC-21: inputs whose live stats could not be read give no sum to hold the new card to: refused', () => {
  const s = spares()
  delete (s.players.find(p => p.nonce === 102)!.live as Record<string, number>).control
  assert.equal(check(preview(36), s).ok, false)
})

test('SEC-21: the other rarities by their own caps (three Uncommons at 40 make a Rare at 54)', () => {
  const s = at(40, 40, 40)
  for (const n of [101, 102, 103]) Object.assign(s.players.find(p => p.nonce === n)!, { rarity: 'Uncommon', cap: 55 })
  const as = (value: number, rarity: string) => check(preview(value, { rarity }), s, 200, { attrs: signed(40, 40, 40), output: newCard(0, 30) })
  assert.equal(as(54, 'Rare').ok, true, as(54, 'Rare').refusal)
  for (const worse of [as(53, 'Rare'), as(54, 'Uncommon')]) assert.match(worse.refusal!, /not the fusion planned \(its new card/)
})

test('SEC-21: live, a fusion served with a worse preview burns nothing: not signed, not booked', async () => {
  const run = async (value: number, attrs = signed(20, 20, 20)) => {
    let sent = 0
    const m = setup({
      chain: { send: async () => { sent++; return 'mint1' } },
      fox: { fusionPrepare: async () => ({ ...prepared({ attrs }), preview: preview(value) }), fusionConfirm: async () => ({ confirmed: true, indexed: true, message: 'Fusion confirmed' }) },
    })
    const [r] = await withLive(m.store, () => m.exec.run(m.agent(), liveWallet, spares(), [{ action: fuse, reason: 'grow' }]))
    return { status: r!.status, summary: r!.summary, sent, booked: (m.store.db.prepare('SELECT COUNT(*) AS n FROM spend').get() as { n: number }).n }
  }
  // A worse preview; then an honest one over weaker cards in the signed bytes.
  for (const worse of [await run(22), await run(36, signed(1, 1, 1))]) {
    assert.equal(worse.sent, 0, worse.summary)
    assert.equal(worse.status, 'refused')
    assert.equal(worse.booked, 0)
  }
  const good = await run(36)
  assert.equal(good.sent, 1, good.summary)
})

const refused = (v: ReturnType<typeof check>, name: string) => {
  assert.equal(v.ok, false, `${name}: allowed`)
  assert.match(v.refusal!, /not the fusion planned .*nothing signed/, name)
}

test('SEC-21: an honest preview over signed cards weaker than the ones burned is not signed', () => {
  refused(check(preview(36), spares(), 100, { attrs: signed(1, 1, 1) }), 'every signed stat 1')
  refused(check(preview(36), spares(), 100, { attrs: signed(20, 20, [20, 20, 20, 20, 20, 19, 20]) }), 'one stat of one card one lower')
  // 20 + 20 + 19 rounds to 36 as well: the burned card is still not the one signed.
  refused(check(preview(36), spares(), 100, { attrs: signed(20, 20, 19) }), 'the same new card from a weaker input')
})

test('SEC-21: a preview that is not what the contract makes of the signed cards and floors is not signed', () => {
  refused(check(preview(37)), 'a preview one better than the signed cards give')
  refused(check(preview(36), spares(), 100, { output: newCard(0, 40) }), 'the signed minimum gives 40')
  refused(check(preview(36), spares(), 100, { output: newCard(45, 22) }), 'the signed average gives 45')
  // The average floor lifts every stat alike, rounded up; the minimum and the cap come last.
  assert.equal(check(preview(45), spares(), 100, { output: newCard(45, 22) }).ok, true)
  assert.equal(check(preview(55), spares(), 100, { output: newCard(90, 22) }).ok, true)
})

test('SEC-21: the contract\'s own vector (fusion_mint_vector.json): its signed cards give its new card, and no other', () => {
  const s = at(0, 0, 0)
  const attrs = signed([15, 12, 18, 13, 14, 16, 17], [17, 14, 16, 15, 18, 12, 13], [18, 17, 12, 14, 13, 14, 16])
  const shown = (values: number[]) => ({ ...preview(0), stats: STATS.map((stat, i) => ({ stat, value: values[i]! })) })
  const right = check(shown([30, 26, 28, 25, 27, 25, 28]), s, 100, { attrs })
  assert.equal(right.ok, true, right.refusal)
  refused(check(shown([30, 26, 28, 25, 27, 26, 28]), s, 100, { attrs }), 'one stat more than the contract gives')
})

test('SEC-21: signed bytes that cannot be read are not signed', () => {
  const [a, b, c] = signed(20, 20, 20) as [string, string, string]
  const cases: [string, Parameters<typeof prepared>[0]][] = [
    ['a byte short', { attrs: [a, b, c.slice(2)] }],
    ['a byte more', { attrs: [a, `${b}00`, c] }],
    ['a name longer than the card', { attrs: [`ffffffff${a.slice(8)}`, b, c] }],
    ['no name length', { attrs: ['00', b, c] }],
    ['a new card a byte more', { output: `${newCard(0, 22)}00` }],
    ['a new card of one byte', { output: '00' }],
    ['a picture longer than the new card', { output: newCard(0, 22).replace('0000004d', '000000ff') }],
  ]
  for (const [name, over] of cases) refused(check(preview(36), spares(), 100, over), name)
})
