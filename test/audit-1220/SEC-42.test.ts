// SEC-42 (audit 2026-12-20): nginx limits the sign-in page by its path (`location = /login`) and passes the request
// target on as the client wrote it. "//x/login" is the page /x/login for nginx and /login for the app's URL parser, which
// also reads a backslash as a slash, so such a target reached the sign-in outside the limit of 30 a minute.

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { raw, webService } from '../audit-1116/web-helpers.ts'

const form = { 'content-type': 'application/x-www-form-urlencoded' }

test('SEC-42: the sign-in answers to the one spelling that nginx limits, /login', async () => {
  const { port, password, close } = await webService()
  try {
    const post = async (path: string, pw: string) => (await raw(port, { method: 'POST', path, headers: form, body: `username=admin&password=${pw}` })).status
    const spellings = ['//x/login', '//x/../login', '/\\x/login', '/x/..\\login', '/a\\..\\login', '/./login', '/%2e/login', '/x/../login']
    const answers: Record<string, number> = {}
    for (const path of spellings) answers[path] = await post(path, 'a-wrong-guess')
    assert.deepEqual(answers, Object.fromEntries(spellings.map(p => [p, 400])), 'a target that is not written /login must not reach the password check')
    // Nothing of it was counted: 8 wrong passwords would have locked this address.
    assert.equal(await post('/login', password), 303)
    assert.equal(await post('/login?from=bookmark', password), 303)
  } finally {
    close()
  }
})

test('SEC-42: the pages a browser asks for answer as before', async () => {
  const { port, cookie, close } = await webService()
  try {
    const get = async (path: string, headers: Record<string, string> = {}) => (await raw(port, { method: 'GET', path, headers })).status
    assert.equal(await get('/login'), 200)
    assert.equal(await get('/login?next=a\\b'), 200)
    assert.equal(await get('/healthz'), 200)
    assert.equal(await get('/'), 303)
    const signedIn = { cookie: `foxagent_session=${cookie}` }
    assert.equal(await get('/', signedIn), 200)
    assert.equal(await get('/api/state?chat=a//b', signedIn), 200)
  } finally {
    close()
  }
})
