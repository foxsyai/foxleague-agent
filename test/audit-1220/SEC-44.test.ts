// SEC-44 (audit 2026-12-20): behind nginx (WEB_UI_TRUST_PROXY=1) the app takes the visitor's address from X-Real-IP, and any
// process of the same server can connect to the app's port and write that header itself. With the owner's address in it, 5
// wrong passwords locked the owner out, of the sign-in and of every change that asks for the password again.

import assert from 'node:assert/strict'
import { chmodSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { request } from 'node:http'
import { networkInterfaces } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { REPO, sh, tmp } from '../audit-1111/install-helpers.ts'
import { raw, webService } from '../audit-1116/web-helpers.ts'
import { Service } from '../../src/service.ts'
import { PROOF, behindNginx, noProxy, viaNginx } from './proxy-proof.ts'

const OWNER = '198.51.100.9'
const form = { 'content-type': 'application/x-www-form-urlencoded' }
before(() => void behindNginx())
after(noProxy)

async function server() {
  const w = await webService()
  const signIn = (ip: string, pw: string, cookie = '') => raw(w.port, { method: 'POST', path: '/login', headers: { ...form, ...viaNginx, 'x-real-ip': ip, ...(cookie ? { cookie } : {}) }, body: `username=admin&password=${pw}` })
  /** The cookies a browser keeps from an answer. */
  const kept = (res: { headers: Record<string, string | string[] | undefined> }) => [res.headers['set-cookie'] ?? []].flat().map(c => c.split(';')[0]!)
  /** Releasing the kill switch: one of the changes that ask for the password again. */
  const release = (ip: string, pw: string, session = w.cookie) => raw(w.port, { method: 'POST', path: '/api/kill', headers: { 'content-type': 'application/json', ...viaNginx, 'x-real-ip': ip, cookie: `foxagent_session=${session}`, 'x-csrf-token': w.sessions.csrfFor(session) }, body: JSON.stringify({ on: false, password: pw }) })
  return { ...w, signIn, kept, release }
}

test('SEC-44: wrong passwords sent with the owner\'s address do not keep the owner\'s browser out', async () => {
  const s = await server()
  try {
    const first = await s.signIn(OWNER, s.password)
    assert.equal(first.status, 303)
    const browser = s.kept(first).filter(c => !c.startsWith('foxagent_session=')).join('; ')
    for (let i = 0; i < 6; i++) await s.signIn(OWNER, 'a-wrong-guess')
    assert.equal((await s.signIn(OWNER, 'a-wrong-guess')).status, 429, 'the address is locked for whoever else uses it')
    assert.equal((await s.signIn(OWNER, s.password, browser)).status, 303, 'the browser that signed in here before')
    // A flood with made-up addresses fills the password queue: the owner's browser still gets its turn.
    const flood = Array.from({ length: 120 }, (_, i) => s.signIn(`203.0.113.${i}`, 'a-wrong-guess'))
    await Promise.race(flood)
    assert.equal((await s.signIn(OWNER, s.password, browser)).status, 303, 'during a flood')
    await Promise.all(flood)
  } finally {
    s.close()
  }
})

test('SEC-44: wrong passwords sent with the owner\'s address do not block a change that asks for the password again', async () => {
  const s = await server()
  try {
    for (let i = 0; i < 6; i++) await s.signIn(OWNER, 'a-wrong-guess')
    assert.equal((await s.release(OWNER, s.password)).status, 200, 'the signed-in owner releases the kill switch')
  } finally {
    s.close()
  }
})

test('SEC-44: a stolen session has 5 tries at the password again, whatever address it names', async () => {
  const s = await server()
  try {
    const statuses: number[] = []
    for (let i = 0; i < 12; i++) statuses.push((await s.release(`203.0.113.${i}`, 'a-wrong-guess')).status)
    assert.equal(statuses.filter(x => x === 403).length, 5, `statuses: ${statuses.join(',')}`)
    // The owner's own session is another one.
    assert.equal((await s.release(OWNER, s.password, s.sessions.issue('admin'))).status, 200)
  } finally {
    s.close()
  }
})

test('SEC-44: the browser\'s mark opens nothing: 5 tries like any client, and a made-up one counts by its address', async () => {
  const s = await server()
  try {
    const mark = s.kept(await s.signIn(OWNER, s.password)).find(c => !c.startsWith('foxagent_session='))!
    assert.equal((await raw(s.port, { method: 'GET', path: '/api/state', headers: { cookie: mark } })).status, 401)
    const guesses: number[] = []
    for (let i = 0; i < 8; i++) guesses.push((await s.signIn(`203.0.113.${i}`, 'a-wrong-guess', mark)).status)
    assert.deepEqual(guesses, [401, 401, 401, 401, 401, 429, 429, 429])
    const [name, value] = mark.split('=') as [string, string]
    const forged: number[] = []
    for (let i = 0; i < 8; i++) forged.push((await s.signIn('192.0.2.1', 'a-wrong-guess', `${name}=${i}${value.slice(1)}`)).status)
    assert.equal(forged.filter(x => x === 401).length, 5, `statuses: ${forged.join(',')}`)
  } finally {
    s.close()
  }
})

// The second part: the address in X-Real-IP is believed only with the proof that the request came through nginx, a header
// nginx sets from a file that root and the service user alone can read (deploy/bootstrap.sh makes it).

/** A sign-in with exactly these headers, as any program of the server can send one to the app's port. */
const direct = (port: number, headers: Record<string, string>, pw = 'a-wrong-guess') => raw(port, { method: 'POST', path: '/login', headers: { ...form, ...headers }, body: `username=admin&password=${pw}` })

/** Runs `job` and returns everything written to the log meanwhile. */
async function logged(job: () => Promise<void>): Promise<string[]> {
  const lines: string[] = []
  const real = { log: console.log, warn: console.warn, error: console.error }
  const take = (...args: unknown[]) => void lines.push(args.map(a => (a instanceof Error ? a.stack : String(a))).join(' '))
  Object.assign(console, { log: take, warn: take, error: take })
  try {
    await job()
  } finally {
    Object.assign(console, real)
  }
  return lines
}

test('SEC-44: a program of the server that writes a new X-Real-IP on each request has 5 guesses, not 5 for each address', async () => {
  const w = await webService()
  try {
    const claims: Record<string, string>[] = [{}, { 'x-foxagent-proxy': '' }, { 'x-foxagent-proxy': 'f'.repeat(64) }, { 'x-foxagent-proxy': `${PROOF}, ${PROOF}` }, { 'x-foxagent-proxy': PROOF.slice(0, 63) }, { x_foxagent_proxy: PROOF }]
    const statuses: number[] = []
    for (let i = 0; i < 24; i++) statuses.push((await direct(w.port, { 'x-real-ip': `203.0.113.${i}`, ...claims[i % claims.length] })).status)
    assert.equal(statuses.filter(s => s === 401).length, 5, `the guesses checked for one local program that named 24 addresses (statuses: ${statuses.join(',')})`)
    // The visitors of nginx do not wait for it, and still count by their own address.
    for (let i = 0; i < 5; i++) assert.equal((await direct(w.port, { ...viaNginx, 'x-real-ip': '198.51.100.77' })).status, 401)
    assert.equal((await direct(w.port, { ...viaNginx, 'x-real-ip': '198.51.100.77' }, w.password)).status, 429)
    assert.equal((await direct(w.port, { ...viaNginx, 'x-real-ip': OWNER }, w.password)).status, 303)
  } finally {
    w.close()
  }
})

// Any program can connect from 127.0.0.2, 127.0.0.3 and so on, or from another address of the server, without a header.
test('SEC-44: a program of the server that connects from a new address of its own each time has 5 guesses in all', { skip: process.platform !== 'linux' && 'only Linux answers on the whole of 127.0.0.0/8' }, async () => {
  const w = await webService()
  const from = (localAddress: string, headers: Record<string, string>) => new Promise<number>((resolve, reject) => {
    const body = 'username=admin&password=a-wrong-guess'
    const req = request({ host: '127.0.0.1', port: w.port, localAddress, method: 'POST', path: '/login', agent: false, headers: { ...form, 'content-length': String(body.length), ...headers } }, res => {
      res.resume()
      res.on('end', () => resolve(res.statusCode!))
    })
    req.on('error', reject)
    req.end(body)
  })
  try {
    const own = Object.values(networkInterfaces()).flat().filter(a => a && a.family === 'IPv4' && !a.internal).map(a => a!.address)
    const statuses: number[] = []
    for (const [i, address] of [...Array.from({ length: 24 }, (_, n) => `127.0.${n}.2`), ...own].entries()) statuses.push(await from(address, i % 2 ? { 'x-real-ip': `203.0.113.${i}` } : {}))
    assert.equal(statuses.filter(s => s === 401).length, 5, `statuses: ${statuses.join(',')}`)
    assert.equal((await direct(w.port, { ...viaNginx, 'x-real-ip': OWNER }, w.password)).status, 303)
  } finally {
    w.close()
  }
})

// ATTACK-1b as nginx really sends it: that older test names the addresses without the proof.
test('SEC-44: through nginx one IPv6 /64 still has 5 guesses, and the owner on another network signs in meanwhile', async () => {
  const w = await webService()
  try {
    const statuses: number[] = []
    for (let i = 1; i <= 40; i++) statuses.push((await direct(w.port, { ...viaNginx, 'x-real-ip': `2001:db8:aa:bb::${i.toString(16)}` })).status)
    assert.equal(statuses.filter(s => s === 401).length, 5, `statuses: ${statuses.join(',')}`)
    assert.equal((await direct(w.port, { ...viaNginx, 'x-real-ip': '2001:db8:1:2::1' }, w.password)).status, 303)
  } finally {
    w.close()
  }
})

test('SEC-44: a server whose nginx has no proof yet: the owner signs in, the addresses share one count, and the log says once at the start what to do', async () => {
  for (const content of [null, '', 'proxy_set_header X-Foxagent-Proxy "short";\n']) {
    const file = behindNginx(content)
    try {
      const lines = await logged(async () => {
        const w = await webService()
        try {
          const first = await direct(w.port, { 'x-real-ip': OWNER }, w.password)
          assert.equal(first.status, 303, 'the owner signs in after the update')
          const mark = [first.headers['set-cookie'] ?? []].flat().map(c => c.split(';')[0]!).find(c => c.startsWith('foxagent_browser='))!
          const statuses: number[] = []
          for (let i = 0; i < 8; i++) statuses.push((await direct(w.port, { 'x-real-ip': `203.0.113.${i}`, 'x-foxagent-proxy': 'short' })).status)
          assert.equal(statuses.filter(s => s === 401).length, 5, `statuses: ${statuses.join(',')}`)
          assert.equal((await direct(w.port, { 'x-real-ip': OWNER, cookie: mark }, w.password)).status, 303, 'the browser that signed in before has a count of its own')
        } finally {
          w.close()
        }
      })
      const said = lines.filter(l => l.includes('X-Real-IP'))
      assert.equal(said.length, 1, lines.join('\n'))
      for (const part of [`include ${file};`, 'bootstrap.sh', 'docs/SERVER.md']) assert.ok(said[0]!.includes(part), `the line does not name ${part}: ${said[0]}`)
    } finally {
      behindNginx()
    }
  }
})

test('SEC-44: the proof is there and nginx does not send it: the log says so once, and never holds the proof', async () => {
  let answers = ''
  const lines = await logged(async () => {
    const w = await webService()
    try {
      const send = async (headers: Record<string, string>) => {
        const res = await raw(w.port, { method: 'GET', path: '/login', headers })
        answers += JSON.stringify(res.headers) + res.body
      }
      await send({ ...viaNginx, 'x-real-ip': OWNER })
      await send({}) // an SSH tunnel: no nginx is meant
      for (let i = 0; i < 3; i++) answers += (await direct(w.port, { 'x-real-ip': OWNER })).body
      answers += (await direct(w.port, { ...viaNginx, 'x-real-ip': OWNER })).body
      await send({ ...viaNginx, 'x-real-ip': OWNER, host: '' })
    } finally {
      w.close()
    }
  })
  assert.equal(lines.filter(l => l.includes('X-Real-IP')).length, 1, lines.join('\n'))
  assert.ok(!lines.join('\n').includes(PROOF), 'the proof in the log')
  assert.ok(!answers.includes(PROOF), 'the proof in an answer')
})

test('SEC-44: without WEB_UI_TRUST_PROXY nothing changes: the header and the proof count for nothing and the log is quiet', async () => {
  delete process.env.WEB_UI_TRUST_PROXY
  try {
    const lines = await logged(async () => {
      const w = await webService()
      try {
        const statuses: number[] = []
        for (let i = 0; i < 8; i++) statuses.push((await direct(w.port, { ...viaNginx, 'x-real-ip': `203.0.113.${i}` })).status)
        assert.deepEqual(statuses, [401, 401, 401, 401, 401, 429, 429, 429])
      } finally {
        w.close()
      }
    })
    assert.deepEqual(lines.filter(l => /X-Real-IP|proof/i.test(l)), [])
  } finally {
    behindNginx()
  }
})

test('SEC-44: bootstrap.sh makes the proof once, for root and the service user alone, and shows it to nobody', { timeout: 60_000 }, async (t) => {
  // The real script on a throwaway folder: every path of a server is replaced and what needs root is a stand-in.
  const at = tmp('fox-bootstrap-')
  t.after(() => rmSync(at, { recursive: true, force: true })) // R134T-1
  const log = join(at, 'calls.log')
  for (const d of ['bin', 'deploy', 'etc', 'opt/node/bin', 'systemd', 'var']) mkdirSync(join(at, d), { recursive: true })
  const script = readFileSync(join(REPO, 'deploy', 'bootstrap.sh'), 'utf8')
    .replaceAll('/etc/foxleague-agent', join(at, 'etc', 'foxleague-agent'))
    .replaceAll('/etc/systemd/system', join(at, 'systemd'))
    .replaceAll('/opt/foxleague-agent', join(at, 'opt'))
    .replaceAll('/var/lib/foxleague-agent', join(at, 'var', 'data'))
  assert.doesNotMatch(script.replaceAll(at, ''), /(?<![\w.])\/(?:etc\/(?!foxleague-agent|systemd)|var\/lib|usr\/local)/, 'a path of this computer is left in the script')
  writeFileSync(join(at, 'deploy', 'bootstrap.sh'), script)
  cpSync(join(REPO, 'deploy', 'foxleague-agent.service'), join(at, 'deploy', 'foxleague-agent.service'))
  const stub = (path: string, body: string) => {
    writeFileSync(path, `#!/usr/bin/env bash\nprintf '%s\\n' "$(basename "$0") $*" >> ${JSON.stringify(log)}\n${body}\n`)
    chmodSync(path, 0o755)
  }
  for (const name of ['id', 'useradd', 'chown', 'systemctl', 'find', 'stat']) stub(join(at, 'bin', name), '')
  stub(join(at, 'bin', 'curl'), 'exit 6')
  stub(join(at, 'bin', 'install'), 'a=(); while [ $# -gt 0 ]; do case "$1" in -o | -g) shift 2 ;; *) a+=("$1"); shift ;; esac; done\nexec /usr/bin/install "${a[@]}"')
  stub(join(at, 'opt', 'node', 'bin', 'node'), `echo ${/^NODE_VERSION=(\S+)$/m.exec(script)![1]}`)
  const run = () => sh(join(at, 'deploy', 'bootstrap.sh'), [], { HOME: at, PATH: `${join(at, 'bin')}:/usr/bin:/bin` }, { cwd: at })

  const file = join(at, 'etc', 'foxleague-agent', 'nginx-proxy.conf')
  const first = await run()
  assert.equal(first.status, 0, first.out)
  assert.ok(existsSync(file), 'no proof was made')
  const text = readFileSync(file, 'utf8')
  const proof = /^proxy_set_header X-Foxagent-Proxy "([0-9a-f]{64})";\n$/.exec(text)?.[1]
  assert.ok(proof, `the file is not one nginx line: ${text.replace(/[0-9a-f]{8,}/g, '...')}`)
  assert.equal(statSync(file).mode & 0o777, 0o640)
  const calls = readFileSync(log, 'utf8')
  assert.match(calls, new RegExp(`^install -o root -g foxleague-agent -m 640 /dev/null ${file}$`, 'm'), 'root owns it and the service user reads it through its group')
  // A second run keeps it: nginx and the running agent go on with the one they read.
  const second = await run()
  assert.equal(second.status, 0, second.out)
  assert.equal(readFileSync(file, 'utf8'), text)
  assert.ok(!`${first.out}${second.out}${readFileSync(log, 'utf8')}`.includes(proof), 'the proof was shown or given to a command as an argument')
  // One cut short is made again, and the next one is another.
  writeFileSync(file, '')
  assert.equal((await run()).status, 0)
  const again = /"([0-9a-f]{64})"/.exec(readFileSync(file, 'utf8'))?.[1]
  assert.ok(again && again !== proof)
})

test('SEC-44: the nginx template gives the proof in every location that reaches the app, and holds no secret itself', () => {
  const conf = readFileSync(join(REPO, 'deploy', 'nginx-foxleague-agent.conf'), 'utf8')
  const toApp = [...conf.matchAll(/location [^{]*\{([^}]*)\}/g)].map(m => m[1]!).filter(b => b.includes('proxy_pass'))
  assert.equal(toApp.length, 2)
  for (const block of toApp) assert.match(block, /^\s*include \/etc\/foxleague-agent\/nginx-proxy\.conf;$/m)
  assert.doesNotMatch(conf, /X-Foxagent-Proxy\s+"?[0-9a-f]{16}/i)
})

// Review of SEC-44 (Fable, 2026-12-21): the log alone reaches no owner. A server whose nginx has no proof yet tells the
// owner on Telegram too, once, and the proof never appears in what is sent.
test('SEC-44: a server whose nginx has no proof yet says so on Telegram as well, once, without the proof', async () => {
  const told: string[] = []
  const real = Service.prototype.notify
  Service.prototype.notify = function (text: string) { told.push(text) }
  behindNginx(null)
  try {
    await logged(async () => {
      const w = await webService()
      try {
        for (let i = 0; i < 3; i++) await direct(w.port, { 'x-real-ip': `203.0.113.${i}` })
      } finally {
        w.close()
      }
    })
  } finally {
    Service.prototype.notify = real
    behindNginx()
  }
  const proofNews = told.filter(t => /nginx/.test(t))
  assert.equal(proofNews.length, 1, `told: ${told.join(' | ')}`)
  assert.match(proofNews[0]!, /X-Real-IP is not believed/)
  assert.doesNotMatch(proofNews[0]!, new RegExp(PROOF))
})
