// SEC-52 (audit 2026-12-20): the release tool signed whatever commit the local tag vX.Y.Z named. A tag that somebody
// else pushed to the repository, on a commit nobody reviewed, arrives with a fetch and got the maintainers' signature.
// The tag was also looked up once per git command, so the checks and the archive could be of two commits.

import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { chmodSync, mkdirSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { buildRelease } from '../../scripts/release/release.ts'
import { KEY, realTree } from '../audit-1111/install-helpers.ts'
import { REPO, tmp } from '../update-fixtures.ts'

const git = (dir: string, ...args: string[]): string =>
  execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', '-c', 'tag.gpgsign=false', ...args], { encoding: 'utf8', stdio: 'pipe' }).trim()

function commit(dir: string, version: string, text: string): string {
  mkdirSync(join(dir, 'src', 'update'), { recursive: true })
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'foxleague-agent', version }))
  writeFileSync(join(dir, 'src', 'service.ts'), text)
  writeFileSync(join(dir, 'src', 'update', 'keys.ts'), `export const RELEASE_KEYS: readonly string[] = [\n  \`${KEY.publicPem}\`,\n]\n`)
  git(dir, 'add', 'package.json', 'src')
  git(dir, 'commit', '-q', '-m', text.trim())
  return git(dir, 'rev-parse', 'HEAD')
}

/** A maintainer's clone: version 1.0.0 is on the main of its origin. */
function clone(): string {
  const origin = tmp('fox-origin-')
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', origin])
  const dir = tmp('fox-clone-')
  execFileSync('git', ['init', '-q', '-b', 'main', dir])
  git(dir, 'remote', 'add', 'origin', origin)
  commit(dir, '1.0.0', '// reviewed\n')
  git(dir, 'push', '-q', 'origin', 'main')
  return dir
}

const build = (repo: string, version = '1.0.0', out = tmp()) => buildRelease({ repo, version, notes: 'Notes.', privatePem: KEY.privatePem, out })
const packed = (archive: string): string => execFileSync('tar', ['-xzOf', archive, 'foxleague-agent-v1.0.0/src/service.ts'], { encoding: 'utf8' })

test('SEC-52: a tag whose commit is not on the main of origin is not signed', () => {
  const dir = clone()
  git(dir, 'checkout', '-q', '-b', 'side')
  commit(dir, '1.1.0', '// nobody reviewed this\n')
  git(dir, 'tag', 'v1.1.0')
  assert.throws(() => build(dir, '1.1.0'), /the tag v1\.1\.0 is on commit [0-9a-f]{12}, which is not on origin\/main/)
  // The same commit merged into the local main only: what counts is what GitHub's main holds.
  git(dir, 'checkout', '-q', 'main')
  git(dir, 'merge', '-q', '--ff-only', 'side')
  assert.throws(() => build(dir, '1.1.0'), /not on origin\/main/)
  // On origin's main it is signed, with an annotated tag too, also once main has moved on.
  git(dir, 'push', '-q', 'origin', 'main')
  assert.equal(build(dir, '1.1.0').manifest.version, '1.1.0')
  git(dir, 'tag', '-a', '-m', 'the first', 'v1.0.0', 'HEAD~1')
  assert.equal(packed(build(dir).files[0]!), '// reviewed\n')
})

test('SEC-52: a clone that does not know the main of its origin refuses: it is not taken for a commit on main', () => {
  const dir = clone()
  git(dir, 'tag', 'v1.0.0')
  git(dir, 'update-ref', '-d', 'refs/remotes/origin/main')
  assert.throws(() => build(dir), /origin\/main.*git fetch origin/)
})

test('SEC-52: a branch with the name of the tag is not the tag', () => {
  const dir = clone()
  git(dir, 'branch', 'v1.0.0')
  assert.throws(() => build(dir), /there is no tag v1\.0\.0/)
})

test('SEC-52: the commit that was checked is the one that is packed, also when the tag moves in between', () => {
  const dir = clone()
  git(dir, 'tag', 'v1.0.0')
  git(dir, 'checkout', '-q', '-b', 'side')
  const foreign = commit(dir, '1.0.0', '// nobody reviewed this\n')
  // A git that moves the tag right after the tool has read the package.json of the release.
  const bin = tmp('fox-git-')
  const real = execFileSync('bash', ['-c', 'command -v git'], { encoding: 'utf8' }).trim()
  writeFileSync(join(bin, 'git'), `#!/usr/bin/env bash\n${JSON.stringify(real)} "$@"\nstatus=$?\ncase "$*" in *show*:package.json*) ${JSON.stringify(real)} -C ${JSON.stringify(dir)} tag -f v1.0.0 ${foreign} >/dev/null ;; esac\nexit $status\n`)
  chmodSync(join(bin, 'git'), 0o755)
  const path = process.env.PATH
  process.env.PATH = `${bin}:${path}`
  let archive: string
  try {
    archive = build(dir).files[0]!
  } finally {
    process.env.PATH = path
  }
  assert.equal(git(dir, 'rev-parse', 'v1.0.0'), foreign, 'the tag did move')
  assert.equal(packed(archive), '// reviewed\n')
})

test('SEC-52: the tool names the commit before it signs, and refuses a foreign tag before it reads the key', () => {
  const dir = clone()
  realTree(dir, '1.0.0')
  mkdirSync(join(dir, 'scripts', 'release'), { recursive: true })
  execFileSync('cp', [join(REPO, 'scripts', 'release', 'release.ts'), join(dir, 'scripts', 'release', 'release.ts')])
  git(dir, 'add', 'package.json', 'src', 'scripts')
  git(dir, 'commit', '-q', '-m', 'The release commit')
  git(dir, 'push', '-q', 'origin', 'main')
  git(dir, 'tag', 'v1.0.0')
  symlinkSync(join(REPO, 'node_modules'), join(dir, 'node_modules'))
  const files = tmp()
  writeFileSync(join(files, 'notes.txt'), 'Notes.')
  writeFileSync(join(files, 'key.pem'), KEY.privatePem, { mode: 0o600 })
  const tool = (key: string): { status: number | null; out: string } => {
    const r = spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', join(dir, 'scripts', 'release', 'release.ts'), 'build', '1.0.0', '--notes', join(files, 'notes.txt'), '--key', join(files, key), '--out', join(files, 'out')], { encoding: 'utf8' })
    return { status: r.status, out: r.stdout + r.stderr }
  }
  const good = tool('key.pem')
  assert.equal(good.status, 0, good.out)
  const named = good.out.indexOf(`The tag v1.0.0 is commit ${git(dir, 'rev-parse', 'HEAD').slice(0, 12)} on main: The release commit`)
  assert.ok(named >= 0 && named < good.out.indexOf('signed.'), good.out)
  git(dir, 'commit', '-q', '--allow-empty', '-m', 'not reviewed')
  git(dir, 'tag', '-f', 'v1.0.0')
  const refused = tool('no-such-key.pem')
  assert.equal(refused.status, 1)
  assert.match(refused.out, /not on origin\/main/)
})
