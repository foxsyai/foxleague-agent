// R1220E-4 (review of SEC-59, 2026-12-20): deploy.sh gave npm a cache in its own work folder, removed at the end, so
// every deploy needed the npm registry. npm ran after rsync had put the new code on the disk: a registry that could
// not be reached left the new code with the old dependencies and no restart, and the service's own next start (a
// crash, a reboot) ran that mix at a moment nobody chose. The dependencies are now installed before anything is
// copied, with a cache of the service user that outlives the deploy (npm checks every archive against the lock
// file's hash). SEC-59 stays: root owns the code, npm runs as the service user, a failed npm keeps the old
// dependencies and restarts nothing (test/audit-1220/SEC-59.test.ts).
// deploy.sh runs here with stand-ins for ssh, rsync, sudo, chown, systemctl and npm, on a throwaway folder. The npm
// stand-in uses the cache npm would use (--cache, else $HOME/.npm) and reaches the registry only when it is up.

import assert from 'node:assert/strict'
import { chmodSync, cpSync, existsSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { REPO, sh, tmp, type Ran } from '../audit-1111/install-helpers.ts'

interface Server { base: string; checkout: string; run: (o?: { registryDown?: boolean }) => Promise<Ran & { calls: string[] }> }

function server(): Server {
  const at = realpathSync(tmp('fox-deploy-'))
  const base = join(at, 'opt')
  const systemd = join(at, 'systemd')
  const log = join(at, 'calls.log')
  for (const d of ['app/deploy', 'app/node_modules/old', 'node/bin']) mkdirSync(join(base, d), { recursive: true })
  writeFileSync(join(base, 'app', 'VERSION'), 'old code\n')
  mkdirSync(systemd)
  const checkout = join(at, 'checkout')
  mkdirSync(join(checkout, 'deploy'), { recursive: true })
  for (const f of ['deploy/deploy.sh', 'deploy/agentctl.sh', 'deploy/foxleague-agent.service', 'package.json', 'package-lock.json']) cpSync(join(REPO, f), join(checkout, f))
  writeFileSync(join(checkout, 'VERSION'), 'new code\n')
  const bin = join(at, 'bin')
  mkdirSync(bin)
  const stub = (path: string, lines: string[]): void => {
    writeFileSync(path, ['#!/usr/bin/env bash', `LOG=${JSON.stringify(log)}`, ...lines, ''].join('\n'))
    chmodSync(path, 0o755)
  }
  const note = (name: string): string => `printf '%s\\n' "${name} $* in $PWD" >> "$LOG"`
  stub(join(bin, 'ssh'), ['while [ "$1" = -o ]; do shift 2; done', 'shift', `sed -e 's#/opt/foxleague-agent#${base}#g' -e 's#/etc/systemd/system#${systemd}#g' | bash -c "$*"`])
  // rsync copies the checkout into the code folder: the only way new code reaches the disk.
  stub(join(bin, 'rsync'), [note('rsync'), `cp -R ./. ${JSON.stringify(join(base, 'app'))}`])
  stub(join(bin, 'sudo'), ['[ "$1" = -u ] || exit 9', 'user=$2; shift 2', 'SUDO_TO=$user exec "$@"'])
  for (const name of ['chown', 'systemctl']) stub(join(bin, name), [note(name)])
  stub(join(bin, 'install'), [note('install'), 'a=(); while [ $# -gt 0 ]; do case "$1" in -o | -g) shift 2 ;; *) a+=("$1"); shift ;; esac; done', 'exec /usr/bin/install "${a[@]}"'])
  stub(join(base, 'node', 'bin', 'npm'), [
    'cache="$HOME/.npm"',
    'while [ $# -gt 0 ]; do case "$1" in --cache) cache=$2; shift 2 ;; --cache=*) cache=${1#--cache=}; shift ;; *) shift ;; esac; done',
    `printf '%s\\n' "npm as \${SUDO_TO:-root} in $PWD cache $cache" >> "$LOG"`,
    // The lock file and package.json reach the server as they are in the checkout, byte for byte.
    `for f in package.json package-lock.json; do cmp -s "$f" ${JSON.stringify(checkout)}/"$f" || { echo "npm error $f is not the checkout's" >&2; exit 1; }; done`,
    'if [ ! -f "$cache/_cacache/warm" ]; then',
    '  [ ! -e "$(dirname "$0")/registry-down" ] || { echo "npm error code ENOTCACHED" >&2; exit 1; }',
    '  mkdir -p "$cache/_cacache" && : > "$cache/_cacache/warm"',
    'fi',
    'mkdir -p node_modules/new',
  ])
  return {
    base,
    checkout,
    run: async (o = {}) => {
      writeFileSync(log, '')
      const down = join(base, 'node', 'bin', 'registry-down')
      if (o.registryDown) writeFileSync(down, '')
      else rmSync(down, { force: true })
      const r = await sh(join(checkout, 'deploy', 'deploy.sh'), [], { HOME: at, PATH: `${bin}:/usr/bin:/bin`, DEPLOY_HOST: 'root@server.invalid' }, { cwd: checkout })
      return { ...r, calls: readFileSync(log, 'utf8').trim().split('\n') }
    },
  }
}

test('R1220E-4: the dependencies are installed before the new code is copied, and an npm that fails leaves the old code, the old dependencies and no restart', { timeout: 60_000 }, async () => {
  const s = server()
  const r = await s.run({ registryDown: true })
  assert.notEqual(r.status, 0, r.out)
  assert.ok(!r.calls.some(c => c.startsWith('rsync ')), `the new code was copied before npm had the dependencies:\n${r.calls.join('\n')}`)
  assert.equal(readFileSync(join(s.base, 'app', 'VERSION'), 'utf8'), 'old code\n', 'the code on the disk is the one that runs')
  assert.ok(existsSync(join(s.base, 'app', 'node_modules', 'old')))
  assert.ok(!r.calls.some(c => c.startsWith('systemctl restart')))
  assert.match(r.out, /nothing was copied/i)
})

test('R1220E-4: npm keeps its cache between deploys, outside the code, so a deploy with the same dependencies needs no registry', { timeout: 60_000 }, async () => {
  const s = server()
  const first = await s.run()
  assert.equal(first.status, 0, first.out)
  const npm = first.calls.find(c => c.startsWith('npm '))!
  const cache = /cache (\S+)$/.exec(npm)![1]!
  assert.ok(!cache.startsWith(join(s.base, 'app')), `the cache is not in the code: ${cache}`)
  assert.ok(existsSync(join(cache, '_cacache', 'warm')), `the cache outlives the deploy: ${cache}`)
  assert.ok(first.calls.findIndex(c => c.startsWith('npm ')) < first.calls.findIndex(c => c.startsWith('rsync ')), first.calls.join('\n'))
  // The registry cannot be reached now: the kept cache is enough.
  writeFileSync(join(s.checkout, 'VERSION'), 'newer code\n')
  const second = await s.run({ registryDown: true })
  assert.equal(second.status, 0, second.out)
  assert.equal(readFileSync(join(s.base, 'app', 'VERSION'), 'utf8'), 'newer code\n')
  assert.ok(existsSync(join(s.base, 'app', 'node_modules', 'new')))
  assert.ok(second.calls.some(c => c.startsWith('systemctl restart foxleague-agent')))
})
