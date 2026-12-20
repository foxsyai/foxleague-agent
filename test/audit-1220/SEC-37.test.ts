// SEC-37 (audit 2026-12-20): a title another player wrote reached the owner's chat with its links, @names and
// /commands as Telegram makes them tappable: a lure in a message of the agent's Telegram account, and one tap on "/pause" in a
// title pauses every agent. The agent's own commands and its explorer links stay tappable.

import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { formatResult, type ExecutionResult } from '../../src/executor/executor.ts'
import { ApiRefusal } from '../../src/foxleague/api.ts'
import { Service } from '../../src/service.ts'
import { Telegram } from '../../src/telegram/telegram.ts'
import { snapshot } from '../fixtures.ts'

/** What Telegram turns into something to tap, by the rules of its own parser (tdlib, MessageEntity.cpp), a little wider. */
function tappable(text: string): string[] {
  const word = '\\p{L}\\p{N}_'
  return [
    `(?<![${word}/<>])/[A-Za-z0-9_]{1,64}(?![${word}/<>])`, // a command
    `(?<![${word}])@[A-Za-z0-9_]{2,32}(?![${word}])`, // a user
    '(?:tg|ton|tonsite)://[A-Za-z0-9_-]+',
    'https?://[^\\s/]+\\.[^\\s/]{2,}\\S*', // an address with its protocol
    '[\\p{L}\\p{N}_~-]+\\.(?:\\p{L}[\\p{L}\\p{M}]+|xn--[a-z0-9]+)(?![\\p{L}\\p{N}_])', // a bare domain
    '(?<![\\d.])\\d{1,3}(?:\\.\\d{1,3}){3}(?![\\d.])', // a bare IPv4 address
  ].flatMap(re => text.match(new RegExp(re, 'giu')) ?? [])
}

const CHAT = '42'
const LURE = '/pause /kill@fox_bot @foxsy_help https://evil.com/claim evil.io/x tg://resolve?domain=evil 203.0.113.7/x пример.рф'
const HASH = 'ab'.repeat(32)

const svc = new Service({
  mnemonic: 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about', dataDir: mkdtempSync(join(tmpdir(), 'foxagent-')),
  gatewayUrl: 'http://127.0.0.1:9', apiUrl: 'http://127.0.0.1:9', foxleagueUrl: 'http://127.0.0.1:9', gatewayRps: 1000, apiRps: 1000, foxleagueRps: 1000,
  anthropicApiKey: undefined, model: 'claude-sonnet-5', telegramToken: undefined, telegramChatId: undefined, isServer: false, defaultDryRun: true, maxAgents: 5,
} as never)
svc.ensureAgents()
svc.store.setKv('telegram_updates', 'all')

/** What Telegram's sendMessage receives while `run` runs, until `n` messages came (each with a Telegram account of its own: no pause between them). */
async function sent(n: number, run: () => unknown, updates: unknown[] = []): Promise<string[]> {
  const out: string[] = []
  const real = globalThis.fetch
  let polled = false
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input)
    if (url.includes('/sendMessage')) out.push((JSON.parse(String(init?.body)) as { text: string }).text)
    if (!url.includes('/getUpdates')) return new Response(JSON.stringify({ ok: true, result: true }), { status: 200 })
    const result = polled ? [] : updates
    polled = true
    if (!result.length) await new Promise(r => setTimeout(r, 20))
    return new Response(JSON.stringify({ ok: true, result }), { status: 200 })
  }) as typeof fetch
  const tg = new Telegram('token', CHAT)
  svc.telegram = tg
  try {
    if (updates.length) void tg.startPolling({ command: (c, a, r) => svc.command(c, a, r), text: t => (svc as unknown as { chatFromTelegram: (t: string) => Promise<{ text: string }> }).chatFromTelegram(t), button: async () => '' })
    await run()
    for (const end = Date.now() + 20_000; out.length < n && Date.now() < end; ) await new Promise(r => setTimeout(r, 5))
    return out
  } finally {
    tg.stop()
    svc.telegram = null
    globalThis.fetch = real
  }
}

/** The agent's answer to what the owner types. */
const answer = async (text: string): Promise<string> =>
  (await sent(1, () => undefined, [{ update_id: 7, message: { chat: { id: 42 }, from: { id: 42 }, date: Math.floor(Date.now() / 1000), text } }]))[0] ?? ''

/** An action's result as the executor hands it to the service. */
function result(r: Partial<ExecutionResult>): void {
  const whole: ExecutionResult = { action: { type: 'sync' }, reason: 'r', status: 'error', summary: 's', costUsd: 0, ...r }
  ;(svc.executor as unknown as { d: { notify: (i: number, t: string, r: ExecutionResult) => void } }).d.notify(0, formatResult(0, whole), whole)
}

test('SEC-37: the checker sees every part of the lure', () => {
  assert.equal(tappable(LURE).length >= 8, true, JSON.stringify(tappable(LURE)))
})

test('SEC-37: an invitation whose title or refusal holds a link or a command has nothing to tap', async () => {
  const s = snapshot()
  const invitation = (id: number, title: string, refusal: string | null) => ({
    tournament_id: id, title, tier: 'silver', entry_fee_foxsy: 1000, wave: 1, expires_at: new Date(Date.now() + 3600_000).toISOString(),
    seats_lock_at: new Date(Date.now() + 7200_000).toISOString(), can_accept: refusal === null, refusal, prize_atomic: null, tournament: null,
  })
  const notice = (inv: unknown) => {
    s.auth!.invitations = [inv] as never
    return (svc as unknown as { noticeInvitations: (i: number, s: unknown) => Promise<void> }).noticeInvitations(0, s)
  }
  for (const [n, part] of LURE.split(' ').entries()) {
    const [title] = await sent(1, () => notice(invitation(3001 + n, part, null)))
    assert.match(title!, /invited to the League \+ Knockout/)
    assert.deepEqual(tappable(title!), [], `the title ${part}: ${title}`)
    const [refusal] = await sent(1, () => notice(invitation(3101 + n, 'Champions', `still in ${part}`)))
    assert.match(refusal!, /FoxLeague says it cannot be accepted now: still in/)
    assert.deepEqual(tappable(refusal!), [], `the refusal with ${part}: ${refusal}`)
  }
})

test('SEC-37: an action result that quotes the title keeps only its own explorer link', async () => {
  const [text] = await sent(1, () => result({ status: 'unconfirmed', summary: `join T77: refused by FoxLeague: Time slot conflicts with tournament #78 '${LURE}'.`, reason: `"${LURE}" looks weak`, txHash: HASH }))
  assert.match(text!, /Time slot conflicts with tournament #78/)
  const link = `https://explorer.multiversx.com/transactions/${HASH}`
  assert.ok(text!.split('\n').includes(link), `the agent's own link stays as it is: ${text}`)
  assert.deepEqual(tappable(text!.replace(link, '')), [], text)
})

test('SEC-37: a payment given up on that quotes the title has nothing to tap', async () => {
  const agent = svc.store.agent(0)!
  svc.store.addPending('cd'.repeat(32), 0, 'join', { tournamentId: 77 })
  svc.store.db.prepare('UPDATE pending_tx SET sent_at = ?').run(new Date(Date.now() - 48 * 3600_000).toISOString())
  svc.fox.joinTournament = async () => { throw new ApiRefusal(`still in '${LURE}'`) }
  const [text] = await sent(1, () => (svc as unknown as { retryPending: (a: typeof agent) => Promise<void> }).retryPending(agent))
  assert.match(text!, /was never confirmed/)
  assert.deepEqual(tappable(text!), [], text)
})

test('SEC-37: /log has nothing to tap, in a refusal or in what the model wrote about a strategy', async () => {
  // As a version before this fix stored it: the summary of changes is the manager's own text.
  svc.store.log({ agentIndex: 0, kind: 'control', status: 'info', summary: `strategy updated (Telegram): skip '${LURE}'` })
  svc.store.log({ agentIndex: 0, kind: 'join_tournament', status: 'error', summary: `join T77: refused by FoxLeague: still in '${LURE}'` })
  const text = await answer('/log 1')
  assert.match(text, /still in '/)
  assert.match(text, /strategy updated \(Telegram\): skip '/)
  assert.deepEqual(tappable(text), [], text)
})

test("SEC-37: an applied proposal is stored with nothing to tap in the model's summary of changes", () => {
  const p = (svc as unknown as { proposals: { add: (p: object) => { id: string } } }).proposals.add({ agents: [0], strategy: 'Play the free cups first.', changes: `skips\n'${LURE}'`, source: 'web UI' })
  svc.applyProposal(p.id, 'web UI')
  const row = svc.store.activity(0, 1)[0]!
  assert.match(row.summary, /^strategy updated \(web UI\): skips '/)
  assert.deepEqual(tappable(row.summary), [], row.summary)
  assert.equal(svc.store.agent(0)!.settings.strategy, 'Play the free cups first.', 'the strategy itself is saved as written')
})

test('SEC-37: a plan, /plan, /ask and the manager that repeat the title have nothing to tap', async () => {
  const plan = { summary: `T77 "${LURE}" is full`, actions: [], rejected: [], usage: { inputTokens: 1, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0, usd: 0.001, servedBy: 'x' }, stopReason: 'tool_use' }
  const own = svc as unknown as Record<string, unknown>
  own.strategist = { model: 'x', effort: 'low', ask: async () => ({ answer: `T77 is "${LURE}"`, usd: 0 }) }
  own.strategistFor = () => ({ plan: async () => plan })
  const [told] = await sent(1, () => (svc as unknown as { makePlan: (a: unknown, s: unknown) => Promise<unknown> }).makePlan(svc.store.agent(0)!, snapshot()))
  assert.match(told!, /^agent 1 plan: T77/)
  assert.deepEqual(tappable(told!), [], told)
  const again = await answer('/plan 1')
  assert.match(again, /^agent 1 plan: T77/)
  assert.deepEqual(tappable(again), [], again)
  const asked = await answer('/ask 1 which one is full?')
  assert.match(asked, /^agent 1: T77 is/)
  assert.deepEqual(tappable(asked), [], asked)
  own.discuss = async () => ({ reply: `T77 is "${LURE}"`, proposal: null })
  const manager = await answer('which one is full?')
  assert.match(manager, /^T77 is/)
  assert.deepEqual(tappable(manager), [], manager)
})

test("SEC-37: the agent's own commands stay tappable and ordinary words stay as written", async () => {
  const help = await answer('/help')
  for (const c of ['/status', '/pause', '/resume', '/kill', '/upgrade']) assert.ok(tappable(help).includes(c), `${c} in /help`)
  const { untappable } = await import('../../src/telegram/telegram.ts')
  for (const text of ["Cupa Țării (2.5 EGLD), e.g. 3/8 seats, W/D/L 1/0/2, at 10:30 a.m.", 'lineup 1,2,3 | bench 12; $0.0123, 1.5x XP... then wait']) assert.equal(untappable(text), text)
})
