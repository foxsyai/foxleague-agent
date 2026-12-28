// The plan knows whether FoxLeague's home stadiums are open and what its agent spent on them this week.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Mnemonic } from '@multiversx/sdk-core'
import type { Config } from '../../src/config.ts'
import { Service } from '../../src/service.ts'
import { renderDigest } from '../../src/snapshot/digest.ts'
import type { AgentSnapshot } from '../../src/snapshot/snapshot.ts'
import { wholeToAtomic } from '../../src/util/encoding.ts'
import { snapshot } from '../fixtures.ts'
import { inHours } from './helpers.ts'

test('STAD-24 the snapshot says from when new round robins with home and away get stadiums', () => {
  const line = (stadiums: unknown) => {
    const s = snapshot()
    s.config = { ...s.config!, stadiums } as never
    return renderDigest(s).split('\n').find(l => l.startsWith('Home stadiums')) ?? ''
  }
  assert.match(line({ tournaments_live_from: inHours(-1), new_tournaments_from: inHours(-1) }), /^Home stadiums: LIVE: a round robin with home and away created since \d{4}/)
  assert.match(line({ tournaments_live_from: '2027-01-01T14:00:00Z', new_tournaments_from: '2027-01-01T14:00:00Z' }), /^Home stadiums: (?:LIVE|not live yet, from 2027-01-01T14:00:00Z)/)
  assert.match(line({ tournaments_live_from: null, new_tournaments_from: inHours(30) }), /not live yet, from \d{4}/)
  assert.match(line({ tournaments_live_from: null, new_tournaments_from: null }), /^Home stadiums: not switched on yet/)
  assert.equal(line(undefined), '')
})

test('STAD-25 the service gives the plan the FOXSY of the last 7 days from the ledger of its mode', () => {
  const dir = mkdtempSync(join(tmpdir(), 'foxagent-stad25-'))
  try {
    const svc = new Service({
      mnemonic: Mnemonic.generate().toString(), dataDir: dir, gatewayUrl: 'http://127.0.0.1:9', apiUrl: 'http://127.0.0.1:9', foxleagueUrl: 'http://127.0.0.1:9',
      gatewayRps: 5, apiRps: 1, foxleagueRps: 5, anthropicApiKey: undefined, model: 'claude-haiku-5-5', telegramToken: undefined, telegramChatId: undefined, isServer: false, defaultDryRun: true, maxAgents: 5,
    } as Config)
    svc.ensureAgents()
    const agent = svc.store.agent(0)!
    const pay = (foxsy: number, daysAgo: number, action = 'shop:stadium', dryRun = false) => svc.store.recordSpend({ agentIndex: 0, at: new Date(Date.now() - daysAgo * 86_400_000), gameDay: 'x', category: 'play', action, foxsyAtomic: wholeToAtomic(foxsy), egldAtomic: 0n, usd: 1, txHash: null, dryRun })
    pay(50, 1)
    pay(90, 6.9)
    pay(70, 7.1)
    pay(1000, 1, 'shop:xp_booster')
    pay(30, 1, 'shop:stadium', true)
    svc.store.creditSpend(pay(20, 2))
    const week = (dry: boolean) => (svc as unknown as { withOneVOnes: (a: unknown, s: AgentSnapshot, dry: boolean) => AgentSnapshot }).withOneVOnes(agent, snapshot(), dry).stadiumFoxsyWeek
    assert.deepEqual([week(false), week(true)], [140, 30])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
