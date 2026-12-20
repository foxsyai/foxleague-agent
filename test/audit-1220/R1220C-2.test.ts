// R1220C-2 (review of SEC-47, 2026-12-20): "30 plans started by hand per agent, then one every 30 minutes". Restore
// counted its plan when it scheduled it, but once the 30 were spent the count was at its cap and the allowance forgot
// that call at the next look. The plan of the Restore ran and Plan now passed in the same half hour: a session without
// the password bought two plans every 30 minutes for one agent (38 in 10 hours, not 20). The call a Restore books ahead
// now counts in the cap (src/util/allowance.ts), so Restore and Plan now share the slow rate.

import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import type { Config } from '../../src/config.ts'
import { Service } from '../../src/service.ts'
import { Allowance } from '../../src/util/allowance.ts'
import { snapshot } from '../fixtures.ts'

const MINUTE = 60_000

test('R1220C-2: after the 30 plans by hand, Restore in a loop next to Plan now buys one plan every 30 minutes', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() })
  const dir = mkdtempSync(join(tmpdir(), 'r1220c2-'))
  const svc = new Service({
    mnemonic: `${'abandon '.repeat(11)}about`, dataDir: dir, gatewayUrl: 'http://127.0.0.1:9', apiUrl: 'http://127.0.0.1:9', foxleagueUrl: 'http://127.0.0.1:9',
    gatewayRps: 5, apiRps: 1, foxleagueRps: 5, anthropicApiKey: 'test-key', model: 'claude-sonnet-5-5', telegramToken: undefined, telegramChatId: undefined,
    isServer: false, defaultDryRun: true, maxAgents: 5,
  } as Config)
  try {
    svc.ensureAgents()
    svc.store.addAgent(1, svc.wallet(1).address)
    let plans = 0
    const due: number[] = []
    Object.assign(svc as object, {
      schedule: (_: number, ms: number) => void due.push(ms), notify: () => undefined, report: () => undefined, inActiveHours: () => true, waitingForFunds: () => null,
      retryPending: async () => undefined, noticeInvitations: async () => undefined, snapshot: async () => snapshot(), pause: async () => undefined,
    })
    Object.assign(svc.strategist as object, {
      plan: async () => (plans++, { summary: 'nothing to do', actions: [], rejected: [], usage: { inputTokens: 1, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0, usd: 0.01, servedBy: 'claude-sonnet-5-5' }, stopReason: 'tool_use' }),
    })
    for (let i = 0; i < 40; i++) await svc.tick(1)
    assert.equal(plans, 30, 'the 30 plans by hand')

    // Ten hours of a loop a signed-in page can run without the password: Plan now every minute, and Retire, Restore and
    // Resume whenever no restored plan waits. The restored plan runs when the service's timer would fire.
    plans = 0
    let restoredAt: number | null = null
    for (let minute = 0; minute < 10 * 60; minute++) {
      await svc.tick(1)
      if (restoredAt === null) {
        svc.store.setPaused(1, true)
        svc.store.retireAgent(1, { at: new Date().toISOString(), by: 'test', team: null, egld: null, foxsy: null, usd: null })
        svc.restoreAgent(1, 'web UI, admin')
        svc.store.setPaused(1, false)
        restoredAt = Date.now() + due.at(-1)!
      }
      if (restoredAt !== null && restoredAt <= Date.now()) {
        await svc.tick(1, undefined, { scheduled: true })
        restoredAt = null
      }
      t.mock.timers.tick(MINUTE)
    }
    assert.ok(plans <= 21, `one every 30 minutes is 20 plans in 10 hours: this loop bought ${plans}`)
    assert.ok(plans >= 19, `the slow rate still lets one through every 30 minutes: ${plans}`)
  } finally {
    await svc.stop()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('R1220C-2: a call booked ahead counts in the cap, a second booking before its moment replaces it', () => {
  const now = 1_000_000_000
  const a = new Allowance(3, MINUTE)
  for (let i = 0; i < 3; i++) a.take(now)
  assert.equal(a.waitMs(now), MINUTE, 'the burst is spent')
  assert.equal(a.book(now), MINUTE, 'booked for the moment the next call is due')
  assert.equal(a.waitMs(now), 2 * MINUTE, 'the call after it waits one more step')
  assert.equal(a.book(now + 10_000), MINUTE - 10_000, 'the same moment: its first booking never came')
  assert.equal(a.waitMs(now + MINUTE), MINUTE, 'at its moment the booked call is spent, the next is one step on')
  assert.equal(a.waitMs(now + 2 * MINUTE), 0)
})
