// SEC-16 (audit 2026-12-20, X-9b3a3ff44b): FoxLeague's "You have left the tournament." alone took the entry out of the
// daily cap and the monthly budget, whatever the tournaments contract still held: an answer without a refund behind it
// freed the same budget for the next payment. The entry now stops counting once the contract shows it gone.
// Shop payments the same (further down): FoxLeague's "already refunded" alone took 2,500 FOXSY out of the caps. The players
// contract marks the shopPay hash in the refund itself (view getShopPaymentSettled: empty open, 1 used, 2 refunded), so the
// payment now stops counting once the contract marks it refunded, read when FoxLeague says so and at every tick after it.

import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { MAINNET, type Config } from '../../src/config.ts'
import { parseAction, type Action } from '../../src/executor/actions.ts'
import { retryPendingPayments } from '../../src/executor/pending.ts'
import { creditRefunds } from '../../src/executor/refunds.ts'
import { ApiRefusal } from '../../src/foxleague/api.ts'
import { wholeToAtomic } from '../../src/util/encoding.ts'
import { liveWallet, setup, snapshot, tournament, withLive } from '../fixtures.ts'

const b64 = (n: bigint) => Buffer.from(n ? n.toString(16).padStart(2, '0') : '', 'hex').toString('base64')
const HELD = b64(wholeToAtomic(1000))

/** A paid seat in T5, then a leave FoxLeague confirms; `entry` answers the contract's getEntryAmount after the leave. */
async function leaveWith(entry: (read: number) => string[]) {
  let status = 'open'
  let reads = 0
  let left = false
  const seats: { user_id: number }[] = []
  const t5 = () => tournament(5, { status, participant_count: 3, min_teams: 4 }, [...seats])
  const query = async (_sc: string, fn: string) => (fn !== 'getEntryAmount' ? [] : left ? entry(++reads) : [HELD])
  const m = setup({
    chain: { query },
    fox: {
      tournament: async () => t5(),
      joinTournament: async () => (seats.push({ user_id: 100 }), {}),
      leaveTournament: async () => { left = true; seats.length = 0; return { message: 'You have left the tournament.', refund_tx_hash: 'ab12' } },
    },
  })
  m.store.setKv('agent_user_id:0', '100') // as every snapshot notes it
  ;(m.exec as unknown as { haltPause: () => Promise<void> }).haltPause = async () => undefined // no real wait between two reads
  const counts = () => m.store.openSpend(0, 'join:5', false).length
  const result = await withLive(m.store, async () => {
    const one = async (action: object) => (await m.exec.run(m.agent(), liveWallet, snapshot(), [{ action: action as never, reason: '' }]))[0]!
    const joined = await one({ type: 'join_tournament', tournament_id: 5 })
    assert.equal(joined.status, 'confirmed', joined.summary)
    assert.equal(counts(), 1, 'the seat counts while it is held')
    return one({ type: 'leave_tournament', tournament_id: 5 })
  })
  const laterPass = (o: { status: string; entry: string }) => {
    status = o.status
    return creditRefunds({ store: m.store, chain: { query: async (_s: string, fn: string) => (fn === 'getEntryAmount' ? [o.entry] : []), esdts: async () => [] } as never, fox: { tournament: async () => t5() } as never }, m.agent(), false, Date.now() + 11 * 60_000)
  }
  return { result, counts, laterPass }
}

test('SEC-16: a leave FoxLeague confirms while the contract still holds the entry keeps counting against the caps', async () => {
  const { result, counts, laterPass } = await leaveWith(() => [HELD])
  assert.equal(result.status, 'confirmed', result.summary)
  assert.equal(counts(), 1, `credited on FoxLeague's word alone: ${result.summary}`)
  assert.match(result.summary, /keeps counting/)
  // The refund comes late: the refund checks credit it once the tournament is over and the contract holds nothing.
  assert.equal(await laterPass({ status: 'completed', entry: HELD }), 0, 'still held: still counted')
  assert.equal(counts(), 1)
  assert.equal(await laterPass({ status: 'completed', entry: '' }), 1, 'an honest refund that came late is credited at a later pass')
  assert.equal(counts(), 0)
})

test('SEC-16: an entry that cannot be read is unknown, not refunded', async () => {
  for (const entry of [() => { throw new Error('gateway 502') }, () => [] as string[]]) {
    const { result, counts } = await leaveWith(entry)
    assert.equal(result.status, 'confirmed', result.summary)
    assert.equal(counts(), 1, `an unread entry was taken as refunded: ${result.summary}`)
  }
})

test('SEC-16 control: the entry gone from the contract is credited at once, and so is one that goes a moment later', async () => {
  const now = await leaveWith(() => [''])
  assert.equal(now.counts(), 0, now.result.summary)
  assert.doesNotMatch(now.result.summary, /keeps counting/)
  const soon = await leaveWith(read => [read < 3 ? HELD : ''])
  assert.equal(soon.counts(), 0, soon.result.summary)
})

// ---- shop payments: the players contract's mark of the payment's hash ----

const HASH = 'a1'.repeat(32)
const OPEN = ['']
const USED = ['AQ==']
const REFUNDED = ['Ag==']
const ALREADY = 'This payment was already refunded and cannot be used for a purchase.'
const PENDING = () => new ApiRefusal('Could not verify the payment state right now. Please retry in a moment.', 'tx_pending')

/** A shop payment booked live whose confirm got no final answer yet; `mark` is what the players contract answers for its hash. */
async function paid(action: Action = { type: 'buy', product: 'common_pack' }) {
  const rig = { mark: (() => OPEN) as () => string[], asked: 0, answer: (() => { throw PENDING() }) as () => { message: string } }
  const query = async (sc: string, fn: string, args: string[]) => {
    if (fn !== 'getShopPaymentSettled') return []
    assert.deepEqual([sc, args], [MAINNET.playersContract, [HASH]], 'the mark of this very payment')
    rig.asked++
    return rig.mark()
  }
  const m = setup({ chain: { query, send: async () => HASH }, fox: { user: async () => null, shopConfirm: async () => rig.answer() } })
  const s = snapshot()
  s.players[0]!.condition = 50 // something for a condition recovery to do
  const [r] = await withLive(m.store, () => m.exec.run(m.agent(), liveWallet, s, [{ action, reason: '' }]))
  assert.equal(r!.status, 'unconfirmed', r!.summary)
  const told: string[] = []
  return {
    rig, m, told,
    counts: () => m.store.openSpend(0, 'shop:', false).length,
    retry: (inMinutes = 0, chain: unknown = { query }) => retryPendingPayments({ store: m.store, fox: m.exec['d'].fox, chain, notify: (t: string) => void told.push(t) } as never, 0, liveWallet, Date.now() + inMinutes * 60_000),
    tick: (inMinutes = 0) => creditRefunds({ store: m.store, chain: { query, esdts: async () => [] } as never }, m.agent(), false, Date.now() + inMinutes * 60_000),
  }
}
const says = (words: string) => (): never => { throw new ApiRefusal(words) }

test('SEC-16: a shop payment FoxLeague calls refunded keeps counting until the players contract marks its hash refunded', async () => {
  const p = await paid()
  p.rig.answer = says(ALREADY)
  await p.retry()
  assert.equal(p.m.store.pending(0).length, 0, 'the answer is final: FoxLeague is not asked again')
  assert.equal(p.counts(), 1, 'credited on FoxLeague\'s word alone')
  assert.match(p.told.join(' '), /keeps counting/)
  assert.equal(await p.tick(), 0, 'still open on the chain: still counted')
  assert.equal(p.counts(), 1)
  p.rig.mark = () => REFUNDED
  const before = p.m.store.spentUsd(0, { category: 'play', dryRun: false })
  assert.equal(await p.tick(), 1, 'a refund that came late is credited at a later tick')
  assert.equal(p.counts(), 0)
  const gas = p.m.store.spentUsd(0, { category: 'play', dryRun: false })
  assert.ok(gas > 0 && gas < before, 'the gas stays counted')
  assert.equal(await p.tick(), 0, 'and credited once')
  assert.equal(p.rig.asked, 3, 'nothing more to ask')
})

test('SEC-16: a mark that cannot be read is unknown, not refunded', async () => {
  const unread: (() => string[])[] = [() => [], () => ['Aw=='], () => ['AAI='], () => ['Ag==', 'Ag=='], () => { throw new Error('gateway 502') }]
  for (const mark of unread) {
    const p = await paid()
    p.rig.answer = says(ALREADY)
    p.rig.mark = mark
    await p.retry()
    assert.equal(await p.tick(), 0)
    assert.equal(p.counts(), 1, `credited on an unread mark: ${mark}`)
    p.rig.mark = () => REFUNDED
    assert.equal(await p.tick(), 1, 'asked again')
  }
  const blind = await paid()
  blind.rig.answer = says(ALREADY)
  await blind.retry(0, undefined)
  assert.equal(blind.counts(), 1, 'no chain to ask proves nothing')
})

test('SEC-16: a payment in the hands of FoxLeague\'s support, or whose refund has not landed, is credited once the chain shows it back', async () => {
  for (const words of [
    'This payment is being refunded: the money has not been returned yet. It cannot be used for a purchase; if it does not arrive, contact support.',
    'Our support team is handling this payment and will return it to you, so it cannot be used here.',
  ]) {
    const p = await paid()
    p.rig.answer = says(words)
    await p.retry()
    assert.equal(p.counts(), 1, words)
    p.rig.mark = () => REFUNDED
    assert.equal(await p.tick(), 1, words)
  }
})

test('SEC-16: a payment given up on is credited once the chain shows it back, but never a condition recovery, which can come back in part', async () => {
  const pack = await paid()
  await pack.retry(61)
  assert.equal(pack.m.store.pending(0).length, 0, 'given up')
  assert.equal(pack.counts(), 1)
  pack.rig.mark = () => REFUNDED
  assert.equal(await pack.tick(61), 1, 'FoxLeague\'s net returned it whole')
  const recovery = await paid({ type: 'buy', product: 'condition_recovery', player_nonces: [1] })
  await recovery.retry(61)
  recovery.rig.mark = () => REFUNDED
  assert.equal(await recovery.tick(61), 0)
  assert.equal(recovery.counts(), 1, 'the same mark stands for the part not applied')
})

test('SEC-16: an organizer payment FoxLeague calls refunded waits for the same mark', async () => {
  const cup = parseAction({ type: 'create_tournament', title: 'Autumn Cup', format: 'round_robin', tier: 'silver', max_teams: 4, min_teams: 3, entry_fee_foxsy: 1000, starts_in_hours: 98, registration_closes_minutes_before: 60, round_interval_minutes: 30, ovr_max: 20 })
  const run = async (mark: string[]) => {
    const rig = { mark }
    const query = async (_sc: string, fn: string) => (fn === 'getShopPaymentSettled' ? rig.mark : [])
    const m = setup({
      chain: { query, send: async () => HASH },
      fox: {
        bestXiOvr: async () => ({ best_xi_ovr: 20 }),
        organizerFeeQuote: async () => ({ owed: true, games: 6, private_fee_foxsy: 0, deposit_foxsy: 150, total_foxsy: 150, grace_minutes: 60, no_free_cancel: false }),
        createTournament: async (_w: unknown, body: Record<string, unknown>) => {
          throw body.organizer_fee_tx_hash ? new ApiRefusal('This payment was already refunded and cannot be used for a tournament.') : new ApiRefusal('This tournament needs a payment of 150 FOXSY from its organizer before it is created.', 'organizer_fee_required')
        },
      },
    })
    const s = snapshot()
    s.config!.organizer_fees = { live: true, live_from: '2026-11-09T14:00:00Z', private_match_fee_foxsy: 0, calendar_deposit_per_match_foxsy: 25, calendar_deposit_min_foxsy: 0, calendar_deposit_grace_minutes: 60 }
    const [r] = await withLive(m.store, () => m.exec.run(m.agent(), liveWallet, s, [{ action: cup, reason: '' }]))
    const counts = () => m.store.openSpend(0, 'shop:organizer_fee', false).length
    return { rig, r: r!, counts, held: m.store.pending(0).length, tick: () => creditRefunds({ store: m.store, chain: { query, esdts: async () => [] } as never }, m.agent(), false) }
  }
  const late = await run(OPEN)
  assert.equal(late.held, 0, 'the next create pays again')
  assert.equal(late.counts(), 1, `credited on FoxLeague's word alone: ${late.r.summary}`)
  assert.match(late.r.summary, /keeps counting/)
  late.rig.mark = REFUNDED
  assert.equal(await late.tick(), 1)
  assert.equal(late.counts(), 0)
  const now = await run(REFUNDED)
  assert.equal(now.counts(), 0, now.r.summary)
  assert.doesNotMatch(now.r.summary, /keeps counting/)
})

test('SEC-16 control: a refund the chain already shows is credited at once; a payment the chain marks used is never credited nor asked again', async () => {
  const back = await paid()
  back.rig.answer = says(ALREADY)
  back.rig.mark = () => REFUNDED
  await back.retry()
  assert.equal(back.counts(), 0)
  assert.match(back.told.join(' '), /no longer counts/)
  const used = await paid()
  used.rig.answer = says(ALREADY)
  used.rig.mark = () => USED
  await used.retry()
  assert.equal(await used.tick(), 0)
  assert.equal(used.counts(), 1)
  assert.equal(used.rig.asked, 1, 'a mark never changes')
  // Delivered: whatever the mark, FoxLeague gave the product.
  const delivered = await paid()
  delivered.rig.answer = () => ({ message: 'ok' })
  delivered.rig.mark = () => REFUNDED
  await delivered.retry()
  assert.equal(await delivered.tick(), 0)
  assert.equal(delivered.counts(), 1)
})

test('SEC-16: a refund no mark ever shows is asked about for 31 days, when no cap counts the payment any more', async () => {
  const p = await paid()
  p.rig.answer = says(ALREADY)
  await p.retry()
  await p.tick(30 * 24 * 60)
  const asked = p.rig.asked
  assert.ok(asked >= 2, 'asked while the month may still count it')
  await p.tick(32 * 24 * 60)
  await p.tick(32 * 24 * 60)
  assert.equal(p.rig.asked, asked, 'no longer asked')
})

test('SEC-16: the service asks the players contract when its retry hears of a refund', async (t) => {
  const { Service } = await import('../../src/service.ts')
  const dataDir = mkdtempSync(join(tmpdir(), 'foxagent-sec16-'))
  t.after(() => rmSync(dataDir, { recursive: true, force: true })) // R134T-1
  const svc = new Service({
    mnemonic: 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about', dataDir,
    gatewayUrl: 'http://127.0.0.1:9', apiUrl: 'http://127.0.0.1:9', foxleagueUrl: 'http://127.0.0.1:9', gatewayRps: 5, apiRps: 1, foxleagueRps: 5,
    anthropicApiKey: undefined, model: 'claude-sonnet-5', telegramToken: undefined, telegramChatId: undefined, isServer: false, defaultDryRun: true, maxAgents: 5,
  } as Config)
  const s = svc as unknown as Record<string, unknown>
  svc.ensureAgents()
  const BACK = 'b2'.repeat(32)
  s.fox = { shopConfirm: says(ALREADY) }
  s.chain = { query: async (_sc: string, _fn: string, [hash]: string[]) => (hash === BACK ? REFUNDED : OPEN) }
  for (const hash of [HASH, BACK]) {
    svc.store.recordSpend({ agentIndex: 0, at: new Date(), gameDay: 'd', category: 'play', action: 'shop:common_pack', foxsyAtomic: wholeToAtomic(2500), egldAtomic: 0n, usd: 5.6, txHash: hash, dryRun: false })
    svc.store.addPending(hash, 0, 'shop', { product: 'common_pack' })
  }
  try {
    await (svc as unknown as { retryPending: (a: unknown) => Promise<void> }).retryPending(svc.store.agent(0))
    assert.deepEqual(svc.store.openSpend(0, 'shop:', false).map(r => r.txHash), [HASH], 'only the refund the chain shows is credited')
  } finally {
    await svc.stop()
  }
})
