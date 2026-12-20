// SEC-45 (audit 2026-12-20): "Link my Telegram" reads the waiting messages page by page, and Telegram forgets a page
// once the next one is asked for. A look that ended in an error (a page that failed, or the page limit under a flood of
// messages from strangers) threw away what it had read, the owner's code with it. What one link reads is now kept.

import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import type { Config } from '../../src/config.ts'
import { Service } from '../../src/service.ts'
import * as keys from '../../src/setup/keys.ts'

const TOKEN = '123456789:AAHaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'
const STRANGER = 666
const OWNER = 4242

/** getUpdates as Telegram documents it: the earliest waiting updates first, and an offset forgets all before it. */
function standInTelegram() {
  let waiting: { update_id: number; message: { chat: { id: number; type: string; first_name: string }; date: number; text: string } }[] = []
  let nextId = 1000
  let failAt = 0
  const write = (chat: number, text: string) => void waiting.push({ update_id: nextId++, message: { chat: { id: chat, type: 'private', first_name: `u${chat}` }, date: Math.floor(Date.now() / 1000), text } })
  // Never put back: the service's Telegram sender may still deliver a line after a test has ended.
  globalThis.fetch = (async (input: unknown) => {
    const url = new URL(String(input))
    assert.equal(url.hostname, 'api.telegram.org')
    const answer = (result: unknown) => new Response(JSON.stringify({ ok: true, result }), { headers: { 'content-type': 'application/json' } })
    const method = url.pathname.split('/').pop()
    if (method === 'getMe') return answer({ username: 'myfox_manager_bot' })
    if (method !== 'getUpdates') return answer({})
    if (url.searchParams.has('timeout')) { // the service's own reader, once a chat is linked
      await new Promise(r => setTimeout(r, 50))
      return answer([])
    }
    if (failAt && --failAt === 0) throw new Error('fetch failed')
    const offset = Number(url.searchParams.get('offset') ?? 0)
    if (offset > 0) waiting = waiting.filter(u => u.update_id >= offset)
    return answer(waiting.slice(0, 100))
  }) as typeof fetch
  return { write, failOnRequest: (n: number) => void (failAt = n) }
}

async function linking(run: (o: { svc: Service; tg: ReturnType<typeof standInTelegram>; finish: () => Promise<string> }) => Promise<void>) {
  const tg = standInTelegram()
  const dir = mkdtempSync(join(tmpdir(), 'foxagent-sec45-'))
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
    await run({ svc, tg, finish: () => svc.finishTelegramLink('test').catch((err: Error) => `refused: ${err.message}`) })
  } finally {
    await svc.stop()
    for (const [k, v] of [['TELEGRAM_BOT_TOKEN', env.token], ['TELEGRAM_CHAT_ID', env.chat]] as const) if (v === undefined) delete process.env[k]; else process.env[k] = v
    rmSync(dir, { recursive: true, force: true })
  }
}

test('SEC-45: a code already read is not lost when a later page of the same look fails', async () => {
  await linking(async ({ svc, tg, finish }) => {
    const { code } = await svc.startTelegramLink()
    tg.write(OWNER, code)
    for (let i = 0; i < 250; i++) tg.write(STRANGER, `flood ${i}`)
    tg.failOnRequest(3) // the second request already made Telegram forget the first page
    assert.match(await finish(), /^refused: fetch failed/)
    assert.equal(svc.cfg.telegramChatId, undefined, 'a look that did not read everything links nobody')
    const second = await finish()
    assert.match(second, /keys updated: Telegram chat id/, `the owner sent the code once and the second look answered: ${second}`)
    assert.equal(svc.cfg.telegramChatId, String(OWNER))
  })
})

test('SEC-45: a flood longer than one look can read does not make the owner send the code again', async () => {
  await linking(async ({ svc, tg, finish }) => {
    const { code } = await svc.startTelegramLink()
    tg.write(OWNER, code)
    for (let i = 0; i < 6_100; i++) tg.write(STRANGER, `flood ${i}`)
    const first = await finish()
    assert.match(first, /^refused: too many messages wait/)
    const second = await finish()
    assert.match(second, /keys updated: Telegram chat id/, `the owner sent the code once and the second look answered: ${second}`)
    assert.equal(svc.cfg.telegramChatId, String(OWNER))
    assert.doesNotMatch(first, /send the 6 digits again/, 'the code does not have to be sent again')
  })
})

test('SEC-45: the command line, which looks once, looks again when a page fails and keeps the code it had read', async () => {
  const tg = standInTelegram()
  tg.write(OWNER, '482913')
  for (let i = 0; i < 250; i++) tg.write(STRANGER, `flood ${i}`)
  tg.failOnRequest(3)
  assert.equal(await keys.findOwnerChat(TOKEN, Date.now(), '482913'), String(OWNER))
  globalThis.fetch = (async () => { throw new Error('fetch failed') }) as typeof fetch
  await assert.rejects(keys.findOwnerChat(TOKEN, Date.now(), '482913'), /fetch failed/, 'a network that stays down is an error, not "nobody"')
  assert.match(readFileSync(new URL('../../src/cli.ts', import.meta.url), 'utf8'), /const id = await findOwnerChat\(token, since, code\)/)
})

test('SEC-45: two chats that sent the code link nobody at the next look either', async () => {
  await linking(async ({ svc, tg, finish }) => {
    const { code } = await svc.startTelegramLink()
    tg.write(OWNER, code)
    for (let i = 0; i < 150; i++) tg.write(STRANGER, `flood ${i}`)
    tg.write(STRANGER, code)
    assert.match(await finish(), /^refused: /)
    assert.match(await finish(), /^refused: /, 'the owner\'s code was read in the first look: the stranger\'s is not the only one')
    assert.equal(svc.cfg.telegramChatId, undefined)
  })
})
