// R1220D-4 (review of SEC-55, 2026-12-20): port_owner() of install.sh counted a listener of another user on any
// address of the machine. The owner's agent on 127.0.0.1 and another user's program on a LAN address with the same port
// number gave "other": a false warning not to type the password at localhost, no browser and a re-run that refused
// the port the agent holds. Only the addresses localhost reaches count now: 127.0.0.1 and ::1 (also ::ffff:127.0.0.1)
// and the two wildcard ones (0.0.0.0 and ::). The kernel's table is a stand-in (two users cannot be had without root):
// the same lines /proc/net/tcp and /proc/net/tcp6 give.

import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { REPO } from '../update-fixtures.ts'

const PORT = 18870 // 0x49B6
const HEAD = '  sl  local_address rem_address   st tx_queue rx_queue tr tm->when retrnsmt   uid  timeout inode'
const row = (addr: string, uid: number, state = '0A') =>
  `   0: ${addr}:49B6 ${'0'.repeat(addr.length)}:0000 ${state} 00000000:00000000 00:00000000 00000000  ${uid}        0 111 1 0000000000000000 100 0 0 10 0`

const ME = 1000
const OTHER = 1001
const V4 = { loop: '0100007F', any: '00000000', lan: '0A01A8C0', loop2: '0200007F' }
const V6 = {
  loop: '00000000000000000000000001000000',
  any: '00000000000000000000000000000000',
  mapped: '0000000000000000FFFF00000100007F',
  lan: '000080FE00000000FF005450D6C7B5FE',
}

function owner(...rows: string[]): string {
  const text = readFileSync(join(REPO, 'install.sh'), 'utf8')
  const fn = /^port_owner\(\) \{[\s\S]*?^\}$/m.exec(text)?.[0]
  assert.ok(fn, 'install.sh has port_owner')
  const table = [HEAD, ...rows].join('\n') + '\n'
  const script = ['set -euo pipefail', 'PLATFORM=linux', `id() { echo ${ME}; }`, `cat() { printf '%s' "$TABLE"; }`, fn, `port_owner ${PORT}`].join('\n')
  const r = spawnSync('bash', ['-c', script], { encoding: 'utf8', env: { PATH: process.env.PATH ?? '', TABLE: table } })
  assert.equal(r.status, 0, r.stderr)
  return r.stdout.trim()
}

test('R1220D-4: another user on an address localhost does not reach is not "other"', () => {
  assert.equal(owner(row(V4.loop, ME), row(V4.lan, OTHER)), 'own', 'the agent on 127.0.0.1, another user on 192.168.1.10')
  assert.equal(owner(row(V4.loop, ME), row(V4.loop2, OTHER)), 'own', 'another user on 127.0.0.2')
  assert.equal(owner(row(V4.loop, ME), row(V6.lan, OTHER)), 'own', 'another user on a link-local IPv6 address')
  assert.equal(owner(row(V4.lan, OTHER)), '', 'nothing localhost reaches: nothing is seen')
})

test('R1220D-4: another user on a loopback or a wildcard address is still "other" (SEC-55)', () => {
  for (const [what, r] of [
    ['127.0.0.1', row(V4.loop, OTHER)],
    ['0.0.0.0', row(V4.any, OTHER)],
    ['::1', row(V6.loop, OTHER)],
    ['::', row(V6.any, OTHER)],
    ['::ffff:127.0.0.1', row(V6.mapped, OTHER)],
  ] as const) {
    assert.equal(owner(row(V4.loop, ME), r), 'other', what)
  }
  // This user's own listeners on those addresses, and a socket that does not listen is not counted.
  assert.equal(owner(row(V4.any, ME)), 'own')
  assert.equal(owner(row(V6.loop, ME)), 'own')
  assert.equal(owner(row(V4.loop, ME), row(V4.loop, OTHER, '01')), 'own', 'an open connection is not a listener')
})
