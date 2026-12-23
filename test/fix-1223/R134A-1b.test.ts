// R134A-1b (review of PR #134, 2026-12-23): an organizer payment with a private fee comes back without it. FoxLeague
// keeps the private fee of the games played and gives the deposit back under the same mark 02 of the players contract
// (docs/FOXLEAGUE-INTEGRATION.md 12.1: the mark says no amount). A create refused with "already refunded" and the mark 02
// took the whole payment, fee included, out of the caps. As R134A-1: only a payment that is its deposit alone (a private
// fee of 0, as FoxLeague's quote said at the payment) is credited on the mark; one with a fee, or a fee not on record,
// keeps counting.

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseAction } from '../../src/executor/actions.ts'
import { creditRefunds } from '../../src/executor/refunds.ts'
import { ApiRefusal } from '../../src/foxleague/api.ts'
import { wholeToAtomic } from '../../src/util/encoding.ts'
import { liveWallet, setup, snapshot, withLive } from '../fixtures.ts'
import { HASH, OPEN, REFUNDED } from './shop-paid.ts'

const cup = (invites: boolean) => parseAction({
  type: 'create_tournament', title: 'Autumn Cup', format: 'round_robin', tier: 'silver', max_teams: 4, min_teams: 3, entry_fee_foxsy: 1000,
  starts_in_hours: 98, registration_closes_minutes_before: 60, round_interval_minutes: 30, ...(invites ? { invite_user_ids: [201, 202, 203] } : { ovr_max: 20 }),
})

/**
 * A create FoxLeague refuses with "already refunded" once it carries the organizer payment; `privateFee` is the quote's.
 * With `held` the payment was made before (its pending row holds this payload) and the create uses it.
 */
async function run(o: { privateFee: number; mark: string[]; invites?: boolean; held?: object }) {
  const rig = { mark: o.mark }
  const query = async (_sc: string, fn: string) => (fn === 'getShopPaymentSettled' ? rig.mark : [])
  const m = setup({
    chain: { query, send: async () => (o.held ? assert.fail('the payment held is used, none made') : HASH) },
    fox: {
      bestXiOvr: async () => ({ best_xi_ovr: 20 }),
      organizerFeeQuote: async () => ({ owed: true, games: 6, private_fee_foxsy: o.privateFee, deposit_foxsy: 150, total_foxsy: 150 + o.privateFee, grace_minutes: 60, no_free_cancel: false }),
      createTournament: async (_w: unknown, body: Record<string, unknown>) => {
        throw body.organizer_fee_tx_hash ? new ApiRefusal('This payment was already refunded and cannot be used for a tournament.') : new ApiRefusal(`This tournament needs a payment of ${150 + o.privateFee} FOXSY from its organizer before it is created.`, 'organizer_fee_required')
      },
    },
  })
  if (o.held) {
    m.store.recordSpend({ agentIndex: 0, at: new Date(), gameDay: 'd', category: 'play', action: 'shop:organizer_fee', foxsyAtomic: wholeToAtomic(150 + o.privateFee), egldAtomic: 0n, usd: 0.4, txHash: HASH, dryRun: false })
    m.store.addPending(HASH, 0, 'organizer_fee', o.held)
  }
  const s = snapshot()
  s.config!.organizer_fees = { live: true, live_from: '2026-11-09T14:00:00Z', private_match_fee_foxsy: o.privateFee ? 25 : 0, calendar_deposit_per_match_foxsy: 25, calendar_deposit_min_foxsy: 0, calendar_deposit_grace_minutes: 60 }
  s.config!.private_tournament_prize_split = { first: 40, second: 25, third: 15, platform_fee_percent: 20 } as never
  const [r] = await withLive(m.store, () => m.exec.run(m.agent(), liveWallet, s, [{ action: cup(o.invites ?? true), reason: '' }]))
  assert.match(r!.summary, /cannot be used/, `the create did not reach FoxLeague's answer: ${r!.summary}`)
  const counts = () => m.store.openSpend(0, 'shop:organizer_fee', false).length
  return { rig, r: r!, counts, tick: () => creditRefunds({ store: m.store, chain: { query, esdts: async () => [] } as never }, m.agent(), false) }
}

test('R134A-1b: a private tournament\'s organizer payment with a fee keeps counting when the mark is 02, which says no amount', async () => {
  const now = await run({ privateFee: 50, mark: REFUNDED })
  assert.equal(now.counts(), 1, `credited whole, private fee included: ${now.r.summary}`)
  assert.match(now.r.summary, /keeps counting/)
  const late = await run({ privateFee: 50, mark: OPEN })
  late.rig.mark = REFUNDED
  assert.equal(await late.tick(), 0, 'credited whole at a later tick')
  assert.equal(late.counts(), 1)
})

test('R134A-1b control: a payment that is its deposit alone is credited on the mark 02, private or public', async () => {
  for (const invites of [true, false]) {
    const now = await run({ privateFee: 0, mark: REFUNDED, invites })
    assert.equal(now.counts(), 0, now.r.summary)
    const late = await run({ privateFee: 0, mark: OPEN, invites })
    late.rig.mark = REFUNDED
    assert.equal(await late.tick(), 1)
  }
})

test('R134A-1b: a payment held from before whose row does not say its private fee keeps counting under the mark 02', async () => {
  const old = await run({ privateFee: 0, mark: REFUNDED, held: { total: 150 } })
  assert.equal(old.counts(), 1, `credited with its private fee unknown: ${old.r.summary}`)
  const zero = await run({ privateFee: 0, mark: REFUNDED, held: { total: 150, private_fee: 0 } })
  assert.equal(zero.counts(), 0, zero.r.summary)
})
