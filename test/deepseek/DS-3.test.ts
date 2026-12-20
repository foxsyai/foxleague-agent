// DS-3: what DeepSeek is asked, and what becomes of its answer. Its documentation (api-docs.deepseek.com, read
// 2026-12-20) names the fields it takes; an unknown tool field or model name is an error there.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Strategist, renderPlanRequest } from '../../src/strategist/strategist.ts'
import { SYSTEM_PROMPT } from '../../src/strategist/prompt.ts'
import { CLAUDE_KEY, DEEP_KEY, FLASH, HAIKU, PRO, planInput, streamed, wire } from './helpers.ts'

interface Asked {
  model: string
  max_tokens: number
  thinking: unknown
  output_config: unknown
  system: { type: string; text: string }[]
  tools: { name: string }[]
  tool_choice: unknown
  messages: { role: string; content: string }[]
  stream: boolean
}

test('DS-3 a DeepSeek request holds only documented fields: no beta, no fallback, no cache breakpoint, no strict tool', async () => {
  await wire(() => streamed({ model: FLASH }), async sent => {
    const input = planInput()
    const claude = new Strategist(CLAUDE_KEY, HAIKU, 'high', () => true)
    await claude.plan(input)
    for (const model of [FLASH, PRO]) await new Strategist(DEEP_KEY, model, 'high', () => true).plan(input)
    const first = JSON.parse(sent[0]!.body) as Asked
    for (const [i, model] of [[1, FLASH], [2, PRO]] as const) {
      const r = sent[i]!
      assert.equal(r.url, 'https://api.deepseek.com/anthropic/v1/messages')
      assert.deepEqual(r.headers, { accept: 'application/json', 'content-type': 'application/json', 'anthropic-version': '2023-06-01', 'user-agent': 'foxleague-agent', 'x-api-key': DEEP_KEY })
      const b = JSON.parse(r.body) as Asked
      assert.deepEqual(Object.keys(b).sort(), ['max_tokens', 'messages', 'model', 'output_config', 'stream', 'system', 'thinking', 'tool_choice', 'tools'])
      assert.equal(b.model, model)
      assert.deepEqual([b.max_tokens, b.thinking, b.output_config, b.tool_choice, b.stream], [32_000, { type: 'adaptive' }, { effort: 'high' }, { type: 'auto' }, true])
      assert.doesNotMatch(r.body, /cache_control|"strict"|"fallbacks"|"betas"/)
      // The same words as Claude reads: the prompt and the manual, the tools, the question.
      assert.ok(b.system.length === 1 && b.system[0]!.text.startsWith(SYSTEM_PROMPT))
      assert.deepEqual(b.system.map(s => s.text), first.system.map(s => s.text))
      assert.deepEqual(b.messages, first.messages)
      assert.equal(b.messages[0]!.content, `${renderPlanRequest(input)}\n\nCall submit_plan now.`)
      for (const t of b.tools) assert.deepEqual(Object.keys(t).sort(), ['description', 'input_schema', 'name'])
      assert.deepEqual(b.tools.map(t => t.name), first.tools.map(t => t.name))
    }
  })
})

test('DS-3 a DeepSeek plan is read like any other: the actions it may take, the refused ones, who answered', async () => {
  const actions = [{ type: 'buy_the_moon' }, { type: 'wait' }]
  await wire(() => streamed({ model: 'deepseek-flash-0711', summary: 'Rest today.', actions }), async () => {
    const plan = await new Strategist(DEEP_KEY, FLASH, 'high').plan(planInput())
    assert.equal(plan.summary, 'Rest today.')
    assert.equal(plan.usage.servedBy, 'deepseek-flash-0711')
    assert.equal(plan.actions.length + plan.rejected.length, 2)
    assert.ok(plan.rejected.some(r => (r.raw as { type: string }).type === 'buy_the_moon'), 'what is not in the catalogue is refused by parseAction')
  })
})

test('DS-3 an incomplete answer is an error, never a plan: a closed connection, an error in the stream, no stop reason', async () => {
  const actions = [{ type: 'wait' }]
  const cases = [
    [{ cut: true }, /stream ended without producing a Message/],
    // DeepSeek reports an overload in the middle of an answer as a data line without an event name, then closes.
    [{ cut: true, after: 'data: {"error":{"message":"server overloaded","type":"server_error"}}\n\n' }, /stream ended without producing a Message/],
    [{ noReason: true }, /DeepSeek ended its answer without a stop reason, so it may be incomplete: nothing of it runs/],
  ] as const
  for (const [how, says] of cases) {
    await wire(() => streamed({ model: FLASH, actions, ...how }), async () => {
      await assert.rejects(new Strategist(DEEP_KEY, FLASH, 'high').plan(planInput()), says)
    })
  }
})

test('DS-3 a call that stops half way under any other reason than its own end is an error: no shortened number, no shortened list', async () => {
  const actions = [{ type: 'wait' }, { type: 'wait' }]
  // Reasons DeepSeek has on its other API, one nobody has heard of, and an end of the turn with the call still open.
  for (const stop of ['length', 'content_filter', 'insufficient_system_resource', 'pause_turn', 'something_new', 'end_turn']) {
    for (const chop of [0, 30]) {
      await wire(() => streamed({ model: FLASH, actions, stop, chop }), async () => {
        await assert.rejects(new Strategist(DEEP_KEY, FLASH, 'high').plan(planInput()), new RegExp(`DeepSeek ended its answer with "${stop}".*nothing of it runs`), `${stop}, ${chop} characters missing`)
      })
    }
  }
  // The two the planner knows itself: nothing runs and the plan says why.
  for (const [stop, says] of [['max_tokens', /truncated at max_tokens; nothing executed/], ['refusal', /declined to plan/]] as const) {
    await wire(() => streamed({ model: FLASH, actions, stop, chop: 30 }), async () => {
      const plan = await new Strategist(DEEP_KEY, FLASH, 'high').plan(planInput())
      assert.match(plan.summary, says)
      assert.equal(plan.actions.length, 0)
    })
  }
})

test('DS-3 a DeepSeek model that is not on the list is never asked for: its price is not known', async () => {
  await wire(() => streamed(), async sent => {
    for (const model of ['deepseek-chat', 'DeepSeek-V4-Pro', 'deepseek-flash-2']) {
      const s = new Strategist({ anthropic: CLAUDE_KEY, deepseek: DEEP_KEY }, model, 'high')
      await assert.rejects(s.plan(planInput()), /is not on the list: nothing was sent to DeepSeek/)
    }
    assert.equal(sent.length, 0)
  })
})
