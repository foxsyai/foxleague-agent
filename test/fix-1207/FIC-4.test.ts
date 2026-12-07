// FIC-4 (low, the maintainers' release check; 7 Dec 2026, the check before v1.1.1): `scripts/release/fresh-install-check.sh`
// served its releases from this machine, at the address Docker's bridge gives it (172.17.0.1). Since 7 Dec the
// maintainer's laptop runs ufw with its default deny incoming: the firewall dropped what the container sent to that
// address ("[UFW BLOCK] IN=docker0 ... DST=172.17.0.1"), curl gave up after 134 s, the installer never started and the run
// ended with 12 checks passed and 81 failed after 1 h 47 min, although the code was right. The releases now come from a
// container of the check on the same bridge (fox-fresh-rel), which Docker forwards to from container to container
// whatever this machine's firewall says; the run stops at once, with the reason, when its container cannot reach them.
// Step 2 of the script runs here as it is written, against a stand-in docker whose machine drops what a container sends it.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const REPO = join(import.meta.dirname, '..', '..')
const script = readFileSync(join(REPO, 'scripts/release/fresh-install-check.sh'), 'utf8')

/** The lines of step 2, from its heading up to the heading of step 3. */
function stepTwo(): string {
  const lines = script.split('\n')
  const from = lines.findIndex(l => /^say "2\. /.test(l))
  const to = lines.findIndex(l => /^say "3\. /.test(l))
  assert.ok(from > 0 && to > from, 'the script has its steps 2 and 3')
  return lines.slice(from, to).join('\n')
}

/** The names and the port the script sets at its top (C, C2, CR, the port, the image of the release server). */
const settings = script.split('\n').filter(l => /^(C|C2|CR|HOST_PORT|REL_PORT|SERVE_IMAGE)=/.test(l)).join('\n')

type Bridge = 'open' | 'closed'

/** Runs step 2 against the stand-in docker: its status, what it printed, the docker calls and the line given to the installer. */
function runStepTwo(bridge: Bridge): { status: number | null; out: string; calls: string[]; line: string; work: string } {
  const dir = mkdtempSync(join(tmpdir(), 'fic4-'))
  try {
    const bin = join(dir, 'bin')
    const work = join(dir, 'work')
    for (const d of [bin, work, join(work, 'logs'), join(work, 'tools'), join(work, 'rel', 'site')]) mkdirSync(d, { recursive: true })
    // This machine is the bridge's gateway, 172.17.0.1, behind a firewall that drops what a container sends to it. A
    // container of the check started on the bridge gets 172.17.0.9; it answers the others when the bridge is open.
    writeFileSync(join(bin, 'docker'), [
      '#!/usr/bin/env bash',
      'printf "%s\\n" "$*" >> "$FIC4_DIR/calls"',
      'case "$1" in',
      '  network) echo 172.17.0.1 ;;',
      '  run) touch "$FIC4_DIR/rel"; echo 0123abcd ;;',
      '  inspect) [ -e "$FIC4_DIR/rel" ] && echo 172.17.0.9 ;;',
      '  exec)',
      '    ip=${@: -2:1}',
      '    if [ "$ip" = 172.17.0.9 ] && [ -e "$FIC4_DIR/rel" ] && [ "$FIC4_BRIDGE" = open ]; then printf "HTTP/1.1 200 OK\\r\\n"; exit 0; fi',
      '    exit 124 ;;',
      '  rm | logs) ;;',
      '  *) echo "unexpected: docker $*" >&2; exit 2 ;;',
      'esac',
    ].join('\n'))
    chmodSync(join(bin, 'docker'), 0o755)
    const harness = [
      'set -uo pipefail',
      'CR=fox-fresh-rel; REL_PORT=8765; HOST_PORT=8765; SERVE_IMAGE=node:22-slim',
      settings,
      'WORK=$1; LOGS=$WORK/logs; TOOLS=$WORK/tools',
      'say() { :; }',
      'mkrel() { :; }',
      'until_ok() { shift; "$@" >/dev/null 2>&1; } # one try: the stand-in answers at once',
      stepTwo(),
      'printf "LINE=%s\\n" "$LINE"',
    ].join('\n')
    const r = spawnSync('bash', ['-c', harness, '_', work], {
      env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, FIC4_DIR: dir, FIC4_BRIDGE: bridge },
      encoding: 'utf8',
      timeout: 30_000,
    })
    let calls: string[] = []
    try { calls = readFileSync(join(dir, 'calls'), 'utf8').trim().split('\n') } catch { /* no docker call */ }
    return { status: r.status, out: `${r.stdout}${r.stderr}`, calls, line: /^LINE=(.*)$/m.exec(r.stdout)?.[1] ?? '', work }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

test('FIC-4 the containers fetch the releases from a container of the check on the bridge, not from this machine behind its firewall', () => {
  const r = runStepTwo('open')
  assert.equal(r.status, 0, r.out)
  assert.match(r.line, /^curl -fsSL http:\/\/172\.17\.0\.9:8765\/get\.sh \| FOXAGENT_RELEASES=http:\/\/172\.17\.0\.9:8765 bash$/, 'the pasted line names the release container')
  assert.doesNotMatch(r.line, /172\.17\.0\.1\b/, 'never the address of this machine, which its firewall may close')
  const run = r.calls.find(c => /^run /.test(c)) ?? ''
  assert.match(run, /--name fox-fresh-rel\b/, 'the release server is a container of the check')
  assert.match(run, new RegExp(`-v ${r.work}/rel/site:\\S+:ro\\b`), 'it serves the release folder, read only, so a release published later is there at once')
  assert.doesNotMatch(run, /-p |--publish|--network host/, 'nothing on this machine is opened for it')
  assert.doesNotMatch(stepTwo(), /^\s*node\b/m, 'no server is started on this machine')
})

test('FIC-4 a run whose container cannot reach the release server stops before its first question, with the reason', () => {
  const r = runStepTwo('closed')
  assert.equal(r.status, 2, r.out)
  assert.match(r.out, /cannot reach the release server at http:\/\/172\.17\.0\.9:8765/)
  assert.equal(r.line, '', 'no line is pasted')
})
