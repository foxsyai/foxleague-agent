// SEC-12 (audit 2026-12-20, F-c4b35e3507): the retry of a paid seat took "already", "refunded", "not open for
// registration" or "deadline has passed" anywhere in a refusal as FoxLeague's final word about the payment. A refusal can
// quote a title another player wrote: a tournament called "Entry refunded" ended the retries, the warning of a payment
// given up on and the guard against paying the same seat twice. FoxLeague's own answers start with their words
// (docs/FOXLEAGUE-INTEGRATION.md 10.4).

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ABANDON_AFTER_MIN, retryPendingPayments } from '../../src/executor/pending.ts'
import { ApiRefusal } from '../../src/foxleague/api.ts'
import { dryWallet, setup } from '../fixtures.ts'

/** A paid seat whose retry is refused with these words, `ageMin` minutes after the payment. */
async function retryRefusedWith(words: string, ageMin = 5) {
  const { store } = setup()
  store.addPending('hseat', 0, 'join', { tournamentId: 5 })
  const alerts: string[] = []
  const fox = { joinTournament: async () => { throw new ApiRefusal(words, undefined, undefined, 400) }, shopConfirm: async () => assert.fail('no shop payment here') }
  await retryPendingPayments({ store, fox: fox as never, notify: () => undefined, alert: t => alerts.push(t) }, 0, dryWallet, Date.now() + ageMin * 60_000)
  return { pending: store.pending(0).length, alerts }
}

test('SEC-12: a refusal that quotes a rival title is no final answer about the paid seat: it is asked again, and said when given up on', async () => {
  // Stand-ins built from the fragment the integration notes give ("still in <title>"); the full sentence is not in them.
  for (const title of ['We are already the best', 'Entry refunded', 'Cup not open for registration', 'The deadline has passed Cup', 'You are already in this tournament']) {
    const said = `Your team is still in ${title}`
    assert.equal((await retryRefusedWith(said)).pending, 1, `a word of a rival's title settled the payment: ${said}`)
    const old = await retryRefusedWith(said, ABANDON_AFTER_MIN + 1)
    assert.equal(old.alerts.length, 1, 'a payment given up on is said to the owner')
  }
})

test('SEC-12 control: every final answer FoxLeague gives for a seat\'s hash still settles it at once', async () => {
  for (const said of [
    'Tournament is not open for registration (status: in_progress)',
    'Registration deadline has passed',
    'You are already in this tournament',
    'You already have an active 1v1. Finish it or cancel it first.',
    'Transaction was rejected on chain (Already joined this tournament) and refunded \u2014 tournament entry not confirmed',
    'This entry payment was already used to join. If you left the tournament, pay again to rejoin.',
    'This entry payment was refunded (you left this tournament). Pay again to rejoin.',
  ]) {
    const r = await retryRefusedWith(said)
    assert.equal(r.pending, 0, said)
    assert.deepEqual(r.alerts, [], said)
  }
})
