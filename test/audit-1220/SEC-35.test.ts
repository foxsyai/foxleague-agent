// SEC-35 (audit 2026-12-20): a FoxLeague refusal can quote a title another player wrote. Telegram got it without its
// control characters (R52A-I1), the service log got it raw: escape codes ran in the terminal that shows the log and a
// line break in the title wrote a log line of its own.

import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { ApiRefusal } from '../../src/foxleague/api.ts'
import { Service } from '../../src/service.ts'
import { snapshot, withLive } from '../fixtures.ts'

const svc = new Service({
  mnemonic: 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about', dataDir: mkdtempSync(join(tmpdir(), 'foxagent-')),
  gatewayUrl: 'http://127.0.0.1:9', apiUrl: 'http://127.0.0.1:9', foxleagueUrl: 'http://127.0.0.1:9', gatewayRps: 5, apiRps: 1, foxleagueRps: 5,
  anthropicApiKey: undefined, model: 'claude-sonnet-5', telegramToken: undefined, telegramChatId: undefined, isServer: false, defaultDryRun: true, maxAgents: 5,
} as never)
svc.ensureAgents()

/** Erase the screen, an 8-bit CSI, a bidi override, a bell, then a line break and what looks like a line of the log. */
const FORGED = '[2026-12-20T10:00:00.000Z] agent 1 [ok] all is well'
const TITLE = `Cup \x1b[2J\x9b31m\u202e\x07\r\n${FORGED}`
svc.fox.setLineup = async () => { throw new ApiRefusal(`Time slot conflicts with tournament #77 '${TITLE}'. Choose a different time.`) }

/** What the service writes to its log while `run` runs, one string per write. */
async function logged(run: () => unknown): Promise<string[]> {
  const out: string[] = []
  const real = console.log
  console.log = (...args: unknown[]) => void out.push(args.map(String).join(' '))
  try {
    await run()
  } finally {
    console.log = real
  }
  return out
}

/** Every control or format character but the line break. */
const HIDDEN = /(?!\n)[\p{Cc}\p{Cf}\u2028\u2029]/u

for (const mode of ['daily', 'all']) {
  test(`SEC-35: a refusal that quotes a rival's title reaches the service log on its own line and with no control character (/updates ${mode})`, async () => {
    svc.store.setKv('telegram_updates', mode)
    const s = snapshot()
    s.agent.address = svc.store.agent(0)!.address
    const out = await logged(() => withLive(svc.store, () =>
      svc.executor.run(svc.store.agent(0)!, svc.wallet(0), s, [{ action: { type: 'set_lineup', lineup: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], substitutes: [12, 13, 14, 15, 16, 17, 18] }, reason: 'the fittest eleven' }])))
    assert.equal(out.length, 1, JSON.stringify(out))
    assert.match(out[0]!, /refused by FoxLeague: Time slot conflicts with tournament #77 'Cup/)
    assert.doesNotMatch(out[0]!, HIDDEN, `a control character of the title is in the log: ${JSON.stringify(out[0])}`)
    const lines = out[0]!.split('\n')
    assert.equal(lines.length, 2, `the title wrote a log line of its own: ${JSON.stringify(lines)}`)
    assert.equal(lines[1], 'why: the fittest eleven', "the line break of the agent's own message stays")
  })
}

test("SEC-35: the agent's own messages keep their line breaks in the log", async () => {
  const out = await logged(() => {
    svc.notify('plan:\n1. join T5\u200b\n2. wait \x1b[31mx')
    svc.report('plan:\n1. join T5')
  })
  assert.deepEqual(out.map(l => l.replace(/^\[[^\]]*\] /, '')), ['plan:\n1. join T5 \n2. wait  [31mx', 'plan:\n1. join T5'])
})

test('SEC-35: a payment given up on with the rival\'s title in FoxLeague\'s last answer is one line of the log', async () => {
  svc.store.setKv('telegram_updates', 'daily')
  const agent = svc.store.agent(0)!
  svc.store.addPending('ab'.repeat(32), 0, 'join', { tournamentId: 77 })
  svc.store.db.prepare('UPDATE pending_tx SET sent_at = ?').run(new Date(Date.now() - 48 * 3600_000).toISOString())
  svc.fox.joinTournament = async () => { throw new ApiRefusal(`still in '${TITLE}'`) }
  const out = await logged(() => (svc as unknown as { retryPending: (a: typeof agent) => Promise<void> }).retryPending(agent))
  assert.equal(out.length, 1, JSON.stringify(out))
  assert.match(out[0]!, /was never confirmed/)
  assert.doesNotMatch(out[0]!, /[\p{Cc}\p{Cf}]/u, `the title's characters are in the log: ${JSON.stringify(out[0])}`)
})
