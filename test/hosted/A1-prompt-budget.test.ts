// A-1 of the Tier 5 plan (2026-12-12): a hosted team's prompt stays under 90,000 tokens, so every plan is priced on
// Claude Haiku 5.5's cheaper card (100,000 prompt tokens or fewer). Measured on the live agents (12 Dec 2026): every
// plan was above 100,000 prompt tokens. Without a token counter (no paid call in tests) the size is measured in bytes,
// at the 2.97 bytes a token measured on the cached system block of 29 Nov 2026 (328,698 bytes, 110,803 tokens).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { BYTES_PER_TOKEN, REQUEST_TOKENS_MAX, SYSTEM_TOKENS_MAX, agentEdition, hostedSystemPrompt, staleEntries, stalePromptEntries } from '../../src/strategist/edition.ts'
import { Strategist, TOOLS, renderPlanRequest, systemText } from '../../src/strategist/strategist.ts'
import { SYSTEM_PROMPT } from '../../src/strategist/prompt.ts'
import { busyPlanInput } from './busy-team.ts'

const bytes = (s: string) => Buffer.byteLength(s, 'utf8')
const toolBytes = bytes(JSON.stringify(TOOLS))

test('A1-1 the budgets add up to 90,000 tokens, 10,000 under the 100,000 where Haiku 5.5 changes card', () => {
  assert.equal(BYTES_PER_TOKEN, 2.97)
  assert.equal(SYSTEM_TOKENS_MAX + REQUEST_TOKENS_MAX, 90_000)
})

test('A1-2 the hosted system block plus the tools fit 60,000 tokens at 2.97 bytes a token', () => {
  const total = bytes(systemText({ hosted: true })) + toolBytes
  const max = Math.floor(SYSTEM_TOKENS_MAX * BYTES_PER_TOKEN)
  assert.ok(total <= max, `the hosted system block and tools take ${total} bytes (about ${Math.round(total / BYTES_PER_TOKEN)} tokens), more than ${max}`)
})

test('A1-3 a self-hosted install keeps the full manual: the same bytes as before, so its cache is not broken', () => {
  const manual = readFileSync(new URL('../../src/strategist/manual.md', import.meta.url), 'utf8').trim()
  assert.ok(systemText({ hosted: false }) === `${SYSTEM_PROMPT}\n\n${manual}`, 'the full block is the prompt and the whole manual, byte for byte')
  assert.ok(systemText({ hosted: true }) !== systemText({ hosted: false }), 'the hosted block is the agent edition, not the full one')
})

/** A strategist whose requests are kept and answered with an empty plan. */
function recording(hosted?: boolean): { s: Strategist; systems: string[] } {
  const systems: string[] = []
  const s = hosted === undefined ? new Strategist('test-key', 'claude-haiku-5-5', 'high') : new Strategist('test-key', 'claude-haiku-5-5', 'high', () => true, { hosted })
  ;(s as unknown as { client: unknown }).client = {
    beta: {
      messages: {
        stream: (p: { system: { text: string }[] }) => ({
          finalMessage: async () => {
            systems.push(p.system.map(b => b.text).join(''))
            return { model: 'claude-haiku-5-5', stop_reason: 'end_turn', content: [{ type: 'tool_use', name: 'submit_plan', input: { summary: 's', actions: [] } }], usage: { input_tokens: 1, output_tokens: 1 } }
          },
        }),
      },
    },
  }
  return { s, systems }
}

test('A1-4 the hosted flag selects the agent edition; without it the strategist sends the full block', async () => {
  const plain = recording()
  await plain.s.planFromRequest('r')
  assert.ok(plain.systems[0] === systemText({ hosted: false }), 'no flag: the full block')
  const off = recording(false)
  await off.s.planFromRequest('r')
  assert.ok(off.systems[0] === systemText({ hosted: false }), 'hosted false: the full block')
  const hosted = recording(true)
  await hosted.s.planFromRequest('r')
  assert.ok(hosted.systems[0] === systemText({ hosted: true }), 'hosted: the agent edition')
  assert.ok(hosted.systems[0] !== plain.systems[0], 'the two differ')
})

test('A1-5b every entry of the edition\'s lists names a page, section, row, paragraph or prompt line that exists', () => {
  const manual = readFileSync(new URL('../../src/strategist/manual.md', import.meta.url), 'utf8')
  assert.deepEqual(staleEntries(manual), [], 'a renamed or removed section: the edition keeps it, so it costs room (update the list)')
  assert.deepEqual(stalePromptEntries(SYSTEM_PROMPT), [], 'a changed prompt line: the hosted prompt keeps it (update the list)')
})

test('A1-5c the hosted block holds no swap or register action, no picture, link target, bold or page address', () => {
  const hosted = systemText({ hosted: true })
  assert.doesNotMatch(hosted, /swap_egld_for_foxsy|"type":"register"/)
  assert.doesNotMatch(hosted, /!\[|\]\(\/|\*\*|\(docs\.foxleague\.ai\//)
  assert.match(hosted, /There are no swaps: never plan one\./)
  assert.match(hosted, /This is the agent edition for teams FoxLeague hosts/)
  // The full block still has all of it: the edition is the hosted team's alone.
  assert.match(systemText({ hosted: false }), /swap_egld_for_foxsy/)
})

test('A1-5d the agent edition is the same bytes every time (served from the prompt cache)', () => {
  const manual = readFileSync(new URL('../../src/strategist/manual.md', import.meta.url), 'utf8').trim()
  assert.ok(agentEdition(manual) === agentEdition(manual))
  assert.ok(hostedSystemPrompt(SYSTEM_PROMPT) === hostedSystemPrompt(SYSTEM_PROMPT))
  assert.ok(systemText({ hosted: true }) === systemText({ hosted: true }))
})

test('A1-7 the request of the busiest fixture team fits 30,000 tokens at 2.97 bytes a token', () => {
  // Every list of the snapshot at the most the digest prints, the longest strategy, a full history and previous plan
  // (busy-team.ts). The changed pages' text (up to 60,000 bytes more) is the hosted request's own rule (A-2).
  const request = renderPlanRequest(busyPlanInput())
  const max = Math.floor(REQUEST_TOKENS_MAX * BYTES_PER_TOKEN)
  assert.ok(bytes(request) <= max, `the busiest request takes ${bytes(request)} bytes (about ${Math.round(bytes(request) / BYTES_PER_TOKEN)} tokens), more than ${max}`)
  // The fixture is busy: a quiet team's request is far smaller, so this pins the top, not a typical plan.
  assert.ok(bytes(request) > 60_000, `the busy fixture takes only ${bytes(request)} bytes: it no longer fills the lists`)
})
