// SEC-11 (audit 2026-12-20, F-7bea745ee1): after a paid seat, the words "already in this tournament" anywhere in
// FoxLeague's refusal were read as the seat. A join refusal can quote a title another player wrote (the League + Knockout
// gate's "still in <title>", docs/FOXLEAGUE-INTEGRATION.md 21): FoxLeague's own answer starts with its words.

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ApiRefusal } from '../../src/foxleague/api.ts'
import { liveWallet, setup, snapshot, tournament, withLive } from '../fixtures.ts'

/** A paid seat whose POST /join is refused with these words. */
async function joinRefusedWith(words: string) {
  const m = setup({
    fox: { tournament: async () => tournament(5), joinTournament: async () => { throw new ApiRefusal(words, undefined, undefined, 400) } },
    chain: { send: async () => 'hashseat' },
  })
  let r: Awaited<ReturnType<typeof m.exec.run>>[number] | undefined
  await withLive(m.store, async () => {
    ;[r] = await m.exec.run(m.agent(), liveWallet, snapshot(), [{ action: { type: 'join_tournament', tournament_id: 5 }, reason: '' }])
  })
  return { r: r!, pending: m.store.pending(0).filter(p => p.kind === 'join').length }
}

test('SEC-11: a join refusal that quotes a rival title with "already in this tournament" is no seat: the payment stays pending', async () => {
  // A stand-in built from the fragment the integration notes give; FoxLeague's full sentence is not in them.
  const { r, pending } = await joinRefusedWith('Your team is still in You are already in this tournament')
  assert.equal(r.status, 'error', `a rival's title was read as the seat: ${r.summary}`)
  assert.match(r.summary, /paid hashseat but not seated/)
  assert.equal(pending, 1, 'the hash is kept: the retry asks FoxLeague about it again')
})

test('SEC-11 control: FoxLeague\'s own answer for a seated wallet still settles the seat', async () => {
  const { r, pending } = await joinRefusedWith('You are already in this tournament')
  assert.equal(r.status, 'confirmed', r.summary)
  assert.equal(pending, 0)
})
