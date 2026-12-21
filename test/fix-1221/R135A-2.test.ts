// R135A-2 (low; the agent review of PR #135): "nothing signed, nothing sent" was thrown as a plain Error. The sign-in's
// text check (`checkedSignCode`) and the end of the old text (`oldSignIn`) threw an Error, a code route or a verify
// that got no answer threw what the transport threw, and the leave of a Champions seat did the same before its leave
// was sent. Several callers read "not an ApiRefusal" as "the answer was lost, the call may have gone through": a Play
// whose session had passed its 12 hours and whose new sign-in failed this way read the active match back (the same
// failure) and was marked `startUnknown`, so a match never asked counted as a start, and the owner read "the start got
// no answer". The same reading held for a create after its organizer payment (`noAnswer`) and a paid seat's confirm
// (told "FoxLeague refunds an unseated entry" for a confirm never asked).
//
// Now every failure before the request is sent (the sign-in it needs, the code and the text check of a Champions leave)
// is a refusal that says nothing was sent. A failure after the leave was sent stays what it is: its answer may be lost.
// A confirm after a payment whose sign-in failed is asked again with the same hash, as after a lost answer.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ApiRefusal, FoxLeague, checkedSignCode } from '../../src/foxleague/api.ts'
import { lastMatchStarts } from '../../src/executor/match-starts.ts'
import { championsLeaveCode, liveWallet, setup, signInCode, snapshot, tournament, withLive } from '../fixtures.ts'

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const ok = (data: unknown) => json({ success: true, data })
const lost = () => Promise.reject(new TypeError('fetch failed'))
const OLD_TEXT_ENDS = Date.parse('2027-01-06T14:00:00Z')

type Route = (body: unknown) => Response | Promise<Response>

/**
 * A fake FoxLeague at https://foxleague.test: `routes` answers by path, the sign-in works unless a route says otherwise.
 * Gives the client, what was asked and what the wallet signed.
 */
async function withFoxLeague(routes: Record<string, Route>, fn: (f: { fox: FoxLeague; asked: string[]; signed: string[]; wallet: typeof liveWallet }) => Promise<void>, o: { now?: number } = {}) {
  const asked: string[] = []
  const signed: string[] = []
  const real = globalThis.fetch
  const realNow = Date.now
  if (o.now !== undefined) Date.now = () => o.now!
  const all: Record<string, Route> = { '/api/auth/challenge': () => ok(signInCode()), '/api/auth/verify': () => ok({ token: 't1' }), ...routes }
  globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
    const u = new URL(String(url))
    asked.push(`${init?.method ?? 'GET'} ${u.pathname}`)
    const route = all[u.pathname]
    return route ? route(init?.body === undefined ? undefined : JSON.parse(String(init.body))) : json({ success: false, error: 'not in this test' })
  }) as typeof fetch
  try {
    const wallet = { ...liveWallet, signMessage: (m: string) => (signed.push(m), `sig${signed.length}`) }
    await fn({ fox: new FoxLeague('https://foxleague.test', 50), asked, signed, wallet })
  } finally {
    globalThis.fetch = real
    Date.now = realNow
  }
}

const refusedBeforeSent = (err: unknown, what: string) => {
  assert.ok(err instanceof ApiRefusal, `${what}: a refusal, not a lost answer (got ${err instanceof Error ? `${err.constructor.name}: ${err.message}` : String(err)})`)
  assert.doesNotMatch(err.message, /^unexpected answer/, `${what}: not worded as an answer of unknown meaning`)
}

test('R135A-2 a play_match whose sign-in is refused by the text check is a refusal, not an unknown start', async () => {
  await withFoxLeague({ '/api/auth/challenge': () => ok(signInCode('foxleague.ai')), '/api/matches/play': () => ok({ match_id: 7 }), '/api/matches/active': () => ok(null) }, async f => {
    const m = setup({ fox: { playMatch: (w: typeof liveWallet, t: 'casual' | 'ranked') => f.fox.playMatch(w, t), activeMatch: (w: typeof liveWallet) => f.fox.activeMatch(w) } })
    await withLive(m.store, async () => {
      const [r] = await m.exec.run(m.agent(), f.wallet, snapshot(), [{ action: { type: 'play_match', match_type: 'ranked' }, reason: '' }])
      assert.notEqual(r!.status, 'confirmed', r!.summary)
      assert.doesNotMatch(r!.summary, /may have started|no answer|could not be read/, r!.summary)
      assert.match(r!.summary, /nothing signed/)
    })
    assert.deepEqual(f.signed, [], 'nothing signed')
    assert.ok(!f.asked.includes('POST /api/matches/play'), 'the Play was never sent')
    assert.equal(lastMatchStarts(m.store, 0, new Date()).match, null, 'a Play never sent is no start: the cooldown and the day\'s count stay free')
  })
})

test('R135A-2 every failure of the sign-in is a refusal that says nothing was sent', async () => {
  const good = signInCode()
  const cases: [string, Record<string, Route>, number?][] = [
    ['a text for another site', { '/api/auth/challenge': () => ok(signInCode('foxleague.ai')) }],
    ['an answer without a code', { '/api/auth/challenge': () => ok({ message: good.message }) }],
    ['a text of two lines', { '/api/auth/challenge': () => ok({ ...good, message: `${good.message}\nx` }) }],
    ['the old text after its end', { '/api/auth/challenge': () => new Response('', { status: 404 }) }, OLD_TEXT_ENDS + 86_400_000],
    ['a code route that gave no answer', { '/api/auth/challenge': lost }],
    ['a verify that gave no answer', { '/api/auth/verify': lost }],
    ['a verify that answered a page that is not JSON', { '/api/auth/verify': () => new Response('<html>502</html>', { status: 502, headers: { 'content-type': 'text/html' } }) }],
  ]
  for (const [what, routes, now] of cases) {
    await withFoxLeague({ ...routes, '/api/tournaments/my': () => ok({ active: [], completed: [] }) }, async f => {
      const err = await f.fox.myTournaments(f.wallet).then(() => null, (e: unknown) => e)
      refusedBeforeSent(err, what)
      assert.ok(!f.asked.includes('GET /api/tournaments/my'), `${what}: the read was never sent`)
    }, now === undefined ? {} : { now })
  }
  assert.throws(() => checkedSignCode(good, 'Sign in to FoxLeague at .', '', '1'), (err: unknown) => (refusedBeforeSent(err, 'no site to sign for'), true))
})

test('R135A-2 in a Champions leave a failure before the leave is sent is a refusal; one after it was sent is not', async () => {
  const leave = (f: { fox: FoxLeague; wallet: typeof liveWallet }, id: number) => f.fox.leaveTournament(f.wallet, id, { champions: true }).then(() => null, (e: unknown) => e)
  const before: [string, Record<string, Route>, number][] = [
    ['an id that is no tournament', {}, 0],
    ['the text of another tournament', { '/api/auth/action-challenge': () => ok(championsLeaveCode(412)) }, 4122],
    ['a code route that gave no answer', { '/api/auth/action-challenge': lost }, 4122],
    ['a code route that answered no envelope', { '/api/auth/action-challenge': () => json({ status: 'bad gateway' }, 502) }, 4122],
    ['a sign-in that failed first', { '/api/auth/challenge': lost }, 4122],
  ]
  for (const [what, routes, id] of before) {
    await withFoxLeague(routes, async f => {
      refusedBeforeSent(await leave(f, id), what)
      assert.ok(!f.asked.some(r => r.endsWith('/leave')), `${what}: no leave sent`)
    })
  }
  // The leave sent and its answer lost: FoxLeague may have taken it, so this is no refusal.
  await withFoxLeague({ '/api/auth/action-challenge': () => ok(championsLeaveCode(4122)), '/api/tournaments/4122/leave': lost }, async f => {
    const err = await leave(f, 4122)
    assert.ok(f.asked.includes('POST /api/tournaments/4122/leave'))
    assert.ok(err instanceof Error && !(err instanceof ApiRefusal), `an answer lost after the leave was sent stays a lost answer (got ${String(err)})`)
  })
})

test('R135A-2 a paid seat whose confirm could not sign in is asked again with the same hash, never told refused', async () => {
  let signInFailure: unknown
  await withFoxLeague({ '/api/auth/challenge': () => json({ success: false, error: 'Internal error' }, 500) }, async f => {
    signInFailure = await f.fox.myTournaments(f.wallet).then(() => null, (e: unknown) => e)
  })
  assert.ok(signInFailure instanceof Error)
  const joins: (string | undefined)[] = []
  const joinTournament = async (_w: unknown, _id: number, hash?: string) => {
    joins.push(hash)
    if (joins.length === 1) throw signInFailure
    return { participant_id: 1 }
  }
  const m = setup({ fox: { tournament: async () => tournament(5), joinTournament }, chain: { send: async () => 'hashseat' } })
  await withLive(m.store, async () => {
    const [r] = await m.exec.run(m.agent(), liveWallet, snapshot(), [{ action: { type: 'join_tournament', tournament_id: 5 }, reason: '' }])
    assert.deepEqual(joins, ['hashseat', 'hashseat'], 'the confirm is asked again with the same hash, never a second payment')
    assert.equal(r!.status, 'confirmed', r!.summary)
    assert.doesNotMatch(r!.summary, /not seated|refunds an unseated entry/)
  })
})
