// DS-8: DEEPSEEK_API_KEY is handled everywhere the Anthropic key is: the configuration, the dashboard's saved keys and
// their file, the masks, the key check and the command line. No AI key reaches a log, an error or a message.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describeModelError } from '../../src/strategist/strategist.ts'
import { checkKeys } from '../../src/setup/keys.ts'
import { keyFormatError, maskKey, readSecrets, secretsFile, writeSecrets } from '../../src/store/secrets.ts'
import { CLAUDE_KEY, DEEP_KEY, DEEP_KEY_2, FLASH, HAIKU, PRO, config, dashboard, refused, service, streamed, wire } from './helpers.ts'

const CONFIG = new URL('../../src/config.ts', import.meta.url).href

test('DS-8 the key comes from the environment, and the dashboard\'s saved one wins, as for Anthropic', () => {
  const dir = mkdtempSync(join(tmpdir(), 'foxagent-deepseek-'))
  const read = (env: Record<string, string>): { deepseekApiKey?: string; anthropicApiKey?: string } => {
    const r = spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', '--input-type=module', '-e', `const { loadConfig } = await import(${JSON.stringify(CONFIG)}); const c = loadConfig(); console.log(JSON.stringify({ deepseekApiKey: c.deepseekApiKey, anthropicApiKey: c.anthropicApiKey }))`], { cwd: dir, env: { PATH: process.env.PATH, AGENT_DATA_DIR: dir, ...env }, encoding: 'utf8' })
    assert.equal(r.status, 0, r.stderr)
    return JSON.parse(r.stdout) as { deepseekApiKey?: string }
  }
  assert.deepEqual(read({}), {})
  assert.deepEqual(read({ DEEPSEEK_API_KEY: ` ${DEEP_KEY} ` }), { deepseekApiKey: DEEP_KEY })
  writeSecrets(secretsFile(dir), { DEEPSEEK_API_KEY: DEEP_KEY_2 })
  assert.equal(statSync(secretsFile(dir)).mode & 0o777, 0o600)
  assert.deepEqual(read({ DEEPSEEK_API_KEY: DEEP_KEY, ANTHROPIC_API_KEY: CLAUDE_KEY }), { deepseekApiKey: DEEP_KEY_2, anthropicApiKey: CLAUDE_KEY })
})

test('DS-8 the shape is checked before a key is saved: an Anthropic key is not taken for DeepSeek\'s, nor the other way round', () => {
  assert.equal(keyFormatError('DEEPSEEK_API_KEY', DEEP_KEY), null)
  assert.match(keyFormatError('DEEPSEEK_API_KEY', CLAUDE_KEY)!, /sk-ant-… is an Anthropic key/)
  assert.match(keyFormatError('DEEPSEEK_API_KEY', 'deepmark')!, /expected sk-/)
  assert.match(keyFormatError('DEEPSEEK_API_KEY', `${DEEP_KEY} x`)!, /spaces/)
  assert.match(keyFormatError('ANTHROPIC_API_KEY', DEEP_KEY)!, /expected sk-ant-/)
  assert.equal(maskKey(DEEP_KEY, true), `sk-d…${DEEP_KEY.slice(-4)}`)
})

test('DS-8 the Keys box: shown masked, changed and revealed only with the password, saved in the mode 600 file', async () => {
  await wire(() => streamed(), async () => {
    const { svc, said } = await service(config({ anthropicApiKey: CLAUDE_KEY }))
    const { server, post, get, password } = await dashboard(svc)
    try {
      assert.equal((await post('/api/admin/keys', { values: { DEEPSEEK_API_KEY: DEEP_KEY } })).status, 403)
      const wrong = await post('/api/admin/keys', { values: { DEEPSEEK_API_KEY: CLAUDE_KEY }, password })
      assert.equal(wrong.status, 400, wrong.text)
      assert.doesNotMatch(wrong.text, /claudemark/)
      const ok = await post('/api/admin/keys', { values: { DEEPSEEK_API_KEY: DEEP_KEY }, password })
      assert.equal(ok.status, 200, ok.text)
      const file = secretsFile(svc.cfg.dataDir)
      assert.deepEqual(readSecrets(file), { DEEPSEEK_API_KEY: DEEP_KEY })
      assert.equal(statSync(file).mode & 0o777, 0o600)
      const { keys } = await get<{ keys: { key: string; label: string; masked: string; secret: boolean; source: string }[] }>('/api/admin/keys')
      const row = keys.find(k => k.key === 'DEEPSEEK_API_KEY')!
      assert.deepEqual(row, { key: 'DEEPSEEK_API_KEY', label: 'DeepSeek API key', secret: true, masked: maskKey(DEEP_KEY, true), source: 'admin panel' })
      assert.equal((await post('/api/admin/keys/reveal', { key: 'DEEPSEEK_API_KEY' })).status, 403)
      assert.match((await post('/api/admin/keys/reveal', { key: 'DEEPSEEK_API_KEY', password })).text, /deepmark/)
      // Neither the state the page polls nor a message nor the activity holds a key.
      const everywhere = JSON.stringify([await get('/api/state'), said, svc.store.activity(null, 50)])
      assert.doesNotMatch(everywhere, /deepmark|claudemark/)
      assert.match(said.join('\n'), /keys updated: DeepSeek API key/)
    } finally {
      server.close()
    }
  })
})

test('DS-8 no AI key in an error: the owner, the log and the key check read it without', async () => {
  await wire(r => refused(400, `bad key ${r.headers['x-api-key'] ?? r.headers.authorization} in the request`), async () => {
    for (const [cfg, mark] of [[{ deepseekApiKey: DEEP_KEY, model: FLASH }, /deepmark/], [{ anthropicApiKey: CLAUDE_KEY }, /claudemark/]] as const) {
      const { svc, said, tick } = await service(config(cfg))
      const lines: string[] = []
      const { log } = console
      console.log = (t: string) => void lines.push(t)
      try {
        const msg = await tick(0)
        assert.match(msg, /bad request: .*bad key sk-… in the request/)
      } finally {
        console.log = log
      }
      const checks = await checkKeys({ ...cfg, model: 'deepseekApiKey' in cfg ? FLASH : HAIKU })
      await assert.rejects(svc.discuss('hi', 'test'), err => !mark.test(String(err)))
      assert.doesNotMatch(JSON.stringify([lines, said, checks, svc.store.activity(null, 50)]), mark)
    }
  })
  // A key the runtime refuses to put in a header is quoted in that error.
  process.env.DEEPSEEK_API_KEY = 'odd-shape-key-123'
  try {
    assert.equal(describeModelError(new TypeError('Headers.append: "odd-shape-key-123" is an invalid header value.'), 'deepseek'), 'Headers.append: "sk-…" is an invalid header value.')
  } finally {
    delete process.env.DEEPSEEK_API_KEY
  }
})

test('DS-8 check-keys: the key of the provider that plays must be there, the other one is checked when it is', async () => {
  const answer = (ids: string[], status = 200) => () => (status === 200 ? Response.json({ data: ids.map(id => ({ id })) }) : refused(status, 'no'))
  const deep = { deepseekApiKey: DEEP_KEY, model: FLASH }
  const ai = async (k: Parameters<typeof checkKeys>[0]) => (await checkKeys(k)).filter(c => /Anthropic|ANTHROPIC|DeepSeek|DEEPSEEK/.test(c.text))
  await wire(answer([FLASH, PRO]), async () => {
    assert.deepEqual(await ai(deep), [{ ok: true, text: 'ANTHROPIC_API_KEY not set (only the Claude models need it)' }, { ok: true, text: `DeepSeek key OK; ${FLASH} and ${PRO} available` }])
    assert.deepEqual(await ai({ model: HAIKU }), [{ ok: false, text: 'ANTHROPIC_API_KEY not set' }], 'an install on Claude hears nothing of DeepSeek')
    assert.deepEqual((await ai({ ...deep, alsoPlays: [HAIKU] }))[0], { ok: false, text: 'ANTHROPIC_API_KEY not set' }, 'an agent plays a Claude model of its own')
    assert.deepEqual(await ai({ model: FLASH }), [{ ok: true, text: 'ANTHROPIC_API_KEY not set (only the Claude models need it)' }, { ok: false, text: 'DEEPSEEK_API_KEY not set' }])
  })
  await wire(answer([FLASH]), async () => assert.deepEqual((await ai(deep))[1], { ok: false, text: `DeepSeek: the key works, but DeepSeek does not list ${PRO}` }))
  await wire(answer([], 401), async () => assert.deepEqual((await ai(deep))[1], { ok: false, text: 'DeepSeek: the API key was rejected' }))
})

/** `configure-deepseek` on a real pseudo-terminal (util-linux `script`), with one answer typed at its question. */
function typeKey(home: string, answer: string): Promise<{ status: number; out: string }> {
  const cmd = [process.execPath, '--disable-warning=ExperimentalWarning', new URL('../../src/cli.ts', import.meta.url).pathname, 'configure-deepseek'].map(a => `'${a}'`).join(' ')
  return new Promise(done => {
    const child = spawn('script', ['-qfec', cmd, '/dev/null'], { env: { PATH: process.env.PATH ?? '', HOME: home, TERM: 'dumb', AGENT_ENV_FILE: join(home, '.env'), AGENT_DATA_DIR: home }, stdio: ['pipe', 'pipe', 'pipe'] })
    let out = ''
    let typed = false
    child.stdout.on('data', (b: Buffer) => {
      out += b.toString('utf8')
      if (typed || !out.includes('Enter changes nothing): ')) return
      typed = true
      child.stdin.write(`${answer}\n`)
    })
    child.on('close', code => done({ status: code ?? -1, out }))
  })
}

test('DS-8 the command line: configure-deepseek saves the key in the env file, unseen, and refuses an Anthropic one', { timeout: 60_000 }, async t => {
  if (spawnSync('script', ['--version'], { encoding: 'utf8' }).status !== 0) return t.skip('needs `script` (util-linux) for a pseudo-terminal')
  const home = mkdtempSync(join(tmpdir(), 'foxagent-deepseek-'))
  const env = join(home, '.env')
  writeFileSync(env, `ANTHROPIC_API_KEY="${CLAUDE_KEY}"\n`, { mode: 0o600 })
  writeSecrets(secretsFile(home), { DEEPSEEK_API_KEY: DEEP_KEY_2 })
  const wrong = await typeKey(home, CLAUDE_KEY)
  assert.notEqual(wrong.status, 0)
  assert.match(wrong.out, /DeepSeek API key: expected sk-… .*Nothing was saved\./)
  assert.equal(readFileSync(env, 'utf8'), `ANTHROPIC_API_KEY="${CLAUDE_KEY}"\n`)
  const ok = await typeKey(home, DEEP_KEY)
  assert.equal(ok.status, 0, ok.out)
  assert.match(ok.out, /Saved: DEEPSEEK_API_KEY\./)
  assert.doesNotMatch(ok.out + wrong.out, /deepmark|claudemark/, 'nothing typed is shown')
  assert.equal(readFileSync(env, 'utf8'), `ANTHROPIC_API_KEY="${CLAUDE_KEY}"\nDEEPSEEK_API_KEY="${DEEP_KEY}"\n`)
  assert.equal(statSync(env).mode & 0o777, 0o600)
  assert.deepEqual(readSecrets(secretsFile(home)), {}, 'the key saved in the dashboard no longer wins over the new one')
})

test('DS-8 .env.example names the key, switched off', () => {
  assert.match(readFileSync(new URL('../../.env.example', import.meta.url), 'utf8'), /^# DEEPSEEK_API_KEY=$/m)
})
