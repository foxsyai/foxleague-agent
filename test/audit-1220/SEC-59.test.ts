// SEC-59 (audit 2026-12-20): on a server, deploy.sh gave the whole code folder to the service user at every deploy and
// bootstrap.sh gave it the folder above, while root runs agentctl.sh from there, installs the systemd unit from there
// and started the Node.js there. Code running as the service user outside the unit's sandbox could rewrite any of
// them and become root. Safe: root owns the code, the service user only reads it. npm still runs as the service user,
// in a folder of its own, whose result is root's before it joins the code. A server set up before is taken over by its
// next deploy, before rsync writes there as root.
// deploy.sh runs here with stand-ins for ssh, rsync, sudo, chown and systemctl, on a throwaway folder.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, cpSync, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { REPO, mode, sh, tmp, type Ran } from '../audit-1111/install-helpers.ts'

const USER = 'foxleague-agent'

interface Server { base: string; systemd: string; run: (args?: string[], o?: { npmFails?: boolean }) => Promise<Ran & { calls: string[] }> }

/** A server as an earlier deploy left it, and a computer with a small checkout to deploy from. */
function server(): Server {
  const at = realpathSync(tmp('fox-server-'))
  const base = join(at, 'opt')
  const systemd = join(at, 'systemd')
  const log = join(at, 'calls.log')
  for (const d of ['app/deploy', 'app/node_modules/old', 'node/bin']) mkdirSync(join(base, d), { recursive: true })
  mkdirSync(systemd)
  const checkout = join(at, 'checkout')
  mkdirSync(join(checkout, 'deploy'), { recursive: true })
  for (const f of ['deploy/deploy.sh', 'deploy/agentctl.sh', 'deploy/foxleague-agent.service', 'package.json', 'package-lock.json']) cpSync(join(REPO, f), join(checkout, f))
  const bin = join(at, 'bin')
  mkdirSync(bin)
  const stub = (path: string, lines: string[]): void => {
    writeFileSync(path, ['#!/usr/bin/env bash', `LOG=${JSON.stringify(log)}`, ...lines, ''].join('\n'))
    chmodSync(path, 0o755)
  }
  const note = (name: string): string => `printf '%s\\n' "${name} $* in $PWD" >> "$LOG"`
  // ssh: the remote script, run here with the server's folders replaced by the throwaway ones.
  stub(join(bin, 'ssh'), ['while [ "$1" = -o ]; do shift 2; done', 'shift', `sed -e 's#/opt/foxleague-agent#${base}#g' -e 's#/etc/systemd/system#${systemd}#g' | bash -c "$*"`])
  stub(join(bin, 'rsync'), [note('rsync'), `cp -R ./. ${JSON.stringify(join(base, 'app'))}`])
  stub(join(bin, 'sudo'), ['[ "$1" = -u ] || exit 9', 'user=$2; shift 2', `printf '%s\\n' "sudo as $user: $* in $PWD" >> "$LOG"`, 'SUDO_TO=$user exec "$@"'])
  for (const name of ['chown', 'systemctl']) stub(join(bin, name), [note(name)])
  // chmod is the real one, noted for its order among the chowns (R131A-1).
  stub(join(bin, 'chmod'), [note('chmod'), 'exec /usr/bin/chmod "$@"'])
  // install: ownership cannot be given without root, so -o and -g are noted and left out.
  stub(join(bin, 'install'), [note('install'), 'a=(); while [ $# -gt 0 ]; do case "$1" in -o | -g) shift 2 ;; *) a+=("$1"); shift ;; esac; done', 'exec /usr/bin/install "${a[@]}"'])
  stub(join(base, 'node', 'bin', 'npm'), [`printf '%s\\n' "npm as \${SUDO_TO:-root} in $PWD" >> "$LOG"`, '[ ! -e "$(dirname "$0")/fails" ] || { echo "npm error network" >&2; exit 1; }', 'mkdir -p node_modules/new'])
  return {
    base,
    systemd,
    run: async (args = [], o = {}) => {
      writeFileSync(log, '')
      if (o.npmFails) writeFileSync(join(base, 'node', 'bin', 'fails'), '')
      const r = await sh(join(checkout, 'deploy', 'deploy.sh'), args, { HOME: at, PATH: `${bin}:/usr/bin:/bin`, DEPLOY_HOST: 'root@server.invalid' }, { cwd: checkout })
      return { ...r, calls: readFileSync(log, 'utf8').trim().split('\n') }
    },
  }
}

interface Owned { i: number; owner: string; path: string; deep: boolean }
/** Every chown in order, with the folder it names as a full path. */
function chowns(calls: string[]): Owned[] {
  return calls.flatMap((c, i) => {
    const m = /^chown (-R )?(\S+) (.+) in (\/\S+)$/.exec(c)
    return m ? m[3]!.split(' ').map(p => ({ i, owner: m[2]!.split(':')[0]!, path: p.startsWith('/') ? p : join(m[4]!, p === '.' ? '' : p), deep: m[1] !== undefined })) : []
  })
}

test('SEC-59: after a deploy root owns the code, the unit source and the folder above, never the service user', { timeout: 60_000 }, async () => {
  const s = server()
  const r = await s.run()
  assert.equal(r.status, 0, r.out)
  const all = chowns(r.calls)
  const app = join(s.base, 'app')
  assert.deepEqual(all.filter(c => c.owner === USER && (c.path === s.base || c.path === app || c.path.startsWith(`${app}/`))), [], `the service user was given the code that root runs:\n${r.calls.join('\n')}`)
  const last = all.filter(c => c.path === app).at(-1)
  assert.ok(last && last.owner === 'root' && last.deep, r.calls.join('\n'))
  assert.ok(all.some(c => c.path === s.base.replace(/\/$/, '') && c.owner === 'root'), 'the folder above is root\'s: its names cannot be swapped')
  // Taken back before rsync writes into the folder as root, and once more after it.
  const copied = r.calls.findIndex(c => c.startsWith('rsync '))
  assert.ok(all.some(c => c.path === app && c.owner === 'root' && c.deep && c.i < copied), 'before the copy')
  assert.ok(last.i > copied, 'after the copy')
  // A file the service user could write until now is compared by what it holds.
  assert.match(r.calls[copied]!, /--checksum/)
})

test('SEC-59: npm runs as the service user in a folder of its own, and its result is root\'s before it joins the code', { timeout: 60_000 }, async () => {
  const s = server()
  const r = await s.run()
  assert.equal(r.status, 0, r.out)
  const npm = r.calls.findIndex(c => c.startsWith('npm '))
  const m = /^npm as (\S+) in (.+)$/.exec(r.calls[npm]!)!
  assert.equal(m[1], USER, 'what the registry answers is never read as root')
  assert.notEqual(m[2], join(s.base, 'app'))
  assert.ok(chowns(r.calls).some(c => c.i > npm && c.deep && c.owner === 'root' && (c.path === m[2] || c.path === join(m[2]!, 'node_modules'))), r.calls.join('\n'))
  assert.deepEqual([existsSync(join(s.base, 'app', 'node_modules', 'new')), existsSync(join(s.base, 'app', 'node_modules', 'old')), existsSync(m[2]!)], [true, false, false], 'the new dependencies took the place of the old ones and nothing is left beside')
  assert.equal(readFileSync(join(s.systemd, 'foxleague-agent.service'), 'utf8'), readFileSync(join(REPO, 'deploy', 'foxleague-agent.service'), 'utf8'))
  assert.ok(r.calls.some(c => c.startsWith('systemctl restart foxleague-agent')))
  assert.ok(!(await s.run(['--no-restart'])).calls.some(c => c.startsWith('systemctl restart')))
})

test('SEC-59: a deploy whose npm fails keeps the dependencies that run and does not restart', { timeout: 60_000 }, async () => {
  const s = server()
  const r = await s.run([], { npmFails: true })
  assert.notEqual(r.status, 0, r.out)
  assert.ok(existsSync(join(s.base, 'app', 'node_modules', 'old')))
  assert.ok(!r.calls.some(c => c.startsWith('systemctl restart')))
})

test('SEC-59: a link in the place of the code folder stops the deploy before anything is copied or given away', { timeout: 60_000 }, async () => {
  const s = server()
  const other = tmp('fox-elsewhere-')
  const base = join(s.base, 'app')
  rmSync(base, { recursive: true })
  symlinkSync(other, base)
  const r = await s.run()
  assert.notEqual(r.status, 0, r.out)
  assert.ok(!r.calls.some(c => c.startsWith('rsync ')), r.calls.join('\n'))
  assert.deepEqual(chowns(r.calls).filter(c => c.path !== s.base), [])
})

/** Every file and folder under a folder, with its mode. */
function modes(dir: string): Record<string, string> {
  const out: Record<string, string> = {}
  const walk = (d: string): void => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name)
      out[p] = (statSync(p).mode & 0o777).toString(8)
      if (e.isDirectory()) walk(p)
    }
  }
  walk(dir)
  return out
}

test('R131A-1: code copied under umask 077 is readable by the service user from the first step on, also when npm then fails', { timeout: 60_000 }, async () => {
  const s = server()
  const app = join(s.base, 'app')
  // A server deployed until now from a checkout made under umask 077: files 600, folders 700.
  mkdirSync(join(app, 'src'))
  writeFileSync(join(app, 'src', 'service.ts'), '// the code that runs\n')
  writeFileSync(join(app, 'node_modules', 'old', 'index.js'), '// a dependency\n')
  for (const p of Object.keys(modes(app))) chmodSync(p, statSync(p).isDirectory() ? 0o700 : 0o600)
  chmodSync(app, 0o700)
  const r = await s.run([], { npmFails: true })
  assert.notEqual(r.status, 0, r.out)
  const unreadable = Object.entries({ [app]: mode(app), ...modes(app) }).filter(([p, m]) => (statSync(p).isDirectory() ? m !== '750' : m !== '640'))
  assert.deepEqual(unreadable, [], `the service user cannot read the code that runs and npm failed, so the next restart ends in EACCES:\n${r.calls.join('\n')}`)
  // Its group gets the code before npm runs and only once root owns it and nobody else can write it.
  const npm = r.calls.findIndex(c => c.startsWith('npm '))
  const given = chowns(r.calls).find(c => c.path === app && c.deep && c.i < npm && /^chown -R root:foxleague-agent /.test(r.calls[c.i]!))
  assert.ok(given, `the code is not the service user's group's before npm:\n${r.calls.join('\n')}`)
  const taken = chowns(r.calls).find(c => c.path === app && c.deep && c.i < given.i && /^chown -R root:root /.test(r.calls[c.i]!))
  assert.ok(taken, `root does not own the code before its group is given:\n${r.calls.join('\n')}`)
  const locked = r.calls.findIndex((c, i) => i > taken.i && i < given.i && c.startsWith(`chmod -R `) && /go-w/.test(c) && c.includes(` ${app} `))
  assert.ok(locked > 0, `the code is given to the group of the service user before go-w:\n${r.calls.join('\n')}`)
})

test('R131A-2: a link in the place of npm\'s cache stops the deploy before anything is copied or given away', { timeout: 60_000 }, async () => {
  const s = server()
  // A folder of root that the link points at, as /etc/systemd/system would be.
  const other = tmp('fox-roots-')
  chmodSync(other, 0o755)
  symlinkSync(other, join(s.base, '.npm'))
  const r = await s.run()
  assert.equal(mode(other), '755', `the deploy gave the folder the link points at to the service user:\n${r.calls.join('\n')}`)
  assert.ok(!r.calls.some(c => c.startsWith('install ') && c.includes('.npm')), r.calls.join('\n'))
  assert.notEqual(r.status, 0, r.out)
  assert.ok(!r.calls.some(c => c.startsWith('rsync ') || c.startsWith('npm ')), r.calls.join('\n'))
  assert.deepEqual(chowns(r.calls).filter(c => c.path !== s.base), [])
  assert.match(r.out, /\/\.npm is a link, not a folder: nothing was deployed/)
})

test('SEC-59: bootstrap.sh makes the folder and the code folder root\'s and never starts a Node.js that is not root\'s', () => {
  const text = readFileSync(join(REPO, 'deploy', 'bootstrap.sh'), 'utf8')
  const given = text.split('\n').filter(l => /^\s*(install|chown)\b/.test(l) && /"\$BASE(\/app)?"/.test(l))
  assert.ok(given.length > 0)
  for (const l of given) assert.doesNotMatch(l, /-o foxleague-agent|chown (-R )?foxleague-agent/, l)
  assert.match(text, /find "\$BASE\/node" ! -user root/)
})
