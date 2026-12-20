// SEC-51 (audit 2026-12-20): a release source could hide a new version by serving an old release.json for ever. Its
// signature stays good, so the agent said "you run ..., the newest version" with no error. The newest signed version an
// install has seen is kept now and a source that goes below it is reported.

import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { Store } from '../../src/store/db.ts'
import { detectLayout } from '../../src/update/install.ts'
import { Updater, terminalUpdate, type UpdaterDeps } from '../../src/update/updater.ts'
import { KEY, realTree } from '../audit-1111/install-helpers.ts'
import { REPO, buildRelease, codeTree, managedInstall, publish, serve, tmp } from '../update-fixtures.ts'

const WENT_BACK = /the release server names 1\.1\.0 as the newest release although 1\.2\.0 was out before: the newer one was withdrawn or is being hidden from this agent/

/** A source with 1.1.0, 1.2.0 and 1.3.0, each signed; `latest.version` is the one it names as the newest. */
async function source() {
  const built = ['1.1.0', '1.2.0', '1.3.0'].map(version => {
    const dir = tmp()
    buildRelease(dir, codeTree(tmp(), version), version, KEY.privatePem)
    return { dir, version }
  })
  const site = publish(tmp(), built, '1.3.0')
  const latest = { version: '1.2.0' }
  const web = await serve(site, { rewrite: p => (p.startsWith('/latest/download/') ? { location: p.replace('/latest/download/', `/download/v${latest.version}/`) } : undefined) })
  return { web, latest }
}

function agent(base: string, kv: Map<string, string>, installed = '1.1.0'): { up: Updater; d: UpdaterDeps; said: string[] } {
  const inst = managedInstall(installed)
  const said: string[] = []
  const d: UpdaterDeps = {
    layout: detectLayout(inst.code), installed, keys: [KEY.publicPem], source: base, isServer: false, enabled: true, checkGapMs: 0,
    dataDir: join(inst.root, 'data'), kv: { get: k => kv.get(k) ?? null, set: (k, v) => void kv.set(k, v) },
    notify: t => void said.push(t), restart: async () => undefined,
  }
  return { up: new Updater(d), d, said }
}

test('SEC-51: a source that goes back to an older signed release is reported, also after a restart, and told to the owner once', async () => {
  const { web, latest } = await source()
  const kv = new Map<string, string>()
  try {
    assert.equal((await agent(web.base, kv).up.check()).available?.version, '1.2.0')
    // The agent starts again (nothing is in memory) and the source now serves the old manifest, signed as it ever was.
    latest.version = '1.1.0'
    const { up, said } = agent(web.base, kv)
    const v = await up.check()
    assert.match(v.checkError ?? 'no error: the agent takes the old release for the newest', WENT_BACK)
    assert.equal(v.available, null)
    await assert.rejects(up.begin('Telegram'), WENT_BACK, '/upgrade never answers that the agent runs the newest version')
    await up.check()
    assert.equal(said.filter(t => WENT_BACK.test(t)).length, 1, 'told once, not at every check')
    // The agent that took 1.2.0 is told the same.
    assert.match((await agent(web.base, new Map(kv), '1.2.0').up.check()).checkError ?? 'no error', WENT_BACK)
    // A higher version, as after a withdrawn one, ends it.
    latest.version = '1.3.0'
    const higher = await up.check()
    assert.equal(higher.checkError, null)
    assert.equal(higher.available?.version, '1.3.0')
  } finally {
    await web.close()
  }
})

test('SEC-51: the same newest release at every check is no error, nor is an installed version the source has not published yet', async () => {
  const { web } = await source()
  const kv = new Map<string, string>()
  try {
    const { up, said } = agent(web.base, kv, '1.2.0')
    for (let i = 0; i < 3; i++) assert.equal((await up.check()).checkError, null)
    // A release runs on the maintainers' own server before it is published: what runs is not what was seen on offer.
    const ahead = await agent(web.base, kv, '1.4.0').up.check()
    assert.deepEqual([ahead.checkError, ahead.available], [null, null])
    assert.deepEqual(said, [])
  } finally {
    await web.close()
  }
})

test('SEC-51: the update from a terminal and ./cli.sh update-check report it too', { timeout: 120_000 }, async () => {
  const { web, latest } = await source()
  latest.version = '1.1.0'
  try {
    const { d } = agent(web.base, new Map())
    new Store(d.dataDir).setKv('update_highest', '1.2.0')
    await assert.rejects(terminalUpdate({ ...d, say: () => undefined }), WENT_BACK)
    const root = tmp()
    const code = realTree(join(root, 'code'), '1.1.0')
    symlinkSync(join(REPO, 'node_modules'), join(code, 'node_modules'))
    const data = join(root, 'data')
    mkdirSync(data)
    const check = (): Promise<{ status: number | null; out: string }> =>
      new Promise(done => {
        const env = { PATH: process.env.PATH ?? '', HOME: root, AGENT_ENV_FILE: join(root, 'none.env'), AGENT_DATA_DIR: data, AGENT_UPDATE_URL: web.base }
        const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', join(code, 'src', 'cli.ts'), 'update-check'], { env, stdio: ['ignore', 'pipe', 'pipe'] })
        let out = ''
        for (const s of [child.stdout, child.stderr]) s.on('data', (b: Buffer) => (out += b.toString('utf8')))
        child.on('close', status => done({ status, out }))
      })
    const fresh = await check()
    assert.deepEqual(fresh, { status: 0, out: 'You run 1.1.0, the newest version.\n' }, 'an install that has seen nothing newer')
    new Store(data).setKv('update_highest', '1.2.0')
    const back = await check()
    assert.equal(back.status, 1, back.out)
    assert.match(back.out, WENT_BACK)
    // A database that cannot be opened does not stop the command: it says what it could not look up.
    for (const f of ['agent.db', 'agent.db-wal', 'agent.db-shm']) rmSync(join(data, f), { force: true })
    writeFileSync(join(data, 'agent.db'), 'not a database '.repeat(1000))
    const blind = await check()
    assert.equal(blind.status, 0, blind.out)
    assert.match(blind.out, /database could not be opened/)
  } finally {
    await web.close()
  }
})
