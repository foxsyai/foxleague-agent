// R1220C-1 (review of SEC-43, 2026-12-20; also on main): the dashboard listened on 127.0.0.1 only while the installer,
// the README and the app's own 421 text send the owner to http://localhost:PORT. Another program of the machine could
// listen on [::1]:PORT next to the running agent: browsers and curl try ::1 first for localhost, so that program
// answered at the dashboard's address and was handed the session cookie. Nothing failed to listen, so the guard of
// SEC-43 never ran. Bound to 127.0.0.1, the dashboard now holds [::1]:PORT too, the same app with every check. A taken
// [::1]:PORT is handled as SEC-43 handles a taken port; only "no IPv6 here" is let go.

import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { request } from 'node:http'
import { createServer, type AddressInfo, type Server } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import type { Config } from '../../src/config.ts'
import { Service } from '../../src/service.ts'
import { Sessions, hashPassword } from '../../src/web/auth.ts'
import { startWeb } from '../../src/web/server.ts'

const creds = { username: 'admin', passwordHash: hashPassword('correct-horse-battery'), secretKey: 'k'.repeat(64) }

/** Whether this machine has the IPv6 loopback at all (a container may not). */
async function hasIpv6(): Promise<boolean> {
  const probe = createServer()
  try {
    probe.listen(0, '::1')
    await Promise.race([once(probe, 'listening'), once(probe, 'error').then(([e]) => { throw e })])
    return true
  } catch {
    return false
  } finally {
    probe.close()
  }
}
const ipv6 = await hasIpv6()

const until = async (ok: () => boolean | Promise<boolean>, what: string): Promise<void> => {
  const end = Date.now() + 10_000
  while (!(await ok()) && Date.now() < end) await new Promise(r => setTimeout(r, 20))
  assert.ok(await ok(), `waited too long: ${what}`)
}

/** A free port on 127.0.0.1 that no test server holds now. */
async function freePort(): Promise<number> {
  const s = createServer().listen(0, '127.0.0.1')
  await once(s, 'listening')
  const port = (s.address() as AddressInfo).port
  await new Promise(done => s.close(done))
  return port
}

async function agent(port: number, o: { retryMs?: number; previousExitMs?: number; ipv6Loopback?: string } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'foxagent-r1220c1-'))
  const svc = new Service({
    mnemonic: `${'abandon '.repeat(11)}about`, dataDir: dir, gatewayUrl: 'http://127.0.0.1:9', apiUrl: 'http://127.0.0.1:9', foxleagueUrl: 'http://127.0.0.1:9',
    gatewayRps: 5, apiRps: 1, foxleagueRps: 5, anthropicApiKey: undefined, model: 'claude-sonnet-5-5', telegramToken: undefined, telegramChatId: undefined,
    isServer: false, defaultDryRun: true, maxAgents: 5,
  } as Config)
  svc.ensureAgents()
  ;(svc as unknown as { schedule: unknown }).schedule = () => undefined
  const said: string[] = []
  svc.notify = text => void said.push(text)
  // A session issued before the dashboard starts, as the owner's open page holds one.
  const cookie = new Sessions(creds.secretKey, creds.passwordHash).issue('admin')
  const server = startWeb(svc, creds, port, '127.0.0.1', o)
  await once(server, 'listening')
  const bound = (server.address() as AddressInfo).port
  const state = async (at: string, headers: Record<string, string> = {}) => (await fetch(`http://${at}:${bound}/api/state`, { headers: { cookie: `foxagent_session=${cookie}`, ...headers } })).status
  const close = async () => {
    server.closeAllConnections()
    await new Promise<void>(done => server.close(() => done()))
    await svc.stop()
    rmSync(dir, { recursive: true, force: true })
  }
  return { svc, said, server, port: bound, cookie, state, close }
}

/** Whether another program of the machine can listen on [::1]:port now. */
async function otherCanListen(port: number): Promise<boolean> {
  const other = createServer()
  const ok = await new Promise<boolean>(done => {
    other.once('listening', () => done(true))
    other.once('error', () => done(false))
    other.listen(port, '::1')
  })
  if (ok) await new Promise(done => other.close(done))
  return ok
}

test('R1220C-1: bound to 127.0.0.1, the dashboard holds [::1]:PORT too, so no other program stands at http://localhost:PORT', { skip: !ipv6 && 'no IPv6 loopback here' }, async () => {
  const a = await agent(0)
  try {
    await until(async () => (await fetch(`http://[::1]:${a.port}/healthz`).catch(() => null))?.status === 200, 'the dashboard answers on [::1]')
    assert.equal(await otherCanListen(a.port), false, 'another program took [::1] next to the running dashboard')
    assert.equal(await a.state('[::1]'), 200, 'the same sessions')
    assert.deepEqual(a.said, [], 'nothing to tell')
  } finally {
    await a.close()
  }
  assert.equal(await otherCanListen(a.port), true, 'closed with the dashboard')
})

test('R1220C-1: the [::1] listener keeps every check of the 127.0.0.1 one', { skip: !ipv6 && 'no IPv6 loopback here' }, async () => {
  const a = await agent(0)
  try {
    await until(async () => (await fetch(`http://[::1]:${a.port}/healthz`).catch(() => null))?.status === 200, 'the dashboard answers on [::1]')
    const status = await new Promise<number>((done, fail) => request({ host: '::1', port: a.port, path: '/api/state', headers: { host: 'evil.example', cookie: `foxagent_session=${a.cookie}` } }, res => (res.resume(), done(res.statusCode ?? 0))).on('error', fail).end())
    assert.equal(status, 421, 'a page that points its own name at this machine')
    assert.notEqual((await fetch(`http://[::1]:${a.port}/api/state`)).status, 200, 'no cookie, no state')
    const post = await fetch(`http://[::1]:${a.port}/api/pause`, { method: 'POST', headers: { cookie: `foxagent_session=${a.cookie}`, origin: 'http://evil.example', 'content-type': 'application/json' }, body: '{}' })
    assert.equal(post.status, 403, 'a post from another site')
  } finally {
    await a.close()
  }
})

test('R1220C-1: another program on [::1]:PORT is handled as SEC-43 handles a taken port', { skip: !ipv6 && 'no IPv6 loopback here' }, async () => {
  const port = await freePort()
  const other: Server = createServer().listen(port, '::1')
  await once(other, 'listening')
  const a = await agent(port, { retryMs: 40, previousExitMs: 150 })
  try {
    await until(() => a.said.some(t => /\[::1\]/.test(t)), 'the owner is warned')
    assert.equal(await a.state('127.0.0.1'), 401, 'every session issued before ends: the open page may have sent its cookie there')
    await new Promise(r => setTimeout(r, 300)) // several tries later
    const warnings = a.said.filter(t => /\[::1\]/.test(t))
    assert.equal(warnings.length, 1, `warned once: ${JSON.stringify(a.said)}`)
    assert.match(warnings[0]!, new RegExp(`http://127\\.0\\.0\\.1:${port}\\b`), 'where the dashboard still is')
    assert.match(warnings[0]!, /do not type your password/)
    other.close()
    await until(async () => (await fetch(`http://[::1]:${port}/healthz`).catch(() => null))?.status === 200, 'the agent takes [::1] back')
    await until(() => /back/.test(a.said.at(-1) ?? ''), 'the owner is told it is back')
  } finally {
    other.close()
    await a.close()
  }
})

test('R1220C-1: with no IPv6 address to hold, nothing is said and no session ends', async () => {
  const a = await agent(0, { retryMs: 40, previousExitMs: 0, ipv6Loopback: '2001:db8::7' })
  try {
    await new Promise(r => setTimeout(r, 200))
    assert.deepEqual(a.said, [])
    assert.equal(await a.state('127.0.0.1'), 200)
  } finally {
    await a.close()
  }
})
