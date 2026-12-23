// axios 1.21.0 or later in the lockfile (22 Dec 2026). The dependency audit turned red: axios 1.20.0, through
// @multiversx/sdk-core 16.1.0 (`"axios": "^1.20.0"`, an optional dependency), holds GHSA-6746-99mh-37fc (high, affects
// 1.7.6 to 1.20.0, fixed in 1.21.0): when another flaw has polluted Object.prototype.unsubscribe, the fetch adapter's
// signal cleanup reads that inherited value from a real AbortSignal and calls it; a value that is not a function throws
// an uncaught TypeError in a microtask, which ends a Node process.
//   DEP-3            the lockfile names axios 1.21.0 or later, from the registry with an integrity and no install
//                    script; so do the packages it depends on; npm ci installed that version;
//   DEP-3 versions   (control) the check DEP-3 uses takes 1.21.0 to 1.x only: neither 1.7.5 nor 1.0.0 (outside the
//                    advisory but below sdk-core's ^1.20.0) nor 2.x;
//   DEP-3 gadget     the advisory's own proof (a local data: URL, the fetch adapter, a real AbortSignal and a polluted
//                    Object.prototype.unsubscribe) against the axios sdk-core loads, in a process of its own: no
//                    uncaught error and the inherited function is never called;
//   DEP-3 unreached  (control, passes before and after) the agent never sends through axios: no file of src/ names
//                    axios, a network provider or an entrypoint (it reaches the gateway, the API and FoxLeague with
//                    its own fetch in src/util/http.ts); sdk-core reaches axios only through the network providers,
//                    which name no adapter and no signal; in Node axios's default adapter is http, not fetch.
//                    axios is loaded with sdk-core (its user agent helper imports AxiosHeaders) but sends nothing.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, relative, resolve } from 'node:path'

const REPO = resolve(import.meta.dirname, '..', '..')
const LOCK = JSON.parse(readFileSync(join(REPO, 'package-lock.json'), 'utf8')) as { packages: Record<string, Record<string, unknown>> }
const SDK = join(REPO, 'node_modules', '@multiversx', 'sdk-core')
const SDK_OUT = join(SDK, 'out')

/** "1.21.0" as [1, 21, 0]; a version with a pre-release tag is never one we take. */
function parts(version: string): [number, number, number] {
  const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(version)
  assert.ok(m, `${version} is a plain release`)
  return [Number(m[1]), Number(m[2]), Number(m[3])]
}

/**
 * A version DEP-3 takes: at least 1.21.0 (the first release outside GHSA-6746-99mh-37fc, which holds 1.7.6 to 1.20.0)
 * and inside sdk-core's ^1.20.0 (below 2.0.0). Being outside the advisory is not enough: 1.7.5 is too, but it is older
 * than what sdk-core asks for (the review of PR #142).
 */
function taken(version: string): boolean {
  const [major, minor] = parts(version)
  return major === 1 && minor >= 21
}

function files(dir: string, suffix: string): string[] {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter(e => e.isFile() && e.name.endsWith(suffix))
    .map(e => join(e.parentPath, e.name))
}

test('DEP-3 the lockfile names axios 1.21.0 or later (GHSA-6746-99mh-37fc), from the registry with an integrity and no install script', () => {
  const copies = Object.entries(LOCK.packages).filter(([path]) => /(^|\/)node_modules\/axios$/.test(path))
  assert.equal(copies.length, 1, 'one axios in the lockfile, the one sdk-core asks for')
  const [path, entry] = copies[0]!
  const version = String(entry.version)
  assert.equal(taken(version), true, `${path} ${version} is 1.21.0 or later (outside GHSA-6746-99mh-37fc) and inside sdk-core's ^1.20.0`)
  assert.equal(entry.resolved, `https://registry.npmjs.org/axios/-/axios-${version}.tgz`, `${path} comes from the registry`)
  assert.match(String(entry.integrity), /^sha512-[A-Za-z0-9+/]{86}==$/, `${path} carries a sha512 integrity`)
  assert.equal(entry.hasInstallScript, undefined, `${path} runs no install script`)
  for (const name of Object.keys((entry.dependencies ?? {}) as Record<string, string>)) {
    const dep = LOCK.packages[`node_modules/${name}`]
    assert.ok(dep, `${name}, which axios depends on, is in the lockfile`)
    assert.equal(dep.resolved, `https://registry.npmjs.org/${name}/-/${name}-${String(dep.version)}.tgz`, `${name} comes from the registry`)
    assert.match(String(dep.integrity), /^sha512-/, `${name} carries a sha512 integrity`)
    assert.equal(dep.hasInstallScript, undefined, `${name} runs no install script`)
  }
  const installed = (createRequire(join(SDK, 'package.json'))('axios/package.json') as { version: string }).version
  assert.equal(installed, version, 'npm ci installed what the lockfile names, where sdk-core finds it')
})

test('DEP-3 versions (control) only 1.21.0 or later inside sdk-core\'s ^1.20.0 is taken', () => {
  const asked = (JSON.parse(readFileSync(join(SDK, 'package.json'), 'utf8')) as { optionalDependencies: Record<string, string> }).optionalDependencies.axios
  assert.equal(asked, '^1.20.0', 'sdk-core asks for axios ^1.20.0 (a new range means a new look at this test)')
  for (const version of ['1.7.5', '1.0.0', '1.7.6', '1.20.0', '1.20.9', '0.30.0', '2.0.0', '2.21.0']) {
    assert.equal(taken(version), false, `${version} is not taken`)
  }
  for (const version of ['1.21.0', '1.21.1', '1.22.0', '1.23.0']) {
    assert.equal(taken(version), true, `${version} is taken`)
  }
})

test('DEP-3 gadget the advisory\'s proof no longer reaches the inherited unsubscribe of a real AbortSignal', () => {
  // A local data: URL (no network), the fetch adapter and a real AbortSignal, as in the advisory. Object.prototype is
  // polluted first with a value that is not a function (it threw an uncaught TypeError), then with a function (it was
  // called). The wait lets the cleanup, queued as a microtask after the request, run before the pollution is removed.
  const code = [
    `import { createRequire } from 'node:module'`,
    `const axios = createRequire(${JSON.stringify(join(SDK, 'package.json'))})('axios')`,
    `const uncaught = []`,
    `process.on('uncaughtException', e => { uncaught.push(e.name + ': ' + e.message) })`,
    `let called = 0`,
    `const answers = {}`,
    `for (const [kind, value] of [['data', 'polluted-data'], ['function', function () { called++ }]]) {`,
    `  Object.prototype.unsubscribe = value`,
    `  try {`,
    `    const res = await axios.get('data:text/plain,ok', { adapter: 'fetch', signal: new AbortController().signal })`,
    `    answers[kind] = res.data`,
    `  } catch (e) {`,
    `    answers[kind] = 'error ' + (e.code ?? e.name)`,
    `  }`,
    `  await new Promise(r => setTimeout(r, 50))`,
    `  delete Object.prototype.unsubscribe`,
    `}`,
    `console.log(JSON.stringify({ version: axios.VERSION, answers, uncaught, called }))`,
  ].join('\n')
  const run = spawnSync(process.execPath, ['--input-type=module', '-e', code], { cwd: REPO, encoding: 'utf8', timeout: 30_000 })
  assert.equal(run.status, 0, run.stderr)
  const out = JSON.parse(run.stdout.trim().split('\n').pop()!) as { version: string, answers: Record<string, string>, uncaught: string[], called: number }
  assert.deepEqual(out.uncaught, [], `axios ${out.version}: no uncaught error from the signal cleanup`)
  assert.equal(out.called, 0, `axios ${out.version}: the function on Object.prototype is never called`)
  assert.deepEqual(out.answers, { data: 'ok', function: 'ok' }, `axios ${out.version}: the request itself still works`)
})

test('DEP-3 unreached (control) the agent never sends through axios', () => {
  // The agent: no file of src/ names axios, a network provider or an entrypoint (which builds one).
  const named = files(join(REPO, 'src'), '')
    .filter(f => /\baxios\b|getAxios|NetworkProvider|Entrypoint\b|networkProviders/.test(readFileSync(f, 'utf8')))
    .map(f => relative(REPO, f))
  assert.deepEqual(named, [], 'no file of src/ names axios, a network provider or an entrypoint')
  assert.match(readFileSync(join(REPO, 'src', 'util', 'http.ts'), 'utf8'), /await fetch\(url, \{/, 'the agent sends its JSON over HTTP with its own fetch')
  assert.match(readFileSync(join(REPO, 'src', 'chain', 'gateway.ts'), 'utf8'), /import \{[^}]*requestJson[^}]*\} from '\.\.\/util\/http\.ts'/, 'the chain is read through that helper')

  // sdk-core 16.1.0: two files require axios; the user agent helper uses only AxiosHeaders; only the two network
  // providers ask for axios to send, built by the entrypoints or by a caller.
  const sdkFiles = files(SDK_OUT, '.js')
  const src = (f: string) => readFileSync(f, 'utf8')
  const rel = (f: string) => relative(SDK_OUT, f).split('\\').join('/')
  assert.deepEqual(sdkFiles.filter(f => /require\("axios"\)/.test(src(f))).map(rel).sort(), ['core/utils.js', 'networkProviders/userAgent.js'])
  assert.deepEqual([...new Set(src(join(SDK_OUT, 'networkProviders', 'userAgent.js')).match(/axios_1\.\w+/g))], ['axios_1.AxiosHeaders'], 'the user agent helper builds headers and sends nothing')
  assert.deepEqual(sdkFiles.filter(f => /getAxios\(\)/.test(src(f)) && !/function getAxios\(\)/.test(src(f))).map(rel).sort(),
    ['networkProviders/apiNetworkProvider.js', 'networkProviders/proxyNetworkProvider.js'], 'only the network providers ask for axios')
  assert.deepEqual(sdkFiles.filter(f => /new \w*\.?(Api|Proxy)NetworkProvider\(/.test(src(f))).map(rel).sort(),
    ['entrypoints/entrypoints.js', 'networkProviders/apiNetworkProvider.js'], 'only the entrypoints and the API provider build a provider')
  const providers = sdkFiles.filter(f => /\/(networkProviders|entrypoints)\//.test(f.split('\\').join('/')))
  assert.deepEqual(providers.filter(f => /\b(adapter|signal)\b/.test(src(f))).map(rel), [], 'the providers name no adapter and no signal')

  // Should a provider ever send, Node would take axios's http adapter: the gadget sits in the fetch adapter.
  const axios = createRequire(join(SDK, 'package.json'))('axios') as { defaults: { adapter: unknown }, getAdapter: (a: unknown, c: unknown) => { name: string } }
  assert.equal(axios.getAdapter(axios.defaults.adapter, axios.defaults).name, 'http', 'axios picks its http adapter in Node')
})
