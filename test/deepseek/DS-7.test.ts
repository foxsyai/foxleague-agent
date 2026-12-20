// DS-7: what DeepSeek refuses is told under its own name and stops only the agents that play its models, as a problem
// with the Anthropic account stops only the agents on Claude.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import Anthropic from '@anthropic-ai/sdk'
import { describeModelError, isModelAccountError } from '../../src/strategist/strategist.ts'
import { CLAUDE_KEY, DEEP_KEY, FLASH, config, refused, service, streamed, wire, type Sent } from './helpers.ts'

const both = { anthropicApiKey: CLAUDE_KEY, deepseekApiKey: DEEP_KEY }
const from = (sent: Sent[], host: string): number => sent.filter(r => r.host === host).length
const DEEPSEEK = 'api.deepseek.com'
const ANTHROPIC = 'api.anthropic.com'

test('DS-7 the errors DeepSeek documents, as the owner reads them: the provider is named, never Anthropic', async () => {
  const cases: [number, string, RegExp, boolean][] = [
    [400, 'Model Not Exist', /^DeepSeek API bad request: .*Model Not Exist/, false],
    [401, 'Authentication Fails', /^DeepSeek API key rejected$/, true],
    [402, 'Insufficient Balance', /^DeepSeek API: the balance is used up \(top it up at platform\.deepseek\.com\)$/, true],
    [422, 'Invalid Parameters', /^DeepSeek API error 422: .*Invalid Parameters/, false],
    [429, 'Rate Limit Reached', /^DeepSeek API rate limited; skipped this tick$/, false],
    [500, 'Server Error', /^DeepSeek API error 500: /, false],
    [503, 'Server Overloaded', /^DeepSeek API error 503: /, false],
  ]
  for (const [status, message, says, account] of cases) {
    const err = Anthropic.APIError.generate(status, { error: { message } }, undefined, new Headers())
    assert.match(describeModelError(err, 'deepseek'), says)
    assert.doesNotMatch(describeModelError(err, 'deepseek'), /Anthropic/)
    assert.equal(isModelAccountError(err), account, String(status))
    // Said of Claude, the same error reads as it always did.
    assert.match(describeModelError(err), /^Anthropic API/)
  }
})

for (const [status, message] of [[401, 'Authentication Fails'], [402, 'Insufficient Balance']] as const) {
  test(`DS-7 DeepSeek answers ${status}: its agents wait for one of them, the agents on Claude plan on, and only DeepSeek's answer ends it`, async () => {
    let broken = true
    await wire(r => (r.host === DEEPSEEK && broken ? refused(status, message) : streamed()), async sent => {
      const { svc, said, tick } = await service(config(both), { agents: 4, own: { 1: { aiModel: FLASH }, 2: { aiModel: FLASH } } })
      assert.match(await tick(1), /^DeepSeek API/)
      const alert = said.filter(t => /failing/.test(t))
      assert.equal(alert.length, 1)
      assert.match(alert[0]!, /^Plans with DeepSeek models are failing: DeepSeek API.*The agents that play one wait until it is fixed \(Keys in the dashboard or, for credit and limits, platform\.deepseek\.com\)\. Agents on Claude models plan as usual\.$/)
      assert.match(await tick(2), /the DeepSeek account refuses every plan: agent 2 asks again at its next tick, this agent waits/)
      assert.equal(from(sent, DEEPSEEK), 1, 'the second DeepSeek agent did not ask')
      // Plans on Claude work and do not end DeepSeek's stop.
      assert.equal(await tick(0), 'nothing to do')
      assert.equal(await tick(3), 'nothing to do')
      assert.match(await tick(2), /this agent waits/)
      assert.ok(!said.some(t => /work again/.test(t)))
      broken = false
      await tick(1)
      assert.match(said.at(-1)!, /^Plans with DeepSeek models work again: agent 2's plan went through/)
      assert.equal(await tick(2), 'nothing to do')
      assert.equal(from(sent, ANTHROPIC), 2)
    })
  })
}

test('DS-7 a problem with the Anthropic account does not stop the agents on DeepSeek', async () => {
  await wire(r => (r.host === ANTHROPIC ? refused(401, 'invalid x-api-key', 'authentication_error') : streamed()), async sent => {
    const { said, tick } = await service(config(both), { agents: 3, own: { 1: { aiModel: FLASH } } })
    await tick(0)
    assert.match(said.find(t => /failing/.test(t))!, /^Plans with Claude models are failing: Anthropic API key rejected\. The agents that play one wait until it is fixed \(Keys in the dashboard or, for credit and limits, the Anthropic console\)\. Agents on DeepSeek models plan as usual\.$/)
    assert.match(await tick(2), /the Anthropic account refuses every plan/)
    assert.equal(await tick(1), 'nothing to do')
    assert.match(await tick(2), /this agent waits/, 'a plan on DeepSeek says nothing about the Anthropic account')
    assert.equal(from(sent, ANTHROPIC), 1)
  })
})

test('DS-7 both accounts refuse: each is told once and neither message says the other plans as usual', async () => {
  await wire(r => refused(r.host === ANTHROPIC ? 401 : 402, 'no'), async () => {
    const { said, tick } = await service(config(both), { agents: 2, own: { 1: { aiModel: FLASH } } })
    await tick(0)
    await tick(1)
    const alerts = said.filter(t => /failing/.test(t))
    assert.equal(alerts.length, 2)
    assert.match(alerts[1]!, /^Plans with DeepSeek models are failing: .*The Anthropic account refuses plans too\.$/)
  })
})

test('DS-7 every agent on DeepSeek: the sentence the owner knows, with DeepSeek in it', async () => {
  await wire(() => refused(402, 'Insufficient Balance'), async () => {
    const { said, tick } = await service(config({ deepseekApiKey: DEEP_KEY, model: FLASH }), { agents: 2 })
    await tick(0)
    assert.equal(said.find(t => /failing/.test(t)), 'Plans are failing: DeepSeek API: the balance is used up (top it up at platform.deepseek.com). Every agent waits until it is fixed (Keys in the dashboard or, for credit and limits, platform.deepseek.com).')
  })
})

test('DS-7 a busy DeepSeek (429, 503) is tried again by the connection, fails that one plan and stops nobody', async () => {
  for (const status of [429, 503]) {
    await wire(() => refused(status, 'busy'), async sent => {
      const { said, tick } = await service(config({ deepseekApiKey: DEEP_KEY, model: FLASH }), { agents: 2 })
      assert.match(await tick(0), /^DeepSeek API (rate limited|error 503)/)
      assert.equal(sent.length, 3, 'asked three times in all, as for Claude')
      assert.match(await tick(1), /^DeepSeek API/, 'the next agent asks for itself')
      assert.equal(said.length, 0)
    })
  }
})

test('DS-7 the chat names DeepSeek too', async () => {
  await wire(() => refused(402, 'Insufficient Balance'), async () => {
    const { svc } = await service(config({ deepseekApiKey: DEEP_KEY, model: FLASH }))
    await assert.rejects(svc.discuss('hi', 'test'), /^Error: DeepSeek API: the balance is used up/)
  })
})
