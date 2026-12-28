import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import Anthropic from '@anthropic-ai/sdk'
import { Store } from '../src/store/db.ts'
import { EFFORTS, MODELS, PRICES, Strategist, currentModel, deadlineMs, renderPlanRequest, roomFor, strategistChoice, usd, type ChatInput } from '../src/strategist/strategist.ts'
import { Proposals } from '../src/strategist/proposals.ts'
import { cleanPage, undecidedPages } from '../src/strategist/manual.ts'
import type { Config } from '../src/config.ts'
import { DEFAULT_SETTINGS } from '../src/store/settings.ts'
import { budgetView } from '../src/executor/budget.ts'
import { setup, snapshot } from './fixtures.ts'

test('strategist choice: the web UI pick wins over the env, unknown effort falls back to medium', () => {
  const store = new Store('', ':memory:')
  const cfg = { model: 'claude-sonnet-5-6' } as Config
  const prev = process.env.AGENT_MODEL_EFFORT
  try {
    process.env.AGENT_MODEL_EFFORT = 'high'
    assert.deepEqual(strategistChoice(store, cfg), { model: 'claude-sonnet-5-6', effort: 'high' })
    store.setKv('strategist_model', 'claude-opus-5-6')
    store.setKv('strategist_effort', 'xhigh')
    assert.deepEqual(strategistChoice(store, cfg), { model: 'claude-opus-5-6', effort: 'xhigh' })
    store.setKv('strategist_effort', 'turbo')
    assert.equal(strategistChoice(store, cfg).effort, 'medium')
  } finally {
    if (prev === undefined) delete process.env.AGENT_MODEL_EFFORT
    else process.env.AGENT_MODEL_EFFORT = prev
  }
})

test('model cost: each attempt at its own model price when a fallback ran', () => {
  const tokens = { input_tokens: 1_000_000, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0, cache_creation: null }
  const plain = { ...tokens, iterations: null } as unknown as Anthropic.Beta.BetaUsage
  assert.equal(usd('claude-opus-5-6', plain), 4)
  const rescued = {
    ...tokens,
    iterations: [
      { ...tokens, type: 'message', model: null }, // the requested model declined
      { ...tokens, type: 'fallback_message', model: 'claude-opus-5' },
    ],
  } as unknown as Anthropic.Beta.BetaUsage
  assert.equal(usd('claude-fable-5-1', rescued), 10 + 5)
})

test('server-side fallback only for classifier models, dropped for good if the API refuses it', async () => {
  const calls: Record<string, unknown>[] = []
  let refuseFallbacks = false
  const s = new Strategist('test-key', 'claude-sonnet-5', 'medium')
  ;(s as unknown as { client: unknown }).client = {
    beta: {
      messages: {
        stream: (p: Record<string, unknown>) => ({
          finalMessage: async () => {
            calls.push(p)
            if (refuseFallbacks && p.fallbacks) throw new Anthropic.BadRequestError(400, { error: { message: 'fallbacks is not supported' } }, 'fallbacks is not supported', new Headers())
            return { model: p.model }
          },
        }),
      },
    },
  }
  const create = (s as unknown as { create: (p: object) => Promise<unknown> }).create.bind(s)
  await create({ max_tokens: 10, messages: [] })
  assert.equal(calls.at(-1)!.fallbacks, undefined) // Sonnet 5: plain request

  s.configure('claude-sonnet-5-6', 'high')
  await create({ max_tokens: 10, messages: [] })
  assert.equal(calls.at(-1)!.fallbacks, 'default', 'Sonnet 5.6 takes the default fallback form')
  // The owner's list of 2026-11-11: four Claude models to choose from (test/model-list.test.ts has the prices of the others).
  assert.deepEqual(Object.keys(MODELS).filter(id => id.startsWith('claude-')), ['claude-haiku-5-5', 'claude-sonnet-5-6', 'claude-opus-5-6', 'claude-fable-5-2'], 'least to most capable')
  // Fable 5.2 (Anthropic, 9 November 2026): $8 in, $40 out and $0.20 for cache reads per million tokens, under the
  // same safety classifiers as Fable 5.1, so a declined plan is re-run on Anthropic's fallback.
  assert.deepEqual(MODELS['claude-fable-5-2'], { label: 'Fable 5.2', maxOutput: 128_000, price: [8, 40, 0.2] })
  s.configure('claude-fable-5-2', 'high')
  await create({ max_tokens: 10, messages: [] })
  assert.equal(calls.at(-1)!.model, 'claude-fable-5-2')
  assert.equal(calls.at(-1)!.fallbacks, 'default', 'Fable 5.2 takes the default fallback form')
  // Sonnet 5.6 reads from the cache at $0.10 per million tokens, half of Sonnet 5's price.
  assert.deepEqual(MODELS['claude-sonnet-5-6']!.price, [2, 10, 0.1])

  s.configure('claude-opus-5-6', 'high')
  await create({ max_tokens: 10, messages: [] })
  assert.equal(calls.at(-1)!.fallbacks, 'default')
  assert.deepEqual(calls.at(-1)!.betas, ['server-side-fallback-2026-07-01'])

  s.configure('claude-fable-5-1', 'high')
  refuseFallbacks = true
  const n = calls.length
  await create({ max_tokens: 10, messages: [] })
  assert.equal(calls.length, n + 2) // refused with fallbacks, retried without
  assert.equal(calls.at(-1)!.fallbacks, undefined)
  await create({ max_tokens: 10, messages: [] })
  assert.equal(calls.length, n + 3) // remembered: no second refused attempt
})

test('proposals: applied or dropped once, from either channel; expire after a day', () => {
  const p = new Proposals()
  const a = p.add({ agents: [0], strategy: 'Silver only', changes: 'focus', source: 'Telegram' }, 1_000)
  assert.match(a.id, /^[0-9a-f]{8}$/)
  assert.equal(p.take(a.id, 2_000)?.strategy, 'Silver only')
  assert.equal(p.take(a.id, 2_000), undefined) // second tap (other channel) finds nothing
  const b = p.add({ agents: [0], strategy: 'x', changes: '', source: 'web UI' }, 0)
  assert.equal(p.take(b.id, 24 * 3600_000 + 1), undefined)
})

test('manager chat: questions get an answer, advice a proposal for known agents only, numbered from 1', async () => {
  const s = new Strategist('test-key', 'claude-sonnet-5', 'medium')
  let content: unknown[] = []
  // The API ends an answer that calls a tool with tool_use (MODELS-56-SEF reads a proposal only from that end).
  const endOf = (blocks: unknown[]) => (blocks.some(b => (b as { type: string }).type === 'tool_use') ? 'tool_use' : 'end_turn')
  const requests: { messages: { content: string }[]; tools: { name: string }[] }[] = []
  ;(s as unknown as { client: unknown }).client = {
    beta: { messages: { stream: (p: never) => ({ finalMessage: async () => (requests.push(p), { model: 'claude-sonnet-5', stop_reason: endOf(content), content, usage: { input_tokens: 0, output_tokens: 0, iterations: null } }) }) } },
  }
  const input: ChatInput = {
    message: 'this week Silver tournaments only',
    source: 'Telegram',
    defaultAgents: [0, 1],
    agents: [
      { index: 0, team: 'Fox Test XI', strategy: 'Steady XP builder', paused: false },
      { index: 1, team: null, strategy: 'Aggressive climber', paused: true },
    ],
    recent: [],
    digests: [],
  }
  content = [{ type: 'text', text: 'Two agents, both in dry run.' }]
  assert.deepEqual(await s.discuss(input), { reply: 'Two agents, both in dry run.', proposal: null, usd: 0 })
  // Same tools as the planning tick (one shared cache); a submit_plan call from the chat is never run.
  assert.deepEqual(requests[0]!.tools.map(t => t.name), ['submit_plan', 'propose_strategy'])
  assert.match(requests[0]!.messages[0]!.content, /it is for agents 1, 2/)
  assert.match(requests[0]!.messages[0]!.content, /in the language the owner's message below is written in \(English if that is unclear\)/)
  assert.match(requests[0]!.messages[0]!.content, /agent 2 \(no team yet\) PAUSED: Aggressive climber/)

  content = [{ type: 'tool_use', id: 't', name: 'propose_strategy', input: { agents: [2, 8, 0], strategy: '  Silver only this week. ', changes: 'Silver focus' } }]
  const named = await s.discuss(input)
  // The model names agents as the owner does: agent 2 is index 1; agents 8 and 0 do not exist.
  assert.deepEqual(named.proposal, { agents: [1], strategy: 'Silver only this week.', changes: 'Silver focus' })

  content = [{ type: 'tool_use', id: 't', name: 'propose_strategy', input: { agents: [], strategy: 'Silver only', changes: '' } }]
  assert.deepEqual((await s.discuss(input)).proposal?.agents, [0, 1]) // nobody named: the default targets

  content = [{ type: 'tool_use', id: 't', name: 'submit_plan', input: { summary: 's', actions: [{ action: { type: 'play_match', match_type: 'casual' }, reason: 'r' }] } }]
  assert.equal((await s.discuss(input)).proposal, null)
  const system = (requests[0] as unknown as { system: { text: string }[] }).system[0]!.text
  assert.match(system, /# FoxLeague player manual/) // the manual rides in the cached system prompt
  assert.match(system, /# Economy map/)
})

test('manual pages: title heading, no imports or source comments, callouts as quotes', () => {
  const src = [
    '---',
    'title: "Match Types"',
    'description: x',
    '---',
    "import { Aside } from '@astrojs/starlight/components';",
    '',
    '## Casual {/* matches.rs:12 */}',
    '{/* a comment',
    'over two lines with a * star */}',
    '<Aside type="tip" title="Cooldown">',
    'Wait 30 s.',
    '',
    'Then play.',
    '</Aside>',
    '<!-- html comment -->',
    '',
    '',
    '',
    '| a | b |',
  ].join('\n')
  assert.equal(
    cleanPage(src, 'mechanics/matches.mdx'),
    '# Match Types\n(docs.foxleague.ai/mechanics/matches/)\n\n## Casual\n\n> **Cooldown**\n> Wait 30 s.\n>\n> Then play.\n\n| a | b |\n',
  )
})

test('room grows with the effort: a plan streams with 16,000 to 96,000 tokens, and a cut-off one runs nothing', async () => {
  const s = new Strategist('test-key', 'claude-sonnet-5', 'xhigh')
  const sent: { max_tokens: number; output_config: { effort: string }; stream?: unknown }[] = []
  let answer: Record<string, unknown> = {}
  ;(s as unknown as { client: unknown }).client = {
    beta: {
      messages: {
        create: async () => { throw new Error('a plan must not use a plain request') },
        stream: (p: never, options: { signal?: AbortSignal }) => {
          sent.push(p)
          assert.ok(options.signal instanceof AbortSignal, 'the whole answer has a deadline')
          return { finalMessage: async () => ({ model: 'claude-sonnet-5', usage: { input_tokens: 10, output_tokens: 20 }, ...answer }) }
        },
      },
    },
  }
  const input = { snapshot: snapshot(), settings: DEFAULT_SETTINGS, budget: budgetView(setup().store, 0, DEFAULT_SETTINGS, true, new Date(), 14), recent: [], dryRun: true }

  answer = { stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 't', name: 'submit_plan', input: { summary: 'train', actions: [{ action: { type: 'sync' }, reason: 'dirty cards' }] } }] }
  const plan = await s.plan(input)
  assert.equal(sent[0]!.max_tokens, 80_000)
  assert.equal(sent[0]!.output_config.effort, 'xhigh')
  const rooms: number[] = []
  for (const effort of EFFORTS) {
    s.configure('claude-fable-5-1', effort)
    await s.plan(input)
    rooms.push(sent.at(-1)!.max_tokens)
  }
  assert.deepEqual(rooms, [16_000, 16_000, 32_000, 80_000, 96_000], 'low, medium, high, xhigh, max')
  assert.deepEqual([roomFor('max', 8_000), roomFor('max', 4_000), roomFor('medium', 8_000)], [48_000, 24_000, 8_000], 'chat and questions grow the same way')
  assert.ok(96_000 <= 128_000, 'under the 128,000 tokens a model can write')
  assert.deepEqual([deadlineMs(16_000), deadlineMs(96_000)], [380_000, 1_980_000], 'a minute to begin plus 50 tokens a second')
  assert.equal(plan.summary, 'train')
  assert.equal(plan.actions.length, 1)

  answer = { stop_reason: 'max_tokens', content: [{ type: 'tool_use', id: 't', name: 'submit_plan', input: { summary: 'half a pl', actions: [{ action: { type: 'sync' }, reason: '' }] } }] }
  const cut = await s.plan(input)
  assert.match(cut.summary, /truncated at max_tokens; nothing executed/)
  assert.equal(cut.actions.length, 0)
})

test('XROOM-1: a Haiku 5.5 xhigh plan has room for the 48,000 tokens it filled on 13 Nov', async () => {
  // On 13 Nov agent 9's plan on Haiku 5.5 at xhigh filled its whole room of 48,000 tokens and was cut off (nothing ran,
  // the call was paid); its next xhigh plan wrote about 42,300. The owner's answer: xhigh 5 times the base, max 6 times.
  const s = new Strategist('test-key', 'claude-haiku-5-5', 'xhigh')
  const sent: { kind: string; max_tokens: number; effort: string }[] = []
  ;(s as unknown as { client: unknown }).client = {
    beta: {
      messages: {
        stream: (p: { max_tokens: number; output_config: { effort: string }; messages: { content: string }[] }) => {
          const content = p.messages[0]!.content
          sent.push({ kind: /Call submit_plan now\.$/.test(content) ? 'plan' : /## The owner asks/.test(content) ? 'ask' : 'chat', max_tokens: p.max_tokens, effort: p.output_config.effort })
          return { finalMessage: async () => ({ model: 'claude-haiku-5-5', stop_reason: 'end_turn', usage: { input_tokens: 10, output_tokens: 20 }, content: [{ type: 'text', text: 'ok' }] }) }
        },
      },
    },
  }
  const input = { snapshot: snapshot(), settings: DEFAULT_SETTINGS, budget: budgetView(setup().store, 0, DEFAULT_SETTINGS, true, new Date(), 14), recent: [], dryRun: true }
  const chat: ChatInput = { message: 'how are we doing?', source: 'test', defaultAgents: [0], agents: [{ index: 0, team: null, strategy: 'x', paused: false }], recent: [], digests: [] }

  await s.plan(input)
  assert.deepEqual(sent[0], { kind: 'plan', max_tokens: 80_000, effort: 'xhigh' })
  assert.ok(sent[0]!.max_tokens > 48_000, 'more room than the 48,000 tokens the plan of 13 Nov filled')

  // Every request the strategist sends, at every effort, on every Claude model of the list (DeepSeek: DS-5).
  const rooms: Record<string, number[]> = { plan: [], chat: [], ask: [] }
  for (const model of Object.keys(MODELS).filter(id => id.startsWith('claude-'))) {
    for (const effort of EFFORTS) {
      s.configure(model, effort)
      sent.length = 0
      await s.plan(input)
      await s.discuss(chat)
      await s.ask(snapshot(), 'how are we doing?')
      assert.deepEqual(sent.map(r => [r.kind, r.effort]), [['plan', effort], ['chat', effort], ['ask', effort]])
      for (const r of sent) {
        assert.ok(r.max_tokens <= MODELS[model]!.maxOutput, `${model} at ${effort}: ${r.kind} under the ${MODELS[model]!.maxOutput} tokens the model can write`)
        if (model === 'claude-haiku-5-5') rooms[r.kind]!.push(r.max_tokens)
      }
    }
  }
  assert.deepEqual(rooms.plan, [16_000, 16_000, 32_000, 80_000, 96_000], 'a plan: low, medium, high, xhigh, max')
  assert.deepEqual(rooms.chat, [8_000, 8_000, 16_000, 40_000, 48_000], 'the manager chat grows the same way')
  assert.deepEqual(rooms.ask, [4_000, 4_000, 8_000, 20_000, 24_000], '/ask grows the same way')
  for (const kind of ['plan', 'chat', 'ask']) assert.ok(rooms[kind]!.at(-1)! > rooms[kind]!.at(-2)!, `${kind}: max has more room than xhigh`)
  // The deadline formula is unchanged: a minute to begin plus 50 tokens a second.
  assert.deepEqual([deadlineMs(80_000), deadlineMs(96_000)], [1_660_000, 1_980_000], 'about 27.7 and 33 minutes')
})

test('LIM-1: each model of the list has its own output limit and every request\'s room is clamped to it: a model with a lower limit gets a smaller room instead of a 400', async () => {
  // Anthropic's model table (models overview, "Max output"): Fable 5.2, Opus 5.6, Sonnet 5.6 and Haiku 5.5 each 128,000.
  const limits = Object.fromEntries(Object.entries(MODELS).map(([id, m]) => [id, (m as { maxOutput?: number }).maxOutput]))
  // DeepSeek's table gives both of its models 384,000.
  assert.deepEqual(limits, { 'claude-haiku-5-5': 128_000, 'claude-sonnet-5-6': 128_000, 'claude-opus-5-6': 128_000, 'claude-fable-5-2': 128_000, 'deepseek-flash': 384_000, 'deepseek-v4-pro': 384_000 })
  // A model that writes at most 20,000 tokens, added to the list for this test only.
  const SMALL = 'claude-small-for-this-test'
  const list = MODELS as Record<string, unknown>
  list[SMALL] = { label: 'Small', price: [1, 5, 0.1], maxOutput: 20_000 }
  const warn = console.warn
  console.warn = () => undefined // its price is not known: booked at the dearest, said in the log
  try {
    const s = new Strategist('test-key', SMALL, 'max')
    const sent: { kind: string; max_tokens: number; effort: string }[] = []
    ;(s as unknown as { client: unknown }).client = {
      beta: {
        messages: {
          stream: (p: { model: string; max_tokens: number; output_config: { effort: string }; messages: { content: string }[] }) => {
            const content = p.messages[0]!.content
            sent.push({ kind: /Call submit_plan now\.$/.test(content) ? 'plan' : /## The owner asks/.test(content) ? 'ask' : 'chat', max_tokens: p.max_tokens, effort: p.output_config.effort })
            return { finalMessage: async () => ({ model: p.model, stop_reason: 'end_turn', usage: { input_tokens: 10, output_tokens: 20 }, content: [{ type: 'text', text: 'ok' }] }) }
          },
        },
      },
    }
    const input = { snapshot: snapshot(), settings: DEFAULT_SETTINGS, budget: budgetView(setup().store, 0, DEFAULT_SETTINGS, true, new Date(), 14), recent: [], dryRun: true }
    const chat: ChatInput = { message: 'how are we doing?', source: 'test', defaultAgents: [0], agents: [{ index: 0, team: null, strategy: 'x', paused: false }], recent: [], digests: [] }
    // At max: a plan (96,000), the chat (48,000), /ask (24,000) and a shadow plan at xhigh (80,000) all get 20,000.
    await s.plan(input)
    await s.discuss(chat)
    await s.ask(snapshot(), 'how are we doing?')
    await s.planFromRequest('the real plan\'s words', undefined, 'xhigh')
    assert.deepEqual(sent.map(r => [r.kind, r.effort, r.max_tokens]), [['plan', 'max', 20_000], ['chat', 'max', 20_000], ['ask', 'max', 20_000], ['plan', 'xhigh', 20_000]])
    // Under the limit nothing changes: at low a plan gets 16,000, the chat 8,000, /ask 4,000.
    sent.length = 0
    s.configure(SMALL, 'low')
    await s.plan(input)
    await s.discuss(chat)
    await s.ask(snapshot(), 'how are we doing?')
    assert.deepEqual(sent.map(r => r.max_tokens), [16_000, 8_000, 4_000])
    // roomFor with the model: clamped; without one, as before.
    assert.equal(roomFor('max', 16_000, SMALL), 20_000)
    assert.equal(roomFor('max', 16_000), 96_000)
    // A model the list does not have (AGENT_MODEL naming another one): its limit is not known, so nothing is guessed.
    // The room is not clamped; a request it cannot take is refused by Anthropic and nothing of that plan runs.
    assert.equal(roomFor('max', 16_000, 'gpt-oss'), 96_000)
    for (const model of Object.keys(MODELS).filter(m => m !== SMALL)) assert.equal(roomFor('max', 16_000, model), 96_000, `${model}: as before`)
  } finally {
    delete list[SMALL]
    console.warn = warn
  }
})

test('XROOM-2: the nginx template waits for a manager chat at max effort as long as the strategist does', async () => {
  // Talk to the manager waits for the whole answer inside one web request. When nginx gives up first, the page gets an
  // error and gives the message back with Send enabled, while the answer is still being written and paid for on the
  // server: a second Send pays for it twice.
  const s = new Strategist('test-key', 'claude-opus-5-6', 'max')
  let room = 0
  ;(s as unknown as { client: unknown }).client = {
    beta: { messages: { stream: (p: { max_tokens: number }) => ((room = p.max_tokens), { finalMessage: async () => ({ model: 'claude-opus-5-6', stop_reason: 'end_turn', usage: { input_tokens: 10, output_tokens: 20 }, content: [{ type: 'text', text: 'ok' }] }) }) } },
  }
  await s.discuss({ message: 'how are we doing?', source: 'test', defaultAgents: [0], agents: [{ index: 0, team: null, strategy: 'x', paused: false }], recent: [], digests: [] })
  const deadline = deadlineMs(room)
  const conf = readFileSync(new URL('../deploy/nginx-foxleague-agent.conf', import.meta.url), 'utf8')
  const seconds = Number(conf.match(/^\s*proxy_read_timeout (\d+)s;$/m)?.[1])
  assert.ok(seconds * 1000 >= deadline, `nginx gives up after ${seconds} s; a chat at max effort may take ${deadline / 1000} s (${room} tokens)`)
  assert.match(conf, new RegExp(`up to ${Math.ceil(deadline / 60_000)} minutes at the highest effort`), 'the comment says how long')
})

test('XROOM in the security review: its own section after the one of the per-agent models, in the table format, with the worst case and the password rule under what stays open', () => {
  const review = readFileSync(new URL('../docs/SECURITY-REVIEW.md', import.meta.url), 'utf8')
  const from = review.indexOf('\n## Extra-high room (2026-11-13)\n')
  assert.ok(from > 0, 'the section is in the review')
  assert.ok(from > review.indexOf('\n## Per-agent models and shadow efforts (2026-11-13)\n'), 'after the section before it')
  const next = review.indexOf('\n## ', from + 1)
  const section = review.slice(from, next < 0 ? undefined : next)
  assert.match(section, /\| Id \| Severity \| Finding \| Fix \|\n\|---\|---\|---\|---\|\n\| XROOM-1 \| low \(the owner, 2026-11-13\) \|/)
  assert.match(section, /\n\| XROOM-2 \| low /)
  for (const line of section.split('\n').filter(l => l.startsWith('| XROOM-'))) assert.equal(line.split(' | ').length, 4, line.slice(0, 40))
  const open = section.slice(section.indexOf('\nStays open:\n')).replace(/\s+/g, ' ')
  assert.ok(section.includes('\nStays open:\n'))
  // The most one plan request costs at 80,000 and 96,000 tokens out, a prompt of about 120,000 tokens, from PRICES.
  // The section names the list of 2026-11-13; Sonnet 5.6 and Opus 5.6 took the place of the 5.5 pair at the same
  // prices (MODELS-56), so its numbers hold for the list of today.
  for (const [label, id, xhigh, max] of [['Haiku 5.5', 'claude-haiku-5-5', 0.26, 0.3], ['Sonnet 5.5', 'claude-sonnet-5-5', 1.04, 1.2], ['Opus 5.5', 'claude-opus-5-5', 2.08, 2.4], ['Fable 5.2', 'claude-fable-5-2', 4.16, 4.8]] as const) {
    const [inP, outP] = id === 'claude-haiku-5-5' ? MODELS[id]!.long!.price : PRICES[id]!.price
    assert.deepEqual(MODELS[currentModel(id)]!.price, PRICES[id]!.price, `${label}: the model of the list in its place costs the same`)
    assert.deepEqual([80_000, 96_000].map(out => Math.round((120_000 * inP + out * outP) / 1e4) / 100), [xhigh, max], label)
    assert.match(open, new RegExp(`${label} \\$${xhigh.toFixed(2)} (at xhigh )?and \\$${max.toFixed(2)}`), label)
  }
  assert.match(open, /Choosing xhigh or max still asks for the owner's password/)
  assert.doesNotMatch(section, /—|\bbot\b/i)
})

test('while the history still cites the removed rule about the owner\'s other agents, the plan is told it no longer holds', () => {
  const store = new Store('', ':memory:')
  store.addAgent(0, 'erd1x')
  const base = { snapshot: snapshot(), settings: DEFAULT_SETTINGS, budget: budgetView(store, 0, DEFAULT_SETTINGS, true, new Date()), dryRun: true }
  const row = (summary: string) => ({ id: 1, at: new Date().toISOString(), agentIndex: 0, kind: 'join_tournament', status: 'refused', summary, detail: null, costUsd: null, txHash: null })
  const old = renderPlanRequest({ ...base, recent: [row('join tournament T104: another agent of this install is in or runs this tournament (Fair Play: no coordinated teams)')] as never })
  assert.match(old, /## Earlier entries\nSome recent entries below cite a rule[^\n]*The owner removed those rules \(the first on 2026-09-30, the last on 2026-10-27\)/)
  assert.doesNotMatch(renderPlanRequest({ ...base, recent: [row('play ranked match: match #870 started')] as never }), /removed those rules/)
})

test('the newest plan goes to the next one in full, its intentions at the end included; older entries stay short', () => {
  const store = new Store('', ':memory:')
  store.addAgent(0, 'erd1x')
  const base = { snapshot: snapshot(), settings: DEFAULT_SETTINGS, budget: budgetView(store, 0, DEFAULT_SETTINGS, true, new Date()), dryRun: true }
  const row = (id: number, kind: string, summary: string) => ({ id, at: `2026-10-10T20:${10 + id}:00.000Z`, agentIndex: 0, kind, status: 'info', summary, detail: null, costUsd: null, txHash: null })
  const filler = 'The squad is fresh and the board is quiet. '.repeat(12)
  const newest = `agent 1 plan: ${filler}Ranked games come in the next ticks, after the 1v1 is played. T1371 stays under watch until its deadline.\n1. create silver 1v1, stake 1000 vs user 2696 (73 percent win chance)\nmodel cost $0.0812 (cache read 51234 tokens)`
  const older = `agent 1 plan: ${filler}An older ending that stays out.`
  const text = renderPlanRequest({ ...base, recent: [row(3, 'create_challenge', 'create silver 1v1: seated'), row(2, 'plan', newest), row(1, 'plan', older)] as never })
  assert.match(text, /- 2026-10-10T20:12 \[info\] your previous plan, in full below/)
  assert.match(text, /## Your previous plan \(2026-10-10T20:12 UTC, in full\)\nYour own words from then\. The snapshot below is newer: where they differ, the snapshot is right\./)
  assert.match(text, /T1371 stays under watch until its deadline\. 1\. create silver 1v1, stake 1000 vs user 2696 \(73 percent win chance\)\n/)
  assert.match(text, /An intention for later that still holds [^\n]*: say it again in your new summary, so the next plan sees it too\./)
  assert.doesNotMatch(text, /model cost/, 'the cost line is left out')
  assert.doesNotMatch(text, /An older ending/, 'an older plan keeps its 300 characters')
  assert.ok(text.indexOf('## Your previous plan') < text.indexOf('<<<SNAPSHOT'))
  assert.doesNotMatch(renderPlanRequest({ ...base, recent: [row(3, 'create_challenge', 'seated')] as never }), /Your previous plan/, 'no plan yet: no section')
})

test('presets run from careful to all-in, and the AI is told the owner sets how hard to spend on growth', async () => {
  const { STRATEGY_PRESETS, validateSettingsPatch } = await import('../src/store/settings.ts')
  const { SYSTEM_PROMPT } = await import('../src/strategist/prompt.ts')
  assert.deepEqual(Object.keys(STRATEGY_PRESETS), ['steady', 'climber', 'hunter', 'predator', 'beast', 'zeus'])
  for (const text of Object.values(STRATEGY_PRESETS)) assert.equal(validateSettingsPatch({ strategy: text }).strategy, text)
  // Each text names its level and is complete on its own (one strategy core since 2026-11-06, the money in the limits).
  Object.keys(STRATEGY_PRESETS).forEach((k, i) => assert.match(STRATEGY_PRESETS[k]!, new RegExp(`\\(level ${i + 1} of 6\\)`)))
  // Every level: No. 1 at the least spending, a benefit for every action, the numbers first, never an arranged result.
  for (const text of Object.values(STRATEGY_PRESETS)) {
    assert.match(text, /No\. 1 on the leaderboard with the least spending/)
    assert.match(text, /Every action must name its benefit/)
    assert.match(text, /Climb in steps/)
    assert.match(text, /never arrange a result/)
    assert.match(text, /Never move cards between wallets/)
    assert.match(text, /within this level's limits \(the budget section shows them\)/)
  }
  assert.match(SYSTEM_PROMPT, /How hard to spend on growth is the owner's call/)
})

test('each level brings its own default limits, rising with the level; every agent starts steady, 06 to 22 UTC (HOURS-1)', async () => {
  const { LEVEL_SETTINGS, STRATEGY_PRESETS: P, DEFAULT_SETTINGS: D, validateSettingsPatch, checkTiming, MIN_TICK_MINUTES } = await import('../src/store/settings.ts')
  assert.deepEqual(Object.keys(LEVEL_SETTINGS), Object.keys(P), 'one set of limits per preset')
  const levels = Object.values(LEVEL_SETTINGS)
  for (const l of levels) assert.deepEqual(validateSettingsPatch({ ...l }), l, 'every level passes the settings check')
  for (let i = 1; i < levels.length; i++) {
    for (const k of ['dailyCapUsd', 'monthlyBudgetUsd', 'topUpWarningUsd', 'maxEntryFeeFoxsy', 'maxShopPaymentFoxsy', 'maxSwapFoxsy', 'maxBidFoxsy', 'paidTrainingPerDay', 'boostersPerWeek', 'packsPerWeek', 'medicineDaysPerWeek', 'stadiumFoxsyPerWeek'] as const) assert.ok(levels[i]![k] >= levels[i - 1]![k], `${k} never falls with the level`)
    assert.ok(levels[i - 1]!.entryFeesSilver.every(f => levels[i]!.entryFeesSilver.includes(f)), 'Silver amounts only add up')
  }
  assert.deepEqual(LEVEL_SETTINGS.steady!.entryFeesSilver, [1000, 1500])
  assert.equal(LEVEL_SETTINGS.beast!.entryFeesSilver.at(-1), 4999)
  assert.deepEqual([LEVEL_SETTINGS.steady!.maxBidFoxsy, LEVEL_SETTINGS.climber!.maxBidFoxsy], [500, 1650], 'every level bids (2026-11-06): a Common\'s price at steady, an Uncommon\'s at climber')
  for (const l of levels) assert.ok(l.maxEntryFeeFoxsy * 0.0027 < l.dailyCapUsd, 'the largest entry fits the daily cap at a FOXSY price of $0.0027')
  assert.deepEqual([D.strategy, D.dailyCapUsd, D.activeHoursUtc, D.tickMinutes, D.tickJitterMinutes, D.minGapSeconds, D.actionProbability], [P.steady, 5, [6, 22], 120, 10, 30, 1])
  // The cycle: never under 10 minutes, the random window included.
  assert.throws(() => validateSettingsPatch({ tickMinutes: MIN_TICK_MINUTES - 1 }), /between 10 and 240/)
  assert.throws(() => checkTiming({ ...D, tickMinutes: 30, tickJitterMinutes: 25 }), /under 10 minutes: lower it to 20 or less/)
  checkTiming({ ...D, tickMinutes: 30, tickJitterMinutes: 20 })
  assert.throws(() => validateSettingsPatch({ minGapSeconds: 10 }), /between 30 and 3600/, 'no two actions closer than 30 seconds')
})

test('manual sync: every page is taken in or left out on purpose; a new section is named, never skipped unseen', () => {
  const today = ['mechanics/fusion.mdx', 'mechanics/world-cup.mdx', 'legal/fair-play.md', 'legal/terms.md', 'getting-started/wallet.mdx', 'reference/faq.md', 'developer/building.mdx', 'vision/roadmap.mdx', 'index.mdx', 'connect-ai.mdx']
  assert.deepEqual(undecidedPages(today), [])
  assert.deepEqual(undecidedPages([...today, 'mechanics/leagues.mdx']), [], 'a new mechanics page is taken in by its folder')
  assert.deepEqual(undecidedPages([...today, 'competitions/world-league.mdx', 'legal/refunds.md', 'season.mdx']), ['competitions/world-league.mdx', 'legal/refunds.md', 'season.mdx'])
})
