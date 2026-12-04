// FIC-3 (low, the release process; 4 Dec 2026, the check before v1.1.0): the fresh install check installs curl in its
// containers with `apt-get install` alone. The package lists come from the check's image; Docker builds that image
// from its cache: on 4 Dec they were 10 days old and the Ubuntu archive no longer held the curl they named, so curl
// did not install and every step after it failed (24.04 and 26.04 alike) although the code was right. The lines that
// install curl are run here as the script writes them, against a stand-in `docker` whose container has stale lists:
// its apt-get installs only after an apt-get update, as the real archive did.
// The agent review of PR #107: R107A-1 (low) an update that fails (a mirror in mid-sync answers "Hash Sum mismatch",
// status 100) skipped the install although the old lists could still install curl; R107A-2 apt's words went to
// /dev/null, so the next failure could not be read.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const REPO = join(import.meta.dirname, '..', '..')
const script = readFileSync(join(REPO, 'scripts/release/fresh-install-check.sh'), 'utf8')

type Mode = 'stale lists' | 'update fails'

/** Runs the script's lines that install curl against a stand-in docker; which containers got curl and what the logs hold. */
function runCurlLines(mode: Mode): { installed: string[]; logs: string } {
  const lines = script.split('\n').filter(l => /^\s*docker exec "\$C2?"/.test(l) && /apt-get install/.test(l) && /\bcurl\b/.test(l))
  assert.equal(lines.length, 2, `the script installs curl in its two containers:\n${lines.join('\n')}`)
  const dir = mkdtempSync(join(tmpdir(), 'fic3-'))
  try {
    const bin = join(dir, 'bin')
    const apt = join(dir, 'apt')
    const logs = join(dir, 'logs')
    for (const d of [bin, apt, logs]) mkdirSync(d)
    // Inside "the container": apt-get as the archive answered. With stale lists the install needs an update first;
    // when the update fails (a mirror in mid-sync) the old lists still hold the curl the archive has.
    writeFileSync(join(apt, 'apt-get'), [
      '#!/usr/bin/env bash',
      'case " $* " in',
      '  *" update "*)',
      '    if [ "$FIC3_MODE" = "update fails" ]; then echo "E: Failed to fetch http://archive.ubuntu.com/ubuntu/dists/noble/InRelease  Hash Sum mismatch" >&2; exit 100; fi',
      '    touch "$FIC3_STATE/$FIC3_C.lists"; exit 0 ;;',
      '  *" install "*" curl "*)',
      '    [ "$FIC3_MODE" = "update fails" ] || [ -e "$FIC3_STATE/$FIC3_C.lists" ] || { echo "E: Failed to fetch http://archive.ubuntu.com/ubuntu/pool/main/c/curl/curl_old.deb  404  Not Found" >&2; exit 100; }',
      '    touch "$FIC3_STATE/$FIC3_C.curl"; exit 0 ;;',
      'esac',
      'exit 0',
    ].join('\n'))
    // `docker exec NAME CMD...` runs CMD with that apt-get first on the PATH; any other docker command is not expected.
    writeFileSync(join(bin, 'docker'), [
      '#!/usr/bin/env bash',
      '[ "$1" = exec ] || { echo "unexpected: docker $*" >&2; exit 2; }',
      'export FIC3_C=$2; shift 2',
      `PATH=${JSON.stringify(apt)}:$PATH exec "$@"`,
    ].join('\n'))
    chmodSync(join(apt, 'apt-get'), 0o755)
    chmodSync(join(bin, 'docker'), 0o755)
    for (const line of lines) {
      execFileSync('bash', ['-c', `set -uo pipefail\nC=fox-fresh\nC2=fox-fresh-nosd\nLOGS=$1\n${line}\nexit 0`, '_', logs], {
        env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, FIC3_STATE: dir, FIC3_MODE: mode },
        stdio: ['ignore', 'pipe', 'pipe'],
      })
    }
    return {
      installed: ['fox-fresh', 'fox-fresh-nosd'].filter(c => existsSync(join(dir, `${c}.curl`))),
      logs: readdirSync(logs).map(f => readFileSync(join(logs, f), 'utf8')).join('\n'),
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

test('FIC-3 the fresh install check installs curl in its containers also when the image holds stale package lists', () => {
  assert.deepEqual(runCurlLines('stale lists').installed, ['fox-fresh', 'fox-fresh-nosd'], 'curl was installed in both containers')
})

test('R107A-1 an update that fails (a mirror in mid-sync) still lets the old lists install curl', () => {
  assert.deepEqual(runCurlLines('update fails').installed, ['fox-fresh', 'fox-fresh-nosd'], 'curl was installed in both containers')
})

test("R107A-2 apt's words are kept in the check's logs, so a failure can be read", () => {
  assert.match(runCurlLines('update fails').logs, /Hash Sum mismatch/)
})
