// SEC-21 (audit 2026-12-20): a fusionMint burns three cards for a new one that FoxLeague serves, and the agent signed it
// without a look at that card: its preview was only written into the notes. The preview is now held to what the fusion
// planned gives (docs/ECONOMY-AND-RULES.md 10): the next rarity, the position chosen, and each of the 7 stats at least
// (a + b + c) x new cap / (3 x old cap), rounded down, from the cards' live stats in the snapshot. At least, never
// exactly: a stat may have grown since the snapshot and FoxLeague's floors only raise it.
// The preview is not what is signed: the signed new card and attributes have no documented encoding and stay uncompared.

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
const check = (p: unknown, s: AgentSnapshot = spares(), fee = 100) =>
  checkAction(fuse, s, { settings: { ...TEST_SETTINGS }, now: new Date(), canFuse: null, fusionPool: 0, fusionPrepared: { ...prepared({ cost: wholeToAtomic(fee) }), preview: p } } as RulesContext)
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
  for (const value of [36, 37, 55]) assert.equal(check(preview(value)).ok, true, `${value}: ${check(preview(value)).refusal}`)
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
  const as = (value: number, rarity: string) => check(preview(value, { rarity }), s, 200)
  assert.equal(as(54, 'Rare').ok, true, as(54, 'Rare').refusal)
  for (const worse of [as(53, 'Rare'), as(54, 'Uncommon')]) assert.match(worse.refusal!, /not the fusion planned \(its new card/)
})

test('SEC-21: live, a fusion served with a worse preview burns nothing: not signed, not booked', async () => {
  const run = async (value: number) => {
    let signed = 0
    const m = setup({
      chain: { send: async () => { signed++; return 'mint1' } },
      fox: { fusionPrepare: async () => ({ ...prepared(), preview: preview(value) }), fusionConfirm: async () => ({ confirmed: true, indexed: true, message: 'Fusion confirmed' }) },
    })
    const [r] = await withLive(m.store, () => m.exec.run(m.agent(), liveWallet, spares(), [{ action: fuse, reason: 'grow' }]))
    return { status: r!.status, summary: r!.summary, signed, booked: (m.store.db.prepare('SELECT COUNT(*) AS n FROM spend').get() as { n: number }).n }
  }
  const worse = await run(22)
  assert.equal(worse.signed, 0, worse.summary)
  assert.equal(worse.status, 'refused')
  assert.equal(worse.booked, 0)
  assert.equal((await run(36)).signed, 1)
})
