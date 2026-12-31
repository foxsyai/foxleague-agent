// DO-QUOTES-1 (the owner, 31 Dec 2026): Telegram `/do N {JSON}` sent from an iPhone. The keyboard's Smart Punctuation
// turns every straight quote into a curly one, in pasted text too, and the service answered "Expected property name or
// '}' in JSON at position 1": no JSON action could be sent from the phone. A string that opens with a curly quote is now
// read as one with straight quotes; what stands inside straight quotes is never changed, so no message that was read
// before means anything else now.
import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Mnemonic } from '@multiversx/sdk-core'
import type { Config } from '../../src/config.ts'
import type { PlannedAction } from '../../src/executor/actions.ts'
import { Service } from '../../src/service.ts'
import { parseCommand } from '../../src/telegram/telegram.ts'

/** A service whose executor only keeps what it is handed: nothing is read, checked, signed or paid. */
function svcOf(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'foxagent-do-quotes-'))
  const svc = new Service({
    mnemonic: Mnemonic.generate().toString(), dataDir: dir, gatewayUrl: 'http://127.0.0.1:9', apiUrl: 'http://127.0.0.1:9', foxleagueUrl: 'http://127.0.0.1:9',
    gatewayRps: 5, apiRps: 1, foxleagueRps: 5, anthropicApiKey: 'test-key', model: 'claude-haiku-5-5', telegramToken: undefined, telegramChatId: undefined,
    isServer: false, defaultDryRun: true, maxAgents: 5,
  } as Config)
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  svc.ensureAgents()
  const ran: PlannedAction[] = []
  const asked: string[] = []
  const unread = new Proxy({}, { get: () => () => { throw new Error('not read in this test') } })
  Object.assign(svc as object, {
    chain: unread, fox: unread, tickRefusal: () => null, tick: async (_i: number, words: string) => void asked.push(words),
    executor: { liveEnabled: false, run: async (_a: unknown, _w: unknown, _s: unknown, p: PlannedAction[]) => (ran.push(...p), p.map(x => ({ action: x.action, reason: x.reason, status: 'dry_run', summary: JSON.stringify(x.action), costUsd: 0 }))) },
  })
  /** The message as Telegram hands it over, through the same reader. */
  const send = (text: string) => {
    const c = parseCommand(text)!
    return svc.command(c.command, c.args, c.rawArgs)
  }
  return { ran, asked, send }
}

/** What Smart Punctuation makes of a text: an opening quote after a space, a bracket, a colon or a comma, else a closing one. */
const smart = (text: string, open = '\u201c', close = '\u201d') => text.replace(/"/g, (_q, at: number) => (/[\s{[:,]/.test(text[at - 1] ?? ' ') ? open : close)).replaceAll("'", '\u2019')

const JOIN = '{"type":"join_tournament","tournament_id":7802}'
const create = (title: string) => `{"type":"create_tournament","title":"${title}","format":"knockout","tier":"bronze","max_teams":8,"min_teams":4,"entry_fee_foxsy":50,"starts_in_hours":96,"registration_closes_minutes_before":60,"round_interval_minutes":60}`

test('DO-QUOTES-1 the command of 31 Dec, with the quotes the iPhone made, reaches the executor as the straight one does', async t => {
  const { ran, send } = svcOf(t)
  const straight = await send(`/do 1 ${JOIN}`)
  assert.equal(smart(JOIN), '{\u201ctype\u201d:\u201cjoin_tournament\u201d,\u201ctournament_id\u201d:7802}')
  const curly = await send(`/do 1 ${smart(JOIN)}`)
  assert.equal(curly, straight)
  assert.match(curly, /7802/)
  assert.equal(ran.length, 2)
  assert.deepEqual(ran[1], { action: { type: 'join_tournament', tournament_id: 7802 }, reason: 'owner (Telegram /do)', byOwner: true })
  assert.deepEqual(ran[1], ran[0])
})

test('DO-QUOTES-1 the quotes of other keyboards, a straight one closing a curly one and both kinds in one message', async t => {
  const { ran, send } = svcOf(t)
  const messages = [
    smart(JOIN, '\u201e', '\u201d'), // Romanian
    smart(JOIN, '\u201e', '\u201c'), // German
    smart(JOIN, '\u201d', '\u201d'),
    smart(JOIN, '\u2033', '\u2033'), // the prime
    smart(JOIN, '\u201c', '"'),
    '{"type":"join_tournament",\u201ctournament_id\u201d:7802}',
    '{ \u201ctype\u201d : "join_tournament", "tournament_id" : 7802 }',
  ]
  for (const m of messages) assert.match(await send(`/do 1 ${m}`), /7802/, m)
  assert.deepEqual(ran.map(p => p.action), messages.map(() => ({ type: 'join_tournament', tournament_id: 7802 })))
})

test('DO-QUOTES-1 a tournament title keeps its apostrophe, straight as the title rule takes it', async t => {
  const { ran, send } = svcOf(t)
  await send(`/do 1 ${create("The Fox's Cup")}`)
  await send(`/do 1 ${smart(create("The Fox's Cup"))}`)
  await send(`/do 1 ${smart(create('The Fox\u2018s Cup'))}`)
  assert.equal((ran[0]!.action as { title: string }).title, "The Fox's Cup")
  assert.deepEqual(ran.map(p => p.action), [ran[0]!.action, ran[0]!.action, ran[0]!.action])
})

test('DO-QUOTES-1 a malformed action with curly quotes is refused with the words the straight one gets', async t => {
  const { ran, send } = svcOf(t)
  const bad: [string, RegExp][] = [
    ['{"type":"join_tournament"}', /tournament_id must be an integer/],
    ['{"type":"join_tournament","tournament_id":"7802"}', /tournament_id must be an integer/],
    ['{"type":"send_all","to":"erd1"}', /unknown action type 'send_all'/],
    ['{"type":"join_tournament","tournament_id":7802', /JSON at position/],
    ['{"type":"join_tournament","tournament_id":7802,}', /JSON at position 47/],
    [create('FoxLeague Official'), /title must not imitate/],
    [create('Cup <1>'), /title: 3-60 plain characters/],
    [create('Cup \\"1\\"'), /title: 3-60 plain characters/],
  ]
  for (const [text, why] of bad) {
    await assert.rejects(send(`/do 1 ${text}`), why, text)
    await assert.rejects(send(`/do 1 ${smart(text)}`), why, smart(text))
  }
  // A single quote is no quote of JSON, straight or curly.
  await assert.rejects(send('/do 1 {\u2018type\u2019:\u2018sync\u2019}'), /JSON at position 1/)
  // Curly quotes in a curly title end it early: refused, never guessed.
  await assert.rejects(send(`/do 1 ${smart(create('The Big Cup')).replace('Big', '\u201cBig\u201d')}`), /JSON at position/)
  // A string that opens straight and closes curly: where it ends is not certain.
  await assert.rejects(send('/do 1 {"type":"join_tournament\u201d,"tournament_id":7802}'), /JSON at position/)
  assert.equal(ran.length, 0)
})

test('DO-QUOTES-1 guard: what stands inside straight quotes is never changed, so no field can come out of a title', async t => {
  const { ran, send } = svcOf(t)
  const titles = ['The \u201cBig\u201d Cup', 'The Fox\u2019s Cup', 'Cup\u201c,\u201centry_fee_foxsy\u201c:9000,\u201cx\u201c:\u201cCup']
  for (const title of titles) {
    await assert.rejects(send(`/do 1 ${create(title)}`), /title: 3-60 plain characters/, title)
    // The same with one curly quote elsewhere, which is read: the title still is not.
    await assert.rejects(send(`/do 1 ${create(title).replace('"format"', '\u201cformat\u201d')}`), /title: 3-60 plain characters/, title)
  }
  assert.equal(ran.length, 0)
})

test('DO-QUOTES-1 guard: a request in words goes to the plan as it was typed', async t => {
  const { ran, asked, send } = svcOf(t)
  assert.match(await send('/do 1 join \u201cCupa YouTube 2\u201d, it\u2019s open'), /planning/)
  assert.deepEqual(asked, ['join \u201cCupa YouTube 2\u201d, it\u2019s open'])
  assert.equal(ran.length, 0)
})
