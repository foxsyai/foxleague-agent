// pbkdf2 3.1.7 in the lockfile (7 Dec 2026). The dependency gate's first run (DEP-1) left three moderate advisories in
// what ships; this one has a fix in range: pbkdf2 3.1.6, through ed25519-hd-key 1.1.2 and its bip39 3.0.2
// (`"pbkdf2": "^3.0.9"`), holds GHSA-477h-4r7f-fvrx (moderate: its own JS code hashes a password longer than the
// digest's block on every iteration, a denial of service).
//   DEP-2            the lockfile names pbkdf2 3.1.7, the release that fixes it, with the registry's integrity and no
//                    install script;
//   DEP-2 vectors    (control, passes before and after) the installed pbkdf2 still gives the official BIP39 seeds,
//                    through its entry point and through lib/sync.js, the only code 3.1.7 changes, also for a phrase
//                    longer than the block (the case the fix is about);
//   DEP-2 unreached  (control) deriving an agent's wallet loads no pbkdf2 at all: sdk-core derives through bip39 3.1.0
//                    (@noble/hashes) and ed25519-hd-key never requires its bip39. The advisory is not reached; the
//                    update keeps the audit clean. test/wallet.test.ts pins the addresses the agent derives.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash, pbkdf2Sync } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'

const REPO = resolve(import.meta.dirname, '..', '..')
const LOCK = JSON.parse(readFileSync(join(REPO, 'package-lock.json'), 'utf8')) as { packages: Record<string, Record<string, unknown>> }

// The registry's integrity of pbkdf2 3.1.7 (`npm view pbkdf2@3.1.7 dist.integrity`), published by its maintainer.
const PBKDF2_317 = 'sha512-nS4mvFgVwUrecPTRdpdseM2fwpdfnX0/HibA8DgBRQtihUAzHQYJFU2l+OlEtiXtpqkrMvCPDwyXMUnASDt6Qw=='

// The official BIP39 test vectors (trezor/python-mnemonic vectors.json, passphrase "TREZOR"): the seed is PBKDF2 with
// HMAC-SHA512, 2048 rounds, 64 bytes, salt "mnemonic" + passphrase. The second phrase is 164 bytes, longer than
// SHA-512's block of 128.
const VECTORS = [
  {
    words: 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about',
    seed: 'c55257c360c07c72029aebc1b53c05ed0362ada38ead3e3e9efa3708e53495531f09a6987599d18264c1e1c92f2cf141630c7a3c4ab7c81b2f001698e7463b04',
  },
  {
    words: 'letter advice cage absurd amount doctor acoustic avoid letter advice cage absurd amount doctor acoustic avoid letter advice cage absurd amount doctor acoustic bless',
    seed: 'c0c519bd0e91a2ed54357d9d1ebef6f5af218a153624cf4f2da911a0ed8f7a09e2ef61af0aca007096df430022f7a2b6fb91661a9589097069720d015e4e982f',
  },
]

type Pbkdf2Sync = (password: Buffer, salt: Buffer, iterations: number, keylen: number, digest: string) => Buffer

/** pbkdf2 as bip39 3.0.2 resolves it, with the JS code under it (lib/sync.js) that Node only falls back to. */
function installedPbkdf2(): { entry: Pbkdf2Sync, js: Pbkdf2Sync, version: string } {
  const fromBip39 = createRequire(join(REPO, 'node_modules', 'ed25519-hd-key', 'node_modules', 'bip39', 'package.json'))
  const main = fromBip39.resolve('pbkdf2')
  const req = createRequire(main)
  return {
    entry: (req(main) as { pbkdf2Sync: Pbkdf2Sync }).pbkdf2Sync,
    js: req(join(dirname(main), 'lib', 'sync.js')) as Pbkdf2Sync,
    version: (req(join(dirname(main), 'package.json')) as { version: string }).version,
  }
}

test('DEP-2 the lockfile names pbkdf2 3.1.7 (GHSA-477h-4r7f-fvrx), with the registry\'s integrity and no install script', () => {
  const copies = Object.entries(LOCK.packages).filter(([path]) => /(^|\/)node_modules\/pbkdf2$/.test(path))
  assert.ok(copies.length >= 1, 'pbkdf2 is in the lockfile (through ed25519-hd-key and its bip39)')
  for (const [path, entry] of copies) {
    assert.equal(entry.version, '3.1.7', `${path} is 3.1.7`)
    assert.equal(entry.integrity, PBKDF2_317, `${path} carries the registry's integrity`)
    assert.equal(entry.resolved, 'https://registry.npmjs.org/pbkdf2/-/pbkdf2-3.1.7.tgz', `${path} comes from the registry`)
    assert.equal(entry.hasInstallScript, undefined, `${path} runs no install script`)
  }
  assert.equal(installedPbkdf2().version, '3.1.7', 'npm ci installed what the lockfile names')
})

test('DEP-2 vectors (control) pbkdf2 still gives the official BIP39 seeds, also through the code 3.1.7 changes', () => {
  const { entry, js } = installedPbkdf2()
  for (const { words, seed } of VECTORS) {
    const args = [Buffer.from(words.normalize('NFKD')), Buffer.from('mnemonicTREZOR'), 2048, 64, 'sha512'] as const
    assert.equal(pbkdf2Sync(...args).toString('hex'), seed, `Node's own crypto gives the vector (${Buffer.byteLength(words)} bytes)`)
    assert.equal(entry(...args).toString('hex'), seed, `pbkdf2Sync gives the vector (${Buffer.byteLength(words)} bytes)`)
    assert.equal(js(...args).toString('hex'), seed, `lib/sync.js gives the vector (${Buffer.byteLength(words)} bytes)`)
  }
  // A password longer than the block of each digest family (64 bytes for SHA-256, 128 for SHA-512): what 3.1.7 hashes
  // once before the rounds, as HMAC does with such a key, so the result must not move.
  const long = createHash('sha512').update('foxleague-agent').digest('hex').repeat(3)
  for (const digest of ['sha256', 'sha512']) {
    const args = [Buffer.from(long), Buffer.from('salt'), 1000, 32, digest] as const
    assert.equal(js(...args).toString('hex'), pbkdf2Sync(...args).toString('hex'), `lib/sync.js equals Node's crypto for ${digest} (${long.length} bytes)`)
  }
})

test('DEP-2 unreached (control) deriving an agent\'s wallet loads no pbkdf2', () => {
  const code = [
    `import { createRequire } from 'node:module'`,
    `const { deriveWallet } = await import(${JSON.stringify(join(REPO, 'src', 'wallet', 'wallet.ts'))})`,
    `const words = 'moral volcano peasant pass circle pen over picture flat shop clap goat never lyrics gather prepare woman film husband gravity behind test tiger improve'`,
    `const address = deriveWallet(words, 0).address`,
    `const loaded = Object.keys(createRequire(import.meta.url).cache)`,
    `console.log(JSON.stringify({ address, pbkdf2: loaded.filter(k => /[\\\\/]node_modules[\\\\/]pbkdf2[\\\\/]/.test(k)).length, sdk: loaded.some(k => k.includes('@multiversx')) }))`,
  ].join('\n')
  const run = spawnSync(process.execPath, ['--input-type=module', '-e', code], { cwd: REPO, encoding: 'utf8' })
  assert.equal(run.status, 0, run.stderr)
  const out = JSON.parse(run.stdout.trim().split('\n').pop()!) as { address: string, pbkdf2: number, sdk: boolean }
  assert.equal(out.address, 'erd1qyu5wthldzr8wx5c9ucg8kjagg0jfs53s8nr3zpz3hypefsdd8ssycr6th', 'the known address of the SDK test phrase')
  assert.ok(out.sdk, 'the SDK was loaded through require, so its modules are in the cache this reads')
  assert.equal(out.pbkdf2, 0, 'no pbkdf2 module was loaded')
})
