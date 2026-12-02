// PIPE: a check that pipes a long text into `grep -q` in a script that runs under `set -o pipefail`. grep -q stops
// reading at its first match. The command that writes the text may still have more to write: its next write
// kills it (SIGPIPE, status 141). pipefail then reports the whole check as failed although grep found the line.
// With a short text it is timing (bash's printf can write line by line); with a text longer than a pipe holds
// (64 KiB) it is certain, which is how these tests make it happen every time.
// Seen on main after PR #103: INSTALL-8 failed once in CI because install.sh said "You have not confirmed yet"
// to a wallet the setup had just made.
//   PIPE-1 install.sh: the setup's own words decide which message the owner reads.
//   PIPE-2 get.sh: the check for a link in the archive (bsdtar on a Mac lists a hard link as a plain file with
//          "link to") was skipped on a long listing, so it let the link through.
//   PIPE-3 scripts/release/fresh-install-check.sh: journal_has, state_has and state2_has missed a line of a long
//          journal or state, so the maintainers' check failed a release that was right.
//   PIPE-4 no script that runs under pipefail pipes into grep -q any more, so the pattern does not come back.
//   PIPE-5 site/deploy-site.sh: the check for a key-like file in the site's build was skipped when find listed
//          many of them, so the build was shipped.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { linkSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { REPO, ownedInstall, sh, shellFunction, smallTree, snapshotOf, stubs, tmp } from '../audit-1111/install-helpers.ts'

const MIB = 1024 * 1024

/** A text file of about `bytes` bytes, every line the same filler, with `first` on the first line when given. */
function longText(bytes: number, first = ''): string {
  const file = join(tmp('fox-pipe-'), 'long.txt')
  const line = 'a line that is not the one the check looks for\n'
  writeFileSync(file, (first ? `${first}\n` : '') + line.repeat(Math.ceil(bytes / line.length)))
  return file
}

/** The condition of the `if` line of a script that holds `marker`, as it is written there. */
function conditionOf(script: string, marker: string): string {
  const line = readFileSync(script, 'utf8').split('\n').find(l => l.includes(marker))
  const cond = line ? /^\s*if (.+); then$/.exec(line)?.[1] : undefined
  if (!cond) throw new Error(`no if line with ${marker} in ${script}`)
  return cond
}

test('PIPE-1: install.sh calls a wallet the setup just made new, however long the setup\'s output', () => {
  const cond = conditionOf(join(REPO, 'install.sh'), 'New recovery words written')
  const run = (file: string): string =>
    execFileSync('bash', ['-c', `set -euo pipefail\nsetup_out=$(cat "$1")\nif ${cond}; then echo new; else echo kept; fi`, '_', file], { encoding: 'utf8' }).trim()
  const words = 'New recovery words written to /home/ana/foxleague-agent/.env (mode 600).'
  assert.equal(run(longText(200, words)), 'new', 'a short output')
  assert.equal(run(longText(MIB, words)), 'new', 'a long output: the check gave the wrong answer')
  assert.equal(run(longText(MIB, 'Recovery words already exist in /home/ana/foxleague-agent/.env; left unchanged.')), 'kept', 'a wallet that was there stays "kept"')
})

test('PIPE-2: get.sh refuses a hard link listed as bsdtar lists it on a Mac, however long the listing', async () => {
  const TOP = 'foxleague-agent-v3.2.0'
  // bsdtar lists a hard link as a plain file ("-") followed by "link to"; GNU tar marks it "h", which the check of
  // each line's first character already refuses. The stand-in tar lists the archive the way bsdtar does.
  const realTar = execFileSync('bash', ['-c', 'command -v tar'], { encoding: 'utf8' }).trim()
  const s = stubs({ node: false, npm: false })
  s.stub('tar', `if [ "$1" = -tvzf ]; then ${JSON.stringify(realTar)} "$@" | sed 's/^h/-/'; exit "\${PIPESTATUS[0]}"; fi\nexec ${JSON.stringify(realTar)} "$@"`)

  const archiveWith = (filler: number): string => {
    const stage = tmp('fox-pack-')
    const tree = smallTree(join(stage, TOP), '3.2.0')
    writeFileSync(join(tree, '0-a.ts'), '// a\n')
    linkSync(join(tree, '0-a.ts'), join(tree, '0-b.ts'))
    mkdirSync(join(tree, 'zz'))
    for (let i = 0; i < filler; i++) writeFileSync(join(tree, 'zz', `${String(i).padStart(6, '0')}-${'x'.repeat(200)}.ts`), '')
    // The link comes first in the listing, so grep finds it at once and stops reading.
    const order = ['0-a.ts', '0-b.ts', ...readdirSync(tree).filter(n => !n.startsWith('0-')).sort()].map(n => `${TOP}/${n}`)
    const archive = join(tmp('fox-archive-'), 'release.tar.gz')
    execFileSync(realTar, ['-czf', archive, '-C', stage, ...order])
    return archive
  }

  for (const [what, filler] of [['a short listing', 0], ['a long listing (about 1 MiB)', 4000]] as const) {
    const archive = archiveWith(filler)
    const listing = execFileSync('bash', ['-c', `"$1" -tvzf "$2" | wc -c`, '_', join(s.dir, 'tar'), archive], { encoding: 'utf8' })
    if (filler) assert.ok(Number(listing) > MIB, `the listing is longer than a pipe holds (${listing.trim()} bytes)`)
    const i = ownedInstall('3.1.0')
    const before = snapshotOf(i.dir)
    const r = await sh(join(REPO, 'get.sh'), [], { HOME: i.home, FOXAGENT_NO_RUN: '1', FOXAGENT_SOURCE: archive, PATH: `${s.dir}:${process.env.PATH}` })
    assert.notEqual(r.status, 0, `${what}: the link was let through\n${r.out.slice(-400)}`)
    assert.match(r.out, /Error: the download holds something that is not a plain file or folder \(a link or a special file\): nothing was installed/, what)
    assert.deepEqual(snapshotOf(i.dir), before, `${what}: the install is exactly as it was`)
  }
})

test('PIPE-3: the release check finds a line in a long journal or state', () => {
  const script = join(REPO, 'scripts', 'release', 'fresh-install-check.sh')
  const has = ['journal_has', 'state_has', 'state2_has'].map(n => shellFunction(script, n)).join('\n')
  const file = longText(MIB)
  const out = execFileSync(
    'bash',
    [
      '-c',
      [
        'set -uo pipefail',
        'F=$1',
        // Stand-ins for the container's journal and the dashboard's state: the line first, then a long rest.
        "journal() { printf 'agent started\\n'; cat \"$F\"; }",
        "state() { printf '{\"ok\": true,\\n'; cat \"$F\"; }",
        "fx2() { printf '{\"ok\": true,\\n'; cat \"$F\"; }",
        has,
        "journal_has 'agent started' && echo journal=found || echo journal=missed",
        "state_has '\"ok\":true' && echo state=found || echo state=missed",
        "state2_has '\"ok\":true' && echo state2=found || echo state2=missed",
      ].join('\n'),
      '_',
      file,
    ],
    { encoding: 'utf8' },
  )
  assert.deepEqual(out.trim().split('\n'), ['journal=found', 'state=found', 'state2=found'])
})

test('PIPE-4: no script that runs under pipefail pipes into grep -q (a child sh -c has no pipefail)', () => {
  const scripts = execFileSync('git', ['-C', REPO, 'ls-files', '*.sh'], { encoding: 'utf8' })
    .split('\n')
    .filter(f => f && !f.startsWith('test/'))
    .filter(f => /^\s*set -[a-z]*o pipefail\b/m.test(readFileSync(join(REPO, f), 'utf8')))
  assert.ok(scripts.includes('get.sh') && scripts.includes('install.sh'), `the scripts under pipefail were found: ${scripts.join(', ')}`)
  const piped = /\|\s*grep\b[^|;&]*\s(-[a-zA-Z]*q[a-zA-Z]*|--quiet|--silent)(\s|$)/
  const found: string[] = []
  for (const f of scripts) {
    readFileSync(join(REPO, f), 'utf8')
      .split('\n')
      .forEach((line, n) => {
        if (line.trim().startsWith('#') || /\bsh -c\b/.test(line)) return
        if (piped.test(line)) found.push(`${f}:${n + 1}: ${line.trim()}`)
      })
  }
  assert.deepEqual(found, [])
})

test('PIPE-5: the site is not shipped with key-like files in its build, however many there are', () => {
  const text = readFileSync(join(REPO, 'site', 'deploy-site.sh'), 'utf8')
  const from = text.indexOf('DIST=$TMP/fb/site/dist\n')
  const to = text.indexOf('\n# The deploy user owns')
  assert.ok(from > 0 && to > from, 'the build checks of deploy-site.sh were found')
  // The checks between the build and the upload, run on a build folder of the test's own.
  const checks = text.slice(from + 'DIST=$TMP/fb/site/dist\n'.length, to)
  const run = (keys: number): { status: number; out: string } => {
    const dist = tmp('fox-dist-')
    writeFileSync(join(dist, 'index.html'), '<!doctype html>\n')
    writeFileSync(join(dist, '404.html'), '<!doctype html>\n')
    for (let i = 0; i < keys; i++) writeFileSync(join(dist, `${String(i).padStart(4, '0')}-${'k'.repeat(200)}.pem`), '')
    try {
      const out = execFileSync('bash', ['-c', `set -euo pipefail\nDIST=$1\n${checks}\necho shipped`, '_', dist], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
      return { status: 0, out }
    } catch (err) {
      const e = err as { status: number; stdout: string; stderr: string }
      return { status: e.status, out: `${e.stdout}${e.stderr}` }
    }
  }
  assert.match(run(0).out, /shipped/, 'a clean build is shipped')
  for (const keys of [1, 400]) {
    const r = run(keys)
    assert.equal(r.status, 1, `${keys} key-like file(s): the build was shipped\n${r.out.slice(-200)}`)
    assert.match(r.out, /A key-like file is in the build: nothing shipped\./)
    assert.doesNotMatch(r.out, /shipped$/m)
  }
})
