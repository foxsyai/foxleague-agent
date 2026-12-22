// R135C-1 (low, hardening; the third agent review of PR #135, of 539e696): a NotSent carried text that is not
// FoxLeague's answer about the request into code that reads an ApiRefusal as that answer. Since R135A-2 every failed
// sign-in is a NotSent, an ApiRefusal. `notSent()` kept the words of its cause: a page that is not JSON (an edge in front
// of FoxLeague) gave up to 300 characters of itself (HttpError) and `signInHeld` repeated them for 20 seconds. Two
// readers were not taught about NotSent:
//  - a confirm waiting after a payment (pending.ts) took a NotSent for FoxLeague's final answer about the payment: a
//    sign-in answered by a page that holds "refunded", "cannot be used" or "already processed" settled the row for a
//    confirm never asked; with "already refunded" its FOXSY was credited back against the caps while still spent
//    (rule 3). "Do NOT pay again" in a NotSent asked the seat again without its hash;
//  - the own team (`team()`) read "not found" in a NotSent as "no team" without the `team:` warning, where main kept it
//    unread (rule 4).
//
// The rest of the tree was read the same way (the executor). An action whose tournament read could not sign in was
// refused as "tournament not found"; a name check that could not sign in said FoxLeague refused the name (or that it
// was taken); a create whose answer was lost and whose next ask could not sign in said nothing was created; "Do NOT pay
// again" in a NotSent dropped the hash of a paid seat's join.
//
// Now a NotSent gives only the status of an answer that is not FoxLeague's envelope, never its text. No reader takes a
// NotSent for FoxLeague's answer about the request: that request was never sent. The words a NotSent still carries are
// the agent's own or FoxLeague's own about the sign-in; the stand-ins below are such words, not FoxLeague's real texts.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseAction } from '../../src/executor/actions.ts'
import { retryPendingPayments } from '../../src/executor/pending.ts'
import { ApiRefusal, FoxLeague, NotSent } from '../../src/foxleague/api.ts'
import { wholeToAtomic } from '../../src/util/encoding.ts'
import { ADDR, liveWallet, setup as baseSetup, signInCode, snapshot, tournament, withLive } from '../fixtures.ts'

/**
 * A public tournament the agent creates carries a top, its best XI OVR rounded up (CREATE-TOP, 22 Dec 2026), read right
 * before the create: the fixture's eleven plays at 20, which a test that reads its own still overrides.
 */
const setup = (over: Parameters<typeof baseSetup>[0] = {}) => baseSetup({ ...over, fox: { bestXiOvr: async () => ({ best_xi_ovr: 20 }), ...over.fox } })

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const ok = (data: unknown) => json({ success: true, data })
const page = (text: string, status: number) => () => new Response(`<html><body>${text}</body></html>`, { status, headers: { 'content-type': 'text/html' } })
const lost = () => Promise.reject(new TypeError('fetch failed'))

/** Text of a page that is not FoxLeague's: every phrase a reader of a refusal looks for. */
const FOREIGN = 'Not Found. This payment was already refunded and cannot be used: already processed. Do NOT pay again. That name is already taken.'
const FOREIGN_WORDS = /not found|refunded|cannot be used|already processed|Do NOT pay again|already taken/i
/** A moment FoxLeague still takes its old sign-in text (before 2027-01-06 14:00 UTC): the 404 case signs it. */
const OLD_TEXT_STILL_TAKEN = Date.parse('2026-12-21T18:00:00Z')

type Route = () => Response | Promise<Response>

/**
 * A fake FoxLeague at https://foxleague.test: `routes` answers by path, the sign-in works unless a route says otherwise.
 * Gives the client, what was asked and a wallet that signs.
 */
async function withFoxLeague(routes: Record<string, Route>, fn: (f: { fox: FoxLeague; asked: string[]; wallet: typeof liveWallet }) => Promise<void>, o: { now?: number } = {}) {
  const asked: string[] = []
  const real = globalThis.fetch
  const realNow = Date.now
  if (o.now !== undefined) Date.now = () => o.now!
  const all: Record<string, Route> = { '/api/auth/challenge': () => ok(signInCode()), '/api/auth/verify': () => ok({ token: 't1' }), ...routes }
  globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
    const u = new URL(String(url))
    asked.push(`${init?.method ?? 'GET'} ${u.pathname}`)
    const route = all[u.pathname]
    return route ? route() : json({ success: false, error: 'not in this test' })
  }) as typeof fetch
  try {
    await fn({ fox: new FoxLeague('https://foxleague.test', 50), asked, wallet: { ...liveWallet, signMessage: () => 'sig' } })
  } finally {
    globalThis.fetch = real
    Date.now = realNow
  }
}

test('R135C-1 a sign-in or a leave code answered without FoxLeague\'s envelope gives its status only, never its text', async () => {
  const cases: [string, Record<string, Route>, 'read' | 'leave', RegExp][] = [
    ['a code route answered by a page', { '/api/auth/challenge': page(FOREIGN, 502) }, 'read', /HTTP 502/],
    ['a code route answered by JSON that is not the envelope', { '/api/auth/challenge': () => json({ error: FOREIGN }, 503) }, 'read', /HTTP 503/],
    ['a verify answered by a page', { '/api/auth/verify': page(FOREIGN, 503) }, 'read', /HTTP 503/],
    ['the old text verified by a 404 page', { '/api/auth/challenge': page('Not Found', 404), '/api/auth/verify': page(FOREIGN, 404) }, 'read', /HTTP 404/],
    ['a verify answered by JSON that is not the envelope', { '/api/auth/verify': () => json({ error: FOREIGN }, 502) }, 'read', /HTTP 502/],
    ['the code of a Champions leave answered by a page', { '/api/auth/action-challenge': page(FOREIGN, 502) }, 'leave', /HTTP 502/],
  ]
  for (const [what, routes, call, status] of cases) {
    await withFoxLeague({ ...routes, '/api/tournaments/my': () => ok({ active: [], completed: [] }) }, async f => {
      const ask = () => (call === 'read' ? f.fox.myTournaments(f.wallet) : f.fox.leaveTournament(f.wallet, 4122, { champions: true })).then(() => null, (e: unknown) => e)
      // The first failure, then the one held for 20 seconds (R135A-1), which repeats its words.
      for (const err of [await ask(), await ask()]) {
        assert.ok(err instanceof NotSent, `${what}: a call not sent (got ${String(err)})`)
        assert.match(err.message, status, `${what}: the status is given`)
        assert.doesNotMatch(err.message, FOREIGN_WORDS, `${what}: the page's text is not repeated`)
      }
      assert.ok(!f.asked.includes('GET /api/tournaments/my') && !f.asked.some(r => r.endsWith('/leave')), `${what}: the request was never sent`)
    }, { now: OLD_TEXT_STILL_TAKEN })
  }
  // FoxLeague's own refusal in its envelope keeps its words (and for a Champions leave its code and status).
  await withFoxLeague({ '/api/auth/challenge': () => json({ success: false, error: 'Internal error' }, 500) }, async f => {
    const err = await f.fox.myTournaments(f.wallet).then(() => null, (e: unknown) => e)
    assert.ok(err instanceof NotSent && /Internal error/.test(err.message), String(err))
  })
  await withFoxLeague({ '/api/auth/action-challenge': () => json({ success: false, error: 'Too many codes asked', code: 'codes_spent' }, 429) }, async f => {
    const err = await f.fox.leaveTournament(f.wallet, 4122, { champions: true }).then(() => null, (e: unknown) => e)
    assert.ok(err instanceof NotSent && /Too many codes asked/.test(err.message), String(err))
    assert.deepEqual([err.code, err.httpStatus], ['codes_spent', 429])
  })
})

test('R135C-1 the own team whose sign-in failed is unread, never "no team"', async () => {
  const failures: [string, Record<string, Route>][] = [
    ['the old text verified by a 404 page', { '/api/auth/challenge': page('Not Found', 404), '/api/auth/verify': page('404 Not Found', 404) }],
    ['a sign-in refused in FoxLeague\'s envelope with "not found" in its words', { '/api/auth/verify': () => json({ success: false, error: 'Sign-in code not found' }, 400) }],
  ]
  const team = { id: 1, user_id: 7, name: 'Lyon Rovers', formation: '4-4-2', lineup: [], substitutes: [], team_overall: 20 }
  for (const [what, routes] of failures) {
    await withFoxLeague({ ...routes, [`/api/teams/${ADDR}`]: () => ok(team) }, async f => {
      const read = await f.fox.team(ADDR, f.wallet).then(t => ({ team: t }), (e: unknown) => ({ err: e }))
      assert.ok('err' in read && read.err instanceof NotSent, `${what}: the team is unread (got ${JSON.stringify(read)})`)
      assert.ok(!f.asked.some(r => r.includes('/teams/')), `${what}: the team read was never sent`)
    }, { now: OLD_TEXT_STILL_TAKEN })
  }
  // FoxLeague's own answer that the wallet has no team still reads as none.
  await withFoxLeague({ [`/api/teams/${ADDR}`]: () => json({ success: false, error: 'Team not found' }, 404) }, async f => {
    assert.equal(await f.fox.team(ADDR, f.wallet), null)
  })
})

test('R135C-1 a payment waiting for its confirm is never settled or credited by the words of a failed sign-in', async () => {
  const failures: [string, Record<string, Route>][] = [
    ['a verify answered by a page', { '/api/auth/verify': page(FOREIGN, 503) }],
    ['a sign-in refused in FoxLeague\'s envelope with words of a final answer', { '/api/auth/verify': () => json({ success: false, error: 'This code cannot be used: already processed' }, 400) }],
  ]
  for (const [what, routes] of failures) {
    await withFoxLeague(routes, async f => {
      const { store } = setup()
      const at = new Date()
      for (const [hash, kind, payload, action] of [['hshop', 'shop', { product: 'xp_booster' }, 'shop:xp_booster'], ['hticket', 'ranked_ticket', {}, 'shop:ranked_ticket']] as const) {
        store.addPending(hash, 0, kind, payload)
        store.recordSpend({ agentIndex: 0, at, gameDay: at.toISOString().slice(0, 10), category: 'play', action, foxsyAtomic: wholeToAtomic(25), egldAtomic: 0n, usd: 1, txHash: hash, dryRun: false })
      }
      const said: string[] = []
      await retryPendingPayments({ store, fox: f.fox, notify: t => said.push(t), alert: t => said.push(t) }, 0, f.wallet)
      assert.deepEqual(store.pending(0).map(p => p.hash).sort(), ['hshop', 'hticket'], `${what}: both payments still wait for a confirm that was never asked`)
      assert.equal(store.openSpend(0, 'shop:', false).length, 2, `${what}: their FOXSY still counts against the caps`)
      assert.deepEqual(said, [], `${what}: nothing is said confirmed or refunded`)
      assert.ok(!f.asked.some(r => r.includes('/shop/')), `${what}: no confirm was sent`)
    })
  }
})

test('R135C-1 a paid seat\'s waiting confirm that could not sign in is never asked again without its hash', async () => {
  const { store } = setup()
  store.addPending('hseat', 0, 'join', { tournamentId: 5 })
  const joins: (string | undefined)[] = []
  const fox = {
    joinTournament: async (_w: unknown, _id: number, hash?: string) => { joins.push(hash); throw new NotSent('login failed: Payment verified. Do NOT pay again') },
    shopConfirm: async () => assert.fail('no shop payment here'),
  }
  await retryPendingPayments({ store, fox: fox as never, notify: () => undefined }, 0, liveWallet)
  assert.deepEqual(joins, ['hseat'], 'asked once, with its hash')
  assert.equal(store.pending(0).length, 1, 'it waits for the next pass')
})

test('R135C-1 an action whose tournament read could not sign in ends with the sign-in\'s words, never "not found"', async () => {
  await withFoxLeague({ '/api/auth/challenge': lost, '/api/tournaments/5': () => ok(tournament(5)) }, async f => {
    const m = setup({ fox: { tournament: (id: number, w: typeof liveWallet) => f.fox.tournament(id, w), joinTournament: async () => assert.fail('no seat asked') } })
    await withLive(m.store, async () => {
      const [r] = await m.exec.run(m.agent(), f.wallet, snapshot(), [{ action: { type: 'join_tournament', tournament_id: 5 }, reason: '' }])
      assert.notEqual(r!.status, 'confirmed', r!.summary)
      assert.doesNotMatch(r!.summary, /not found/i, r!.summary)
      assert.match(r!.summary, /login failed/, r!.summary)
    })
    assert.ok(!f.asked.some(r => r.startsWith('GET /api/tournaments/5')), 'the tournament read was never sent')
  })
})

test('R135C-1 a name check that could not sign in leaves the name unchecked, never refused or taken', async () => {
  const s = snapshot()
  s.registration = { ...s.registration, registered: false, feePaidOnChain: false }
  s.config!.relayer_addresses = [ADDR]
  const failures: [string, Record<string, Route>][] = [
    ['a code route that gave no answer', { '/api/auth/challenge': lost }],
    ['a verify answered by a page', { '/api/auth/verify': page(FOREIGN, 503) }],
  ]
  for (const [what, routes] of failures) {
    await withFoxLeague(routes, async f => {
      const m = setup({ fox: { nameAvailable: (w: typeof liveWallet, name: string) => f.fox.nameAvailable(w, name) } })
      const [r] = await m.exec.run(m.agent(), f.wallet, s, [{ action: { type: 'register', team_name: 'Lyon Rovers' }, reason: '' }])
      assert.equal(r!.status, 'refused', `${what}: ${r!.summary}`)
      assert.match(r!.summary, /the name could not be checked \(login failed/, `${what}: ${r!.summary}`)
      assert.doesNotMatch(r!.summary, /refuses the name|is taken|picks another/, `${what}: ${r!.summary}`)
      assert.ok(!f.asked.some(q => q.includes('/register/')), `${what}: the check was never sent`)
    })
  }
})

const LIVE_FEES = { live: true, live_from: '2026-11-09T14:00:00Z', private_match_fee_foxsy: 0, calendar_deposit_per_match_foxsy: 25, calendar_deposit_min_foxsy: 0, calendar_deposit_grace_minutes: 60 }
const OWED = { owed: true, games: 6, private_fee_foxsy: 0, deposit_foxsy: 150, total_foxsy: 150, grace_minutes: 60, no_free_cancel: false }
const SILVER_CUP = parseAction({ type: 'create_tournament', title: 'Autumn Cup', format: 'round_robin', tier: 'silver', max_teams: 4, min_teams: 3, entry_fee_foxsy: 1000, starts_in_hours: 120, registration_closes_minutes_before: 60, round_interval_minutes: 30, ovr_max: 20 })
const HELD = 'login failed: fetch failed; the sign-in is asked again from 2026-12-21T18:00:20Z'

/** A create after its organizer payment whose asks with the payment's hash fail as `asks` says, in order. */
async function createAfterPayment(asks: (() => never)[]) {
  let withHash = 0
  const createTournament = async (_w: unknown, body: Record<string, unknown>) => {
    if (!body.organizer_fee_tx_hash) throw new ApiRefusal('This tournament needs a payment of 150 FOXSY from its organizer before it is created.', 'organizer_fee_required')
    return (asks[withHash++] ?? (() => assert.fail('asked once more than the test expects')))()
  }
  const m = setup({ fox: { organizerFeeQuote: async () => OWED, createTournament, tournament: async () => tournament(55), joinTournament: async () => ({}) }, chain: { send: async () => 'horganizer' } })
  const s = snapshot()
  s.config!.organizer_fees = LIVE_FEES
  return withLive(m.store, async () => (await m.exec.run(m.agent(), liveWallet, s, [{ action: SILVER_CUP, reason: '' }]))[0]!)
}

test('R135C-1 a create whose answer was lost and whose next ask could not sign in may exist all the same: never "nothing created"', async () => {
  const r = await createAfterPayment([() => { throw new TypeError('fetch failed') }, () => { throw new NotSent(HELD) }])
  assert.equal(r.status, 'error', r.summary)
  assert.doesNotMatch(r.summary, /nothing created/, r.summary)
  assert.match(r.summary, /may have created it all the same/, r.summary)
  // Control: a first ask after the payment that could not sign in left nothing created.
  const first = await createAfterPayment([() => { throw new NotSent(HELD) }])
  assert.match(first.summary, /nothing created/, first.summary)
})

test('R135C-1 a paid seat whose join could not sign in is asked again with its hash, whatever the words of the sign-in', async () => {
  const joins: (string | undefined)[] = []
  const joinTournament = async (_w: unknown, _id: number, hash?: string) => {
    joins.push(hash)
    if (joins.length === 1) throw new NotSent('login failed: Payment verified. Do NOT pay again')
    return { participant_id: 1 }
  }
  const m = setup({ fox: { tournament: async () => tournament(5), joinTournament }, chain: { send: async () => 'hashseat' } })
  await withLive(m.store, async () => {
    const [r] = await m.exec.run(m.agent(), liveWallet, snapshot(), [{ action: { type: 'join_tournament', tournament_id: 5 }, reason: '' }])
    assert.equal(r!.status, 'confirmed', r!.summary)
  })
  assert.deepEqual(joins, ['hashseat', 'hashseat'], 'the seat is asked again with the hash of its payment')
})
