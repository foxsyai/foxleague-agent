// A-2 of the Tier 5 plan ("Not built tonight" item 5 of the night's choices; HOST-1's open point): the hosted prompt's
// size is estimated at 2.97 bytes a token, measured on the system block only. scripts/count-tokens.ts asks Anthropic's
// free count_tokens route for the system block with the tools, and for the requests a hosted team sends (the busiest
// fixture plan, a quiet plan, a chat message), and prints only names, bytes and token counts. It reads the key from the
// environment and never prints it. The owner runs it; no test here sends anything (the script is only started without a
// key, to see it stop before any client exists).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { countParams, countReport } from '../../src/hosted/measure.ts'
import { HOSTED } from '../../src/hosted/constants.ts'
import { TOOLS, systemText } from '../../src/strategist/strategist.ts'

const SCRIPT = resolve(import.meta.dirname, '../../scripts/count-tokens.ts')

test('A2-15a the measured requests are the hosted ones: the fixed model and effort, the hosted system block, the one tool list', () => {
  const rows = countParams([{ name: 'plan', text: 'a request' }])
  assert.deepEqual(rows.map(r => r.name), ['system block and tools', 'plan'])
  for (const r of rows) {
    assert.equal(r.params.model, HOSTED.model)
    assert.deepEqual(r.params.output_config, { effort: HOSTED.effort })
    assert.equal(r.params.system[0]!.text, systemText({ hosted: true }))
    assert.deepEqual(r.params.tools, TOOLS)
  }
  assert.equal(rows[1]!.params.messages[0]!.content, 'a request')
  assert.equal(rows[1]!.bytes, Buffer.byteLength('a request'))
})

test('A2-15b the report holds names, bytes and token counts only, with the bytes a token of each request over the base', () => {
  const lines = countReport([{ name: 'system block and tools', bytes: 1, tokens: 50_000 }, { name: 'plan', bytes: 29_700, tokens: 60_000 }])
  assert.deepEqual(lines, ['system block and tools: 50000 tokens', 'plan: 29700 bytes, 60000 tokens in all, 10000 over the base: 2.97 bytes a token'])
})

test('A2-15c the script stops before any client exists when the key is not set, naming the variable', () => {
  const r = spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', SCRIPT], { env: { PATH: process.env.PATH ?? '', HOME: '/nonexistent' }, encoding: 'utf8', timeout: 60_000 })
  assert.equal(r.status, 1, r.stderr)
  assert.match(r.stderr, /ANTHROPIC_API_KEY is not set/)
  assert.equal(r.stdout, '')
})

test('A2-15d the script passes the key it read and nothing else: no saved sign-in or other token is ever used', () => {
  const src = readFileSync(SCRIPT, 'utf8')
  assert.match(src, /new Anthropic\(\{ apiKey: key, authToken: null, profile: null/)
  assert.doesNotMatch(src, /console\.(log|error)\([^)]*key\b/, 'the key is never printed')
  assert.match(src, /countTokens\(/)
  assert.doesNotMatch(src, /messages\.(create|stream)\(/, 'nothing but count_tokens is called')
})
