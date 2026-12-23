// R148A-1 (agent review of PR #148, 2026-12-23): the private fee on a held organizer payment's row was the one of the
// create that paid, not of a create that later used it. A held payment goes with any create that owes the same total,
// whatever its split, so a public create's 150 (deposit 150, no private fee) could go with a private create owing a
// deposit of 75 and a private fee of 75. FoxLeague can then give the deposit back and keep the fee under the mark 02, and
// "already refunded" heard by that create or a later one credited the whole 150 because the row still said 0. The row now
// remembers every create it went with: one that owed a private fee or one whose fee could not be read makes it never
// whole again (R134A-1b).

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseAction } from '../../src/executor/actions.ts'
import { ApiRefusal } from '../../src/foxleague/api.ts'
import { wholeToAtomic } from '../../src/util/encoding.ts'
import { liveWallet, setup, snapshot, withLive } from '../fixtures.ts'
import { HASH, REFUNDED } from './shop-paid.ts'

const cup = (invites: boolean) => parseAction({
  type: 'create_tournament', title: 'Autumn Cup', format: 'round_robin', tier: 'silver', max_teams: 4, min_teams: 3, entry_fee_foxsy: 1000,
  starts_in_hours: 98, registration_closes_minutes_before: 60, round_interval_minutes: 30, ...(invites ? { invite_user_ids: [201, 202, 203] } : { ovr_max: 20 }),
})
const REFUSED = 'This payment was already refunded and cannot be used for a tournament.'

/** An agent holding an organizer payment of 150 whose row says `held`; each create is answered by `rig.answer`. */
function holding(held: object) {
  const rig = { privateFee: 0, answer: REFUSED }
  const m = setup({
    chain: { query: async (_sc: string, fn: string) => (fn === 'getShopPaymentSettled' ? REFUNDED : []), send: async () => assert.fail('the payment held is used, none made') },
    fox: {
      bestXiOvr: async () => ({ best_xi_ovr: 20 }),
      organizerFeeQuote: async () => ({ owed: true, games: 6, private_fee_foxsy: rig.privateFee, deposit_foxsy: 150 - rig.privateFee, total_foxsy: 150, grace_minutes: 60, no_free_cancel: false }),
      createTournament: async (_w: unknown, body: Record<string, unknown>) => {
        assert.equal(body.organizer_fee_tx_hash, HASH, 'the create goes with the payment held')
        throw new ApiRefusal(rig.answer)
      },
    },
  })
  m.store.recordSpend({ agentIndex: 0, at: new Date(), gameDay: 'd', category: 'play', action: 'shop:organizer_fee', foxsyAtomic: wholeToAtomic(150), egldAtomic: 0n, usd: 0.4, txHash: HASH, dryRun: false })
  m.store.addPending(HASH, 0, 'organizer_fee', held)
  const create = async (invites: boolean) => {
    const s = snapshot()
    s.config!.organizer_fees = { live: true, live_from: '2026-11-09T14:00:00Z', private_match_fee_foxsy: rig.privateFee ? 25 : 0, calendar_deposit_per_match_foxsy: 25, calendar_deposit_min_foxsy: 0, calendar_deposit_grace_minutes: 60 }
    s.config!.private_tournament_prize_split = { first: 40, second: 25, third: 15, platform_fee_percent: 20 } as never
    const [r] = await withLive(m.store, () => m.exec.run(m.agent(), liveWallet, s, [{ action: cup(invites), reason: '' }]))
    return r!.summary
  }
  return { rig, create, counts: () => m.store.openSpend(0, 'shop:organizer_fee', false).length, held: () => m.store.pending(0).length }
}

test('R148A-1: a payment held from a create without a private fee, used by one that owes a private fee, keeps counting under the mark 02', async () => {
  const a = holding({ total: 150, private_fee: 0 })
  a.rig.privateFee = 75
  const said = await a.create(true)
  assert.match(said, /cannot be used/, said)
  assert.equal(a.counts(), 1, `credited whole though the fee of 75 may never come back: ${said}`)
})

test('R148A-1: the row remembers it: a later create without a private fee that hears "already refunded" does not credit it either', async () => {
  const a = holding({ total: 150, private_fee: 0 })
  a.rig.privateFee = 75
  a.rig.answer = 'This time slot overlaps another tournament.'
  const first = await a.create(true)
  assert.match(first, /nothing created/, first)
  assert.equal(a.held(), 1, 'still held for the next create')
  a.rig.privateFee = 0
  a.rig.answer = REFUSED
  const second = await a.create(false)
  assert.match(second, /cannot be used/, second)
  assert.equal(a.counts(), 1, `credited whole after a create with a private fee went with it: ${second}`)
})

test('R148A-1 control: a payment that only ever went with creates without a private fee is credited under the mark 02', async () => {
  const a = holding({ total: 150, private_fee: 0 })
  a.rig.answer = 'This time slot overlaps another tournament.'
  await a.create(false)
  a.rig.answer = REFUSED
  await a.create(false)
  assert.equal(a.counts(), 0)
})
