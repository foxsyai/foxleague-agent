// SEC-55 (audit 2026-12-20): at step 7 the installer took any answer on /healthz for its own dashboard, said "Running."
// and offered to open the address. Another user of the same machine who takes the port between the port check of step 3
// and the start of the service answers there instead (the agent only tries the port again every minute), and the owner
// was sent to a page that could ask for the dashboard's password. Safe: the installer looks at whose program listens on
// the port. "Running." alone and the browser only for a program of the installing user; a listener of another user is
// named with a warning; what cannot be told is said and opens nothing.
// The listeners here are real. "Another user" is an `id` that answers another number than the one the listener has.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:net'
import { join } from 'node:path'
import { LOGIN_LINES, REPO, freshInstall, guided, sh, stubs, tmp, type Install, type Ran } from '../audit-1111/install-helpers.ts'

const OTHER = /A program of another user of this machine listens on port \d+/
const UNKNOWN = /could not see which program answers on port \d+/

async function listener(host = '127.0.0.1', port = 0): Promise<{ port: number; server: Server; close: () => Promise<void> }> {
  const server = createServer(s => s.destroy())
  await new Promise<void>((resolve, reject) => server.once('error', reject).listen(port, host, resolve))
  return { port: (server.address() as { port: number }).port, server, close: () => new Promise<void>(done => server.close(() => done())) }
}
async function freePort(): Promise<number> {
  const l = await listener()
  await l.close()
  return l.port
}
/** An `id` for which this user has another number than the programs it started. */
const OTHER_ID = 'if [ "$*" = -u ]; then echo 4242; else exec /usr/bin/id "$@"; fi'

/**
 * The guided install up to its end. Something takes the port only when the installer first asks /healthz, after the
 * port check of step 3: the curl of this test says that it answered and starts the listener (`holds`).
 */
async function install(o: { holds: boolean; otherUser: boolean }): Promise<{ r: Ran; port: number }> {
  const i: Install = freshInstall()
  writeFileSync(join(i.root, '.env'), LOGIN_LINES, { mode: 0o600 })
  const port = await freePort()
  const up = join(i.home, 'up')
  let held: Awaited<ReturnType<typeof listener>> | undefined
  i.s.stub('curl', o.holds ? `: > ${JSON.stringify(up)}\nwhile [ ! -e ${JSON.stringify(`${up}.done`)} ]; do sleep 0.05; done\nexit 0` : 'exit 0')
  if (o.otherUser) i.s.stub('id', OTHER_ID)
  const watch = setInterval(() => {
    if (held || !existsSync(up)) return
    clearInterval(watch)
    void listener('127.0.0.1', port).then(l => {
      held = l
      writeFileSync(`${up}.done`, '')
    })
  }, 20)
  const run = tmp('fox-run-')
  mkdirSync(join(run, 'systemd', 'system'), { recursive: true })
  for (const uid of [String(process.getuid!()), '4242']) mkdirSync(join(run, 'user', uid), { recursive: true })
  try {
    return { r: await guided(i, ['yes', '', String(port), 'n', 'n'], { args: [], env: { FOXAGENT_RUN: run } }), port }
  } finally {
    clearInterval(watch)
    await held?.close()
  }
}

test('SEC-55: an answer from a program of another user is not called the agent, and the owner is warned', { timeout: 120_000 }, async () => {
  const { r, port } = await install({ holds: true, otherUser: true })
  assert.equal(r.status, 0, r.out)
  assert.doesNotMatch(r.out, /Running\./, 'another user\'s program was called the agent')
  assert.match(r.out, OTHER)
  assert.ok(r.out.includes(String(port)))
  assert.match(r.out, /do not type your password/i)
  assert.ok(r.out.lastIndexOf('another user of this machine') > r.out.indexOf('Open that address in your browser'), 'said again after the address, as the last thing on the screen')
})

test('SEC-55: the agent of this user is said to run as before', { timeout: 120_000 }, async () => {
  const { r } = await install({ holds: true, otherUser: false })
  assert.equal(r.status, 0, r.out)
  assert.match(r.out, /^ {2}Running\.$/m)
  assert.doesNotMatch(r.out, OTHER)
  assert.doesNotMatch(r.out, UNKNOWN)
})

test('SEC-55: an answer from a port nobody can be seen on is not confirmed', { timeout: 120_000 }, async () => {
  const { r } = await install({ holds: false, otherUser: false })
  assert.equal(r.status, 0, r.out)
  assert.doesNotMatch(r.out, /^ {2}Running\.$/m)
  assert.match(r.out, UNKNOWN)
  assert.match(r.out, /"web UI on http:\/\/127\.0\.0\.1:\d+"/)
})

/** The last lines of install.sh, after the summary, in a terminal with links and a desktop, with "yes" to the question. */
async function ending(port: number, o: { otherUser?: boolean } = {}): Promise<{ r: Ran; opened: string }> {
  const text = readFileSync(join(REPO, 'install.sh'), 'utf8')
  const end = text.slice(text.lastIndexOf('\nEOF\n') + 5)
  assert.match(end, /Open the dashboard in your browser now\?/)
  const s = stubs()
  s.stub('curl', 'exit 0')
  if (o.otherUser) s.stub('id', OTHER_ID)
  const mark = join(s.dir, 'opened')
  s.stub('opener', `printf '%s' "$1" > ${JSON.stringify(mark)}`)
  // The functions of install.sh, and then its end.
  const functions = text.slice(text.indexOf('say() {'), text.indexOf('\nusage() {'))
  const own = /^port_owner\(\) \{[\s\S]*?^\}$/m.exec(text)?.[0] ?? ''
  const script = join(s.dir, 'end.sh')
  writeFileSync(
    script,
    ['#!/usr/bin/env bash', 'set -euo pipefail', 'TTY=/dev/null', `PLATFORM=${process.platform === 'darwin' ? 'darwin' : 'linux'}`, functions, own, `browser_opener() { printf '%s' ${JSON.stringify(join(s.dir, 'opener'))}; }`, 'yes_no() { return 0; }', 'logs_hint() { echo log; }', 'NO_SERVICE=0', 'LINKS=1', 'ROOT=/the/folder', `port=${port}`, end].join('\n'),
    { mode: 0o755 },
  )
  const r = await sh(script, [], { HOME: tmp(), PATH: `${s.dir}:${process.env.PATH}` })
  return { r, opened: existsSync(mark) ? readFileSync(mark, 'utf8') : '' }
}

test('SEC-55: the browser is opened only at a port that a program of this user holds', { timeout: 60_000 }, async () => {
  const l = await listener()
  try {
    const own = await ending(l.port)
    assert.equal(own.r.status, 0, own.r.out)
    assert.equal(own.opened, `http://localhost:${l.port}`)
    const other = await ending(l.port, { otherUser: true })
    assert.equal(other.r.status, 0, other.r.out)
    assert.equal(other.opened, '', 'the browser was sent to another user\'s program')
  } finally {
    await l.close()
  }
  const none = await ending(await freePort())
  assert.equal(none.r.status, 0, none.r.out)
  assert.equal(none.opened, '', 'a port nobody can be seen on is not confirmed')
})

test('SEC-55: a listener on the other loopback address counts: the owner opens localhost', { timeout: 60_000 }, async t => {
  const l = await listener('::1').catch(() => null)
  if (!l) return t.skip('this machine has no ::1')
  try {
    assert.equal((await ending(l.port, { otherUser: true })).opened, '')
    assert.equal((await ending(l.port)).opened, `http://localhost:${l.port}`)
  } finally {
    await l.close()
  }
})

test('SEC-55: on a re-run the saved port is not kept while another user holds it', { timeout: 120_000 }, async () => {
  const l = await listener()
  const free = await freePort()
  try {
    const i = freshInstall()
    writeFileSync(join(i.root, '.env'), LOGIN_LINES.replace(/WEB_UI_PORT="\d+"/, `WEB_UI_PORT="${l.port}"`), { mode: 0o600 })
    mkdirSync(join(i.root, 'data'), { recursive: true })
    writeFileSync(join(i.root, 'data', 'service.pid'), String(process.pid)) // this install's agent runs, without its port
    i.s.stub('id', OTHER_ID)
    const r = await guided(i, ['yes', '', String(l.port), String(free), 'n', 'n'])
    assert.equal(r.status, 0, r.out)
    assert.ok(r.out.includes(`Port ${l.port} is already used by another program on this machine.`), r.out)
    assert.equal(r.unread, 0)
  } finally {
    await l.close()
  }
})
