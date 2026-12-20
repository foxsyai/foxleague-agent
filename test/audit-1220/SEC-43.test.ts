// SEC-43 (audit 2026-12-20): while the agent restarts, another program of this machine can take the dashboard's port. The
// open page then hands it the session cookie every 15 seconds and whoever opens the dashboard sees that program's page.
// The sessions stayed valid once the dashboard was back, and the message did not say to keep away from the port.

import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import type { Server } from 'node:http'
import { createServer, type AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import type { Config } from '../../src/config.ts'
import { Service } from '../../src/service.ts'
import { hashPassword } from '../../src/web/auth.ts'
import * as web from '../../src/web/server.ts'

const TEST_WORDS = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about'
const password = 'correct-horse-battery'
const creds = { username: 'admin', passwordHash: hashPassword(password), secretKey: 'k'.repeat(64) }

const until = async (ok: () => boolean, what: string): Promise<void> => {
  const end = Date.now() + 15_000
  while (!ok() && Date.now() < end) await new Promise(r => setTimeout(r, 10))
  assert.ok(ok(), `waited too long: ${what}`)
}

/** An install whose owner signed in, and whose dashboard then closed as it does when the agent stops. */
async function stoppedAgent() {
  const dir = mkdtempSync(join(tmpdir(), 'foxagent-sec43-'))
  const svc = new Service({
    mnemonic: TEST_WORDS, dataDir: dir, gatewayUrl: 'http://127.0.0.1:9', apiUrl: 'http://127.0.0.1:9', foxleagueUrl: 'http://127.0.0.1:9',
    gatewayRps: 5, apiRps: 1, foxleagueRps: 5, anthropicApiKey: undefined, model: 'claude-sonnet-5-5', telegramToken: undefined, telegramChatId: undefined,
    isServer: false, defaultDryRun: true, maxAgents: 5,
  } as Config)
  svc.ensureAgents()
  ;(svc as unknown as { schedule: unknown }).schedule = () => undefined
  const said: string[] = []
  svc.notify = text => void said.push(text)
  const servers: Server[] = []
  const start = (port: number, o: { retryMs?: number; previousExitMs?: number } = {}) => {
    const server = web.startWeb(svc, creds, port, '127.0.0.1', o)
    servers.push(server)
    return server
  }
  const stop = async (server: Server) => {
    server.closeAllConnections()
    await new Promise<void>(done => server.close(() => done()))
  }
  const first = start(0)
  await once(first, 'listening')
  const port = (first.address() as AddressInfo).port
  const url = `http://127.0.0.1:${port}`
  const signIn = async () => {
    const res = await fetch(`${url}/login`, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded', origin: url }, body: `username=admin&password=${password}` })
    assert.equal(res.status, 303)
    return /foxagent_session=([^;]+)/.exec(res.headers.get('set-cookie') ?? '')![1]!
  }
  const state = async (cookie: string) => (await fetch(`${url}/api/state`, { headers: { cookie: `foxagent_session=${cookie}` } })).status
  const cookie = await signIn()
  assert.equal(await state(cookie), 200)
  await stop(first)
  const close = async () => {
    for (const s of servers) if (s.listening) await stop(s)
    else s.close()
    await svc.stop()
    rmSync(dir, { recursive: true, force: true })
  }
  return { svc, said, port, start, stop, signIn, state, cookie, close }
}

test('SEC-43: a session the port\'s other holder may have seen is dead when the dashboard is back, also after a restart, and the owner is told to keep away', async () => {
  const a = await stoppedAgent()
  const other = createServer().listen(a.port, '127.0.0.1')
  await once(other, 'listening')
  try {
    const server = a.start(a.port, { retryMs: 40, previousExitMs: 200 })
    await until(() => a.said.some(t => /could not start: port/.test(t)), 'the first message')
    await new Promise(r => setTimeout(r, 500)) // several tries later
    other.close()
    await until(() => server.listening, 'the dashboard is back')
    assert.equal(await a.state(a.cookie), 401, 'the cookie the open page sent to the other program still opens the dashboard')
    const warnings = a.said.filter(t => /Do not open the dashboard/.test(t))
    assert.equal(warnings.length, 1, `warned once, not at every try: ${JSON.stringify(a.said)}`)
    assert.match(warnings[0]!, new RegExp(`port ${a.port}\\b`))
    assert.match(warnings[0]!, /do not type your password/)
    assert.match(warnings[0]!, /until the agent says that the dashboard is back/)
    assert.match(warnings[0]!, /signed out/)
    assert.equal(a.said.at(-1), `The dashboard is back: it answers on port ${a.port}.`)
    // The owner signs in again and stays signed in, over the next restart too. The old session stays dead.
    const fresh = await a.signIn()
    assert.equal(await a.state(fresh), 200)
    await a.stop(server)
    const next = a.start(a.port)
    await until(() => next.listening, 'the next start')
    assert.deepEqual([await a.state(a.cookie), await a.state(fresh)], [401, 200])
  } finally {
    other.close()
    await a.close()
  }
})

/** Another process on the port, recorded as the one that served the dashboard before: the agent's own previous process. */
async function previousProcess(a: { svc: Service; port: number }) {
  const child = spawn(process.execPath, ['-e', `require('node:net').createServer().listen(${a.port}, '127.0.0.1', () => console.log('up'))`], { stdio: ['ignore', 'pipe', 'inherit'] })
  await once(child.stdout, 'data')
  a.svc.store.setKv('dashboard_pid', String(child.pid))
  return { end: async () => { if (child.exitCode === null && child.signalCode === null) { child.kill('SIGKILL'); await once(child, 'exit') } } }
}

test('SEC-43: the agent\'s own previous process, on its way out, signs nobody out', async () => {
  const a = await stoppedAgent()
  const previous = await previousProcess(a)
  try {
    const server = a.start(a.port, { retryMs: 40, previousExitMs: 10_000 })
    await until(() => a.said.length > 0, 'the first message')
    await new Promise(r => setTimeout(r, 200))
    await previous.end()
    await until(() => server.listening, 'the dashboard is back')
    assert.equal(await a.state(a.cookie), 200, 'the owner is still signed in')
    assert.equal(a.said.filter(t => /Do not open the dashboard/.test(t)).length, 0, a.said.join('\n'))
  } finally {
    await previous.end()
    await a.close()
  }
})

test('SEC-43: a process that keeps the port longer than an agent takes to end is another program, whatever its number', async () => {
  const a = await stoppedAgent()
  const previous = await previousProcess(a) // a number the system gave to another program after the agent ended
  try {
    const server = a.start(a.port, { retryMs: 40, previousExitMs: 200 })
    await until(() => a.said.some(t => /Do not open the dashboard/.test(t)), 'the warning')
    await previous.end()
    await until(() => server.listening, 'the dashboard is back')
    assert.equal(await a.state(a.cookie), 401)
  } finally {
    await previous.end()
    await a.close()
  }
})

test('SEC-43: a normal restart signs nobody out, and the wait for the previous process is longer than its way out', async () => {
  const a = await stoppedAgent()
  try {
    const server = a.start(a.port)
    await until(() => server.listening, 'the restart')
    assert.equal(await a.state(a.cookie), 200)
    assert.deepEqual(a.said, [])
  } finally {
    await a.close()
  }
  const exits = [...readFileSync(new URL('../../src/service.ts', import.meta.url), 'utf8').matchAll(/setTimeout\(\(\) => (?:this|process)\.exit\([^)]*\), (\d+)\)/g)].map(m => Number(m[1]))
  assert.equal(exits.length, 2, 'the two ways the agent ends: a stop and an update')
  assert.ok(web.PREVIOUS_EXIT_MS >= 3 * Math.max(...exits), `${web.PREVIOUS_EXIT_MS} ms`)
})
