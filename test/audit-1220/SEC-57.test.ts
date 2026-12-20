// SEC-57 (audit 2026-12-20): get.ps1 took FOXAGENT_GET_URL and FOXAGENT_RELEASES over plain http from any host. The
// first is piped into bash inside Ubuntu and the second names the archive together with its checksum, so whoever sits
// on the network between the PC and that host ran code as the agent's Linux user. Safe: plain http only to this
// computer itself (127.0.0.1, localhost or [::1]), the rule of the updater (src/update/release.ts, checkUrl).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { REPO, tmp } from '../audit-1111/install-helpers.ts'

const ps = readFileSync(join(REPO, 'get.ps1'), 'utf8')

const TAKEN = [
  'https://example.org/fox/releases',
  'HTTPS://example.org/get.sh',
  'http://127.0.0.1:8765/get.sh',
  'http://127.0.0.1:8765',
  'http://localhost:8765/get.sh',
  'http://localhost',
  'http://[::1]:8765/get.sh',
]
const REFUSED = [
  'http://example.org/get.sh',
  'HTTP://example.org/get.sh',
  'http://192.168.1.20:8765/get.sh',
  // A host that only begins like this computer, and a login in front of another host.
  'http://127.0.0.1.example.org/get.sh',
  'http://localhost.example.org/get.sh',
  'http://localhost:8765@example.org/get.sh',
  'http://127.0.0.1@example.org/get.sh',
  'http://[::1].example.org/get.sh',
  'http://127.0.0.10/get.sh',
]

/** One function of get.ps1 as its text: from its line to the closing brace at the same indentation. */
function psFunction(name: string): string {
  const m = new RegExp(`^ {4}function ${name}\\b[^\\n]*\\n[\\s\\S]*?^ {4}\\}$`, 'm').exec(ps)
  assert.ok(m, `no function ${name} in get.ps1`)
  return m[0]
}

/** The address rule of get.ps1 read from its source: every pattern an address is held to ('...' with '' for a quote). */
function rule(): (url: string) => boolean {
  const body = psFunction('Get-FoxPassedEnv')
  const patterns = [...body.matchAll(/^\s*\$(webSafe|webHere) = (.+)$/gm)].map(m => {
    const text = [...m[2]!.matchAll(/'((?:[^']|'')*)'/g)].map(q => q[1]!.replaceAll("''", "'")).join('')
    return new RegExp(text, 'i') // -match ignores case
  })
  assert.ok(patterns.length >= 1, 'the patterns of an address were not found')
  return url => patterns.some(p => p.test(url))
}

test('SEC-57: get.ps1 takes plain http only from this computer itself, for get.sh and for the releases', () => {
  const ok = rule()
  for (const url of REFUSED) assert.equal(ok(url), false, `accepted: ${url}`)
  for (const url of TAKEN) assert.equal(ok(url), true, `refused: ${url}`)
})

const IMAGE = 'mcr.microsoft.com/powershell:latest'
const docker = (...args: string[]) => spawnSync('docker', args, { encoding: 'utf8', timeout: 60_000 })
const why = ((): string | false => {
  if (process.env.FOX_SKIP_DOCKER === '1') return 'FOX_SKIP_DOCKER=1'
  if (docker('version', '--format', '{{.Server.Version}}').status !== 0) return 'Docker is not on this machine'
  if (docker('image', 'inspect', '--format', '{{.Id}}', IMAGE).status !== 0) return `the image ${IMAGE} is not on this machine`
  return false
})()

test('SEC-57: the same in PowerShell itself, in a container', { skip: why }, () => {
  const dir = tmp('fox-ps-')
  const list = (urls: string[]) => `@(${urls.map(u => `'${u}'`).join(', ')})`
  writeFileSync(join(dir, 'check.ps1'), [
    'Set-StrictMode -Version Latest',
    "$ErrorActionPreference = 'Stop'",
    "$FoxGetUrl = 'https://example.org/default.sh'",
    psFunction('Get-FoxPassedEnv'),
    "foreach ($name in @('FOXAGENT_GET_URL', 'FOXAGENT_RELEASES')) {",
    `  foreach ($u in ${list(TAKEN)}) { $p = Get-FoxPassedEnv @{ $name = $u }; if ($p['Error'] -ne '') { "refused $name $u" } }`,
    `  foreach ($u in ${list(REFUSED)}) { $p = Get-FoxPassedEnv @{ $name = $u }; if ($p['Error'] -eq '') { "accepted $name $u" } }`,
    '}',
    "(Get-FoxPassedEnv @{ FOXAGENT_GET_URL = 'http://example.org/get.sh' })['Error']",
    "'done'",
  ].join('\n'))
  chmodSync(dir, 0o755) // read by the container's own user
  const r = spawnSync('docker', ['run', '--rm', '--network', 'none', '-v', `${dir}:/work:ro`, IMAGE, 'timeout', '60', 'pwsh', '-NoProfile', '-File', '/work/check.ps1'], { encoding: 'utf8', timeout: 120_000 })
  const out = `${r.stdout ?? ''}${r.stderr ?? ''}`.replace(/\x1b\[[0-9;?]*[a-zA-Z]/g, '')
  assert.deepEqual(out.split('\n').filter(l => /^(accepted|refused) /.test(l)), [], out)
  assert.match(out, /^FOXAGENT_GET_URL must be a web address that starts with https:\/\//m)
  assert.match(out, /^done$/m, out)
})
