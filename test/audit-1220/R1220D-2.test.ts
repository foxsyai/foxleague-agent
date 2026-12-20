// R1220D-2 (review of SEC-58, 2026-12-20): get.sh names FOXAGENT_ALLOW_UNKNOWN_KEY=1 "in front of bash" as the owner's
// word for a new release key (and since R1220D-6 for a damaged install). On Windows the owner pastes the PowerShell line,
// and get.ps1 handed get.sh a fixed list of switches without this one: set in the PowerShell window it never arrived, so
// after a key rotation the Windows line had no way through. get.ps1 now passes it on, held to 1 or 0.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { REPO, tmp } from '../audit-1111/install-helpers.ts'

const ps = readFileSync(join(REPO, 'get.ps1'), 'utf8')

function psFunction(name: string): string {
  const m = new RegExp(`^ {4}function ${name}\\b[^\\n]*\\n[\\s\\S]*?^ {4}\\}$`, 'm').exec(ps)
  assert.ok(m, `no function ${name} in get.ps1`)
  return m[0]
}

test('R1220D-2: get.ps1 reads FOXAGENT_ALLOW_UNKNOWN_KEY, passes it to get.sh and names it in its header', () => {
  assert.match(psFunction('Get-FoxEnvValues'), /FOXAGENT_ALLOW_UNKNOWN_KEY = \$env:FOXAGENT_ALLOW_UNKNOWN_KEY/)
  assert.match(psFunction('Get-FoxPassedEnv'), /foreach \(\$name in @\([^)]*'FOXAGENT_ALLOW_UNKNOWN_KEY'/)
  assert.match(psFunction('Get-FoxPassedEnv'), /FOXAGENT_ALLOW_UNKNOWN_KEY must be 1 or 0/)
  assert.match(ps.slice(0, 4000), /^#\s+FOXAGENT_ALLOW_UNKNOWN_KEY=1\s/m)
})

const IMAGE = 'mcr.microsoft.com/powershell:latest'
const docker = (...args: string[]) => spawnSync('docker', args, { encoding: 'utf8', timeout: 60_000 })
const why = ((): string | false => {
  if (process.env.FOX_SKIP_DOCKER === '1') return 'FOX_SKIP_DOCKER=1'
  if (docker('version', '--format', '{{.Server.Version}}').status !== 0) return 'Docker is not on this machine'
  if (docker('image', 'inspect', '--format', '{{.Id}}', IMAGE).status !== 0) return `the image ${IMAGE} is not on this machine`
  return false
})()

test('R1220D-2: the same in PowerShell itself, in a container', { skip: why }, () => {
  const dir = tmp('fox-ps-')
  writeFileSync(join(dir, 'check.ps1'), [
    'Set-StrictMode -Version Latest',
    "$ErrorActionPreference = 'Stop'",
    "$FoxGetUrl = 'https://example.org/get.sh'",
    psFunction('Get-FoxPassedEnv'), psFunction('Get-FoxInstallerCommand'), psFunction('Get-FoxEnvValues'),
    "$env:FOXAGENT_ALLOW_UNKNOWN_KEY = '1'",
    '$p = Get-FoxPassedEnv (Get-FoxEnvValues)',
    "'error: [' + $p['Error'] + ']'",
    "'command: ' + ((Get-FoxInstallerCommand $p) -join ' ')",
    "$env:FOXAGENT_ALLOW_UNKNOWN_KEY = 'yes; rm -rf ~'",
    "'bad: [' + (Get-FoxPassedEnv (Get-FoxEnvValues))['Error'] + ']'",
  ].join('\n'))
  chmodSync(dir, 0o755)
  const r = docker('run', '--rm', '--network', 'none', '-v', `${dir}:/work:ro`, IMAGE, 'timeout', '60', 'pwsh', '-NoProfile', '-File', '/work/check.ps1')
  const out = `${r.stdout}`.replace(/\x1b\[[0-9;?]*[a-zA-Z]/g, '')
  assert.equal(r.status, 0, `${out}\n${r.stderr}`)
  assert.match(out, /^error: \[\]$/m)
  assert.match(out, /^command: \/usr\/bin\/env .*FOXAGENT_ALLOW_UNKNOWN_KEY=1 /m, out)
  assert.match(out, /^bad: \[FOXAGENT_ALLOW_UNKNOWN_KEY must be 1 or 0\]$/m, out)
})
