// R1220D-6 (review of SEC-58, 2026-12-20): a damaged install whose key cannot be asked is refused and the refusal sent
// the owner to "the installer that is there" (cd <folder> && ./install.sh). In two states that led in a circle:
//   A. no Node.js that runs and versions/active damaged: ./install.sh answers "paste the install line again"
//   B. the key file of the active release cut short: ./install.sh does not fetch the code again
// The line now asks the key file of the other release folders when the active one cannot be read and its advice for
// a damaged install leads out: the installer only where it can help and the owner's switch where nothing else does.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { INSTALL_SHIM } from '../../src/update/install.ts'
import { buildRelease, publish, serve } from '../update-fixtures.ts'
import { KEY, REPO, sh, smallTree, systemTools, tmp, type Ran } from '../audit-1111/install-helpers.ts'

const GET = join(REPO, 'get.sh')
const SYS = systemTools() // no Node.js on it
const KEYS = { 'src/update/keys.ts': `export const RELEASE_KEYS: readonly string[] = ${JSON.stringify([KEY.publicPem])}\n` }

function installed(o: { active: string; node: boolean; cutKey?: boolean; previous?: boolean }): { home: string; dir: string } {
  const home = tmp('fox-home-')
  const dir = join(home, 'foxleague-agent')
  if (o.previous) smallTree(join(dir, 'versions', 'v3.0.0'), '3.0.0', KEYS)
  smallTree(join(dir, 'versions', 'v3.1.0'), '3.1.0', KEYS)
  writeFileSync(join(dir, 'versions', 'active'), o.active)
  writeFileSync(join(dir, '.env'), 'WEB_UI_PORT=8870\n')
  writeFileSync(join(dir, 'install.sh'), INSTALL_SHIM)
  chmodSync(join(dir, 'install.sh'), 0o755)
  if (o.node) {
    mkdirSync(join(dir, '.node', 'bin'), { recursive: true })
    symlinkSync(process.execPath, join(dir, '.node', 'bin', 'node'))
  }
  if (o.cutKey) writeFileSync(join(dir, 'versions', 'v3.1.0', 'src', 'update', 'keys.ts'), 'export const RELEASE_')
  return { home, dir }
}

/** Release 3.2.0, signed with the key the install pins. */
function site(): string {
  const out = tmp()
  buildRelease(out, smallTree(tmp(), '3.2.0'), '3.2.0', KEY.privatePem)
  return publish(tmp(), [{ dir: out, version: '3.2.0' }], '3.2.0')
}

async function paste(home: string, env: Record<string, string> = {}): Promise<Ran> {
  const web = await serve(site())
  try {
    return await sh(GET, [], { HOME: home, PATH: SYS, FOXAGENT_RELEASES: web.base, FOXAGENT_NO_RUN: '1', ...env })
  } finally {
    await web.close()
  }
}
const active = (dir: string): string => readFileSync(join(dir, 'versions', 'active'), 'utf8').trim()

test('R1220D-6: no Node.js and versions/active damaged: the advice leads out, not to the installer that cannot run', { timeout: 120_000 }, async () => {
  const i = installed({ active: '', node: false })
  const first = await paste(i.home)
  assert.notEqual(first.status, 0, first.out)
  assert.match(first.out, /could not be checked/)
  assert.doesNotMatch(first.out, /\.\/install\.sh/, 'its shim answers "paste the install line again": a circle')
  assert.match(first.out, /damaged.*FOXAGENT_ALLOW_UNKNOWN_KEY=1/s, 'the way out for a damaged install')
  const shim = await sh(join(i.dir, 'install.sh'), [], { HOME: i.home, PATH: SYS })
  assert.notEqual(shim.status, 0, 'the installer there cannot help, as the advice says')
  const repaired = await paste(i.home, { FOXAGENT_ALLOW_UNKNOWN_KEY: '1' })
  assert.equal(repaired.status, 0, repaired.out)
  assert.equal(active(i.dir), 'v3.2.0')
})

test('R1220D-6: the key file of the active release cut short: another release folder answers for it', { timeout: 120_000 }, async () => {
  const i = installed({ active: 'v3.1.0\n', node: true, cutKey: true, previous: true })
  const r = await paste(i.home)
  assert.equal(r.status, 0, r.out)
  assert.match(r.out, /The release is signed with a key that the installed version knows/)
  assert.equal(active(i.dir), 'v3.2.0')
})

test('R1220D-6: the only key file cut short: the advice names a way out after the installer and that way works', { timeout: 120_000 }, async () => {
  const i = installed({ active: 'v3.1.0\n', node: true, cutKey: true })
  const first = await paste(i.home)
  assert.notEqual(first.status, 0, first.out)
  assert.match(first.out, /cd .* && \.\/install\.sh/, 'the installer first: it puts a missing Node.js back')
  assert.match(first.out, /if it says the same.*damaged.*FOXAGENT_ALLOW_UNKNOWN_KEY=1/s, 'and then the way out')
  assert.equal(active(i.dir), 'v3.1.0', 'nothing changed')
  const repaired = await paste(i.home, { FOXAGENT_ALLOW_UNKNOWN_KEY: '1' })
  assert.equal(repaired.status, 0, repaired.out)
  assert.equal(active(i.dir), 'v3.2.0')
})
