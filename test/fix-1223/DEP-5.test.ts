// astro 7 for the site (23 Dec 2026). GHSA-26w7-cxv4-gfx2 (critical, published 8 Sep 2026): astro's image
// optimization handed an AVIF image to sharp, whose libheif could be made to run code by a malicious file. It holds
// astro below 7.2.8 and no 6.x release has the fix. site/package-lock.json named astro 6.0.1. The site is a static
// build of committed pages and images, served by nginx; the build optimizes only images committed here.
//   DEP-5            the site's lockfile names one astro, 7.2.8 or later, the version site/package.json pins, inside
//                    the range Starlight asks for, from the registry with a sha512 integrity and no install script;
//   DEP-5 pins       site/package.json pins astro 7.3.8, Starlight 0.43.3, sharp 0.35.6 and @astrojs/markdown-remark
//                    7.3.2, whose processor the config imports; its overrides hold @astrojs/mdx 8.0.3,
//                    @astrojs/markdown-satteri 0.4.3 and @astrojs/sitemap 3.7.4; each is in the lockfile once, inside
//                    every range a package of the lockfile asks for it (the next release of each of the five asks
//                    for a newer Node than CI builds with, through itself or @astrojs/prism 4.1.x or sitemap 10);
//   DEP-5 engines    every package of the lockfile declares no Node or a range that holds the Node CI builds the site
//                    with (22.18, read from ci.yml), but two allowed by name: undici 8.x, which only unifont asks for
//                    and which the build never loads while the site uses no Fonts API (unifont imports it only to
//                    fetch remote fonts) and @img/sharp-win32-ia32, optional and for Windows on 32-bit only;
//   DEP-5 engines control  the same check on made-up lockfiles: @astrojs/prism 4.1.2, @astrojs/mdx 8.1.0, sitemap
//                    10.0.0, undici 8 once the site uses the Fonts API or once another package asks for it and a
//                    sharp binary for another platform are refused; the range reader holds every form the lockfile
//                    uses and fails the test on one it cannot read;
//   DEP-5 fonts      (control) the site uses no Fonts API: no `fonts` or `fontProviders` in astro.config.mjs and no
//                    Font component in site/src;
//   DEP-5 registry   (control) every package of the lockfile comes from registry.npmjs.org with a sha512 integrity;
//   DEP-5 install scripts  the packages that mark an install script are fsevents alone (no install of the site
//                    runs one: every install passes --ignore-scripts, INSTALL-12);
//   DEP-5 links      external links still open in a new tab: the rehype plugin runs on the unified processor of
//                    @astrojs/markdown-remark, set as `markdown.processor` (astro 7 renders with Sätteri unless told
//                    otherwise; a legacy `markdown.rehypePlugins` stops the build without that package). On
//                    Sätteri the same plugin, ported, gave the same links, but its smart punctuation changed three
//                    alt texts and one quote of the pages: unified renders them as astro 6 did;
//   DEP-5 advisory   (control) the pure function holds every astro below 7.2.8 and not 7.2.8;
//   DEP-5 unreached  (control, passes before and after) the site holds no AVIF or HEIF image, the build optimizes
//                    only images committed in site/src and fetches no remote image.
// No install is needed: the test reads the lockfile and the site's own files only.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const REPO = resolve(import.meta.dirname, '..', '..')
const SITE = join(REPO, 'site')
type Entry = Record<string, unknown> & {
  version?: string, resolved?: string, integrity?: string, optional?: boolean, os?: string[], cpu?: string[],
  engines?: { node?: string }, hasInstallScript?: boolean,
  dependencies?: Record<string, string>, optionalDependencies?: Record<string, string>, peerDependencies?: Record<string, string>,
}
type Lock = { packages: Record<string, Entry> }
const LOCK = JSON.parse(readFileSync(join(SITE, 'package-lock.json'), 'utf8')) as Lock
const PKG = JSON.parse(readFileSync(join(SITE, 'package.json'), 'utf8')) as { dependencies: Record<string, string>, overrides?: Record<string, string> }
const CONFIG = readFileSync(join(SITE, 'astro.config.mjs'), 'utf8')

type Version = [number, number, number]

/** "7.2.8" as [7, 2, 8]; a version with a pre-release tag is never one we take. */
function parts(version: string): Version {
  const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(version)
  assert.ok(m, `${version} is a plain release`)
  return [Number(m[1]), Number(m[2]), Number(m[3])]
}

function compare(a: Version, b: Version): number {
  return a[0] - b[0] || a[1] - b[1] || a[2] - b[2]
}

/**
 * A version in a range, "22", "22.20" or "22.20.1" (x or * for a part left open), how many parts it gives and whether
 * it carries a pre-release tag ("4.0.0-beta", only on a full version).
 */
function partial(text: string): { v: Version, given: number, pre: boolean } {
  const m = /^v?(\d+|[xX*])(?:\.(\d+|[xX*]))?(?:\.(\d+|[xX*]))?(-[0-9A-Za-z.-]+)?$/.exec(text)
  assert.ok(m, `${text} is a version this check reads`)
  const raw = [m[1], m[2], m[3]]
  let given = 0
  while (given < 3 && raw[given] !== undefined && /^\d+$/.test(raw[given]!)) given++
  assert.ok(m[4] === undefined || given === 3, `${text} is a version this check reads`)
  const n = (i: number) => (i < given ? Number(raw[i]) : 0)
  return { v: [n(0), n(1), n(2)], given, pre: m[4] !== undefined }
}

/** The first version above every version a partial names: 22.20 gives 22.21.0, 22 gives 23.0.0. */
function above(p: { v: Version, given: number }): Version {
  if (p.given >= 3) return [p.v[0], p.v[1], p.v[2] + 1]
  if (p.given === 2) return [p.v[0], p.v[1] + 1, 0]
  return [p.v[0] + 1, 0, 0]
}

/**
 * One comparator (`>=22.12.0`, `^20.19.0`, `~0.7.5`, `20`, `*`) as a test on a plain release. X.Y.Z-tag sits just
 * below X.Y.Z, so for a plain release `>=`, `>`, `^` and `~` on it start at X.Y.Z, `<` and `<=` stop below X.Y.Z and
 * `=` holds none, as npm reads them.
 */
function comparator(token: string): (v: Version) => boolean {
  const m = /^(<=|>=|<|>|=|\^|~)?(.+)$/.exec(token)
  assert.ok(m, `${token} is a comparator this check reads`)
  const op = m[1] ?? '='
  const p = partial(m[2]!)
  if (p.given === 0) return () => true
  const ge = (v: Version, b: Version) => compare(v, b) >= 0
  const lt = (v: Version, b: Version) => compare(v, b) < 0
  if (p.pre) {
    if (op === '=') return () => false
    if (op === '>') return v => ge(v, p.v)
    if (op === '<=') return v => lt(v, p.v)
  }
  switch (op) {
    case '>=': return v => ge(v, p.v)
    case '>': return v => (p.given >= 3 ? compare(v, p.v) > 0 : ge(v, above(p)))
    case '<': return v => lt(v, p.v)
    case '<=': return v => lt(v, above(p))
    case '=': return v => ge(v, p.v) && lt(v, above(p))
    case '~': return v => ge(v, p.v) && lt(v, p.given === 1 ? [p.v[0] + 1, 0, 0] : [p.v[0], p.v[1] + 1, 0])
    default: { // ^
      const top: Version = p.v[0] > 0 || p.given === 1 ? [p.v[0] + 1, 0, 0]
        : p.v[1] > 0 || p.given === 2 ? [0, p.v[1] + 1, 0] : [0, 0, p.v[2] + 1]
      return v => ge(v, p.v) && lt(v, top)
    }
  }
}

/**
 * True when a plain version is inside an npm range: `||` between sets, comparators split by spaces (`>= 20` reads as
 * `>=20`), partial versions, `x` and `*`, caret, tilde and hyphen ranges. A range in any other form fails the test,
 * so the check never takes what it cannot read.
 */
function satisfies(version: string, range: string): boolean {
  const v = parts(version)
  return range.split('||').some(set => {
    const text = set.trim()
    const hyphen = /^(\S+)\s+-\s+(\S+)$/.exec(text)
    if (hyphen) return comparator(`>=${hyphen[1]}`)(v) && comparator(`<=${hyphen[2]}`)(v)
    const tokens = text.replace(/(<=|>=|<|>|=|\^|~)\s+/g, '$1').split(/\s+/).filter(Boolean)
    return tokens.length === 0 || tokens.every(t => comparator(t)(v))
  })
}

/** GHSA-26w7-cxv4-gfx2 for the npm package astro: every release below 7.2.8 (the first patched one). */
const FIXED_IN: Version = [7, 2, 8]

/** True when the advisory holds this version of astro. */
function held(version: string): boolean {
  return compare(parts(version), FIXED_IN) < 0
}

/** The package name of a lockfile path: `node_modules/a/node_modules/@s/b` is `@s/b`. */
function nameOf(path: string): string {
  return path.slice(path.lastIndexOf('node_modules/') + 'node_modules/'.length)
}

/** The registry's address of a package's tarball (`@scope/name/-/name-1.0.0.tgz` for a scoped one). */
function registryUrl(name: string, version: unknown): string {
  return `https://registry.npmjs.org/${name}/-/${name.split('/').pop()}-${String(version)}.tgz`
}

/** The ranges the packages of a lockfile ask for `name` with, by the path of the package that asks. */
function askedFor(lock: Lock, name: string): Array<[string, string]> {
  const asks: Array<[string, string]> = []
  for (const [path, entry] of Object.entries(lock.packages)) {
    if (path === '') continue
    for (const field of [entry.dependencies, entry.optionalDependencies, entry.peerDependencies]) {
      const range = field?.[name]
      if (range !== undefined) asks.push([path, range])
    }
  }
  return asks
}

/** Where the site uses astro's Fonts API (the only path on which astro's unifont loads undici); empty when nowhere. */
function fontsApiUse(config: string, files: Record<string, string>): string[] {
  const uses: string[] = []
  if (/\bfonts\s*:/.test(config)) uses.push('astro.config.mjs sets fonts')
  if (/\bfontProviders\b/.test(config)) uses.push('astro.config.mjs names fontProviders')
  for (const [file, text] of Object.entries(files)) {
    if (/import\s*\{[^}]*\bFont\b[^}]*\}\s*from\s*['"]astro(:assets|\/components)['"]/.test(text) || /<Font[\s/>]/.test(text)) uses.push(`${file} uses the Font component`)
  }
  return uses
}

/** The site's own source files (pages, styles, config of the content), by their path inside site/src. */
function siteSources(): Record<string, string> {
  const dir = join(SITE, 'src')
  const out: Record<string, string> = {}
  for (const f of readdirSync(dir, { recursive: true, encoding: 'utf8' })) {
    if (/\.(astro|mdx?|m?[jt]s|css)$/.test(f)) out[f] = readFileSync(join(dir, f), 'utf8')
  }
  return out
}

/** The Node release CI builds the site with: the one setup-node of ci.yml, whose job ends with "The manual builds". */
function ciNode(): string {
  const ci = readFileSync(join(REPO, '.github', 'workflows', 'ci.yml'), 'utf8')
  const versions = [...ci.matchAll(/node-version:\s*'([^']+)'/g)].map(m => m[1]!)
  assert.deepEqual(versions, ['22.18'], 'ci.yml sets up one Node, 22.18 (a new one means a new look at this test)')
  assert.match(ci, /- name: The manual builds\n\s+working-directory: site\n\s+run: \|\n\s+npm ci --ignore-scripts\n\s+npm run build\n/, 'the same job builds the site')
  return `${versions[0]}.0`
}

/**
 * Why a package outside the build's Node may stay; undefined when it may not. Two are allowed by name:
 * - undici 8.x (every release asks for Node 22.19 or later): astro 7.2.8 to 7.3.8, the releases with the fix that run
 *   on Node 22.18, ask for unifont ~0.7.5, which asks for undici ^8.0.0. unifont loads it with `await import("undici")`
 *   only to fetch remote fonts for astro's Fonts API, so the build never loads it while the site uses none. Allowed
 *   only while unifont is the one package that asks for it and the site uses no Fonts API.
 * - @img/sharp-win32-ia32 (every 0.35.x asks for Node ^20.9.0): sharp's binary for Windows on 32-bit chips. npm
 *   installs it only there and none of the machines that build the site is one. Allowed only while it is optional,
 *   for win32 alone and for ia32 alone.
 */
function allowedOutside(lock: Lock, path: string, entry: Entry, fontsApi: string[]): string | undefined {
  const name = nameOf(path)
  if (name === 'undici' && path === 'node_modules/undici' && parts(String(entry.version))[0] === 8) {
    const askers = askedFor(lock, 'undici').map(([p]) => p)
    if (askers.length === 1 && askers[0] === 'node_modules/unifont' && fontsApi.length === 0) return 'undici 8 for unifont, which the build never loads while the site uses no Fonts API'
    return undefined
  }
  if (name === '@img/sharp-win32-ia32' && entry.optional === true &&
    JSON.stringify(entry.os) === JSON.stringify(['win32']) && JSON.stringify(entry.cpu) === JSON.stringify(['ia32'])) {
    return 'sharp\'s binary for Windows on 32-bit chips, which no machine that builds the site installs'
  }
  return undefined
}

/** The packages of a lockfile whose Node range leaves `node` out and that are not allowed by name; empty when none. */
function enginesProblems(lock: Lock, node: string, fontsApi: string[]): string[] {
  const problems: string[] = []
  for (const [path, entry] of Object.entries(lock.packages)) {
    if (path === '' || entry.engines === undefined) continue
    assert.ok(typeof entry.engines === 'object' && !Array.isArray(entry.engines), `${path} has an engines field this check reads`)
    const range = entry.engines.node
    if (range === undefined) continue
    assert.equal(typeof range, 'string', `${path} names its Node range as text`)
    if (satisfies(node, range)) continue
    if (allowedOutside(lock, path, entry, fontsApi) === undefined) problems.push(`${path} ${String(entry.version)} asks for Node ${range}`)
  }
  return problems
}

test('DEP-5 the site\'s lockfile names astro 7.2.8 or later (GHSA-26w7-cxv4-gfx2), as site/package.json pins it, inside Starlight\'s range, from the registry with an integrity and no install script', () => {
  const copies = Object.entries(LOCK.packages).filter(([path]) => /(^|\/)node_modules\/astro$/.test(path))
  assert.equal(copies.length, 1, 'one astro in the site\'s lockfile')
  const [path, entry] = copies[0]!
  const version = String(entry.version)
  assert.equal(held(version), false, `${path} ${version} is outside GHSA-26w7-cxv4-gfx2 (7.2.8 or later)`)
  assert.equal(PKG.dependencies.astro, version, 'site/package.json pins the astro the lockfile names')
  const starlight = LOCK.packages['node_modules/@astrojs/starlight']
  assert.ok(starlight?.peerDependencies?.astro, 'Starlight names the astro it runs with')
  assert.equal(satisfies(version, starlight.peerDependencies.astro), true, `${version} is inside Starlight's ${starlight.peerDependencies.astro}`)
  assert.equal(entry.resolved, registryUrl('astro', version), `${path} comes from the registry`)
  assert.match(String(entry.integrity), /^sha512-[A-Za-z0-9+/]{86}==$/, `${path} carries a sha512 integrity`)
  assert.equal(entry.hasInstallScript, undefined, `${path} runs no install script`)
})

test('DEP-5 pins site/package.json pins astro 7.3.8, Starlight 0.43.3 and sharp 0.35.6 and holds four packages inside the ranges that ask for them', () => {
  assert.deepEqual(PKG.dependencies, {
    '@astrojs/markdown-remark': '7.3.2',
    '@astrojs/starlight': '0.43.3',
    'astro': '7.3.8',
    'sharp': '0.35.6',
  }, 'the site depends on astro, Starlight, sharp and the Markdown processor its config imports, each pinned')
  assert.deepEqual(PKG.overrides, {
    '@astrojs/markdown-satteri': '0.4.3',
    '@astrojs/mdx': '8.0.3',
    '@astrojs/sitemap': '3.7.4',
  }, 'the overrides hold mdx, the Markdown processor and the sitemap at the last releases that run on Node 22.18')
  for (const [name, version] of Object.entries({ ...PKG.dependencies, ...PKG.overrides })) {
    const copies = Object.entries(LOCK.packages).filter(([path]) => path !== '' && nameOf(path) === name)
    assert.deepEqual(copies.map(([path, e]) => `${path} ${String(e.version)}`), [`node_modules/${name} ${version}`], `one ${name} in the lockfile, at ${version}`)
    for (const [asker, range] of askedFor(LOCK, name)) {
      assert.equal(satisfies(version, range), true, `${name} ${version} is inside the ${range} that ${asker} asks for`)
    }
  }
})

test('DEP-5 engines every package of the site\'s lockfile runs on the Node CI builds the site with (22.18), but undici 8 and sharp\'s Windows 32-bit binary, allowed by name', () => {
  const node = ciNode()
  const fontsApi = fontsApiUse(CONFIG, siteSources())
  assert.deepEqual(enginesProblems(LOCK, node, fontsApi), [], `every package declares no Node or one that holds ${node}`)
  const allowed = Object.entries(LOCK.packages)
    .filter(([path, e]) => path !== '' && e.engines?.node !== undefined && !satisfies(node, e.engines.node))
    .map(([path, e]) => `${path} ${String(e.version)}`)
  assert.ok(allowed.every(a => /^node_modules\/(undici 8\.|@img\/sharp-win32-ia32 )/.test(a)), `only the two named packages leave ${node} out: ${allowed.join(', ')}`)
})

test('DEP-5 engines control the check refuses a package outside the build\'s Node and reads every range form the lockfile uses', () => {
  const sha = `sha512-${'A'.repeat(86)}==`
  const pkg = (name: string, version: string, node?: string, extra: Partial<Entry> = {}): Entry =>
    ({ version, resolved: registryUrl(name, version), integrity: sha, ...(node ? { engines: { node } } : {}), ...extra })
  const base = (extra: Record<string, Entry> = {}): Lock => ({
    packages: {
      '': { name: 'site' },
      'node_modules/astro': pkg('astro', '7.3.8', '>=22.12.0', { dependencies: { unifont: '~0.7.5' } }),
      'node_modules/unifont': pkg('unifont', '0.7.5', undefined, { dependencies: { undici: '^8.0.0' } }),
      'node_modules/undici': pkg('undici', '8.14.1', '>=22.19.0'),
      'node_modules/@img/sharp-win32-ia32': pkg('@img/sharp-win32-ia32', '0.35.6', '^20.9.0', { optional: true, os: ['win32'], cpu: ['ia32'] }),
      'node_modules/@astrojs/prism': pkg('@astrojs/prism', '4.0.2', '>=22.12.0'),
      ...extra,
    },
  })
  const N = '22.18.0'
  assert.deepEqual(enginesProblems(base(), N, []), [], 'the allowed two and the packages that fit pass')
  assert.deepEqual(enginesProblems(base({ 'node_modules/@astrojs/prism': pkg('@astrojs/prism', '4.1.2', '>=22.23.4') }), N, []),
    ['node_modules/@astrojs/prism 4.1.2 asks for Node >=22.23.4'], 'prism 4.1.2 is refused')
  assert.deepEqual(enginesProblems(base({ 'node_modules/@astrojs/mdx': pkg('@astrojs/mdx', '8.1.0', '>=22.22.0') }), N, []),
    ['node_modules/@astrojs/mdx 8.1.0 asks for Node >=22.22.0'], 'mdx 8.1.0 is refused')
  assert.deepEqual(enginesProblems(base({ 'node_modules/sitemap': pkg('sitemap', '10.0.0', '>=22.22.1') }), N, []),
    ['node_modules/sitemap 10.0.0 asks for Node >=22.22.1'], 'sitemap 10.0.0 is refused')
  assert.deepEqual(enginesProblems(base({ 'node_modules/@astrojs/mdx/node_modules/@astrojs/prism': pkg('@astrojs/prism', '4.1.0', '>=22.22.0') }), N, []),
    ['node_modules/@astrojs/mdx/node_modules/@astrojs/prism 4.1.0 asks for Node >=22.22.0'], 'a nested copy is read too')
  assert.deepEqual(enginesProblems(base(), N, ['astro.config.mjs sets fonts']),
    ['node_modules/undici 8.14.1 asks for Node >=22.19.0'], 'undici is refused once the site uses the Fonts API')
  assert.deepEqual(enginesProblems(base({ 'node_modules/other': pkg('other', '1.0.0', undefined, { dependencies: { undici: '^8.0.0' } }) }), N, []),
    ['node_modules/undici 8.14.1 asks for Node >=22.19.0'], 'undici is refused once another package asks for it')
  assert.deepEqual(enginesProblems(base({ 'node_modules/undici': pkg('undici', '9.0.0', '>=24.0.0') }), N, []),
    ['node_modules/undici 9.0.0 asks for Node >=24.0.0'], 'an undici of another major is refused')
  assert.deepEqual(enginesProblems(base({ 'node_modules/@img/sharp-win32-ia32': pkg('@img/sharp-win32-ia32', '0.35.6', '^20.9.0', { optional: true, os: ['win32', 'linux'], cpu: ['ia32'] }) }), N, []),
    ['node_modules/@img/sharp-win32-ia32 0.35.6 asks for Node ^20.9.0'], 'the Windows binary is refused once it may install on Linux')
  assert.deepEqual(enginesProblems(base({ 'node_modules/@img/sharp-win32-ia32': pkg('@img/sharp-win32-ia32', '0.35.6', '^20.9.0', { os: ['win32'], cpu: ['ia32'] }) }), N, []),
    ['node_modules/@img/sharp-win32-ia32 0.35.6 asks for Node ^20.9.0'], 'the Windows binary is refused once it is not optional')
  assert.deepEqual(enginesProblems(base({ 'node_modules/@img/sharp-linux-x64': pkg('@img/sharp-linux-x64', '0.35.6', '^20.9.0', { optional: true, os: ['linux'], cpu: ['x64'] }) }), N, []),
    ['node_modules/@img/sharp-linux-x64 0.35.6 asks for Node ^20.9.0'], 'a binary that does install on the build machines is refused')
  assert.deepEqual(enginesProblems(base({ 'node_modules/@napi-rs/lzma-linux-x64-gnu': pkg('@napi-rs/lzma-linux-x64-gnu', '1.5.1', '^22.20 || ^24.12 || >=25', { optional: true, os: ['linux'], cpu: ['x64'] }) }), N, []),
    ['node_modules/@napi-rs/lzma-linux-x64-gnu 1.5.1 asks for Node ^22.20 || ^24.12 || >=25'], 'the binary rollup 4.63.5 brought under astro 6 is refused')
  assert.throws(() => enginesProblems(base({ 'node_modules/odd': pkg('odd', '1.0.0', 'latest') }), N, []), /a version this check reads/, 'a range it cannot read fails the test')
  assert.throws(() => enginesProblems(base({ 'node_modules/odd': { ...pkg('odd', '1.0.0'), engines: ['node >= 0.4'] as unknown as { node?: string } } }), N, []), /engines field this check reads/, 'an engines field it cannot read fails the test')

  const holds22_18: Array<[string, boolean]> = [
    ['>=22.12.0', true], ['>=22.19.0', false], ['>=22.22.0', false], ['>=22.23.4', false], ['^20.9.0', false],
    ['^20.19.0 || >=22.12.0', true], ['18.20.8 || ^20.3.0 || >=22.0.0', true], ['^22.20 || ^24.12 || >=25', false],
    ['>= 20.12.0', true], ['20 || >=22', true], ['>=22', true], ['22', true], ['22.18', true], ['22.17', false], ['~22.18.0', true],
    ['^20.19.0 || ^22.13.0 || >=23.5.0', true], ['^20.19.0 || ^22.12.0 || >=23', true], ['^10 || ^12 || ^13.7 || ^14 || >=15.0.1', true],
    ['^16.14.0 || >= 17.3.0', true], ['>=8.6', true], ['>= 0.4', true], ['*', true], ['', true], ['22.x', true], ['22.18.0 - 22.20', true],
    ['20.0.0 - 22.17', false], ['<22.18.0', false], ['<=22.18', true], ['>22.18', false], ['>22', false], ['>22.17.9', true], ['=22.18.0', true],
  ]
  for (const [range, expected] of holds22_18) assert.equal(satisfies(N, range), expected, `22.18.0 ${expected ? 'is' : 'is not'} inside "${range}"`)
  const versions: Array<[string, string, boolean]> = [
    ['0.4.3', '0.4.3', true], ['0.4.4', '0.4.3', false], ['0.4.3', '^0.4.3', true], ['0.5.0', '^0.4.3', false], ['0.0.3', '^0.0.3', true],
    ['0.0.4', '^0.0.3', false], ['8.0.3', '^8.0.3', true], ['8.0.2', '^8.0.3', false], ['3.7.4', '^3.7.4', true], ['0.7.5', '~0.7.5', true],
    ['0.8.0', '~0.7.5', false], ['1.9.0', '~1', true], ['2.0.0', '~1', false],
  ]
  for (const [version, range, expected] of versions) assert.equal(satisfies(version, range), expected, `${version} ${expected ? 'is' : 'is not'} inside "${range}"`)
  const tagged: Array<[string, string, boolean]> = [
    ['7.3.8', '^4.0.0-beta || ^5.0.0-beta || ^3.3.0 || ^6.0.0-beta || ^7.0.0', true], ['6.0.1', '^4.0.0-beta || ^5.0.0-beta || ^3.3.0 || ^6.0.0-beta', true],
    ['8.0.0', '^4.0.0-beta || ^5.0.0-beta || ^3.3.0 || ^6.0.0-beta || ^7.0.0', false], ['22.18.0', '>=22.18.0-rc.1', true], ['22.17.9', '>=22.18.0-rc.1', false],
    ['22.18.0', '>22.18.0-rc.1', true], ['22.18.0', '<22.18.0-rc.1', false], ['22.17.9', '<=22.18.0-rc.1', true], ['22.18.0', '<=22.18.0-rc.1', false],
    ['22.18.0', '=22.18.0-rc.1', false], ['22.18.0', '22.18.0-rc.1', false], ['22.18.0', '~22.18.0-rc.1', true], ['22.19.0', '~22.18.0-rc.1', false],
  ]
  for (const [version, range, expected] of tagged) assert.equal(satisfies(version, range), expected, `${version} ${expected ? 'is' : 'is not'} inside "${range}"`)
  assert.throws(() => satisfies('22.18.0', '>=22-rc.1'), /a version this check reads/, 'a tag on a partial version fails the test')
  assert.throws(() => satisfies('22.18.0', 'npm:other@1.0.0'), /a version this check reads/, 'an alias fails the test')
  assert.throws(() => satisfies('22.18.0-rc.1', '>=22.12.0'), /plain release/, 'a pre-release to check fails the test')
})

test('DEP-5 fonts (control) the site uses no Fonts API, the one path on which astro\'s unifont loads undici', () => {
  const sources = siteSources()
  assert.ok(Object.keys(sources).length >= 20, 'the site\'s sources were read')
  assert.deepEqual(fontsApiUse(CONFIG, sources), [], 'no fonts or fontProviders in astro.config.mjs and no Font component in site/src')
  assert.deepEqual(fontsApiUse('export default defineConfig({ fonts: [{ provider: fontProviders.google(), name: "Teko" }] })', {}),
    ['astro.config.mjs sets fonts', 'astro.config.mjs names fontProviders'], 'a config that uses the Fonts API is found')
  assert.deepEqual(fontsApiUse('', { 'components/Head.astro': '---\nimport { Font } from \'astro:assets\'\n---\n<Font cssVariable="--teko" />\n' }),
    ['components/Head.astro uses the Font component'], 'a page that uses the Font component is found')
  assert.match(CONFIG, /fonts\.googleapis\.com\/css2\?family=Teko/, 'the site loads Teko with a stylesheet link in the page head')
})

test('DEP-5 registry (control) every package of the site\'s lockfile comes from registry.npmjs.org with a sha512 integrity', () => {
  const entries = Object.entries(LOCK.packages).filter(([path]) => path !== '')
  assert.ok(entries.length > 200, 'the lockfile lists the site\'s packages')
  const problems: string[] = []
  for (const [path, entry] of entries) {
    if (entry.resolved !== registryUrl(nameOf(path), entry.version)) problems.push(`${path} does not come from the registry`)
    if (!/^sha512-[A-Za-z0-9+/]{86}==$/.test(String(entry.integrity))) problems.push(`${path} carries no sha512 integrity`)
  }
  assert.deepEqual(problems, [], 'each package comes from the registry with a sha512 integrity')
})

test('DEP-5 install scripts the only package of the site\'s lockfile that marks an install script is fsevents', () => {
  // fsevents (`node-gyp rebuild`) installs on macOS only. No install of the site runs it: site/deploy-site.sh,
  // site/Dockerfile, CI and site/README.md all pass --ignore-scripts (INSTALL-12). Any other one is refused.
  const marked = Object.entries(LOCK.packages).filter(([path, e]) => path !== '' && e.hasInstallScript !== undefined).map(([path, e]) => `${path} ${String(e.version)}`)
  assert.equal(marked.length, 1, `one package marks an install script: ${marked.join(', ')}`)
  assert.match(marked[0]!, /^node_modules\/fsevents \d+\.\d+\.\d+$/, 'and it is fsevents')
  const fsevents = LOCK.packages['node_modules/fsevents']!
  assert.equal(fsevents.optional, true, 'fsevents is optional')
  assert.deepEqual(fsevents.os, ['darwin'], 'and for macOS only')
})

test('DEP-5 links external links still open in a new tab: the rehype plugin, on the unified processor of @astrojs/markdown-remark', async () => {
  const file = join(SITE, 'src', 'plugins', 'external-links.mjs')
  assert.ok(existsSync(file), 'the plugin is a file of its own, site/src/plugins/external-links.mjs')
  type Node = { type: string, tagName?: string, value?: string, properties?: Record<string, unknown>, children?: Node[] }
  const { rehypeExternalLinksNewTab } = await import(pathToFileURL(file).href) as { rehypeExternalLinksNewTab: () => (tree: Node) => void }
  assert.equal(typeof rehypeExternalLinksNewTab, 'function', 'the plugin is a rehype plugin: a function that returns the transform')
  const link = (href: unknown): Node => ({ type: 'element', tagName: 'a', properties: href === undefined ? {} : { href }, children: [{ type: 'text', value: 'x' }] })
  const hrefs: unknown[] = ['https://github.com/foxsyai/foxleague-agent', 'http://localhost:8787', 'HTTPS://T.ME/foxsyai',
    '/start/install/', '../keys/', '#fund-it', 'mailto:hello@example.org', 'javascript:void(0)', '//example.org/', 42, undefined]
  // The links sit at several depths, as in a page: in a paragraph, in a table cell and in a list inside an aside.
  const links = hrefs.map(link)
  const tree: Node = { type: 'root', children: [
    { type: 'element', tagName: 'p', properties: {}, children: [links[0]!, links[3]!] },
    { type: 'element', tagName: 'table', properties: {}, children: [{ type: 'element', tagName: 'tr', properties: {}, children: [{ type: 'element', tagName: 'td', properties: {}, children: [links[1]!, links[4]!, links[5]!] }] }] },
    { type: 'element', tagName: 'aside', properties: {}, children: [{ type: 'element', tagName: 'ul', properties: {}, children: links.slice(6).concat([links[2]!]).map(l => ({ type: 'element', tagName: 'li', properties: {}, children: [l] })) }] },
    { type: 'element', tagName: 'span', properties: { href: 'https://example.org/' }, children: [] },
  ] }
  rehypeExternalLinksNewTab()(tree)
  const newTab = { target: '_blank', rel: ['noopener', 'noreferrer'] }
  for (const [i, href] of hrefs.entries()) {
    const { href: _h, ...rest } = links[i]!.properties ?? {}
    const external = typeof href === 'string' && /^https?:\/\//i.test(href)
    assert.deepEqual(rest, external ? newTab : {}, `${String(href)} ${external ? 'opens in a new tab' : 'stays in the page'}`)
  }
  assert.deepEqual(tree.children![3]!.properties, { href: 'https://example.org/' }, 'an element that is not a link is left alone')
  assert.match(CONFIG, /^import \{ unified \} from '@astrojs\/markdown-remark';$/m, 'the config imports the unified processor')
  assert.match(CONFIG, /^import \{ rehypeExternalLinksNewTab \} from '\.\/src\/plugins\/external-links\.mjs';$/m, 'and the plugin')
  assert.match(CONFIG, /^\tmarkdown: \{ processor: unified\(\{ rehypePlugins: \[rehypeExternalLinksNewTab\] \}\) \},$/m, 'and the markdown option is that processor with the plugin alone')
  assert.equal(CONFIG.match(/\b(remarkPlugins|rehypePlugins|remarkRehype)\b/g)?.length, 1, 'no legacy remark or rehype key besides the processor\'s own')
  assert.doesNotMatch(CONFIG, /\bsatteri\b/, 'and no Sätteri processor')
})

test('DEP-5 advisory (control) GHSA-26w7-cxv4-gfx2 holds every astro below 7.2.8 and not 7.2.8', () => {
  for (const version of ['6.0.1', '6.4.8', '5.18.0', '7.0.0', '7.2.7']) assert.equal(held(version), true, `${version} is held`)
  for (const version of ['7.2.8', '7.3.8', '7.5.3', '8.0.0']) assert.equal(held(version), false, `${version} is not held`)
})

test('DEP-5 unreached (control) the site holds no AVIF or HEIF image and the build optimizes only images committed in site/src', () => {
  const all = readdirSync(SITE, { recursive: true, encoding: 'utf8' }).filter(f => !/^(node_modules|dist|\.astro)(\/|$)/.test(f))
  assert.deepEqual(all.filter(f => /\.(avif|heic|heif)$/i.test(f)), [], 'no AVIF or HEIF image in site/')
  const images = readdirSync(join(SITE, 'src'), { recursive: true, encoding: 'utf8' }).filter(f => /\.(png|jpe?g|webp|gif|svg|tiff?)$/i.test(f))
  assert.deepEqual(images, [join('assets', 'hero.png')], 'the one image astro optimizes is the home picture (public/ is copied as is)')
  assert.doesNotMatch(CONFIG, /^\s*image\s*:|\b(domains|remotePatterns)\b/m, 'no image options: the build fetches no remote image')
})
