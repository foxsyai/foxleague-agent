// The payment of a bigger home stadium, live: FoxLeague's quote, one shopPay of exactly it, the booking with the same
// hash and what comes back when the match is not played.

import test from 'node:test'
import assert from 'node:assert/strict'
import { ApiRefusal } from '../../src/foxleague/api.ts'
import { ABANDON_AFTER_MIN, retryPendingPayments } from '../../src/executor/pending.ts'
import { creditRefunds } from '../../src/executor/refunds.ts'
import type { Action } from '../../src/executor/actions.ts'
import { TEST_SETTINGS, dryWallet, liveWallet, setup, withLive, type Mocks } from '../fixtures.ts'
import { BUY, HOME, NEXT, detail, inSeason, quote } from './helpers.ts'

const HASH = 'ab'.repeat(32)
/** Of a second payment. */
const HASH_2 = 'cd'.repeat(32)
const COMES_BACK = ' If you paid for it, the payment comes back to your wallet automatically.'
/** The players contract's mark of the payment: open (nothing), 1 used, 2 refunded. */
const marks = { open: [] as string[], used: ['AQ=='], refunded: ['Ag=='] }

function live(book: (body: unknown) => unknown, over: { mark?: keyof typeof marks; weekly?: number; chain?: Record<string, unknown> } = {}) {
  const seen = { quotes: [] as unknown[], books: [] as unknown[], sent: 0, data: [] as string[] }
  const chainMark = { now: over.mark ?? 'open' as keyof typeof marks }
  const m = setup({
    chain: {
      query: async (_sc: string, fn: string) => (fn === 'getShopPaymentSettled' ? marks[chainMark.now] : []),
      send: async (tx: { data?: Uint8Array }) => { seen.sent++; seen.data.push(Buffer.from(tx?.data ?? []).toString()); return seen.sent === 1 ? HASH : HASH_2 },
      ...over.chain,
    },
    fox: {
      tournament: async () => detail(),
      stadiumQuote: async (_w: unknown, bookings: { tournament_match_id: string; seats: number }[]) => { seen.quotes.push(bookings); return quote(bookings[0]!.seats, undefined, bookings[0]!.tournament_match_id) },
      bookStadium: async (_w: unknown, body: unknown) => { seen.books.push(body); return book(body) },
      shopConfirm: async () => assert.fail('a stadium is not confirmed on /shop/confirm'),
    },
  } as Partial<Mocks>)
  m.store.updateSettings(0, { ...TEST_SETTINGS, stadiumFoxsyPerWeek: over.weekly ?? 1000 })
  const buy = (a: object = BUY) => m.exec.run(m.agent(), liveWallet, inSeason(), [{ action: a as Action, reason: '' }]).then(r => r[0]!)
  const spent = () => m.store.foxsySpentSince(0, 'shop:stadium', new Date(Date.now() - 7 * 86_400_000), false)
  return { ...m, seen, chainMark, buy, spent }
}

test('STAD-5 one shopPay of the quote and the booking with its hash; the payment stays watched until the match is played', async () => {
  const m = live(() => quote())
  await withLive(m.store, async () => {
    const r = await m.buy()
    assert.equal(r.status, 'confirmed', r.summary)
    assert.match(r.summary, /a home stadium of 60,000 seats booked for 50 FOXSY/)
    assert.deepEqual(m.seen.quotes, [[{ tournament_match_id: HOME, seats: 60_000 }]])
    assert.deepEqual(m.seen.books, [{ tx_hash: HASH, bookings: [{ tournament_match_id: HOME, seats: 60_000 }] }])
    assert.equal(m.seen.sent, 1)
    assert.equal(m.spent(), 50)
    assert.equal(m.store.pending(0).length, 0)
    const [watched] = m.store.pending(0, 'refund_due')
    assert.deepEqual([watched?.hash, watched?.payload], [HASH, { product: 'stadium', tournament_id: 60, tournament_match_id: HOME, seats: 60_000 }])
    // Not played yet: the mark is open, the payment keeps counting. Played: used, never asked again.
    assert.equal(await creditRefunds({ store: m.store, chain: { query: async () => marks.open } as never }, m.agent(), false), 0)
    assert.equal(m.store.pending(0, 'refund_due').length, 1)
    assert.equal(await creditRefunds({ store: m.store, chain: { query: async () => marks.used } as never }, m.agent(), false), 0)
    assert.equal(m.store.pending(0, 'refund_due').length, 0)
    assert.equal(m.spent(), 50)
  })
})

test('STAD-6 a match that is not played gives the price back: it stops counting once the chain shows it', async () => {
  const m = live(() => quote())
  await withLive(m.store, async () => {
    await m.buy()
    assert.equal(await creditRefunds({ store: m.store, chain: { query: async () => marks.refunded } as never }, m.agent(), false), 1)
    assert.equal(m.spent(), 0)
    assert.equal(m.store.pending(0, 'refund_due').length, 0)
  })
})

test('STAD-7 a booking still waiting is asked again with the same hash, never paid twice', async () => {
  let answer: () => unknown = () => { throw new ApiRefusal('Your payment is still being checked. Confirm again in a moment: you will not pay twice.', 'tx_pending') }
  const m = live(() => answer())
  await withLive(m.store, async () => {
    const first = await m.buy()
    assert.equal(first.status, 'unconfirmed', first.summary)
    const second = await m.buy({ ...BUY, tournament_match_id: NEXT })
    assert.match(second.summary, /a stadium payment is still waiting for FoxLeague's confirmation/)
    const said: string[] = []
    const retry = () => retryPendingPayments({ store: m.store, fox: (m.exec as unknown as { d: { fox: never } }).d.fox, chain: { query: async () => marks[m.chainMark.now] } as never, notify: t => said.push(t) }, 0, liveWallet)
    await retry()
    assert.equal(m.store.pending(0).length, 1)
    // The booking went in and its answer was lost: "already processed" is a booked stadium, still watched for its refund.
    answer = () => { throw new ApiRefusal('Transaction already processed') }
    await retry()
    assert.deepEqual([m.store.pending(0).length, m.store.pending(0, 'refund_due').length], [0, 1])
    assert.equal(m.seen.sent, 1)
    assert.deepEqual(m.seen.books, Array(3).fill({ tx_hash: HASH, bookings: [{ tournament_match_id: HOME, seats: 60_000 }] }))
    assert.equal(m.spent(), 50)
  })
})

test('STAD-8 a retry that books keeps the payment watched too', async () => {
  let answer: () => unknown = () => { throw new TypeError('fetch failed') }
  const m = live(() => answer())
  await withLive(m.store, async () => {
    await m.buy()
    answer = () => quote()
    const said: string[] = []
    await retryPendingPayments({ store: m.store, fox: (m.exec as unknown as { d: { fox: never } }).d.fox, notify: t => said.push(t) }, 0, liveWallet)
    assert.match(said.join(), /pending shop payment confirmed: a home stadium of 60,000 seats booked for 50 FOXSY/)
    assert.deepEqual([m.store.pending(0).length, m.store.pending(0, 'refund_due').length], [0, 1])
  })
})

test('STAD-9 a refused booking comes back: no more asking and it counts until the chain shows the refund', async () => {
  for (const words of [
    `The lineups of this game are locked: its stadium can no longer change.${COMES_BACK}`,
    `This game already has its stadium booked.${COMES_BACK}`,
    'Transaction paid 50 but these stadiums cost 90 FOXSY. Your payment is being refunded automatically.',
  ]) {
    const m = live(() => { throw new ApiRefusal(words) })
    await withLive(m.store, async () => {
      assert.equal((await m.buy()).status, 'unconfirmed')
      const said: string[] = []
      const deps = { store: m.store, fox: (m.exec as unknown as { d: { fox: never } }).d.fox, chain: { query: async () => marks[m.chainMark.now] } as never, notify: (t: string) => { said.push(t) } }
      await retryPendingPayments(deps, 0, liveWallet)
      assert.match(said.join(), /comes back; it keeps counting against the budget until the players contract shows the refund/, words)
      assert.deepEqual([m.store.pending(0).length, m.store.pending(0, 'refund_due').length, m.spent()], [0, 1, 50])
      m.chainMark.now = 'refunded'
      // Still on its way back: the match stays paid for (R163A-1).
      assert.match((await m.buy()).summary, /you already paid for the stadium of match/)
      assert.equal(m.seen.sent, 1)
      assert.equal(await creditRefunds({ store: m.store, chain: deps.chain }, m.agent(), false), 1)
      assert.equal(m.spent(), 0)
      // Back in the wallet: it bought nothing, so the match can be paid for again, once.
      await m.buy()
      assert.deepEqual([m.seen.sent, m.spent(), m.store.pending(0).map(p => p.hash)], [2, 50, [HASH_2]])
      assert.match((await m.buy()).summary, /you already paid for the stadium of match|still waiting/)
      assert.equal(m.seen.sent, 2)
    })
  }
})

test('STAD-10 a payment never confirmed is given up on after the window and still watched', async () => {
  const m = live(() => { throw new TypeError('fetch failed') })
  await withLive(m.store, async () => {
    await m.buy()
    await retryPendingPayments({ store: m.store, fox: (m.exec as unknown as { d: { fox: never } }).d.fox, chain: { query: async () => marks.open } as never, notify: () => {} }, 0, liveWallet, Date.now() + (ABANDON_AFTER_MIN + 1) * 60_000)
    assert.deepEqual([m.store.pending(0).length, m.store.pending(0, 'refund_due').length], [0, 1])
    // Nothing waits any more and FoxLeague's page still shows the free stadium: only the agent's own log refuses (R163A-1).
    assert.match((await m.buy()).summary, /you already paid for the stadium of match/)
    assert.deepEqual([m.seen.sent, m.spent()], [1, 50])
  })
})

test('R163A-1 a payment for the match that may have gone out refuses a second one; one that never left does not', async () => {
  const row = (status: 'sent' | 'error' | 'unconfirmed' | 'failed', more: object = {}, match = HOME) => ({ agentIndex: 0, kind: 'buy', status, summary: 'buy a home stadium', detail: { action: { ...BUY, tournament_match_id: match }, ...more } })
  for (const [log, sent] of [
    [row('sent'), 0],
    [row('unconfirmed'), 0],
    [row('error', { sent: true }), 0],
    [row('error'), 1],
    [row('failed'), 1],
    [row('unconfirmed', {}, NEXT), 1],
  ] as const) {
    const m = live(() => quote())
    m.store.log(log)
    await withLive(m.store, async () => {
      const r = await m.buy()
      if (sent) assert.equal(r.status, 'confirmed', r.summary)
      else assert.match(r.summary, /you already paid for the stadium of match/)
      assert.equal(m.seen.sent, sent, JSON.stringify(log))
    })
  }
})

test('STAD-11 a match paid for is never paid for again and the week counts what was paid', async () => {
  const m = live(() => quote(), { weekly: 120 })
  await withLive(m.store, async () => {
    assert.equal((await m.buy()).status, 'confirmed')
    assert.match((await m.buy()).summary, /you already paid for the stadium of match/)
    assert.match((await m.buy({ ...BUY, tournament_match_id: NEXT, seats: 100_000 })).summary, /120 FOXSY a week for home stadiums at this level: 50 spent in the last 7 days leave 70, this one costs 90/)
    assert.equal((await m.buy({ ...BUY, tournament_match_id: NEXT, seats: 80_000 })).status, 'confirmed')
    assert.equal(m.seen.sent, 2)
    assert.equal(m.spent(), 120)
  })
})

test('STAD-12 a reverted payment books nothing and stops counting; a dry run signs nothing and counts in its own ledger', async () => {
  const m = live(() => assert.fail('nothing to book'), { chain: { waitForOutcome: async () => ({ kind: 'failed', reason: 'out of gas' }) } })
  await withLive(m.store, async () => {
    assert.equal((await m.buy()).status, 'failed')
    assert.deepEqual([m.spent(), m.store.pending(0).length, m.store.pending(0, 'refund_due').length], [0, 0, 0])
  })
  const d = live(() => assert.fail('a dry run books nothing'))
  d.store.updateSettings(0, { ...TEST_SETTINGS, stadiumFoxsyPerWeek: 1000 })
  const run = () => d.exec.run(d.agent(), dryWallet, inSeason(), [{ action: BUY as Action, reason: '' }]).then(r => r[0]!)
  assert.equal((await run()).status, 'dry_run')
  assert.deepEqual([d.seen.sent, d.seen.books.length, d.spent()], [0, 0, 0])
  assert.equal(d.store.foxsySpentSince(0, 'shop:stadium', new Date(Date.now() - 86_400_000), true), 50)
  assert.match((await run()).summary, /you already paid for the stadium of match/)
})
