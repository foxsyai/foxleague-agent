// SEC-47 (audit 2026-12-20): a dashboard session without the password could ask for paid AI answers without end: Talk to
// the manager (Clear let a second one start while the first was still written), Plan now, and Retire, Restore, Resume in
// a loop. A run of calls no person makes is now held to a slow rate. Nobody who types or presses by hand meets it, and
// the plans of the agent's own schedule and what the owner asks with /do are never held back.

import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtempSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import type { Config } from '../../src/config.ts'
import { Service } from '../../src/service.ts'
import { Sessions, hashPassword } from '../../src/web/auth.ts'
import { startWeb } from '../../src/web/server.ts'
import { snapshot } from '../fixtures.ts'

const MINUTE = 60_000

function service(t: TestContext) {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() })
  const svc = new Service({
    mnemonic: `${'abandon '.repeat(11)}about`, dataDir: mkdtempSync(join(tmpdir(), 'foxagent-sec47-')), gatewayUrl: 'http://127.0.0.1:9', apiUrl: 'http://127.0.0.1:9', foxleagueUrl: 'http://127.0.0.1:9',
    gatewayRps: 5, apiRps: 1, foxleagueRps: 5, anthropicApiKey: 'test-key', model: 'claude-sonnet-5-5', telegramToken: undefined, telegramChatId: undefined,
    isServer: false, defaultDryRun: true, maxAgents: 5,
  } as Config)
  svc.ensureAgents()
  svc.store.addAgent(1, svc.wallet(1).address)
  const paid = { chat: 0, plans: 0 }
  /** When each scheduled tick is due, in ms from now (Restore schedules one). */
  const due: number[] = []
  Object.assign(svc as object, {
    schedule: (_: number, ms: number) => void due.push(ms), notify: () => undefined, report: () => undefined, inActiveHours: () => true, waitingForFunds: () => null,
    retryPending: async () => undefined, noticeInvitations: async () => undefined, snapshot: async () => snapshot(), pause: async () => undefined,
  })
  Object.assign(svc.strategist as object, {
    discuss: async () => (paid.chat++, { reply: 'fine', proposal: null, usd: 0.01 }),
    plan: async () => (paid.plans++, { summary: 'nothing to do', actions: [], rejected: [], usage: { inputTokens: 1, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0, usd: 0.01, servedBy: 'claude-sonnet-5-5' }, stopReason: 'tool_use' }),
  })
  return { svc, paid, due, later: (ms: number) => t.mock.timers.tick(ms) }
}

/** A signed-in browser that does not know the password. */
async function session(svc: Service, use: (post: (path: string, body?: object) => Promise<{ status: number; error?: string }>) => Promise<void>) {
  const creds = { username: 'admin', passwordHash: hashPassword('correct-horse-battery'), secretKey: 'k'.repeat(64) }
  const server = startWeb(svc, creds, 0)
  if (!server.listening) await once(server, 'listening')
  try {
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
    const sessions = new Sessions(creds.secretKey, creds.passwordHash)
    const cookie = sessions.issue('admin')
    const headers = { cookie: `foxagent_session=${cookie}`, origin: url, 'x-csrf-token': sessions.csrfFor(cookie), 'content-type': 'application/json' }
    await use(async (path, body = {}) => {
      const res = await fetch(`${url}${path}`, { method: 'POST', headers, body: JSON.stringify(body) })
      return { status: res.status, error: ((await res.json()) as { error?: string }).error }
    })
  } finally {
    server.close()
  }
}

test('SEC-47: a session that writes to the manager in a loop is held to a slow rate, Clear or not', async t => {
  const { svc, paid, later } = service(t)
  await session(svc, async post => {
    let last = { status: 0 } as { status: number; error?: string }
    for (let i = 0; i < 300; i++) {
      last = await post('/api/agents/0/advise', { message: `again ${i}` })
      if (i % 10 === 0) await post('/api/chat/clear')
    }
    assert.ok(paid.chat <= 120, `300 messages in a loop bought ${paid.chat} answers`)
    assert.equal(last.status, 409, 'turned away like a message sent while another is answered: the page gives it back')
    assert.match(last.error!, /Send this one again in 5 minutes/)
    assert.equal(svc.chatLines().some(l => l.text === 'again 299'), false, 'it is not said')
    later(24 * 60 * MINUTE)
  })
  // A day later a full run is there again, no more.
  const before = paid.chat
  for (let i = 0; i < 300; i++) await svc.discuss('again', 'web UI, admin', [0]).catch(() => undefined)
  assert.equal(paid.chat - before, 120)
})

test('SEC-47: a session that presses Plan now in a loop is held to a slow rate, per agent', async t => {
  const { svc, paid, later } = service(t)
  await session(svc, async post => {
    let last = { status: 0 } as { status: number; error?: string }
    for (let i = 0; i < 100; i++) {
      last = await post('/api/agents/0/tick')
      // The plan has no action here, so it ends at once: the next press never meets "still running".
      while ((svc as unknown as { busy: Set<number> }).busy.has(0)) await new Promise(r => setImmediate(r))
    }
    assert.ok(paid.plans <= 30, `100 presses in a loop bought ${paid.plans} plans`)
    assert.equal(last.status, 409)
    assert.match(last.error!, /agent 1: .*in 30 minutes/)
    assert.equal((await post('/api/agents/1/tick')).status, 200, 'the other agent has its own count')
  })
  const before = paid.plans
  assert.equal(await svc.tick(0, undefined, { scheduled: true }), 'nothing to do', 'its own schedule goes on')
  assert.equal(await svc.tick(0, 'play a ranked match'), 'nothing to do', 'so does what the owner asks with /do')
  later(30 * MINUTE)
  assert.equal(await svc.tick(0), 'nothing to do', 'half an hour later one more')
  assert.match(await svc.tick(0), /in 30 minutes/)
  assert.equal(paid.plans - before, 3)
})

test('SEC-47: Retire, Restore and Resume in a loop is no way round it', async t => {
  const { svc, paid, due } = service(t)
  for (let i = 0; i < 100; i++) {
    svc.store.setPaused(1, true)
    svc.store.retireAgent(1, { at: new Date().toISOString(), by: 'test', team: null, egld: null, foxsy: null, usd: null })
    svc.restoreAgent(1, 'web UI, admin')
    svc.store.setPaused(1, false)
    if (due.at(-1)! <= 20_000) await svc.tick(1, undefined, { scheduled: true })
  }
  assert.ok(paid.plans <= 30, `100 rounds bought ${paid.plans} plans`)
  assert.equal(due[0], 20_000, 'a restore by hand plans 20 seconds later, as before')
  assert.equal(due.at(-1), 30 * MINUTE)
})

test('SEC-47: an owner who writes every minute for two hours and plans every three minutes for an hour meets no limit', async t => {
  const { svc, paid, later } = service(t)
  for (let i = 0; i < 120; i++) {
    await svc.discuss(`message ${i}`, 'web UI, admin', [0])
    if (i < 60 && i % 3 === 0) assert.equal(await svc.tick(0), 'nothing to do')
    later(MINUTE)
  }
  assert.deepEqual(paid, { chat: 120, plans: 20 })
})
