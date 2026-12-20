// SEC-40 (audit 2026-12-20): the sign-in lock was read once, before the body of POST /login. Requests whose headers were
// sent while the address was still clean each had their password checked later, so one address that reaches the
// dashboard without a proxy got as many guesses as it had opened connections, not 5.

import assert from 'node:assert/strict'
import { once } from 'node:events'
import { request } from 'node:http'
import { test } from 'node:test'
import { webService } from '../audit-1116/web-helpers.ts'

/** A POST /login whose headers the server has taken (it answered 100 Continue) and whose body is sent later. */
async function opened(port: number): Promise<(password: string) => Promise<{ status: number; body: string }>> {
  const req = request({ host: '127.0.0.1', port, method: 'POST', path: '/login', agent: false, headers: { 'content-type': 'application/x-www-form-urlencoded', 'transfer-encoding': 'chunked', expect: '100-continue' } })
  const ready = once(req, 'continue')
  const answer = once(req, 'response')
  req.flushHeaders()
  await ready
  return async password => {
    req.end(`username=admin&password=${password}`)
    const [res] = await answer
    let body = ''
    res.setEncoding('utf8')
    for await (const chunk of res) body += chunk
    return { status: res.statusCode, body }
  }
}

test('SEC-40: sign-ins opened before the lock do not get past it, also two that wait in the password queue together', async () => {
  const { port, password, close } = await webService()
  try {
    const waiting = await Promise.all(Array.from({ length: 14 }, () => opened(port)))
    const last = waiting.pop()!
    const answers: { status: number; body: string }[] = []
    // Two at a time: one address holds at most two places in the password queue.
    for (let i = 0; i < waiting.length; i += 2) answers.push(...(await Promise.all(waiting.slice(i, i + 2).map((send, k) => send(`guess-number-${i + k}`)))))
    const checked = answers.filter(a => a.status === 401).length
    assert.equal(checked, 5, `${checked} of ${answers.length} passwords from one address were checked (statuses: ${answers.map(a => a.status).join(',')}); the lock allows 5`)
    for (const a of answers.filter(a => a.status !== 401)) {
      assert.equal(a.status, 429)
      assert.match(a.body, /Too many attempts\. Try again in \d+ s\./, 'the page says how long to wait')
    }
    // The right password is not looked at either while the address is locked: the answer tells a guesser nothing.
    assert.equal((await last(password)).status, 429)
  } finally {
    close()
  }
})

test('SEC-40: the owner who mistypes four times still signs in, and the count starts again', async () => {
  const { port, password, close } = await webService()
  try {
    const signIn = async (pw: string) => (await (await opened(port))(pw)).status
    for (let round = 0; round < 2; round++) {
      for (let i = 0; i < 4; i++) assert.equal(await signIn('mistyped-password'), 401)
      assert.equal(await signIn(password), 303)
    }
  } finally {
    close()
  }
})
