// SEC-46 (audit 2026-12-20): the one-time code of "Link my Telegram" has 6 digits and anybody can write to the agent's
// Telegram account. A chat that had sent hundreds of wrong codes was still linked as the owner's when one was right.
// A chat now gets five wrong codes per link, counted over every look of that link.

import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import type { Config } from '../../src/config.ts'
import { Service } from '../../src/service.ts'
import { pickOwnerChat } from '../../src/setup/keys.ts'

const CODE = '482913'
const from = (id: string, ...texts: string[]) => texts.map(text => ({ id, text }))
/** `n` different six-digit codes, none of them the right one. */
const guesses = (n: number, not = CODE) => Array.from({ length: n + 1 }, (_, i) => String(100_000 + i)).filter(g => g !== not).slice(0, n)

test('SEC-46: a chat that guessed its way to the code is not the owner\'s', () => {
  assert.equal(pickOwnerChat(from('666', ...guesses(400), CODE), CODE), null)
  assert.equal(pickOwnerChat(from('666', ...guesses(6), CODE), CODE), null, 'six wrong codes are one too many')
  assert.equal(pickOwnerChat(from('666', CODE, ...guesses(400)), CODE), null, 'in whatever order they came')
})

test('SEC-46: an owner who mistypes is linked, and a guesser in another chat does not stand in the way', () => {
  assert.equal(pickOwnerChat(from('42', '/start', 'hi', ...guesses(5), CODE), CODE), '42', 'five wrong codes are forgiven')
  assert.equal(pickOwnerChat(from('42', ...Array(20).fill('482931'), CODE), CODE), '42', 'the same slip sent again is one wrong code')
  assert.equal(pickOwnerChat(from('42', ...Array.from({ length: 50 }, (_, i) => `line ${i}`), '12345', '1234567', CODE), CODE), '42', 'only six digits are a try')
  assert.equal(pickOwnerChat([...from('666', ...guesses(400), CODE), ...from('42', CODE)], CODE), '42', 'the guesser\'s hit does not count as a second chat')
})

test('SEC-46: the wrong codes of one link add up over its looks, and the owner is told to start again', async () => {
  const TOKEN = '123456789:AAHaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'
  let waiting: { update_id: number; message: { chat: { id: number; type: string }; date: number; text: string } }[] = []
  let nextId = 1
  const write = (chat: number, text: string) => void waiting.push({ update_id: nextId++, message: { chat: { id: chat, type: 'private' }, date: Math.floor(Date.now() / 1000), text } })
  // Never put back: the service's Telegram sender may still deliver a line after the test has ended.
  globalThis.fetch = (async (input: unknown) => {
    const url = new URL(String(input))
    assert.equal(url.hostname, 'api.telegram.org')
    const offset = Number(url.searchParams.get('offset') ?? 0)
    if (offset > 0) waiting = waiting.filter(u => u.update_id >= offset)
    if (url.searchParams.has('timeout')) await new Promise(r => setTimeout(r, 50))
    const result = url.pathname.endsWith('/getMe') ? { username: 'myfox_manager_bot' } : url.pathname.endsWith('/getUpdates') ? waiting.slice(0, 100) : {}
    return new Response(JSON.stringify({ ok: true, result }), { headers: { 'content-type': 'application/json' } })
  }) as typeof fetch
  const dir = mkdtempSync(join(tmpdir(), 'foxagent-sec46-'))
  const env = { token: process.env.TELEGRAM_BOT_TOKEN, chat: process.env.TELEGRAM_CHAT_ID }
  process.env.TELEGRAM_BOT_TOKEN = TOKEN
  delete process.env.TELEGRAM_CHAT_ID
  const svc = new Service({
    mnemonic: `${'abandon '.repeat(11)}about`, dataDir: dir, gatewayUrl: 'http://127.0.0.1:9', apiUrl: 'http://127.0.0.1:9', foxleagueUrl: 'http://127.0.0.1:9',
    gatewayRps: 5, apiRps: 1, foxleagueRps: 5, anthropicApiKey: undefined, model: 'claude-sonnet-5', telegramToken: TOKEN, telegramChatId: undefined,
    isServer: false, defaultDryRun: true, maxAgents: 5,
  } as Config)
  svc.ensureAgents()
  try {
    const { code } = await svc.startTelegramLink()
    for (const g of guesses(120, code)) write(666, g)
    await assert.rejects(svc.finishTelegramLink('test'), /not found yet/)
    // Telegram has forgotten the first 100 guesses by now; the stranger hits the code before the second look.
    write(666, code)
    await assert.rejects(svc.finishTelegramLink('test'), /Press Link my Telegram for a new code/, 'the guesser is not linked')
    assert.equal(svc.cfg.telegramChatId, undefined)
    // The owner's own code still links the owner.
    write(4242, code)
    assert.match(await svc.finishTelegramLink('test'), /keys updated: Telegram chat id/)
    assert.equal(svc.cfg.telegramChatId, '4242')
  } finally {
    await svc.stop()
    for (const [k, v] of [['TELEGRAM_BOT_TOKEN', env.token], ['TELEGRAM_CHAT_ID', env.chat]] as const) if (v === undefined) delete process.env[k]; else process.env[k] = v
    rmSync(dir, { recursive: true, force: true })
  }
})
