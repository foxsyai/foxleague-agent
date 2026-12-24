// SYNC-10: FoxLeague's manual of the evening of 23 Dec 2026 (main 432a25f65, promoted with #955). The agents' copy was
// that morning's (248a54db4); one page changed, Champions FoxLeague, one of the 16 the agents take in. What changed is
// what FoxLeague posts in its Telegram group, no rule: the posts of leg 2 of a tie show leg 1's result and its result
// names the team that goes through.
//   SYNC10-1  the agents' manual, its page record and the route record are FoxLeague's main of that evening; every page
//             is decided; no route the agent calls came, went or changed its shape.
//   SYNC10-2  guard: FoxLeague's new answer to a second join of a wallet that is still running ("Your join is still
//             being confirmed", with the code tx_pending) is one the agent asks again with the same payment, by the code
//             and not by its words.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { ApiRefusal } from '../../src/foxleague/api.ts'
import { API_RECORD_FILE } from '../../src/foxleague/api-routes.ts'
import { MANUAL_FILE, RECORD_FILE } from '../../src/strategist/manual-watch.ts'
import { undecidedPages } from '../../src/strategist/manual.ts'
import { retryPendingPayments } from '../../src/executor/pending.ts'
import { Store } from '../../src/store/db.ts'
import { ADDR, dryWallet } from '../fixtures.ts'

test('SYNC10-1 the agents\' manual and the route record are FoxLeague\'s main of the evening of 23 Dec (432a25f65); every page is decided', () => {
  const manual = readFileSync(MANUAL_FILE, 'utf8')
  assert.match(manual.split('\n', 3).join('\n'), / main at 432a25f65 2026-12-23\./)
  assert.match(manual, /The posts of leg 2 of a knockout tie also show leg 1's result, once its broadcast has ended\. The result of leg 2 names the team that goes through/)
  assert.deepEqual(undecidedPages(['mechanics/champions-foxleague.mdx']), [])
  const record = JSON.parse(readFileSync(RECORD_FILE, 'utf8')) as { synced: string; pages: Record<string, string> }
  assert.equal(record.synced, '432a25f65 2026-12-23')
  assert.equal(Object.keys(record.pages).length, 16, 'the same 16 pages are taken in')
  const shapes = JSON.parse(readFileSync(API_RECORD_FILE, 'utf8')) as { synced: string; routes: Record<string, string | null> }
  assert.equal(shapes.synced, '432a25f65 2026-12-23')
  assert.equal(Object.keys(shapes.routes).length, 56, 'no route the agent calls came or went')
})

test('SYNC10-2 guard: a paid seat told "Your join is still being confirmed" is kept and asked again with the same payment', async () => {
  const store = new Store('', ':memory:')
  store.addAgent(0, ADDR)
  store.addPending('hseat', 0, 'join', { tournamentId: 555 })
  const asked: (string | undefined)[] = []
  const fox = {
    shopConfirm: async () => assert.fail('no shop payment waits'),
    joinTournament: async (_w: unknown, _id: number, hash?: string) => {
      asked.push(hash)
      if (asked.length === 1) throw new ApiRefusal('Your join is still being confirmed. Please try again shortly', 'tx_pending')
      return { participant_id: 1 }
    },
  }
  const later = (minutes: number) => retryPendingPayments({ store, fox: fox as never, notify: () => undefined }, 0, dryWallet, Date.now() + minutes * 60_000)
  await later(5)
  assert.equal(store.pending(0).length, 1, 'the payment still waits for its seat')
  await later(10)
  assert.deepEqual(asked, ['hseat', 'hseat'], 'asked again with the same payment')
  assert.equal(store.pending(0).length, 0, 'seated')
})
