// CI131-1 (pull request #131, 2026-12-20): CI runs the tests on Node.js 22.18, the oldest one the agent supports, and
// 86 of them failed there while all passed on 22.22. SEC-56 keeps the private Node.js of an install only when it is at
// least the version install.sh pins (NODE_VERSION) and downloads that version otherwise. The private copy that the
// test installs are given was the Node.js that runs the tests: on 22.18 the installer took it for outdated and went to
// nodejs.org, which no test reaches ("Node.js could not be downloaded" or a SHA-256 that is not the pinned one).
// The installer was right. The test installs now get a private copy that the installer keeps on every Node.js the
// agent supports: the Node.js of the tests, which says it is the pinned version when it is older. The rule itself
// stays proven by SEC-56's own copies, which say the versions they test (test/audit-1220/SEC-56.test.ts).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { REPO, freshInstall, nodeStandIn, running, shellFunction, stubs, tmp } from '../audit-1111/install-helpers.ts'

const INSTALLER = join(REPO, 'install.sh')
const PIN = /^NODE_VERSION=(v\d+\.\d+\.\d+)$/m.exec(readFileSync(INSTALLER, 'utf8'))![1]!

/** install.sh's own node_current on one program, with the version it pins (or another one). */
function keptByInstaller(node: string, pin = PIN): boolean {
  const rule = /^NODE_RULE=.*$/m.exec(readFileSync(INSTALLER, 'utf8'))![0]
  const script = [`NODE_VERSION=${pin}`, rule, shellFunction(INSTALLER, 'node_ok'), shellFunction(INSTALLER, 'node_current'), 'node_current "$1"'].join('\n')
  return spawnSync('bash', ['-c', script, 'check', node], { stdio: 'ignore' }).status === 0
}

function runsTheTestsNode(node: string): void {
  const r = spawnSync(node, ['-p', 'process.execPath'], { encoding: 'utf8' })
  assert.equal(r.status, 0, r.stderr)
  assert.equal(realpathSync(r.stdout.trim()), realpathSync(process.execPath), `${node} is not the Node.js of the tests`)
}

test('CI131-1: the private Node.js of the test installs is one the installer keeps, on every Node.js the tests run on', () => {
  const copies = { freshInstall: join(freshInstall().root, '.node', 'bin', 'node'), running: join(running(stubs()).root, '.node', 'bin', 'node') }
  for (const [fixture, node] of Object.entries(copies)) {
    assert.ok(keptByInstaller(node), `${fixture}: install.sh (${PIN}) would download Node.js again in place of this copy on Node.js ${process.version}`)
    runsTheTestsNode(node)
  }
})

test('CI131-1: the stand-in says the pin only when the Node.js of the tests is older and runs that Node.js either way', () => {
  // Whatever Node.js runs the tests: a pin above it is the case of CI, a pin below it the case of a newer Node.js.
  // The pin above stays in the range the installer takes at all (22 from 22.18 or 24.2 and later).
  const [major, minor] = process.versions.node.split('.').map(Number) as [number, number]
  for (const [pin, says] of [[`${major}.${minor + 1}.0`, `${major}.${minor + 1}.0`], ['1.0.0', process.versions.node]] as const) {
    const node = join(tmp('fox-node-'), 'node')
    writeFileSync(node, nodeStandIn([], { pin }))
    chmodSync(node, 0o755)
    assert.equal(spawnSync(node, ['-p', 'process.versions.node'], { encoding: 'utf8' }).stdout.trim(), says, `pin ${pin}`)
    assert.equal(spawnSync(node, ['--version'], { encoding: 'utf8' }).stdout.trim(), `v${says}`, `pin ${pin}`)
    assert.ok(keptByInstaller(node, `v${pin}`), `install.sh pinned to v${pin} keeps the stand-in`)
    runsTheTestsNode(node)
  }
})
