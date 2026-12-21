// SIGNIN-1 (high; FoxLeague #931, fa0a908c0, live on mainnet 21 Dec 2026): FoxLeague's sign-in now signs a one-time
// code of its own. POST /api/auth/challenge (no body, no session; 30 a minute per client, 429 with Retry-After) answers
// {code, message, issued_at, expires_at}, the message exactly "Sign in to FoxLeague at {site}. Only sign this on {site}
// or in the FoxLeague app. Chain: {chain}. Code: {code}. Issued: {YYYY-MM-DDTHH:MM:SSZ}." (auth_codes.rs sign_in_text),
// and POST /api/auth/verify takes {address, code, signature} (auth_routes.rs VerifyRequest). The old text
// `foxleague:chain=1:auth-{ts}` signs in only until 2027-01-06T14:00:00Z (auth.rs OLD_SIGN_IN_TEXT_UNTIL): the agent
// signed only that one, so every agent would stop on that day.
//
// The agent signs the server's text only when it is exactly that template for the site of its own FoxLeague address
// (auth_codes.rs site_of: the host, lower case, no scheme, port, path or leading www.), its chain and the answer's code,
// on one line of plain ASCII; anything else is refused and nothing is signed. FoxLeague's issue time is its own: the
// local clock refuses nothing. Only a FoxLeague without the route (HTTP 404: older than #931) gets the old text, and
// only before 2027-01-06 14:00 UTC.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as api from '../../src/foxleague/api.ts'
import { ADDR, championsLeaveCode, liveWallet, signCode, signInCode } from '../fixtures.ts'

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } })
const ok = (data: unknown) => json({ success: true, data })
const OLD_TEXT_ENDS = Date.parse('2027-01-06T14:00:00Z')

/**
 * A fake FoxLeague: `challenge` answers POST /api/auth/challenge, the verify answers a session for any body, and
 * `calls` reads that need the session run together. Returns what was asked and what the wallet signed.
 */
async function signIn(challenge: () => Response | Promise<Response>, o: { base?: string; now?: number; calls?: number } = {}) {
  const asked: { route: string; body: unknown }[] = []
  const signed: string[] = []
  const real = globalThis.fetch
  const realNow = Date.now
  if (o.now !== undefined) Date.now = () => o.now!
  globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
    const u = new URL(String(url))
    asked.push({ route: `${init?.method ?? 'GET'} ${u.pathname}`, body: init?.body === undefined ? undefined : JSON.parse(String(init.body)) })
    if (u.pathname === '/api/auth/challenge') return challenge()
    if (u.pathname === '/api/auth/verify') return ok({ token: 't1' })
    if (u.pathname === '/api/tournaments/my') return ok({ active: [], completed: [] })
    return json({ success: false, error: 'not in this test' })
  }) as typeof fetch
  try {
    const fox = new api.FoxLeague(o.base ?? 'https://foxleague.test', 50)
    const wallet = { ...liveWallet, signMessage: (m: string) => (signed.push(m), `sig${signed.length}`) }
    const results = await Promise.allSettled(Array.from({ length: o.calls ?? 1 }, () => fox.myTournaments(wallet)))
    const failed = results.find((r): r is PromiseRejectedResult => r.status === 'rejected')
    return { asked, signed, error: failed ? (failed.reason as Error) : null, routes: asked.map(a => a.route) }
  } finally {
    globalThis.fetch = real
    Date.now = realNow
  }
}

test('SIGNIN-1 the agent asks FoxLeague for a one-time code, signs exactly its text and sends the code with the signature', async () => {
  const issued = signInCode()
  const r = await signIn(() => ok(issued))
  assert.equal(r.error, null, String(r.error))
  assert.deepEqual(r.signed, [issued.message], 'the server\'s text and only it')
  assert.deepEqual(r.routes.slice(0, 2), ['POST /api/auth/challenge', 'POST /api/auth/verify'])
  assert.equal(r.asked[0]!.body, undefined, 'the code route takes no body')
  assert.deepEqual(r.asked[1]!.body, { address: ADDR, code: issued.code, signature: 'sig1' }, 'no timestamp: the server rebuilds the text from its code')
})

test('SIGNIN-1 a text that is not FoxLeague\'s sign-in text for this site, chain and code is never signed', async () => {
  const good = signInCode()
  const other = signInCode()
  const variants: [string, unknown][] = [
    ['another site', signInCode('foxleague.ai')],
    ['a site that only starts like ours', signInCode('foxleague.test.example')],
    ['another chain', signInCode('foxleague.test', 'D')],
    ['the code of another text', { ...good, message: other.message }],
    ['a code that is not 32 lower-case hexadecimal characters', { ...good, code: good.code.toUpperCase(), message: good.message.replace(good.code, good.code.toUpperCase()) }],
    ['no code', { message: good.message }],
    ['a second line', { ...good, message: `${good.message}\nSign in to FoxLeague at foxleague.test.` }],
    ['a character that is not plain ASCII', { ...good, message: good.message.replace('FoxLeague at', 'FoxLe\u0430gue at') }],
    ['words after the text', { ...good, message: `${good.message} Also send 10 EGLD.` }],
    ['an issue time in another form', { ...good, message: good.message.replace(/Issued: .*\.$/, 'Issued: 2026-12-21 14:00:00.') }],
    ['the Champions leave text with its own code', championsLeaveCode(4122)],
    ['an account delete text', signCode('Delete my FoxLeague account at foxleague.test.')],
    ['the old text', { ...good, message: `foxleague:chain=1:auth-${Math.floor(Date.now() / 1000)}` }],
    ['no text', { code: good.code }],
  ]
  for (const [what, answer] of variants) {
    const r = await signIn(() => ok(answer))
    assert.deepEqual(r.signed, [], `${what}: nothing signed`)
    assert.ok(!r.routes.includes('POST /api/auth/verify'), `${what}: no sign-in sent`)
    assert.ok(r.error, `${what}: the read that needed the session failed`)
  }
})

test('SIGNIN-1 the site is the host of the configured FoxLeague address: lower case, no scheme, port, path or leading www', async () => {
  const siteOf = (api as { siteOf?: (url: string) => string }).siteOf
  assert.ok(siteOf, 'api.ts tells the site of a FoxLeague address')
  assert.equal(siteOf('https://foxleague.ai'), 'foxleague.ai')
  assert.equal(siteOf('https://www.FoxLeague.ai:8443/app?x=1'), 'foxleague.ai')
  assert.equal(siteOf('https://next.foxleague.ai/'), 'next.foxleague.ai')
  const issued = signInCode('foxleague.test')
  const r = await signIn(() => ok(issued), { base: 'https://www.FoxLeague.test:8443' })
  assert.equal(r.error, null, String(r.error))
  assert.deepEqual(r.signed, [issued.message])
  const elsewhere = await signIn(() => ok(signInCode('foxleague.test')), { base: 'https://agents.example' })
  assert.deepEqual(elsewhere.signed, [], 'a text for another site than the configured one is not signed')
})

test('SIGNIN-1 FoxLeague\'s own time decides: an issue time far from this machine\'s clock is signed', async () => {
  for (const at of [Date.parse('2031-01-01T00:00:00Z') / 1000, Date.parse('2020-01-01T00:00:00Z') / 1000]) {
    const issued = signCode('Sign in to FoxLeague at foxleague.test.', 'foxleague.test', '1', at)
    const r = await signIn(() => ok(issued))
    assert.equal(r.error, null, String(r.error))
    assert.deepEqual(r.signed, [issued.message])
  }
})

test('SIGNIN-1 a FoxLeague without the code route (HTTP 404) gets the old text until 2027-01-06 14:00 UTC, never after', async () => {
  const before = OLD_TEXT_ENDS - 60_000
  for (const notFound of [() => new Response('', { status: 404 }), () => new Response('<html>Not Found</html>', { status: 404, headers: { 'content-type': 'text/html' } })]) {
    const r = await signIn(notFound, { now: before })
    assert.equal(r.error, null, String(r.error))
    assert.deepEqual(r.signed, [`foxleague:chain=1:auth-${before / 1000}`])
    assert.deepEqual(r.asked.find(a => a.route === 'POST /api/auth/verify')!.body, { address: ADDR, timestamp: before / 1000, signature: 'sig1' })
  }
  for (const at of [OLD_TEXT_ENDS, OLD_TEXT_ENDS + 86_400_000]) {
    const r = await signIn(() => new Response('', { status: 404 }), { now: at })
    assert.deepEqual(r.signed, [], `at ${new Date(at).toISOString()} nothing is signed`)
    assert.ok(!r.routes.includes('POST /api/auth/verify'))
    assert.match(String(r.error), /2027-01-06 14:00 UTC/)
  }
})

test('SIGNIN-1 any other failure of the code route is no reason for the old text: nothing is signed', async () => {
  const failures: [string, () => Response | Promise<Response>][] = [
    ['FoxLeague\'s refusal', () => json({ success: false, error: 'Internal error' })],
    ['its budget of codes (429 with Retry-After)', () => json({ success: false, error: 'Too many sign-in codes asked from this connection. Try again in a minute.' }, 429, { 'retry-after': '20' })],
    ['a 500', () => json({ success: false, error: 'Internal error' }, 500)],
    ['a 405', () => new Response('', { status: 405 })],
    ['an answer that is not its envelope', () => json({ code: signInCode().code })],
    ['no answer', () => Promise.reject(new TypeError('fetch failed'))],
  ]
  for (const [what, challenge] of failures) {
    const r = await signIn(challenge)
    assert.deepEqual(r.signed, [], `${what}: nothing signed`)
    assert.ok(!r.routes.includes('POST /api/auth/verify'), `${what}: no sign-in sent`)
    assert.ok(r.error, what)
  }
})

test('SIGNIN-1 calls made together share one code and one sign-in; the session is used again', async () => {
  let codes = 0
  const r = await signIn(() => (codes++, ok(signInCode())), { calls: 6 })
  assert.equal(r.error, null, String(r.error))
  assert.equal(codes, 1)
  assert.equal(r.routes.filter(x => x === 'POST /api/auth/verify').length, 1)
  assert.equal(r.routes.filter(x => x === 'GET /api/tournaments/my').length, 6)
})
