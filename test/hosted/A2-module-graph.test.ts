// A-2 of the Tier 5 plan (2026-12-12): hosted mode never holds a key. FoxLeague runs the agent for the team and the
// player signs every payment in the browser (option B), so nothing hosted mode loads may read a recovery phrase, a key
// file or a key from the environment, sign anything, or build a swap. Checked on the import graph: every module under
// src/hosted, with the shared modules it plans with, and everything they load at run time (type-only imports are
// erased by Node and load nothing).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'

const SRC = resolve(import.meta.dirname, '../../src')

/** The shared modules hosted mode plans with: the strategist, the snapshot and its digest, the rules and the caps. */
export const HOSTED_SHARED = [
  'strategist/strategist.ts',
  'strategist/edition.ts',
  'snapshot/snapshot.ts',
  'snapshot/digest.ts',
  'executor/actions.ts',
  'executor/rules.ts',
  'executor/deadlines.ts',
  'executor/budget.ts',
  'executor/tx.ts',
  'store/settings.ts',
]

/** Folders whose every module holds or uses keys, or is the self-hosted install around them. */
const FORBIDDEN_DIRS: Record<string, string> = {
  'wallet/': 'the agent wallet: recovery phrase, key files, signing',
  'cex/': 'the exchange top-up with its API key',
  'setup/': 'key setup and the badge of a new team',
  'update/': 'the self-hosted updater and its signing keys',
  'telegram/': "the owner's bot with its token",
  'web/': "the owner's dashboard and its password",
}

/** Single modules that read keys, sign, or build swaps. */
const FORBIDDEN_FILES: Record<string, string> = {
  'config.ts': 'reads the recovery phrase and keys from the environment',
  'store/secrets.ts': 'the key file of a self-hosted install',
  'executor/executor.ts': 'signs and sends transactions',
  'executor/swap-tx.ts': 'swap transactions',
  'chain/xexchange.ts': 'swap quotes and swap data',
  'topup.ts': 'the exchange top-up',
  'service.ts': 'the self-hosted service with its wallets',
  'cli.ts': 'the self-hosted command line',
  'delete-agent.ts': 'deletes a self-hosted agent and its keys',
}

/** Names of @multiversx/sdk-core that hold a key or sign. Unsigned transactions (Address, Transaction) are allowed. */
const FORBIDDEN_SDK = ['Mnemonic', 'UserSecretKey', 'UserSigner', 'UserPem', 'UserWallet', 'UserPublicKey', 'TransactionComputer', 'MessageComputer', 'Message']

/** Every module under src/hosted. */
function hostedModules(): string[] {
  const dir = join(SRC, 'hosted')
  if (!existsSync(dir)) return []
  const out: string[] = []
  const walk = (d: string): void => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      if (e.isDirectory()) walk(join(d, e.name))
      else if (e.name.endsWith('.ts')) out.push(relative(SRC, join(d, e.name)))
    }
  }
  walk(dir)
  return out.sort()
}

interface Imported {
  spec: string
  names: string[]
}

/** The imports a module makes at run time: `import type` and specifier lists of types only load nothing. */
export function runtimeImports(source: string): Imported[] {
  // Comments out first, so a word in a comment is never taken for an import.
  const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
  const out: Imported[] = []
  const clause = /^\s*(import|export)\s+(type\s+)?([\w\s{},*$]*?)\s*from\s+['"]([^'"]+)['"]/gm
  for (const m of code.matchAll(clause)) {
    if (m[2]) continue
    const what = m[3]!.trim()
    const braced = /^\{([\s\S]*)\}$/.exec(what)
    if (braced) {
      const parts = braced[1]!.split(',').map(x => x.trim()).filter(Boolean)
      const values = parts.filter(p => !p.startsWith('type '))
      if (!values.length) continue
      out.push({ spec: m[4]!, names: values.map(p => p.split(/\s+as\s+/)[0]!.trim()) })
    } else {
      // A default or namespace import, or one mixing a default with a list: all of it loads.
      out.push({ spec: m[4]!, names: what.replace(/[{}]/g, ' ').split(/[\s,]+/).filter(x => x && x !== 'type' && x !== 'as') })
    }
  }
  for (const m of code.matchAll(/^\s*import\s+['"]([^'"]+)['"]/gm)) out.push({ spec: m[1]!, names: [] })
  for (const m of code.matchAll(/\bimport\(\s*['"]([^'"]+)['"]\s*\)/g)) out.push({ spec: m[1]!, names: ['*'] })
  return out
}

/** Every module reachable at run time from the start modules, with the module that first loaded it. */
function graph(starts: string[]): { modules: Map<string, string | null>; packages: { from: string; spec: string; names: string[] }[]; unresolved: string[] } {
  const modules = new Map<string, string | null>()
  const packages: { from: string; spec: string; names: string[] }[] = []
  const unresolved: string[] = []
  const todo: [string, string | null][] = starts.map(s => [s, null])
  while (todo.length) {
    const [file, parent] = todo.pop()!
    if (modules.has(file)) continue
    modules.set(file, parent)
    const path = join(SRC, file)
    if (!existsSync(path)) {
      unresolved.push(`${file} (from ${parent ?? 'the start list'})`)
      continue
    }
    for (const i of runtimeImports(readFileSync(path, 'utf8'))) {
      if (i.spec.startsWith('.')) todo.push([relative(SRC, resolve(dirname(path), i.spec)), file])
      else packages.push({ from: file, spec: i.spec, names: i.names })
    }
  }
  return { modules, packages, unresolved }
}

/** How a module was reached: start > ... > module. */
function chain(modules: Map<string, string | null>, file: string): string {
  const path = [file]
  for (let p = modules.get(file); p; p = modules.get(p)) path.unshift(p)
  return path.join(' > ')
}

test('A2-1 hosted mode loads no wallet, key, signing or swap module', () => {
  const starts = [...HOSTED_SHARED, ...hostedModules()]
  const { modules, packages, unresolved } = graph(starts)
  assert.deepEqual(unresolved, [], 'every import resolves to a module')
  const found: string[] = []
  for (const file of modules.keys()) {
    const dir = Object.keys(FORBIDDEN_DIRS).find(d => file.startsWith(d))
    if (dir) found.push(`${chain(modules, file)}: ${FORBIDDEN_DIRS[dir]}`)
    if (FORBIDDEN_FILES[file]) found.push(`${chain(modules, file)}: ${FORBIDDEN_FILES[file]}`)
  }
  for (const p of packages) {
    if (p.spec !== '@multiversx/sdk-core') continue
    const bad = p.names.filter(n => n === '*' || FORBIDDEN_SDK.includes(n))
    if (bad.length) found.push(`${chain(modules, p.from)} imports ${bad.join(', ')} from @multiversx/sdk-core`)
  }
  assert.deepEqual(found, [])
})

test('A2-1b the import reader sees what loads and skips what Node erases', () => {
  const src = [
    "import { a, type B } from './one.ts'",
    "import type { C } from './two.ts'",
    "import { type D, type E } from './three.ts'",
    "import * as ns from './four.ts'",
    "import {\n  f,\n  g as h,\n} from './five.ts'",
    "export { i } from './six.ts'",
    "// import { j } from './seven.ts'",
    "/* import { k } from './eight.ts' */",
    "const m = await import('./nine.ts')",
    "import './ten.ts'",
    "import { UserSigner } from '@multiversx/sdk-core'",
  ].join('\n')
  const got = runtimeImports(src).map(i => `${i.spec}:${i.names.join('+')}`).sort()
  assert.deepEqual(got, ['./five.ts:f+g', './four.ts:*+ns', './nine.ts:*', './one.ts:a', './six.ts:i', './ten.ts:', '@multiversx/sdk-core:UserSigner'].sort())
  // The modules the rule names exist, so a rename cannot empty the rule.
  for (const f of [...Object.keys(FORBIDDEN_FILES), ...HOSTED_SHARED]) assert.ok(existsSync(join(SRC, f)), `${f} exists`)
  for (const d of Object.keys(FORBIDDEN_DIRS)) assert.ok(existsSync(join(SRC, d)), `${d} exists`)
})
