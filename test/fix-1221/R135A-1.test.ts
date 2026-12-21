// R135A-1 (low; the agent review of PR #135): a failed sign-in was asked again by every next call with no pause.
// FoxLeague gives one machine 30 sign-in codes a minute (POST /api/auth/challenge, auth_routes.rs CodesLimited: 429
// with Retry-After past them, counted per client address). Calls made together shared one sign-in (`logins`), but once
// it failed the next call that needed a session asked a new code at once; the old text was held to one sign-in a second
// per wallet (`lastLoginSecond`). During a FoxLeague fault one snapshot makes several groups of session reads in a row,
// so ten agents on one address could spend the budget, and every sign-in was then answered 429 (a POST, never asked
// again), up to a minute after FoxLeague was well again. It failed closed with no money at risk; the agents only stayed
// blind longer than the fault.
//
// Now a failed sign-in of a wallet is remembered for a pause: the calls in that time get the same refusal (nothing
// sent) without asking FoxLeague. A 429 of the code route spends the budget of the whole machine, so every wallet waits
// for its Retry-After (held to a minute) before it asks a code again.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ApiRefusal, FoxLeague } from '../../src/foxleague/api.ts'
import { OTHER, liveWallet, signInCode } from '../fixtures.ts'

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } })
const ok = (data: unknown) => json({ success: true, data })
const fault = () => json({ success: false, error: 'Internal error' }, 500)
const limited = (retryAfter: string) => () => json({ success: false, error: 'Too many sign-in codes asked from this connection. Try again in a minute.' }, 429, { 'retry-after': retryAfter })

/**
 * A fake FoxLeague at https://foxleague.test whose code route answers `answer` (changed by the test), with a clock the
 * test moves. `read(wallet)` makes one read that needs the session and gives its error, or null when it went through.
 */
async function withFoxLeague(fn: (f: { fox: FoxLeague; codes: () => number; answer: (a: () => Response) => void; later: (ms: number) => void; read: (w: typeof walletA) => Promise<Error | null> }) => Promise<void>) {
  const asked: string[] = []
  let answer: () => Response = fault
  let now = Date.now()
  const real = globalThis.fetch
  const realNow = Date.now
  Date.now = () => now
  globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
    const u = new URL(String(url))
    asked.push(`${init?.method ?? 'GET'} ${u.pathname}`)
    if (u.pathname === '/api/auth/challenge') return answer()
    if (u.pathname === '/api/auth/verify') return ok({ token: 't1' })
    if (u.pathname === '/api/tournaments/my') return ok({ active: [], completed: [] })
    return json({ success: false, error: 'not in this test' })
  }) as typeof fetch
  try {
    const fox = new FoxLeague('https://foxleague.test', 50)
    await fn({
      fox,
      codes: () => asked.filter(r => r === 'POST /api/auth/challenge').length,
      answer: a => { answer = a },
      later: ms => { now += ms },
      read: w => fox.myTournaments(w).then(() => null, (err: unknown) => err as Error),
    })
  } finally {
    globalThis.fetch = real
    Date.now = realNow
  }
}

const walletA = { ...liveWallet, signMessage: () => 'sigA' }
const walletB = { ...liveWallet, address: OTHER, signMessage: () => 'sigB' }

test('R135A-1 a failed sign-in is not asked again by the next calls of the same wallet for a pause', async () => {
  await withFoxLeague(async f => {
    for (let i = 0; i < 4; i++) {
      const err = await f.read(walletA)
      assert.ok(err instanceof ApiRefusal, `call ${i + 1}: refused, nothing sent (${err})`)
      f.later(500)
    }
    assert.equal(f.codes(), 1, 'four calls in a row after a failed sign-in ask FoxLeague for one code, not four')
    // FoxLeague is well again: after the pause the next call asks a code and signs in; the session serves the rest.
    f.answer(() => ok(signInCode()))
    f.later(60_000)
    assert.equal(await f.read(walletA), null)
    assert.equal(await f.read(walletA), null)
    assert.equal(f.codes(), 2)
  })
})

test('R135A-1 a 429 of the code route holds every wallet of the machine until its Retry-After', async () => {
  await withFoxLeague(async f => {
    f.answer(limited('40'))
    assert.ok((await f.read(walletA)) instanceof ApiRefusal)
    assert.equal(f.codes(), 1)
    const b = await f.read(walletB)
    assert.ok(b instanceof ApiRefusal, `another wallet of the machine is refused too (${b})`)
    assert.equal(f.codes(), 1, 'FoxLeague\'s budget of codes is the machine\'s: another wallet asks for none before the Retry-After')
    f.later(39_000)
    assert.ok((await f.read(walletB)) instanceof ApiRefusal)
    assert.equal(f.codes(), 1, 'still inside the 40 seconds')
    f.answer(() => ok(signInCode()))
    f.later(2_000)
    assert.equal(await f.read(walletA), null)
    assert.equal(await f.read(walletB), null)
    assert.equal(f.codes(), 3, 'after it each wallet signs in with a code of its own')
  })
})

test('R135A-1 a Retry-After of more than a minute holds the sign-in for a minute only', async () => {
  await withFoxLeague(async f => {
    f.answer(limited('86400'))
    assert.ok((await f.read(walletA)) instanceof ApiRefusal)
    f.later(30_000)
    assert.ok((await f.read(walletA)) instanceof ApiRefusal)
    assert.equal(f.codes(), 1)
    f.answer(() => ok(signInCode()))
    f.later(31_000)
    assert.equal(await f.read(walletA), null, 'a day asked for is not waited: the agent is not parked by one header')
    assert.equal(f.codes(), 2)
  })
})
