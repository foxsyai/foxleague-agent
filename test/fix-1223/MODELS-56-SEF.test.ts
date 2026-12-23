// MODELS-56-SEF (with MODELS-56, 23 Dec 2026): Claude Opus 5.6 and Claude Sonnet 5.6 can end an answer with the stop
// reason `schema_enforcement_failed` when a call of a strict tool does not match its schema, a stop reason 5.5 never
// gave (Anthropic's migration guides for the two models, "Structured outputs have a new stop reason for rare schema
// mismatches": "Check the stop reason first: ... run tool calls only at `tool_use`" and "Handle
// `schema_enforcement_failed`: Discard the response"). Every plan request carries the strict tool propose_strategy.
// A plan is used only from an answer that ended with its tool call; anything else runs nothing and the next plan
// tries again (AGENTS.md rule 5). A strategy proposal is not offered from such an answer either.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DEFAULT_SETTINGS } from '../../src/store/settings.ts'
import { budgetView } from '../../src/executor/budget.ts'
import { Strategist, type ChatInput } from '../../src/strategist/strategist.ts'
import { setup, snapshot } from '../fixtures.ts'

const PLAN_CALL = { type: 'tool_use', id: 't', name: 'submit_plan', input: { summary: 'sync', actions: [{ action: { type: 'sync' }, reason: 'dirty cards' }] } }

/** A strategist on `model` whose every answer is `answer`. */
function answering(model: string, answer: () => Record<string, unknown>): Strategist {
  const s = new Strategist('test-key', model, 'high')
  ;(s as unknown as { client: unknown }).client = {
    beta: { messages: { stream: () => ({ finalMessage: async () => ({ model, usage: { input_tokens: 10, output_tokens: 20 }, ...answer() }) }) } },
  }
  return s
}

const planInput = () => ({ snapshot: snapshot(), settings: DEFAULT_SETTINGS, budget: budgetView(setup().store, 0, DEFAULT_SETTINGS, true, new Date(), 14), recent: [], dryRun: true })

test('MODELS-56-SEF a plan whose answer ended with schema_enforcement_failed runs nothing, also with a submit_plan call in it', async () => {
  for (const model of ['claude-opus-5-6', 'claude-sonnet-5-6']) {
    const s = answering(model, () => ({ stop_reason: 'schema_enforcement_failed', content: [PLAN_CALL] }))
    const { plan, outcome } = await s.planFromRequest('plan')
    assert.deepEqual(plan.actions, [], `${model}: no action from an answer the API did not end with its tool call`)
    assert.notEqual(outcome, 'plan')
    assert.match(plan.summary, /schema_enforcement_failed/, 'the log says why')
    assert.match(plan.summary, /nothing executed/)
    assert.equal(plan.stopReason, 'schema_enforcement_failed')
  }
})

test('MODELS-56-SEF a plan is used only from an answer that ended with its tool call: another stop reason runs nothing', async () => {
  for (const stop of ['model_context_window_exceeded', 'pause_turn', 'end_turn', 'something_new']) {
    const plan = await answering('claude-opus-5-6', () => ({ stop_reason: stop, content: [PLAN_CALL] })).plan(planInput())
    assert.deepEqual(plan.actions, [], `${stop}: nothing runs`)
  }
  // The usual answer still plans.
  const plan = await answering('claude-opus-5-6', () => ({ stop_reason: 'tool_use', content: [PLAN_CALL] })).plan(planInput())
  assert.equal(plan.actions.length, 1)
})

test('MODELS-56-SEF a strategy proposal is not offered from an answer that ended with schema_enforcement_failed', async () => {
  const input: ChatInput = {
    message: 'Silver only this week',
    source: 'Telegram',
    defaultAgents: [0],
    agents: [{ index: 0, team: 'Fox Test XI', strategy: 'Steady XP builder', paused: false }],
    recent: [],
    digests: [],
  }
  const call = { type: 'tool_use', id: 't', name: 'propose_strategy', input: { agents: [1], strategy: 'Silver only this week.', changes: 'Silver focus' } }
  const failed = await answering('claude-sonnet-5-6', () => ({ stop_reason: 'schema_enforcement_failed', content: [call] })).discuss(input)
  assert.equal(failed.proposal, null)
  // The planner's rule: only an answer that ended with its tool call.
  for (const stop of ['model_context_window_exceeded', 'pause_turn', 'end_turn', 'something_new']) {
    assert.equal((await answering('claude-sonnet-5-6', () => ({ stop_reason: stop, content: [call] })).discuss(input)).proposal, null, `${stop}: no proposal`)
  }
  const fine = await answering('claude-sonnet-5-6', () => ({ stop_reason: 'tool_use', content: [call] })).discuss(input)
  assert.deepEqual(fine.proposal, { agents: [0], strategy: 'Silver only this week.', changes: 'Silver focus' })
})
