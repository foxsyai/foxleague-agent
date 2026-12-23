// R134A-2 (review of PR #134, 2026-12-23): after FoxLeague's "already refunded" the owner was told that the payment
// "keeps counting against the budget until the players contract shows the refund" in three cases, and only one of them
// is watched: the mark open or unread (the refund checks ask again at every tick). With the mark 01 (used) the row is
// closed and never credited, and with 02 but nothing of the payment still counting there is nothing to credit; in both
// the agent no longer looks. Each notice is now worded from what became of the row: credited, watching or closed.

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseAction } from '../../src/executor/actions.ts'
import { ApiRefusal } from '../../src/foxleague/api.ts'
import { liveWallet, setup, snapshot, withLive } from '../fixtures.ts'
import { ALREADY, HASH, OPEN, REFUNDED, USED, paid, says } from './shop-paid.ts'

const WATCHED = /until the players contract shows (?:the|its) refund/

test('R134A-2: a payment the players contract marks used is not said to be watched', async () => {
  const p = await paid()
  p.rig.answer = says(ALREADY)
  p.rig.mark = () => USED
  await p.retry()
  assert.equal(p.m.store.pending(0, 'refund_due').length, 0, 'closed: no tick asks about it again')
  assert.equal(p.counts(), 1)
  const said = p.told.join(' ')
  assert.doesNotMatch(said, WATCHED, 'the owner is told the agent waits for a refund it no longer looks for')
  assert.match(said, /keeps counting/)
  assert.match(said, /not looked for again/)
})

test('R134A-2: a refund the players contract shows with nothing of the payment still counting is not said to be watched', async () => {
  const p = await paid()
  for (const r of p.m.store.openSpend(0, 'shop:', false)) p.m.store.creditSpend(r.id)
  p.rig.answer = says(ALREADY)
  p.rig.mark = () => REFUNDED
  await p.retry()
  assert.equal(p.m.store.pending(0, 'refund_due').length, 0)
  const said = p.told.join(' ')
  assert.doesNotMatch(said, WATCHED)
  assert.match(said, /not looked for again/)
})

test('R134A-2 control: a mark still open is watched, and the owner is told so', async () => {
  const p = await paid()
  p.rig.answer = says(ALREADY)
  p.rig.mark = () => OPEN
  await p.retry()
  assert.equal(p.m.store.pending(0, 'refund_due').length, 1)
  assert.match(p.told.join(' '), WATCHED)
})

test('R134A-2: an organizer payment the players contract marks used is not said to be watched', async () => {
  const create = async (mark: string[]) => {
    const query = async (_sc: string, fn: string) => (fn === 'getShopPaymentSettled' ? mark : [])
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
    const cup = parseAction({ type: 'create_tournament', title: 'Autumn Cup', format: 'round_robin', tier: 'silver', max_teams: 4, min_teams: 3, entry_fee_foxsy: 1000, starts_in_hours: 98, registration_closes_minutes_before: 60, round_interval_minutes: 30, ovr_max: 20 })
    const [r] = await withLive(m.store, () => m.exec.run(m.agent(), liveWallet, s, [{ action: cup, reason: '' }]))
    assert.match(r!.summary, /cannot be used/, r!.summary)
    return { summary: r!.summary, watched: m.store.pending(0, 'refund_due').length }
  }
  const used = await create(USED)
  assert.equal(used.watched, 0)
  assert.doesNotMatch(used.summary, WATCHED)
  assert.match(used.summary, /not looked for again/)
  const open = await create(OPEN)
  assert.equal(open.watched, 1)
  assert.match(open.summary, WATCHED)
})
