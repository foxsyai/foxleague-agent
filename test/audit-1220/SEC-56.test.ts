// SEC-56 (audit 2026-12-20): a release that pins a newer Node.js (NODE_VERSION, for a security fix in Node.js) never
// replaced the private copy of an install: any 22.x from 22.18 was kept, so the process that holds the wallet keys
// stayed on the old one without a word. Safe: the private copy is kept only when it is at least the pinned version.
// The range of INSTALL-14 still decides for a Node.js of the system.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmodSync, cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { REPO, realTree, sh, stubs, systemTools, tmp, type Ran, type Stubs } from '../audit-1111/install-helpers.ts'

const SYS = systemTools()
const PINNED = /^NODE_VERSION=v(\d+\.\d+\.\d+)$/m.exec(readFileSync(join(REPO, 'install.sh'), 'utf8'))![1]!
const TOP = `node-v${PINNED}-${process.platform}-${process.arch}`
const URL_OF_PIN = `https://nodejs.org/dist/v${PINNED}/${TOP}.tar.gz`

/** Writes <dir>/node (the real one, which says it is another version) with the stand-in npm beside it. */
function nodeSaying(dir: string, version: string, s: Stubs): string {
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'version.cjs'), `Object.defineProperty(process, 'versions', { value: Object.freeze({ ...process.versions, node: ${JSON.stringify(version)} }) })\nObject.defineProperty(process, 'version', { value: ${JSON.stringify(`v${version}`)} })\n`)
  writeFileSync(join(dir, 'node'), `#!/usr/bin/env bash\n[ "\${1:-}" != --version ] || { echo v${version}; exit 0; }\nexec ${JSON.stringify(process.execPath)} --require "$(dirname "\${BASH_SOURCE[0]}")/version.cjs" "$@"\n`)
  chmodSync(join(dir, 'node'), 0o755)
  cpSync(join(s.dir, 'npm'), join(dir, 'npm'))
  return dir
}

interface Prepared { r: Ran; root: string; downloads: string[]; version: () => string }

/** An update prepares its release (`install.sh --prepare`) in an install whose private Node.js is `version`. */
async function prepare(version: string, o: { system?: string; runningFirst?: boolean; archive?: boolean } = {}): Promise<Prepared> {
  const s = stubs({ node: false })
  const root = tmp('fox-root-')
  const code = realTree(join(root, 'versions', '.staging-v3.2.0'), '3.2.0')
  writeFileSync(join(root, 'versions', 'active'), 'v3.1.0\n')
  const bin = nodeSaying(join(root, '.node', 'bin'), version, s)
  writeFileSync(join(root, '.node-path'), `${join(bin, 'node')}\n`)
  if (o.archive) {
    // nodejs.org serves the pinned version; this copy of the installer holds the checksum of the stand-in archive.
    const pack = tmp('fox-node-pack-')
    nodeSaying(join(pack, TOP, 'bin'), PINNED, s)
    const file = join(pack, 'node.tar.gz')
    execFileSync('tar', ['-czf', file, '-C', pack, TOP])
    const sha = createHash('sha256').update(readFileSync(file)).digest('hex')
    const installer = join(code, 'install.sh')
    writeFileSync(installer, readFileSync(installer, 'utf8').replace(/echo [0-9a-f]{64} ;;/g, `echo ${sha} ;;`))
    s.stub('curl', `printf 'curl %s\\n' "$*" >> "$LOG"\ncat ${JSON.stringify(file)}`)
  }
  const path = [o.runningFirst ? bin : '', o.system ? nodeSaying(tmp('fox-node-'), o.system, s) : '', s.dir, SYS].filter(Boolean).join(':')
  const r = await sh(join(code, 'install.sh'), ['--prepare'], { HOME: tmp('fox-home-'), PATH: path, FOXAGENT_ROOT: root })
  return { r, root, downloads: s.calls().filter(c => c.startsWith('curl ')), version: () => execFileSync(join(bin, 'node'), ['--version'], { encoding: 'utf8' }).trim() }
}

test('SEC-56: an update that pins a newer Node.js replaces the private copy', { timeout: 120_000 }, async () => {
  // As the dashboard's update runs it: the folder of the running Node.js, the private copy, is first on the PATH.
  const p = await prepare('22.18.0', { runningFirst: true, archive: true })
  assert.equal(p.r.status, 0, p.r.out)
  assert.equal(p.version(), `v${PINNED}`, `the private copy stayed on the old version:\n${p.r.out}`)
  assert.ok(p.downloads.some(c => c.includes(URL_OF_PIN)), p.downloads.join('\n'))
  assert.equal(readFileSync(join(p.root, '.node-path'), 'utf8'), `${join(p.root, '.node', 'bin', 'node')}\n`)
})

test('SEC-56: an outdated private copy is not traded for a Node.js of the system, and a failed download stops the update', { timeout: 120_000 }, async () => {
  const p = await prepare('22.18.0', { system: '22.19.0' })
  assert.notEqual(p.r.status, 0, `the release was prepared on an older Node.js than it pins:\n${p.r.out}`)
  assert.match(p.r.out, /Error: Node\.js could not be downloaded from nodejs\.org/)
  assert.equal(p.version(), 'v22.18.0', 'the copy the running agent uses is left as it is')
})

test('SEC-56: a private copy at the pinned version or a newer one is kept without a download', { timeout: 120_000 }, async () => {
  const [major, minor] = PINNED.split('.').map(Number) as [number, number]
  for (const version of [PINNED, `${major}.${minor + 1}.0`]) {
    const p = await prepare(version)
    assert.equal(p.r.status, 0, p.r.out)
    assert.deepEqual(p.downloads, [], version)
    assert.equal(p.version(), `v${version}`)
  }
})
