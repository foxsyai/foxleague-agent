// R1220D-3 (review of SEC-51, 2026-12-20): an install on 1.1.2 that was offered 1.1.4 and did not take it is refused
// 1.1.3 once 1.1.4 is withdrawn, although 1.1.3 is signed and newer than what runs. The refusal stays (the owner's
// decision): a source that hides a release is still reported. Its words now say what the owner can do: the install
// line pasted again takes the release the source names when it is newer than the running one; else the next release is
// offered as usual.

import assert from 'node:assert/strict'
import { join } from 'node:path'
import { test } from 'node:test'
import { Store } from '../../src/store/db.ts'
import { detectLayout } from '../../src/update/install.ts'
import { Updater, newestRelease, terminalUpdate, type UpdaterDeps } from '../../src/update/updater.ts'
import { KEY } from '../audit-1111/install-helpers.ts'
import { buildRelease, codeTree, managedInstall, publish, serve, tmp } from '../update-fixtures.ts'

const TAKE_IT = /You run 1\.1\.2: to take 1\.1\.3 now paste the install line again \(it checks the release's signature too\), else wait for the next release, which is offered here as usual/
const NOTHING_TO_DO = /You run 1\.1\.3, which is not older: nothing to do but wait for the next release, which is offered here as usual/

async function source() {
  const built = ['1.1.2', '1.1.3', '1.1.4'].map(version => {
    const dir = tmp()
    buildRelease(dir, codeTree(tmp(), version), version, KEY.privatePem)
    return { dir, version }
  })
  const site = publish(tmp(), built, '1.1.4')
  const latest = { version: '1.1.4' }
  const web = await serve(site, { rewrite: p => (p.startsWith('/latest/download/') ? { location: p.replace('/latest/download/', `/download/v${latest.version}/`) } : undefined) })
  return { web, latest }
}

function agent(base: string, kv: Map<string, string>, installed: string): { up: Updater; d: UpdaterDeps; said: string[] } {
  const inst = managedInstall(installed)
  const said: string[] = []
  const d: UpdaterDeps = {
    layout: detectLayout(inst.code), installed, keys: [KEY.publicPem], source: base, isServer: false, enabled: true, checkGapMs: 0,
    dataDir: join(inst.root, 'data'), kv: { get: k => kv.get(k) ?? null, set: (k, v) => void kv.set(k, v) },
    notify: t => void said.push(t), restart: async () => undefined,
  }
  return { up: new Updater(d), d, said }
}

test('R1220D-3: a newer signed release held back by SEC-51 is refused with words that say the install line takes it or that the next release comes as usual', { timeout: 120_000 }, async () => {
  const { web, latest } = await source()
  const kv = new Map<string, string>()
  try {
    assert.equal((await agent(web.base, kv, '1.1.2').up.check()).available?.version, '1.1.4')
    latest.version = '1.1.3' // 1.1.4 is withdrawn
    const { up, d, said } = agent(web.base, kv, '1.1.2')
    const v = await up.check()
    // The refusal is kept: nothing is offered and nothing is installed.
    assert.equal(v.available, null)
    assert.match(v.checkError ?? 'no error', /although 1\.1\.4 was out before/)
    // Its words say what helps, on the page, on Telegram (once) and in the answer to /upgrade.
    assert.match(v.checkError ?? '', TAKE_IT)
    assert.equal(said.length, 1)
    assert.match(said[0]!, TAKE_IT)
    assert.match(said[0]!, /Nothing was installed\.$/)
    assert.equal(said[0]!.match(/You run/g)?.length, 1, 'the running version is named once')
    await assert.rejects(up.begin('Telegram'), TAKE_IT)
    // The update from a terminal and ./cli.sh update-check say the same.
    new Store(d.dataDir).setKv('update_highest', '1.1.4')
    await assert.rejects(terminalUpdate({ ...d, say: () => undefined }), TAKE_IT)
    await assert.rejects(newestRelease(web.base, [KEY.publicPem], d.dataDir, { installed: '1.1.2' }), TAKE_IT)
    // An agent that already runs 1.1.3 has nothing to take: it is told only to wait.
    const ran = agent(web.base, new Map(kv), '1.1.3')
    const r = await ran.up.check()
    assert.match(r.checkError ?? '', NOTHING_TO_DO)
    assert.doesNotMatch(r.checkError ?? '', /paste the install line/)
  } finally {
    await web.close()
  }
})
