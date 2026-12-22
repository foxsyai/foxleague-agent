// SEC-10 (audit 2026-12-20, F-4d176d817e): the mode was read once, at the start of an action, so Back to dry run or the
// agent's removal while a live action was being prepared did not stop its next signature: the payment left all the same.

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseAction } from '../../src/executor/actions.ts'
import { ApiRefusal } from '../../src/foxleague/api.ts'
import type { Store } from '../../src/store/db.ts'
import { wholeToAtomic } from '../../src/util/encoding.ts'
import { liveWallet, setup as baseSetup, snapshot, tournament, withLive } from '../fixtures.ts'

/**
 * A public tournament the agent creates carries a top, its best XI OVR rounded up (CREATE-TOP, 22 Dec 2026), read right
 * before the create: the fixture's eleven plays at 20, which a test that reads its own still overrides.
 */
const setup = (over: Parameters<typeof baseSetup>[0] = {}) => baseSetup({ ...over, fox: { bestXiOvr: async () => ({ best_xi_ovr: 20 }), ...over.fox } })

const JOIN = [{ action: { type: 'join_tournament', tournament_id: 570 } as const, reason: '' }]

/** A paid join during which `change` happens after the checks and the booking, right before the signature. */
async function joinWhile(change: (store: Store) => void) {
  let signed = 0
  const m = setup({
    fox: { tournament: async () => tournament(570), joinTournament: async () => ({ participant_id: 1 }) },
    chain: { account: async () => { change(m.store); return { nonce: 1, balance: wholeToAtomic(10) } } },
  })
  const agent = m.agent
  let r: Awaited<ReturnType<typeof m.exec.run>>[number] | undefined
  await withLive(m.store, async () => {
    ;[r] = await m.exec.run(agent(), { ...liveWallet, signTransaction: () => void signed++ }, snapshot(), JOIN)
  })
  return { m, r: r!, signed }
}

test('SEC-10: Back to dry run while a live payment is being prepared stops it before its signature', async () => {
  const { m, r, signed } = await joinWhile(store => store.setLiveMode(false))
  assert.equal(signed, 0, `the owner went back to dry run and the payment was signed all the same: ${r.summary}`)
  assert.equal(r.status, 'error', r.summary)
  assert.match(r.summary, /went back to dry run before signing: nothing sent/)
  assert.equal(m.store.openSpend(0, 'join:', false).length, 0, 'a seat never signed is not counted')
  assert.equal(m.store.pending(0).length, 0, 'and nothing waits to be confirmed')
})

test('SEC-10: an agent removed while its payment is being prepared signs nothing: a missing row is no "not paused"', async () => {
  const { r, signed } = await joinWhile(store => {
    ;(store as unknown as { db: { prepare(q: string): { run(): void } } }).db.prepare("UPDATE agents SET removed_at = '2026-12-20T00:00:00.000Z' WHERE idx = 0").run()
  })
  assert.equal(signed, 0, `the agent is gone and its payment was signed all the same: ${r.summary}`)
  assert.match(r.summary, /the agent was removed before signing: nothing sent/)
})

test('SEC-10 control: with the mode unchanged the payment is signed once and the seat taken', async () => {
  const { r, signed } = await joinWhile(() => undefined)
  assert.equal(signed, 1)
  assert.equal(r.status, 'confirmed', r.summary)
})

// ---- the organizer payment, then the create, then the seat: as the kill switch and a pause behave there (R52A-M2) ----

const LIVE_FEES = { live: true, live_from: '2026-11-09T14:00:00Z', private_match_fee_foxsy: 0, calendar_deposit_per_match_foxsy: 25, calendar_deposit_min_foxsy: 0, calendar_deposit_grace_minutes: 60 }
const OWED = { owed: true, games: 6, private_fee_foxsy: 0, deposit_foxsy: 150, total_foxsy: 150, grace_minutes: 60, no_free_cancel: false }
const CUP = parseAction({ type: 'create_tournament', title: 'Winter Cup', format: 'round_robin', tier: 'silver', max_teams: 4, min_teams: 3, entry_fee_foxsy: 1000, starts_in_hours: 120, registration_closes_minutes_before: 60, round_interval_minutes: 30, ovr_max: 20 })

async function createWhile(at: 'organizer payment' | 'create') {
  const withHash: unknown[] = []
  let sends = 0
  const m = setup({
    fox: {
      organizerFeeQuote: async () => OWED,
      createTournament: async (_w: unknown, body: Record<string, unknown>) => {
        if (!body.organizer_fee_tx_hash) throw new ApiRefusal('This tournament needs a payment of 150 FOXSY from its organizer before it is created.', 'organizer_fee_required')
        withHash.push(body.organizer_fee_tx_hash)
        if (at === 'create') m.store.setLiveMode(false)
        return { id: 55 }
      },
      tournament: async () => tournament(55),
      joinTournament: async () => assert.fail('the seat is never asked for'),
    },
    chain: {
      send: async () => {
        sends++
        if (at === 'organizer payment') m.store.setLiveMode(false)
        return 'hashO'
      },
    },
  })
  const s = snapshot()
  s.config!.organizer_fees = LIVE_FEES
  let r: Awaited<ReturnType<typeof m.exec.run>>[number] | undefined
  await withLive(m.store, async () => {
    ;[r] = await m.exec.run(m.agent(), liveWallet, s, [{ action: CUP, reason: '' }])
  })
  return { m, r: r!, sends, withHash }
}

test('SEC-10: Back to dry run while the organizer payment confirms: nothing is created, the payment is kept for the next create as under a pause', async () => {
  const { m, r, sends, withHash } = await createWhile('organizer payment')
  assert.equal(withHash.length, 0, 'no tournament is asked for in dry run')
  assert.equal(sends, 1, 'only the organizer payment, sent before the switch')
  assert.equal(r.status, 'error', r.summary)
  assert.match(r.summary, /organizer payment hashO made, nothing created \(the platform went back to dry run\)/)
  assert.equal(m.store.pending(0).filter(p => p.kind === 'organizer_fee').length, 1, 'the payment waits for the next create of this amount')
  assert.equal(m.store.openSpend(0, 'shop:organizer_fee', false).length, 1, 'the deposit sent stays counted')
  assert.equal(m.store.openSpend(0, 'join:', false).length, 0, 'the seat, never signed, is not counted')
})

test('SEC-10: Back to dry run while FoxLeague creates: the seat is not signed and the owner hears of the tournament, as under the kill switch', async () => {
  const { m, r, sends } = await createWhile('create')
  assert.equal(sends, 1, 'the seat payment is never signed')
  assert.equal(r.status, 'error', r.summary)
  assert.match(r.summary, /created T55 with organizer payment hashO, its seat not paid: the platform went back to dry run before the seat was signed/)
  assert.equal(m.store.openSpend(0, 'shop:organizer_fee', false).length, 1, 'the deposit stays counted')
  assert.equal(m.store.openSpend(0, 'join:', false).length, 0, 'the seat, never signed, is not counted')
  const [row] = m.store.activity(0, 1)
  assert.equal((JSON.parse(row!.detail ?? '{}') as { createdTournamentId?: number }).createdTournamentId, 55, 'the row keeps the tournament it made')
})
