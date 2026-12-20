// DS-2: adding DeepSeek changes nothing of what Anthropic is sent. The whole request is written out here by hand, byte
// for byte. This file passes as it is on the commit before DeepSeek (45d40ff), so it says what was sent then.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Strategist, renderPlanRequest } from '../../src/strategist/strategist.ts'
import { SUBMIT_PLAN_TOOL_DESCRIPTION, SYSTEM_PROMPT } from '../../src/strategist/prompt.ts'
import { CLAUDE_KEY, HAIKU, OPUS, SONNET, planInput, refused, streamed, wire } from './helpers.ts'

const MANUAL = readFileSync(new URL('../../src/strategist/manual.md', import.meta.url), 'utf8').trim()
const TOOLS = [
  `{"name":"submit_plan","description":${JSON.stringify(SUBMIT_PLAN_TOOL_DESCRIPTION)},"input_schema":{"type":"object","properties":{"summary":{"type":"string","description":"One paragraph: the situation and what this plan does about it."},"actions":{"type":"array","description":"Ordered actions; empty when nothing is worth doing now.","items":{"type":"object","properties":{"action":{"type":"object","description":"One action object from the catalogue in the system prompt, with its \\"type\\" field."},"reason":{"type":"string","description":"One line: why this action, now."}},"required":["action","reason"]}}},"required":["summary","actions"]}}`,
  `{"name":"propose_strategy","description":"Propose a revised strategy direction for one or more agents. Nothing changes until the owner taps Apply. Give the complete new text (not a diff): keep what still applies from the agent's current strategy and fold in the owner's new direction.","strict":true,"input_schema":{"type":"object","additionalProperties":false,"properties":{"agents":{"type":"array","items":{"type":"integer"},"description":"Numbers of the agents this strategy is for, as listed (agent 1 is 1)."},"strategy":{"type":"string","description":"The complete strategy direction, written as instructions to the team manager, at most 1500 characters."},"changes":{"type":"string","description":"One or two lines: what changed compared with the current strategy."}},"required":["agents","strategy","changes"]}}`,
].join(',')

const body = (o: { model: string; effort: string; room: number; request: string; cached: boolean; fallbacks: boolean }): string =>
  `{"max_tokens":${o.room},"thinking":{"type":"adaptive"},"output_config":{"effort":"${o.effort}"},"tools":[${TOOLS}],"tool_choice":{"type":"auto"},` +
  `"messages":[{"role":"user","content":${JSON.stringify(`${o.request}\n\nCall submit_plan now.`)}}],` +
  `"system":[{"type":"text","text":${JSON.stringify(`${SYSTEM_PROMPT}\n\n${MANUAL}`)}${o.cached ? ',"cache_control":{"type":"ephemeral","ttl":"1h"}' : ''}}],` +
  `"model":"${o.model}"${o.fallbacks ? ',"fallbacks":"default"' : ''},"stream":true}`

test('DS-2 the bytes sent to Anthropic are the ones sent before: address, headers and body, with and without cache and fallbacks', async () => {
  await wire((_r, n) => (n === 3 ? refused(400, 'fallbacks: not available') : streamed()), async sent => {
    const input = planInput()
    const request = renderPlanRequest(input)
    await new Strategist(CLAUDE_KEY, HAIKU, 'high', () => false).plan(input)
    await new Strategist(CLAUDE_KEY, SONNET, 'medium', () => true).plan(input)
    await new Strategist(CLAUDE_KEY, OPUS, 'xhigh', () => true).plan(input) // refused once, then asked without fallbacks
    const want = [
      body({ model: HAIKU, effort: 'high', room: 32_000, request, cached: false, fallbacks: false }),
      body({ model: SONNET, effort: 'medium', room: 16_000, request, cached: true, fallbacks: true }),
      body({ model: OPUS, effort: 'xhigh', room: 80_000, request, cached: true, fallbacks: true }),
      body({ model: OPUS, effort: 'xhigh', room: 80_000, request, cached: true, fallbacks: false }),
    ]
    assert.equal(sent.length, want.length)
    sent.forEach((r, i) => {
      assert.equal(r.url, 'https://api.anthropic.com/v1/messages?beta=true')
      assert.equal(r.method, 'POST')
      if (r.body !== want[i]) {
        let at = 0
        while (r.body[at] === want[i]![at]) at++
        assert.fail(`request ${i + 1} differs from byte ${at}: sent ${JSON.stringify(r.body.slice(at - 60, at + 60))}, wanted ${JSON.stringify(want[i]!.slice(at - 60, at + 60))}`)
      }
      const headers = Object.fromEntries(Object.entries(r.headers).filter(([k]) => !k.startsWith('x-stainless-') && k !== 'user-agent'))
      assert.deepEqual(headers, {
        accept: 'application/json', 'content-type': 'application/json', 'anthropic-version': '2023-06-01', 'x-api-key': CLAUDE_KEY,
        ...(i === 1 || i === 2 ? { 'anthropic-beta': 'server-side-fallback-2026-07-01' } : {}),
      })
    })
  })
})
