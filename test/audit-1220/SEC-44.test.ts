// SEC-44 (audit 2026-12-20): behind nginx (WEB_UI_TRUST_PROXY=1) the app takes the visitor's address from X-Real-IP, and any
// process of the same server can connect to the app's port and write that header itself. With the owner's address in it, 5
// wrong passwords locked the owner out, of the sign-in and of every change that asks for the password again.

import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { raw, webService } from '../audit-1116/web-helpers.ts'

const OWNER = '198.51.100.9'
const form = { 'content-type': 'application/x-www-form-urlencoded' }
before(() => { process.env.WEB_UI_TRUST_PROXY = '1' })
after(() => { delete process.env.WEB_UI_TRUST_PROXY })

async function server() {
  const w = await webService()
  const signIn = (ip: string, pw: string, cookie = '') => raw(w.port, { method: 'POST', path: '/login', headers: { ...form, 'x-real-ip': ip, ...(cookie ? { cookie } : {}) }, body: `username=admin&password=${pw}` })
  /** The cookies a browser keeps from an answer. */
  const kept = (res: { headers: Record<string, string | string[] | undefined> }) => [res.headers['set-cookie'] ?? []].flat().map(c => c.split(';')[0]!)
  /** Releasing the kill switch: one of the changes that ask for the password again. */
  const release = (ip: string, pw: string, session = w.cookie) => raw(w.port, { method: 'POST', path: '/api/kill', headers: { 'content-type': 'application/json', 'x-real-ip': ip, cookie: `foxagent_session=${session}`, 'x-csrf-token': w.sessions.csrfFor(session) }, body: JSON.stringify({ on: false, password: pw }) })
  return { ...w, signIn, kept, release }
}

test('SEC-44: wrong passwords sent with the owner\'s address do not keep the owner\'s browser out', async () => {
  const s = await server()
  try {
    const first = await s.signIn(OWNER, s.password)
    assert.equal(first.status, 303)
    const browser = s.kept(first).filter(c => !c.startsWith('foxagent_session=')).join('; ')
    for (let i = 0; i < 6; i++) await s.signIn(OWNER, 'a-wrong-guess')
    assert.equal((await s.signIn(OWNER, 'a-wrong-guess')).status, 429, 'the address is locked for whoever else uses it')
    assert.equal((await s.signIn(OWNER, s.password, browser)).status, 303, 'the browser that signed in here before')
    // A flood with made-up addresses fills the password queue: the owner's browser still gets its turn.
    const flood = Array.from({ length: 120 }, (_, i) => s.signIn(`203.0.113.${i}`, 'a-wrong-guess'))
    await Promise.race(flood)
    assert.equal((await s.signIn(OWNER, s.password, browser)).status, 303, 'during a flood')
    await Promise.all(flood)
  } finally {
    s.close()
  }
})

test('SEC-44: wrong passwords sent with the owner\'s address do not block a change that asks for the password again', async () => {
  const s = await server()
  try {
    for (let i = 0; i < 6; i++) await s.signIn(OWNER, 'a-wrong-guess')
    assert.equal((await s.release(OWNER, s.password)).status, 200, 'the signed-in owner releases the kill switch')
  } finally {
    s.close()
  }
})

test('SEC-44: a stolen session has 5 tries at the password again, whatever address it names', async () => {
  const s = await server()
  try {
    const statuses: number[] = []
    for (let i = 0; i < 12; i++) statuses.push((await s.release(`203.0.113.${i}`, 'a-wrong-guess')).status)
    assert.equal(statuses.filter(x => x === 403).length, 5, `statuses: ${statuses.join(',')}`)
    // The owner's own session is another one.
    assert.equal((await s.release(OWNER, s.password, s.sessions.issue('admin'))).status, 200)
  } finally {
    s.close()
  }
})

test('SEC-44: the browser\'s mark opens nothing: 5 tries like any client, and a made-up one counts by its address', async () => {
  const s = await server()
  try {
    const mark = s.kept(await s.signIn(OWNER, s.password)).find(c => !c.startsWith('foxagent_session='))!
    assert.equal((await raw(s.port, { method: 'GET', path: '/api/state', headers: { cookie: mark } })).status, 401)
    const guesses: number[] = []
    for (let i = 0; i < 8; i++) guesses.push((await s.signIn(`203.0.113.${i}`, 'a-wrong-guess', mark)).status)
    assert.deepEqual(guesses, [401, 401, 401, 401, 401, 429, 429, 429])
    const [name, value] = mark.split('=') as [string, string]
    const forged: number[] = []
    for (let i = 0; i < 8; i++) forged.push((await s.signIn('192.0.2.1', 'a-wrong-guess', `${name}=${i}${value.slice(1)}`)).status)
    assert.equal(forged.filter(x => x === 401).length, 5, `statuses: ${forged.join(',')}`)
  } finally {
    s.close()
  }
})
