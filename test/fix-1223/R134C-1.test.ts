// R134C-1 (review of PR #134, 2026-12-23): the dashboard read every failure to read nginx's proof file as "holds no proof"
// and told the owner to run deploy/bootstrap.sh "if <file> is missing". For an install made by install.sh (the agent runs
// as the owner's own login user) behind the owner's nginx with WEB_UI_TRUST_PROXY=1, as the troubleshooting page tells
// such owners to set, bootstrap.sh makes the file root:foxleague-agent 640, which that user cannot read, and adds a
// system user, a copy of Node and a unit the install never uses. The message now tells a missing file, one the agent's
// user cannot read and one with no value apart, and names the path for an install bootstrap.sh did not set up: a file of
// its own, readable by the agent's user, named in WEB_UI_PROXY_FILE. X-Real-IP is still never believed without the proof.

import assert from 'node:assert/strict'
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { Service } from '../../src/service.ts'
import { raw, webService } from '../audit-1116/web-helpers.ts'

const PROOF = '0123456789abcdef'.repeat(4)
const LINE = `proxy_set_header X-Foxagent-Proxy "${PROOF}";\n`
const form = { 'content-type': 'application/x-www-form-urlencoded' }

/** Starts the dashboard behind nginx with this proof file (null: none), sends `visits` sign-ins and answers what the owner was told. */
async function told(content: string | null, o: { mode?: number; visits?: number } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'fox-r134c-'))
  const file = join(dir, 'nginx-proxy.conf')
  if (content !== null) writeFileSync(file, content)
  if (o.mode !== undefined) chmodSync(file, o.mode)
  const said: string[] = []
  const notify = Service.prototype.notify
  Service.prototype.notify = function (text: string) { said.push(text) }
  process.env.WEB_UI_TRUST_PROXY = '1'
  process.env.WEB_UI_PROXY_FILE = file
  const statuses: number[] = []
  try {
    const w = await webService()
    try {
      for (let i = 0; i < (o.visits ?? 0); i++) {
        const res = await raw(w.port, { method: 'POST', path: '/login', headers: { ...form, 'x-foxagent-proxy': PROOF, 'x-real-ip': `198.51.100.${i + 1}` }, body: 'username=admin&password=a-wrong-guess' })
        statuses.push(res.status)
      }
    } finally {
      w.close()
    }
  } finally {
    Service.prototype.notify = notify
    delete process.env.WEB_UI_TRUST_PROXY
    delete process.env.WEB_UI_PROXY_FILE
    rmSync(dir, { recursive: true, force: true })
  }
  const news = said.filter(t => t.includes('X-Real-IP'))
  assert.equal(news.length, 1, `told: ${said.join(' | ')}`)
  return { text: news[0]!, file, statuses }
}

const asRoot = process.getuid?.() === 0

test('R134C-1: a proof file the agent cannot read is said to be unreadable, not missing, and still believes no address', { skip: asRoot && 'root reads a file of mode 000' }, async () => {
  const r = await told(LINE, { mode: 0o000, visits: 7 })
  assert.deepEqual(r.statuses, [401, 401, 401, 401, 401, 429, 429], 'seven visitors through nginx count as one address while the proof cannot be read')
  assert.match(r.text, /cannot be read by the user this agent runs as/)
  assert.doesNotMatch(r.text, /holds no proof|does not exist|is missing/)
  assert.doesNotMatch(r.text, new RegExp(PROOF))
})

test('R134C-1: a missing proof file and one with no value are told apart', async () => {
  const missing = await told(null)
  assert.match(missing.text, new RegExp(`${missing.file.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} does not exist`))
  assert.doesNotMatch(missing.text, /holds no proof|cannot be read/)
  for (const content of ['', 'proxy_set_header X-Foxagent-Proxy "short";\n']) {
    const none = await told(content)
    assert.match(none.text, /holds no proof/)
    assert.doesNotMatch(none.text, /does not exist|cannot be read/)
  }
})

test('R134C-1: every one of these messages names the way for an install bootstrap.sh did not set up', async () => {
  const cases = [await told(null), await told('')]
  if (!asRoot) cases.push(await told(LINE, { mode: 0o000 }))
  for (const { text, file } of cases) {
    assert.match(text, /a file of its own/, text)
    assert.match(text, /WEB_UI_PROXY_FILE/, text)
    assert.ok(text.includes(`include ${file};`), text)
    assert.match(text, /bootstrap\.sh/, text)
  }
})
