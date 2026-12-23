// vite 7.3.8 or later in the site's lockfile (23 Dec 2026). GHSA-p4f5-76q4-ffq7 (critical, published 16 Dec 2026,
// CVE-2026-140097): a request to a Vite dev server reachable from the network could inject code into the virtual
// modules `__vite-browser-external:<suffix>` and `__vite-optional-peer-dep:<suffix>`, which embedded the id from the
// URL without escaping: it could read files outside the serving allow list and run code on the developer's computer.
// It holds vite 4.0.0 to 6.4.5, 7.0.0 to 7.3.7 and parts of the 8 line. site/package-lock.json named vite 7.3.6, which
// astro 6.0.1 asks for (`"vite": "^7.3.1"`). Only the dev server (`astro dev`) is exposed and only when it listens on
// the network (`--host` or `server.host`); the published site is static files built with `npm run build`.
// Since DEP-5 (astro 7.3.8, test/fix-1223/DEP-5.test.ts) the site loads vite 8, which astro asks for with `^8.3.1`:
// 8.3.1 to 8.3.6 are inside that range and held by the advisory, so the check is the same, on the 8 line.
//   DEP-4            the site's lockfile names one vite, outside every range of the advisory and inside astro's own
//                    vite range, from the registry with a sha512 integrity and no install script; the copies of its
//                    dependencies that Node loads for it come from the registry with a sha512 integrity and mark no
//                    install script but fsevents' (esbuild's went with vite 7: vite 8 no longer depends on it);
//   DEP-4 nested     (control, R145A-1) the check of those copies takes the nested node_modules/vite/node_modules/
//                    <name> before the hoisted one, as Node does: made-up lockfiles with a nested copy from another
//                    address, with no or a sha1 integrity or with an install script are refused;
//   DEP-4 versions   (control) the check DEP-4 uses refuses 8.3.1 to 8.3.6 (inside astro's range and held), 8.0.0
//                    to 8.3.0, 7.x and anything else outside astro's ^8.3.1; it takes 8.3.7 and later 8.x;
//   DEP-4 advisory   (control) the pure function holds every range of the advisory and none of its first patched
//                    versions;
//   DEP-4 unreached  (control, passes before and after) the dev server is not put on the network: no script of
//                    site/package.json passes --host, no override of it names vite and astro.config.mjs sets no
//                    server; the site is built with `npm run build` and served as static files.
// No install is needed: the test reads the lockfile only.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const REPO = resolve(import.meta.dirname, '..', '..')
const SITE = join(REPO, 'site')
type Entry = Record<string, unknown> & { version?: string, dependencies?: Record<string, string>, optionalDependencies?: Record<string, string> }
type Lock = { packages: Record<string, Entry> }
const LOCK = JSON.parse(readFileSync(join(SITE, 'package-lock.json'), 'utf8')) as Lock

type Version = [number, number, number]

/** "7.3.8" as [7, 3, 8]; a version with a pre-release tag is never one we take. */
function parts(version: string): Version {
  const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(version)
  assert.ok(m, `${version} is a plain release`)
  return [Number(m[1]), Number(m[2]), Number(m[3])]
}

function compare(a: Version, b: Version): number {
  return a[0] - b[0] || a[1] - b[1] || a[2] - b[2]
}

/** Every range of GHSA-p4f5-76q4-ffq7 for the npm package vite, as [from, below): from is held, below is the fix. */
const ADVISORY: Array<[Version, Version]> = [
  [[4, 0, 0], [6, 4, 6]],
  [[7, 0, 0], [7, 3, 8]],
  [[8, 0, 0], [8, 1, 7]],
  [[8, 2, 0], [8, 2, 5]],
  [[8, 3, 0], [8, 3, 7]],
]

/** True when the advisory holds this version. */
function held(version: string): boolean {
  const v = parts(version)
  return ADVISORY.some(([from, below]) => compare(v, from) >= 0 && compare(v, below) < 0)
}

/** True when the version satisfies a caret range `^X.Y.Z` with X above 0; any other form of range fails the test. */
function inCaret(version: string, range: string): boolean {
  const m = /^\^(\d+\.\d+\.\d+)$/.exec(range)
  assert.ok(m, `${range} is a caret range this check reads`)
  const low = parts(m[1]!)
  assert.ok(low[0] > 0, `${range} has a major above 0`)
  const v = parts(version)
  return compare(v, low) >= 0 && v[0] === low[0]
}

/**
 * A version DEP-4 takes: outside every range of GHSA-p4f5-76q4-ffq7 and inside the range astro asks for. Being
 * outside the advisory is not enough: 7.3.8 and 8.2.5 are too, but astro 7.3.8 asks for ^8.3.1 (the lesson of R142A-1).
 */
function taken(version: string, astroRange: string): boolean {
  return !held(version) && inCaret(version, astroRange)
}

/** The registry's address of a package's tarball (`@scope/name/-/name-1.0.0.tgz` for a scoped one). */
function registryUrl(name: string, version: unknown): string {
  return `https://registry.npmjs.org/${name}/-/${name.split('/').pop()}-${String(version)}.tgz`
}

/**
 * The copy of `name` that Node loads for the package at `parent`, as Node looks for it: in the parent's own
 * node_modules first, then in each folder above it, the hoisted node_modules/<name> last (R145A-1).
 */
function loadedCopy(lock: Lock, parent: string, name: string): [string, Entry] | undefined {
  assert.ok(parent.startsWith('node_modules/'), `${parent} is a package of the lockfile`)
  const chain = parent.slice('node_modules/'.length).split('/node_modules/')
  for (let i = chain.length; i >= 0; i--) {
    const path = `node_modules/${[...chain.slice(0, i), name].join('/node_modules/')}`
    const entry = lock.packages[path]
    if (entry) return [path, entry]
  }
  return undefined
}

/**
 * The one package vite depends on that marks an install script, which no install of the site runs: every one passes
 * --ignore-scripts (site/deploy-site.sh, site/Dockerfile, CI, site/README.md). fsevents (`node-gyp rebuild`) installs
 * on macOS only. Under vite 7.3.6 and 7.3.8 esbuild (`node install.js`) was a second one; vite 8 depends on it no more
 * (an optional peer), so it is refused like any other.
 */
const KNOWN_INSTALL_SCRIPTS = new Set(['fsevents'])

/** What is wrong with the copies of the packages `parent` depends on that Node loads; empty when nothing is. */
function depProblems(lock: Lock, parent: string): string[] {
  const entry = lock.packages[parent]
  assert.ok(entry, `${parent} is in the lockfile`)
  const problems: string[] = []
  for (const name of Object.keys({ ...(entry.dependencies ?? {}), ...(entry.optionalDependencies ?? {}) })) {
    const copy = loadedCopy(lock, parent, name)
    if (!copy) {
      problems.push(`${name}, which ${parent} depends on, is not in the lockfile`)
      continue
    }
    const [path, dep] = copy
    if (dep.resolved !== registryUrl(name, dep.version)) problems.push(`${path} does not come from the registry`)
    if (!/^sha512-[A-Za-z0-9+/]{86}==$/.test(String(dep.integrity))) problems.push(`${path} carries no sha512 integrity`)
    if (dep.hasInstallScript !== undefined && !KNOWN_INSTALL_SCRIPTS.has(name)) problems.push(`${path} marks an install script`)
  }
  return problems
}

function astroAsks(): string {
  const astro = LOCK.packages['node_modules/astro']
  assert.ok(astro, 'astro is in the site\'s lockfile')
  const range = astro.dependencies?.vite
  assert.ok(range, 'astro asks for vite')
  return range
}

test('DEP-4 the site\'s lockfile names a vite outside GHSA-p4f5-76q4-ffq7 (8.3.7 or later on the 8 line), inside astro\'s range, from the registry with an integrity and no install script', () => {
  const copies = Object.entries(LOCK.packages).filter(([path]) => /(^|\/)node_modules\/vite$/.test(path))
  assert.equal(copies.length, 1, 'one vite in the site\'s lockfile, the one astro asks for')
  const [path, entry] = copies[0]!
  const version = String(entry.version)
  const range = astroAsks()
  assert.equal(held(version), false, `${path} ${version} is outside every range of GHSA-p4f5-76q4-ffq7 (8.3.7 or later on the 8 line)`)
  assert.equal(inCaret(version, range), true, `${path} ${version} is inside astro's ${range}`)
  assert.equal(taken(version, range), true, `${path} ${version} is taken`)
  assert.equal(entry.resolved, `https://registry.npmjs.org/vite/-/vite-${version}.tgz`, `${path} comes from the registry`)
  assert.match(String(entry.integrity), /^sha512-[A-Za-z0-9+/]{86}==$/, `${path} carries a sha512 integrity`)
  assert.equal(entry.hasInstallScript, undefined, `${path} runs no install script`)
  assert.ok(Object.keys({ ...(entry.dependencies ?? {}), ...(entry.optionalDependencies ?? {}) }).length > 0, 'vite depends on packages')
  assert.deepEqual(depProblems(LOCK, path), [], 'what vite loads of its dependencies comes from the registry with a sha512 integrity and no install script but fsevents\'')
})

test('DEP-4 nested (control, R145A-1) the copy of a dependency that vite loads is the one checked, nested before hoisted', () => {
  // A made-up lockfile in the shape of vite 8: two dependencies and the optional fsevents, all hoisted and well formed
  // (fsevents marks its install script, as the real one does). Node loads node_modules/vite/node_modules/<name> before
  // node_modules/<name>.
  const sha = `sha512-${'A'.repeat(86)}==`
  const good = (name: string, version: string): Entry => ({ version, resolved: registryUrl(name, version), integrity: sha })
  const lock = (extra: Record<string, Entry> = {}): Lock => ({
    packages: {
      'node_modules/vite': { version: '8.4.4', dependencies: { rolldown: '~1.5.0', picomatch: '^4.0.7' }, optionalDependencies: { fsevents: '~2.3.3' } },
      'node_modules/rolldown': good('rolldown', '1.5.1'),
      'node_modules/picomatch': good('picomatch', '4.0.7'),
      'node_modules/fsevents': { ...good('fsevents', '2.3.3'), hasInstallScript: true },
      ...extra,
    },
  })
  const V = 'node_modules/vite'
  assert.deepEqual(depProblems(lock({ 'node_modules/vite/node_modules/rolldown': { ...good('rolldown', '1.5.1'), resolved: 'https://registry.example.org/rolldown/-/rolldown-1.5.1.tgz' } }), V),
    ['node_modules/vite/node_modules/rolldown does not come from the registry'], 'a nested rolldown from another address is refused')
  assert.deepEqual(depProblems(lock({ 'node_modules/vite/node_modules/picomatch': { version: '4.0.6', resolved: registryUrl('picomatch', '4.0.6') } }), V),
    ['node_modules/vite/node_modules/picomatch carries no sha512 integrity'], 'a nested copy with no integrity is refused')
  assert.deepEqual(depProblems(lock({ 'node_modules/vite/node_modules/picomatch': { ...good('picomatch', '4.0.6'), integrity: 'sha1-AAAAAAAAAAAAAAAAAAAAAAAAAAA=' } }), V),
    ['node_modules/vite/node_modules/picomatch carries no sha512 integrity'], 'a nested copy with a sha1 integrity is refused')
  assert.deepEqual(depProblems(lock({ 'node_modules/vite/node_modules/picomatch': { ...good('picomatch', '4.0.6'), hasInstallScript: true } }), V),
    ['node_modules/vite/node_modules/picomatch marks an install script'], 'a nested copy that marks an install script is refused')
  assert.deepEqual(depProblems(lock({ 'node_modules/picomatch': { ...good('picomatch', '4.0.7'), hasInstallScript: true } }), V),
    ['node_modules/picomatch marks an install script'], 'a hoisted copy that marks an install script is refused')
  const { 'node_modules/picomatch': _gone, ...withoutPicomatch } = lock().packages
  assert.deepEqual(depProblems({ packages: withoutPicomatch }, V), ['picomatch, which node_modules/vite depends on, is not in the lockfile'], 'a missing dependency is refused')
  assert.deepEqual(depProblems(lock(), V), [], 'hoisted copies from the registry with a sha512 integrity are taken, fsevents with its install script')
  assert.deepEqual(depProblems(lock({
    'node_modules/vite': { version: '8.4.4', dependencies: { rolldown: '~1.5.0', picomatch: '^4.0.7', esbuild: '^0.28.0' }, optionalDependencies: { fsevents: '~2.3.3' } },
    'node_modules/esbuild': { ...good('esbuild', '0.28.1'), hasInstallScript: true },
  }), V), ['node_modules/esbuild marks an install script'], 'esbuild\'s install script, known under vite 7, is refused now')
  assert.deepEqual(depProblems(lock({
    'node_modules/rolldown': { ...good('rolldown', '1.4.0'), resolved: 'https://registry.example.org/rolldown/-/rolldown-1.4.0.tgz' },
    'node_modules/vite/node_modules/rolldown': good('rolldown', '1.5.1'),
  }), V), [], 'the nested copy is the one vite loads, whatever the hoisted one is')
  // A vite nested under astro: the copy beside it under astro, between its own and the hoisted one, is the one loaded.
  const deep = lock({
    'node_modules/astro/node_modules/vite': { version: '8.4.4', dependencies: { rolldown: '~1.5.0', picomatch: '^4.0.7' } },
    'node_modules/astro/node_modules/rolldown': { ...good('rolldown', '1.5.1'), resolved: 'file:../rolldown-1.5.1.tgz' },
  })
  assert.deepEqual(depProblems(deep, 'node_modules/astro/node_modules/vite'),
    ['node_modules/astro/node_modules/rolldown does not come from the registry'], 'the copy one folder up is found before the hoisted one')
})

test('DEP-4 versions (control) only 8.3.7 or later inside astro\'s ^8.3.1 is taken', () => {
  assert.equal(astroAsks(), '^8.3.1', 'astro asks for vite ^8.3.1 (a new range means a new look at this test)')
  for (const version of ['8.3.6', '8.3.5', '8.3.1', '8.3.0', '8.2.5', '8.2.4', '8.1.7', '8.1.6', '8.0.0', '7.3.8', '7.3.7', '6.4.6', '9.0.0', '5.4.21', '3.2.11']) {
    assert.equal(taken(version, '^8.3.1'), false, `${version} is not taken`)
  }
  for (const version of ['8.3.7', '8.4.4', '8.4.5', '8.9.12']) {
    assert.equal(taken(version, '^8.3.1'), true, `${version} is taken`)
  }
  assert.throws(() => taken('8.3.7', '~8.3.1'), /caret range/, 'a range this check cannot read fails the test')
  assert.throws(() => taken('8.3.7-beta.1', '^8.3.1'), /plain release/, 'a pre-release fails the test')
})

test('DEP-4 advisory (control) every range of GHSA-p4f5-76q4-ffq7 is held and every first patched version is not', () => {
  for (const version of ['4.0.0', '5.4.21', '6.4.5', '7.0.0', '7.3.6', '7.3.7', '8.0.0', '8.1.6', '8.2.0', '8.2.4', '8.3.0', '8.3.6']) {
    assert.equal(held(version), true, `${version} is held`)
  }
  for (const version of ['3.2.11', '6.4.6', '7.3.8', '7.4.0', '8.1.7', '8.1.9', '8.2.5', '8.3.7', '8.4.4', '8.4.5']) {
    assert.equal(held(version), false, `${version} is not held`)
  }
})

test('DEP-4 unreached (control) the site\'s dev server is not put on the network and the site is served as static files', () => {
  const pkg = JSON.parse(readFileSync(join(SITE, 'package.json'), 'utf8')) as { scripts: Record<string, string>, overrides?: Record<string, unknown> }
  assert.equal(pkg.scripts.dev, 'astro dev', 'the dev script runs astro dev with no options')
  for (const [name, script] of Object.entries(pkg.scripts)) {
    assert.doesNotMatch(script, /--host\b/, `the ${name} script does not pass --host`)
  }
  // DEP-5 holds three packages with overrides (mdx, the Markdown processor and the sitemap); none may set vite, at any
  // depth of the overrides (`"vite"`, `"vite@<range>"` or a `"$vite"` reference), so astro's own range picks it.
  const keys = (o: unknown): string[] => (o && typeof o === 'object' ? Object.entries(o).flatMap(([k, v]) => [k, ...keys(v)]) : [])
  const values = (o: unknown): string[] => (o && typeof o === 'object' ? Object.values(o).flatMap(values) : [String(o)])
  assert.deepEqual(keys(pkg.overrides).filter(k => /^vite(@|$)/.test(k)), [], 'no override of site/package.json names vite')
  assert.deepEqual(values(pkg.overrides).filter(v => v === '$vite'), [], 'and none points at it')
  const config = readFileSync(join(SITE, 'astro.config.mjs'), 'utf8')
  assert.doesNotMatch(config, /\bserver\s*:|\bhost\s*:|\bvite\s*:/, 'astro.config.mjs sets no server, host or vite options')
  const dockerfile = readFileSync(join(SITE, 'Dockerfile'), 'utf8')
  assert.match(dockerfile, /^RUN npm ci --ignore-scripts /m, 'the image installs with no install script')
  assert.match(dockerfile, /^RUN npm run build$/m, 'the image builds the site')
  assert.match(dockerfile, /^COPY --from=builder \/app\/dist \/usr\/share\/nginx\/html$/m, 'and serves only the built files with nginx')
  assert.doesNotMatch(dockerfile, /astro (dev|preview)|npm run (dev|preview)/, 'the image runs no dev or preview server')
  const deploy = readFileSync(join(SITE, 'deploy-site.sh'), 'utf8')
  assert.match(deploy, /npm ci --ignore-scripts [^\n]*&& npm run build/, 'the deploy builds the site')
  assert.match(deploy, /rsync [^\n]*"\$DIST\/" /, 'and ships only the built files')
  assert.doesNotMatch(deploy, /astro (dev|preview)|npm run (dev|preview)/, 'the deploy runs no dev or preview server')
})
