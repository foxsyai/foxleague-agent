// SEC-58 (audit 2026-12-20): the install line pasted over an existing install took the release whose checksum stands
// in its own manifest and never looked at the manifest's signature, although the maintainers' public key is on the
// disk in the installed code. Whoever could replace the files of a GitHub release, without the signing key, ran code
// as the agent's user there, which the agent's own update refuses. Safe: over an install whose code pins a release
// key the line takes only a release that key confirms, before anything is written. A check that cannot be made is a
// refusal. The owner's explicit word (FOXAGENT_ALLOW_UNKNOWN_KEY=1) is for a rotated key. A first install has no key
// to ask and goes on as before.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { buildRelease, publish, serve, testKey } from '../update-fixtures.ts'
import { KEY, REPO, sh, smallTree, snapshotOf, systemTools, tmp, type Ran } from '../audit-1111/install-helpers.ts'

const GET = join(REPO, 'get.sh')
const SYS = systemTools() // no Node.js on it
const OTHER = testKey()

/** An install at 3.1.0 whose code pins these keys (none at all: code from before the keys), with a Node.js of its own. */
function installed(keys: string[] | null, o: { node?: boolean } = {}): { home: string; dir: string } {
  const home = tmp('fox-home-')
  const dir = join(home, 'foxleague-agent')
  smallTree(join(dir, 'versions', 'v3.1.0'), '3.1.0', keys === null ? {} : { 'src/update/keys.ts': `export const RELEASE_KEYS: readonly string[] = ${JSON.stringify(keys)}\n` })
  writeFileSync(join(dir, 'versions', 'active'), 'v3.1.0\n')
  writeFileSync(join(dir, '.env'), 'AGENT_MNEMONIC="the owner words"\n')
  if (o.node !== false) {
    mkdirSync(join(dir, '.node', 'bin'), { recursive: true })
    symlinkSync(process.execPath, join(dir, '.node', 'bin', 'node'))
  }
  return { home, dir }
}

/** Release 3.2.0 signed with a key; `change` edits the published files afterwards, as someone with the release could. */
function site(privatePem: string, change: (latest: string) => void = () => undefined): string {
  const out = tmp()
  buildRelease(out, smallTree(tmp(), '3.2.0'), '3.2.0', privatePem)
  const root = publish(tmp(), [{ dir: out, version: '3.2.0' }], '3.2.0')
  change(join(root, 'latest', 'download'))
  return root
}

async function paste(home: string, releases: string, env: Record<string, string> = {}): Promise<Ran> {
  const web = await serve(releases)
  try {
    return await sh(GET, [], { HOME: home, PATH: SYS, FOXAGENT_RELEASES: web.base, FOXAGENT_NO_RUN: '1', ...env })
  } finally {
    await web.close()
  }
}
const active = (dir: string): string => readFileSync(join(dir, 'versions', 'active'), 'utf8').trim()

test('SEC-58: over an install, a release that the installed key did not sign is refused and nothing is changed', { timeout: 120_000 }, async () => {
  const cases: [string, string][] = [
    ['signed with another key', site(OTHER.privatePem)],
    ['no signature published', site(KEY.privatePem, d => rmSync(join(d, 'release.json.sig')))],
    ['an empty signature', site(KEY.privatePem, d => writeFileSync(join(d, 'release.json.sig'), ''))],
    ['the manifest changed after it was signed', site(KEY.privatePem, d => writeFileSync(join(d, 'release.json'), readFileSync(join(d, 'release.json'), 'utf8').replace('What is new', 'What is now')))],
  ]
  for (const [what, releases] of cases) {
    const i = installed([KEY.publicPem])
    const before = snapshotOf(i.dir)
    const r = await paste(i.home, releases)
    assert.equal(active(i.dir), 'v3.1.0', `${what}: the release was put in place\n${r.out}`)
    assert.notEqual(r.status, 0, what)
    assert.match(r.out, /Error: release 3\.2\.0 is not signed with a release key that the version installed in .* knows: nothing was changed/, what)
    assert.deepEqual(snapshotOf(i.dir), before, what)
  }
})

test('SEC-58: a release that one of the installed keys signed is put in place', { timeout: 120_000 }, async () => {
  for (const keys of [[KEY.publicPem], [OTHER.publicPem, KEY.publicPem], ['not a key', KEY.publicPem]]) {
    const i = installed(keys)
    const r = await paste(i.home, site(KEY.privatePem))
    assert.equal(r.status, 0, r.out)
    assert.match(r.out, /The release is signed with a key that the installed version knows\./)
    assert.equal(active(i.dir), 'v3.2.0')
  }
})

test('SEC-58: an installed key that cannot be asked is a refusal, not a pass', { timeout: 120_000 }, async () => {
  const noNode = installed([KEY.publicPem], { node: false })
  const mute = installed([KEY.publicPem], { node: false }) // a Node.js that ends well and says nothing
  mkdirSync(join(mute.dir, '.node', 'bin'), { recursive: true })
  writeFileSync(join(mute.dir, '.node', 'bin', 'node'), '#!/bin/sh\nexit 0\n', { mode: 0o755 })
  const damaged = installed([KEY.publicPem])
  writeFileSync(join(damaged.dir, 'versions', 'v3.1.0', 'src', 'update', 'keys.ts'), 'export const RELEASE_')
  for (const [what, i] of [['no Node.js', noNode], ['a Node.js that says nothing', mute], ['a damaged key file', damaged]] as const) {
    const r = await paste(i.home, site(KEY.privatePem))
    assert.notEqual(r.status, 0, `${what}\n${r.out}`)
    assert.match(r.out, /Error: the signature of release 3\.2\.0 could not be checked/, what)
    assert.equal(active(i.dir), 'v3.1.0', what)
  }
})

test('SEC-58: the Node.js that .node-path names checks it too, as the launcher finds it', { timeout: 120_000 }, async () => {
  const i = installed([KEY.publicPem], { node: false })
  writeFileSync(join(i.dir, '.node-path'), `/gone/node\n${process.execPath}\n`)
  assert.equal((await paste(i.home, site(OTHER.privatePem))).status, 1)
  const r = await paste(i.home, site(KEY.privatePem))
  assert.equal(r.status, 0, r.out)
})

test('SEC-58: a damaged versions/active, which the line repairs, does not hide the installed key', { timeout: 120_000 }, async () => {
  for (const text of ['', 'v9.9.9\n', '../x\n']) {
    const i = installed([KEY.publicPem])
    writeFileSync(join(i.dir, 'versions', 'active'), text)
    const r = await paste(i.home, site(OTHER.privatePem))
    assert.match(r.out, /is not signed with a release key/, `active: ${JSON.stringify(text)}\n${r.out}`)
    assert.equal((await paste(i.home, site(KEY.privatePem))).status, 0)
    assert.equal(active(i.dir), 'v3.2.0')
  }
})

test('SEC-58: the owner can take a release of a new key by an explicit word', { timeout: 120_000 }, async () => {
  const i = installed([KEY.publicPem])
  const releases = site(OTHER.privatePem)
  assert.match((await paste(i.home, releases)).out, /FOXAGENT_ALLOW_UNKNOWN_KEY=1/)
  const r = await paste(i.home, releases, { FOXAGENT_ALLOW_UNKNOWN_KEY: '1' })
  assert.equal(r.status, 0, r.out)
  assert.match(r.out, /The signature of the release was not checked because FOXAGENT_ALLOW_UNKNOWN_KEY=1 says so\./)
  assert.equal(active(i.dir), 'v3.2.0')
})

test('SEC-58: where no key is installed (a first install, code from before the keys) the line works as before', { timeout: 120_000 }, async () => {
  const fresh = { home: tmp('fox-home-') }
  const none = installed(null)
  const empty = installed([])
  for (const home of [fresh.home, none.home, empty.home]) {
    const r = await paste(home, site(OTHER.privatePem))
    assert.equal(r.status, 0, r.out)
    assert.doesNotMatch(r.out, /signed|signature/, 'nothing is claimed of a signature')
  }
})
