// MODELS-56 (the owner, 23 Dec 2026, release 1.1.6): the agent offers Claude Opus 5.6 and Claude Sonnet 5.6 in place of
// Opus 5.5 and Sonnet 5.5. Haiku stays Haiku 5.5 (there is no Haiku 5.6); Fable, DeepSeek and the rest stay as they are.
// Anthropic's model pages (platform.claude.com, read 23 Dec 2026): claude-opus-5-6 at $4 / $20 per million tokens and
// claude-sonnet-5-6 at $2 / $10, the prices of 5.5, cache reads 5 percent of the input price, 128K max output each.
//
// A 5.5 saved before the update (the dashboard's choice, an agent's own model, a shadow entry, AGENT_MODEL) reads as its
// 5.6 successor where it is read. The database keeps what was saved: an update can be undone and the older code then
// reads the same database and knows 5.5, not 5.6. Moving a 5.5 to its 5.6 is not a dearer model (the same prices),
// so it asks for no password; picking a 5.6 fresh asks exactly where picking its 5.5 did.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AddressInfo } from 'node:net'
import type { Config } from '../../src/config.ts'
import { Store } from '../../src/store/db.ts'
import { DEFAULT_AI, DEFAULT_SETTINGS } from '../../src/store/settings.ts'
import { budgetView } from '../../src/executor/budget.ts'
import * as strategist from '../../src/strategist/strategist.ts'
import { shadowChoices, shadowModelsSet, shadowRuns, rests } from '../../src/strategist/shadow.ts'
import { Sessions, hashPassword } from '../../src/web/auth.ts'
import * as web from '../../src/web/server.ts'
import { setup, snapshot } from '../fixtures.ts'

const { MODELS, PRICES, Strategist, agentChoice, ownAi, strategistChoice } = strategist
const OPUS_56 = 'claude-opus-5-6'
const SONNET_56 = 'claude-sonnet-5-6'
const OPUS_55 = 'claude-opus-5-5'
const SONNET_55 = 'claude-sonnet-5-5'
const HAIKU = 'claude-haiku-5-5'

test('MODELS-56 the list offers Opus 5.6 and Sonnet 5.6 in place of 5.5, at their prices; Haiku 5.5 and the rest unchanged', () => {
  assert.deepEqual(Object.keys(MODELS), ['deepseek-flash', 'deepseek-v4-pro', HAIKU, SONNET_56, OPUS_56, 'claude-fable-5-2'])
  assert.deepEqual(Object.values(MODELS).map(m => m.label), ['DeepSeek Flash', 'DeepSeek V4 Pro', 'Haiku 5.5', 'Sonnet 5.6', 'Opus 5.6', 'Fable 5.2'])
  assert.equal(Object.hasOwn(MODELS, OPUS_55), false, 'Opus 5.5 is no longer offered')
  assert.equal(Object.hasOwn(MODELS, SONNET_55), false, 'Sonnet 5.5 is no longer offered')
  // Input, output and cache read per million tokens: the prices of 5.5, a cache read 5 percent of the input price.
  assert.deepEqual(MODELS[SONNET_56], { label: 'Sonnet 5.6', maxOutput: 128_000, price: [2, 10, 0.1] })
  assert.deepEqual(MODELS[OPUS_56], { label: 'Opus 5.6', maxOutput: 128_000, price: [4, 20, 0.2] })
  assert.deepEqual(PRICES[SONNET_56], PRICES[SONNET_55], 'Sonnet 5.6 costs what Sonnet 5.5 cost')
  assert.deepEqual(PRICES[OPUS_56], PRICES[OPUS_55], 'Opus 5.6 costs what Opus 5.5 cost')
  // 5.5 keeps its price: Anthropic's fallback may serve a declined 5.6 request on it. A fallback is booked at the price
  // of the model that served it.
  assert.deepEqual(PRICES[SONNET_55], { price: [2, 10, 0.1] })
  assert.deepEqual(PRICES[OPUS_55], { price: [4, 20, 0.2] })
  // Haiku 5.5 stays as it is; so does the default of a new install.
  assert.deepEqual(MODELS[HAIKU], { label: 'Haiku 5.5', maxOutput: 128_000, price: [0.1, 0.5, 0.01], long: { over: 100_000, price: [0.5, 2.5, 0.05] } })
  assert.deepEqual(DEFAULT_AI, { model: HAIKU, effort: 'high' })
})

test('MODELS-56 a 5.6 request is the strategist\'s usual one with the server-side fallback ("default" form)', async () => {
  for (const model of [OPUS_56, SONNET_56]) {
    const s = new Strategist('test-key', model, 'high')
    const sent: Record<string, unknown>[] = []
    ;(s as unknown as { client: unknown }).client = {
      beta: { messages: { stream: (p: Record<string, unknown>) => ({ finalMessage: async () => (sent.push(p), { model, stop_reason: 'tool_use', usage: { input_tokens: 10, output_tokens: 20 }, content: [{ type: 'tool_use', id: 't', name: 'submit_plan', input: { summary: 'sync', actions: [{ action: { type: 'sync' }, reason: 'dirty cards' }] } }] }) }) } },
    }
    const input = { snapshot: snapshot(), settings: DEFAULT_SETTINGS, budget: budgetView(setup().store, 0, DEFAULT_SETTINGS, true, new Date(), 14), recent: [], dryRun: true }
    assert.equal((await s.plan(input)).actions.length, 1)
    const p = sent[0]!
    assert.equal(p.model, model)
    assert.deepEqual(p.betas, ['server-side-fallback-2026-07-01'], `${model}: the fallback beta`)
    assert.equal(p.fallbacks, 'default', `${model}: the fallback that Anthropic's routing picks`)
    assert.deepEqual([p.thinking, p.tool_choice, p.output_config], [{ type: 'adaptive' }, { type: 'auto' }, { effort: 'high' }], `${model}: adaptive thinking, the model chooses the tool, the effort said`)
    assert.equal(p.temperature, undefined)
  }
})

test('MODELS-56 a 5.5 saved for all agents reads as its 5.6 and is said once; the database keeps what was saved', () => {
  const choose = strategistChoice as unknown as (store: Store, cfg: Config, say: (t: string) => void) => { model: string; effort: string }
  const moves = { [OPUS_55]: OPUS_56, [SONNET_55]: SONNET_56, 'claude-opus-5': OPUS_56, 'claude-sonnet-5': SONNET_56, 'claude-fable-5-1': 'claude-fable-5-2' }
  for (const [old, next] of Object.entries(moves)) {
    const store = new Store('', ':memory:')
    store.setKv('strategist_model', old)
    store.setKv('strategist_effort', 'xhigh')
    const said: string[] = []
    assert.deepEqual(choose(store, { model: HAIKU } as Config, t => void said.push(t)), { model: next, effort: 'xhigh' }, `${old} saved in the dashboard`)
    assert.equal(store.getKv('strategist_model'), old, `${old} stays saved: the version before reads it after an undo`)
    assert.equal(said.length, 1)
    assert.match(said[0]!, new RegExp(`${old} is no longer on the list: the strategist now runs its successor ${next}`))
    assert.equal(choose(store, { model: HAIKU } as Config, t => void said.push(t)).model, next)
    assert.equal(said.length, 1, 'said once, not at every read')
    assert.equal(store.activity(null, 10).filter(r => r.kind === 'control' && r.summary.includes(`${old} is no longer on the list`)).length, 1, 'one line in the activity')
    // AGENT_MODEL in the env file of an earlier install.
    const fresh = new Store('', ':memory:')
    assert.equal(choose(fresh, { model: old } as Config, () => undefined).model, next, `AGENT_MODEL=${old}`)
    assert.equal(fresh.getKv('strategist_model'), undefined)
  }
})

test('MODELS-56 an agent\'s own 5.5 reads as its 5.6 at its own effort', () => {
  const all = { model: HAIKU, effort: 'high', ownModelEffort: 'medium' }
  for (const [old, next] of [[OPUS_55, OPUS_56], [SONNET_55, SONNET_56]] as const) {
    const choice = agentChoice({ aiModel: old, aiEffort: 'low' }, all)
    assert.equal(choice.model, next)
    assert.equal(choice.effort, 'low')
    assert.deepEqual(choice.ignored, [`its own model ${old} is no longer on the list: it plays its successor ${next}`])
    assert.deepEqual(ownAi({ aiModel: old, aiEffort: 'low' }), { model: next, effort: 'low' })
    // Without an effort of its own: the effort of a model of its own, as for any model it picked.
    assert.equal(agentChoice({ aiModel: old }, all).effort, 'medium')
  }
})

test('MODELS-56 shadow entries of 5.5 (with or without an effort) read as 5.6', () => {
  const store = new Store('', ':memory:')
  store.setKv('shadow_model', `${OPUS_55}:low, ${SONNET_55}, ${OPUS_56}:low`)
  const choices = shadowChoices(store, { model: HAIKU, effort: 'high' })
  assert.deepEqual(choices.leftOut, [], 'no entry of 5.5 is left out as a model the list does not have')
  assert.deepEqual(shadowRuns(choices), [{ model: OPUS_56, effort: 'low' }, { model: SONNET_56, effort: 'medium' }], 'Opus 5.6 at low runs once, not twice')
  assert.deepEqual(shadowModelsSet(store), [`${OPUS_56}:low`, SONNET_56], 'the entries as they run, each once')
  // An entry of 5.5 rests while its 5.6 plays, as it rested while its 5.5 played.
  assert.equal(rests(`${OPUS_55}:low`, { model: OPUS_56, effort: 'low' }), true)
  assert.equal(rests(SONNET_55, { model: SONNET_56, effort: 'xhigh' }), true)
  const playing = shadowChoices(store, { model: OPUS_56, effort: 'low' })
  assert.deepEqual(shadowRuns(playing), [{ model: SONNET_56, effort: 'medium' }])
  // One agent's own list too.
  store.setKv('shadow_model_agent_1', `${SONNET_55}:max`)
  assert.deepEqual(shadowRuns(shadowChoices(store, { model: HAIKU, effort: 'high' }, 0)), [{ model: SONNET_56, effort: 'max' }])
  // An entry of a model that left the list before (Sonnet 5, Opus 5, Fable 5.1) has not run since then and still does
  // not: the update starts no shadow plan that was off (AGENTS.md rule 7).
  const old = new Store('', ':memory:')
  old.setKv('shadow_model', 'claude-sonnet-5, claude-opus-5:low, claude-fable-5-1')
  const none = shadowChoices(old, { model: HAIKU, effort: 'high' })
  assert.deepEqual(shadowRuns(none), [])
  assert.equal(none.leftOut.length, 3)
  assert.deepEqual(shadowModelsSet(old), [])
})

test('MODELS-56 the move from a 5.5 to its 5.6 asks for no password; a fresh 5.6 asks where its 5.5 asked', () => {
  const raises = (from: string, to: string, effort: [string, string] = ['high', 'high']) => web.raisesAiSpend({ model: from, effort: effort[0] }, { model: to, effort: effort[1] as 'high' })
  assert.equal(raises(OPUS_55, OPUS_56), false, 'Opus 5.5 to Opus 5.6 is the same price')
  assert.equal(raises(SONNET_55, SONNET_56), false, 'Sonnet 5.5 to Sonnet 5.6 is the same price')
  assert.equal(raises(OPUS_55, OPUS_56, ['high', 'xhigh']), true, 'a higher effort still asks')
  // A fresh pick, as before with 5.5: towards a dearer model the password, towards a cheaper one a click.
  assert.equal(raises(HAIKU, SONNET_56), true)
  assert.equal(raises(SONNET_56, OPUS_56), true)
  assert.equal(raises(SONNET_55, OPUS_56), true)
  assert.equal(raises(OPUS_56, SONNET_56), false)
  assert.equal(raises(OPUS_55, SONNET_56), false)
  assert.equal(raises(SONNET_56, HAIKU), false)
  assert.equal(raises(OPUS_56, 'claude-fable-5-2'), true)
  // Shadow plans: an entry of 5.5 that rests while its 5.6 plays does not wake with the move to that 5.6.
  assert.equal(web.agentAiNeedsPassword({ model: OPUS_55, effort: 'low' }, { model: OPUS_56, effort: 'low' }, [`${OPUS_56}:low`]), false)
  assert.equal(web.wakesShadow([`${OPUS_56}:low`], { model: OPUS_55, effort: 'low' }, { model: OPUS_56, effort: 'low' }), false)
})

/** A service with the web UI on a free port, timers off, a key and a signed-in session; `before` writes into its database first. */
async function webService(before: (store: Store) => void) {
  const { Service } = await import('../../src/service.ts')
  const dir = mkdtempSync(join(tmpdir(), 'foxagent-models56-'))
  const first = new Store(dir)
  before(first)
  first.db.close()
  const svc = new Service({
    mnemonic: 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about', dataDir: dir, gatewayUrl: 'http://127.0.0.1:9', apiUrl: 'http://127.0.0.1:9', foxleagueUrl: 'http://127.0.0.1:9',
    gatewayRps: 5, apiRps: 1, foxleagueRps: 5, anthropicApiKey: 'sk-ant-not-a-real-key-for-this-test-only', model: HAIKU, telegramToken: undefined, telegramChatId: undefined,
    isServer: false, defaultDryRun: true, maxAgents: 5,
  } as Config)
  svc.ensureAgents()
  ;(svc as unknown as { schedule: unknown }).schedule = () => undefined
  svc.notify = () => undefined
  const password = 'correct-horse-battery'
  const creds = { username: 'admin', passwordHash: hashPassword(password), secretKey: 'k'.repeat(64) }
  const server = web.startWeb(svc, creds, 0)
  if (!server.listening) await once(server, 'listening')
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  const sessions = new Sessions(creds.secretKey, creds.passwordHash)
  const cookie = sessions.issue('admin')
  const post = (path: string, body: unknown) => fetch(`${url}${path}`, { method: 'POST', headers: { cookie: `foxagent_session=${cookie}`, origin: url, 'x-csrf-token': sessions.csrfFor(cookie), 'content-type': 'application/json' }, body: JSON.stringify(body) })
  const state = async () => (await (await fetch(`${url}/api/state`, { headers: { cookie: `foxagent_session=${cookie}` } })).json()) as { instance: { model: string; effort: string }; agents: { index: number; ai: { model: string; own: { model: string | null } } }[] }
  const close = () => {
    server.closeAllConnections()
    server.close()
    svc.store.db.close()
    rmSync(dir, { recursive: true, force: true })
  }
  return { svc, dir, password, post, state, close }
}

test('MODELS-56 on the dashboard: a saved Opus 5.5 shows and runs Opus 5.6; saving Opus 5.6 for it asks for no password', async () => {
  const { svc, password, post, state, close } = await webService(store => {
    store.setKv('strategist_model', OPUS_55)
    store.setKv('strategist_effort', 'high')
  })
  try {
    assert.deepEqual([svc.strategist?.model, svc.strategist?.effort], [OPUS_56, 'high'])
    assert.equal(svc.store.getKv('strategist_model'), OPUS_55, 'nothing written back')
    assert.equal((await state()).instance.model, OPUS_56, 'the page shows the model that runs')
    // The owner saves what the page shows: the same model at the same price, one click.
    let res = await post('/api/strategist', { model: OPUS_56, effort: 'high' })
    assert.equal(res.status, 200, await res.text())
    // A fresh pick from a cheaper model asks for the password, as Opus 5.5 did.
    res = await post('/api/strategist', { model: HAIKU, effort: 'high' })
    assert.equal(res.status, 200, await res.text())
    res = await post('/api/strategist', { model: OPUS_56, effort: 'high' })
    assert.equal(res.status, 403, 'Haiku 5.5 to Opus 5.6 without the password')
    res = await post('/api/strategist', { model: SONNET_56, effort: 'high', password })
    assert.equal(res.status, 200, await res.text())
    assert.equal(svc.strategist?.model, SONNET_56)
    // A 5.5 is no longer a model the dashboard can save.
    res = await post('/api/strategist', { model: OPUS_55, effort: 'high', password })
    assert.equal(res.status, 400)
  } finally {
    close()
  }
})

test('MODELS-56 on the dashboard: an agent\'s own Sonnet 5.5 shows as Sonnet 5.6; saving Sonnet 5.6 for it asks for no password', async () => {
  const { svc, post, state, close } = await webService(() => undefined)
  try {
    svc.store.updateSettings(0, { aiModel: SONNET_55, aiEffort: 'high' })
    const agent = (await state()).agents.find(a => a.index === 0)!
    assert.equal(agent.ai.model, SONNET_56)
    assert.equal(agent.ai.own.model, SONNET_56)
    let res = await post('/api/agents/0/settings', { aiModel: SONNET_56, aiEffort: 'high' })
    assert.equal(res.status, 200, await res.text())
    assert.equal(svc.store.agent(0)!.settings.aiModel, SONNET_55, 'the choice it already had stays as it was saved (R151A-1)')
    // A fresh pick of the dearer Opus 5.6 asks, as Opus 5.5 did.
    res = await post('/api/agents/0/settings', { aiModel: OPUS_56 })
    assert.equal(res.status, 403)
    res = await post('/api/agents/0/settings', { aiModel: OPUS_55 })
    assert.equal(res.status, 400, 'a 5.5 is no longer a model of the list')
  } finally {
    close()
  }
})

test('R151A-1 a save of the settings form keeps the 5.5 an agent has: 1.1.5 still knows its own model after an undone update', async () => {
  const { svc, password, post, state, close } = await webService(store => {
    store.setKv('strategist_model', 'claude-fable-5-2')
    store.setKv('strategist_effort', 'high')
  })
  try {
    svc.store.updateSettings(0, { aiModel: SONNET_55, aiEffort: 'high' })
    // The form posts every field with the model the page shows. The owner changed a cap only.
    const cap = svc.store.agent(0)!.settings.maxBidFoxsy - 1
    let res = await post('/api/agents/0/settings', { maxBidFoxsy: cap, aiModel: SONNET_56, aiEffort: 'high' })
    assert.equal(res.status, 200, await res.text())
    assert.equal(svc.store.agent(0)!.settings.maxBidFoxsy, cap)
    assert.equal(svc.store.agent(0)!.settings.aiModel, SONNET_55, 'saved as before: with 5.6 in its place 1.1.5 would play the dearer all-agents Fable 5.2')
    assert.equal((await state()).agents.find(a => a.index === 0)!.ai.model, SONNET_56, 'and it plays Sonnet 5.6')
    // A real change is saved as picked, there and back.
    res = await post('/api/agents/0/settings', { aiModel: HAIKU, aiEffort: 'high' })
    assert.equal(res.status, 200, await res.text())
    assert.equal(svc.store.agent(0)!.settings.aiModel, HAIKU)
    res = await post('/api/agents/0/settings', { aiModel: SONNET_56, aiEffort: 'high', password })
    assert.equal(res.status, 200, await res.text())
    assert.equal(svc.store.agent(0)!.settings.aiModel, SONNET_56)
    res = await post('/api/agents/0/settings', { aiModel: '', aiEffort: '', password })
    assert.equal(res.status, 200, await res.text())
    assert.equal(svc.store.agent(0)!.settings.aiModel, '')
  } finally {
    close()
  }
})

test('R151A-1 the Strategist box keeps the 5.5 it has when only the effort changes', async () => {
  const { svc, post, close } = await webService(store => {
    store.setKv('strategist_model', OPUS_55)
    store.setKv('strategist_effort', 'high')
  })
  try {
    let res = await post('/api/strategist', { model: OPUS_56, effort: 'medium' })
    assert.equal(res.status, 200, await res.text())
    assert.deepEqual([svc.store.getKv('strategist_model'), svc.store.getKv('strategist_effort')], [OPUS_55, 'medium'])
    assert.deepEqual([svc.strategist?.model, svc.strategist?.effort], [OPUS_56, 'medium'], 'it plays Opus 5.6')
    res = await post('/api/strategist', { model: SONNET_56, effort: 'medium' })
    assert.equal(res.status, 200, await res.text())
    assert.equal(svc.store.getKv('strategist_model'), SONNET_56, 'another model is saved as picked')
  } finally {
    close()
  }
})

test('R151A-1 the model command keeps the 5.5 an agent has when it names its 5.6', async () => {
  const { svc, dir, close } = await webService(() => undefined)
  try {
    svc.store.updateSettings(0, { aiModel: OPUS_55, aiEffort: 'high' })
    const env = { PATH: process.env.PATH!, HOME: dir, AGENT_ENV_FILE: join(dir, 'no-such.env'), AGENT_DATA_DIR: dir, ANTHROPIC_API_KEY: 'sk-ant-not-a-real-key-for-this-test-only', MVX_GATEWAY_URL: 'http://127.0.0.1:9', MVX_API_URL: 'http://127.0.0.1:9', FOXLEAGUE_URL: 'http://127.0.0.1:9' }
    const cli = (...args: string[]) => spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', join(import.meta.dirname, '../../src/cli.ts'), 'model', ...args], { env, cwd: dir, encoding: 'utf8', timeout: 60_000 })
    const r = cli('1', OPUS_56, 'medium')
    assert.equal(r.status, 0, r.stderr)
    assert.match(r.stdout, /plays Opus 5\.6/)
    assert.deepEqual([svc.store.agent(0)!.settings.aiModel, svc.store.agent(0)!.settings.aiEffort], [OPUS_55, 'medium'])
  } finally {
    close()
  }
})

test('R151A-2 a saved 5.5 that plays its 5.6 is said once for the database, not at every start and every command', () => {
  const dir = mkdtempSync(join(tmpdir(), 'foxagent-r151a-'))
  try {
    const said: string[] = []
    // Each Store is a process of its own: the service at a start, a plan or a dry run of the command line.
    for (let run = 0; run < 3; run++) {
      const store = new Store(dir)
      if (run === 0) store.setKv('strategist_model', OPUS_55)
      assert.equal(strategistChoice(store, { model: HAIKU } as Config, t => void said.push(t)).model, OPUS_56)
      assert.equal(store.getKv('strategist_model'), OPUS_55)
      if (run === 2) assert.equal(store.activity(null, 50).filter(r => r.summary.includes('is no longer on the list')).length, 1, 'one line in the activity over three starts')
      store.db.close()
    }
    assert.equal(said.length, 1)
    // Another model that left the list, saved later, is said too.
    const store = new Store(dir)
    store.setKv('strategist_model', SONNET_55)
    assert.equal(strategistChoice(store, { model: HAIKU } as Config, t => void said.push(t)).model, SONNET_56)
    assert.equal(said.length, 2)
    store.db.close()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
