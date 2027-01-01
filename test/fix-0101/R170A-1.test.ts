// R170A-1 (low, the agent review of PR #170): OWNER-JOIN-2 puts what the skipped field check read at the end of the
// answer and the log's line of the owner's own join, but only where the join path itself answers. A join that throws
// after the rules let it through (the free seat FoxLeague refuses, a stop or a halted chain right before the signature, a
// broadcast with no answer) is answered by the outer catch of the executor, which left the note out: the owner was not
// told that the check was skipped, nor did the log. The note is all that changes: the status, the cost, the hash, the
// booking and the pending payment stay as they were.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ApiRefusal } from '../../src/foxleague/api.ts'
import type { TournamentDetail } from '../../src/foxleague/types.ts'
import type { Store } from '../../src/store/db.ts'
import { dryWallet, liveWallet, rivalSquad, setup, snapshot, tournament, withLive } from '../fixtures.ts'

const ID = 7854
const NOTE = "; the field check was skipped for the owner's own join: 4 seated teams are clearly stronger ("
const seated = [501, 502, 503, 504].map(id => ({ user_id: id, wallet_address: `erd1seat${id}` }))
const cup = (more: Record<string, unknown> = {}) => ({
  ...(tournament(ID, { tier: 'bronze', format: 'round_robin', is_private: true, max_teams: 8, min_teams: 4, entry_fee_foxsy: 100, round_interval_minutes: 60, ...more }, seated) as object),
  user_can_join_private: true,
}) as unknown as TournamentDetail
const free = { tournament: async () => cup({ entry_fee_foxsy: 0 }) }

type Over = { chain?: Record<string, unknown>; fox?: Record<string, unknown>; stat?: number }
/** An executor over T7854 with four seated teams at `stat` a stat (ours are 20; 25 reads clearly stronger); `run` sends the owner's join or the agent's. */
function world({ chain = {}, fox = {}, stat = 25 }: Over = {}) {
  const sent: unknown[] = []
  const m = setup({
    chain: { send: async (tx: unknown) => (sent.push(tx), 'hash1'), ...chain },
    fox: { tournament: async () => cup(), user: async () => ({ elo_rating: stat > 20 ? 1300 : 1190 }), ...rivalSquad(stat), joinTournament: async () => ({}), ...fox },
  })
  const run = async (wallet = liveWallet, byOwner = true) => {
    const [r] = await m.exec.run(m.agent(), wallet, snapshot(), [{ action: { type: 'join_tournament', tournament_id: ID }, reason: '', ...(byOwner ? { byOwner: true as const } : {}) }])
    return r!
  }
  const row = () => m.store.activity(0, 1)[0]!
  return { ...m, sent, run, row }
}
/** The rows booked and the hash each carries: the entry and its gas are one row each. */
const booked = (store: Store) => (store.db.prepare('SELECT action, tx_hash AS hash FROM spend ORDER BY id').all() as { action: string; hash: string | null }[]).map(r => [r.action, r.hash])
const times = (text: string) => text.split(NOTE).length - 1
const flags = (detail: string | null) => {
  const { sent, untouched, byOwner } = JSON.parse(detail ?? '{}') as Record<string, unknown>
  return { sent, untouched, byOwner }
}

test('R170A-1 FoxLeague refuses the owner\'s free seat: the answer and the log say that the field check was skipped', async () => {
  const w = world({ fox: { ...free, joinTournament: async () => { throw new ApiRefusal('Registration is closed') } } })
  await withLive(w.store, async () => {
    const r = await w.run()
    assert.deepEqual([r.status, r.costUsd, r.txHash, r.sent], ['error', 0, undefined, undefined])
    assert.ok(r.summary.includes(`: refused by FoxLeague: Registration is closed${NOTE}`), r.summary)
    assert.equal(times(r.summary), 1)
    assert.equal(w.row().summary, r.summary)
    // FoxLeague was asked: the row is no "untouched" one.
    assert.deepEqual(flags(w.row().detail), { sent: undefined, untouched: undefined, byOwner: true })
  })
})

// Before the booking (the kill switch turned on while the rival teams are read) and after it (while the nonce is read).
for (const [when, at] of [['before the booking', 'rivals'], ['right before the signature', 'nonce']] as const) {
  test(`R170A-1 a stop ${when}: the note is there, nothing is signed and nothing stays booked`, async () => {
    let stop = () => undefined as void
    const w = world({
      chain: at === 'nonce' ? { account: async () => (stop(), { nonce: 1, balance: 10n ** 19n }) } : {},
      fox: at === 'rivals' ? { user: async () => (stop(), { elo_rating: 1300 }) } : {},
    })
    stop = () => w.store.setKillSwitch(true)
    await withLive(w.store, async () => {
      const r = await w.run()
      assert.deepEqual([r.status, r.costUsd, r.txHash, r.sent], ['error', 0, undefined, undefined])
      assert.ok(r.summary.includes(`: the kill switch was turned on before signing: nothing sent${NOTE}`), r.summary)
      assert.equal(times(r.summary), 1)
      assert.equal(w.row().summary, r.summary)
      assert.deepEqual(flags(w.row().detail), { sent: undefined, untouched: true, byOwner: true })
    })
    assert.deepEqual([w.sent.length, booked(w.store), w.store.pending(0)], [0, [], []])
  })
}

test('R170A-1 a chain that halts right before the signature: the note is there, nothing is signed and the booking goes', async () => {
  let halted = false
  const w = world({ chain: {
    account: async () => (halted = true, { nonce: 1, balance: 10n ** 19n }),
    newestBlockMs: async () => Date.now() - (halted ? 6 * 3600_000 : 400),
  } })
  await withLive(w.store, async () => {
    const r = await w.run()
    assert.deepEqual([r.status, r.costUsd, r.txHash, r.sent], ['error', 0, undefined, undefined])
    assert.match(r.summary, /has produced no block since .*: nothing is signed, the next plan tries again; the field check was skipped/)
    assert.equal(times(r.summary), 1)
    assert.equal(w.row().summary, r.summary)
  })
  assert.deepEqual([w.sent.length, booked(w.store), w.store.pending(0)], [0, [], []])
})

test('R170A-1 a broadcast with no answer: the note is there, the payment stays booked and pending under its hash', async () => {
  const w = world({ chain: { send: async () => { throw new Error('gateway: no answer') } } })
  await withLive(w.store, async () => {
    const r = await w.run()
    assert.deepEqual([r.status, r.costUsd, r.sent], ['error', 0, true])
    assert.ok(r.summary.includes(`: gateway: no answer${NOTE}`), r.summary)
    assert.equal(times(r.summary), 1)
    assert.equal(w.row().summary, r.summary)
    assert.deepEqual(flags(w.row().detail), { sent: true, untouched: undefined, byOwner: true })
    const [kept] = w.store.pending(0)
    assert.match(r.txHash ?? '', /^[0-9a-f]{64}$/)
    assert.deepEqual([kept!.hash, kept!.kind], [r.txHash, 'join'])
    assert.equal(w.row().txHash, r.txHash)
    assert.deepEqual(booked(w.store), [['join:7854', r.txHash], ['', r.txHash]])
  })
})

test('R170A-1 a dry run whose simulation could not be asked: the note is there', async () => {
  const w = world({ chain: { simulate: async () => { throw new Error('gateway: no answer') } } })
  const r = await w.run(dryWallet)
  assert.deepEqual([r.status, r.costUsd], ['error', 0])
  assert.ok(r.summary.includes(`: gateway: no answer${NOTE}`), r.summary)
  assert.equal(w.row().summary, r.summary)
})

test('R170A-1 guard: where the join path answers itself the note stays once', async () => {
  const cases: [string, string, Over][] = [
    ['seated', 'confirmed', {}],
    ['seated free', 'confirmed', { fox: free }],
    ['reverted', 'failed', { chain: { waitForOutcome: async () => ({ kind: 'failed', reason: 'x' }) } }],
    ['paid and not seated', 'error', { fox: { joinTournament: async () => { throw new ApiRefusal('Registration is closed') } } }],
  ]
  for (const [what, status, over] of cases) {
    const w = world(over)
    await withLive(w.store, async () => {
      const r = await w.run()
      assert.equal(r.status, status, `${what}: ${r.summary}`)
      assert.equal(times(r.summary), 1, `${what}: ${r.summary}`)
      assert.equal(w.row().summary, r.summary, what)
    })
  }
})

test('R170A-1 guard: nothing is added to a join that throws when no check was skipped, the agent\'s or the owner\'s', async () => {
  for (const byOwner of [false, true]) {
    const w = world({ stat: 20, fox: { ...free, joinTournament: async () => { throw new ApiRefusal('Registration is closed') } } })
    await withLive(w.store, async () => {
      const r = await w.run(liveWallet, byOwner)
      assert.equal(r.status, 'error', r.summary)
      assert.match(r.summary, /: refused by FoxLeague: Registration is closed$/)
    })
  }
})
