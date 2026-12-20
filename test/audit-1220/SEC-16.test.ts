// SEC-16 (audit 2026-12-20, X-9b3a3ff44b): FoxLeague's "You have left the tournament." alone took the entry out of the
// daily cap and the monthly budget, whatever the tournaments contract still held: an answer without a refund behind it
// freed the same budget for the next payment. The entry now stops counting once the contract shows it gone.

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { creditRefunds } from '../../src/executor/refunds.ts'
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
