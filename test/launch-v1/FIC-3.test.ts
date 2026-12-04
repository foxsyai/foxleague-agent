// FIC-3 (low, the release process; 4 Dec 2026, the check before v1.1.0): the fresh install check installs curl in its
// containers with `apt-get install` alone. The package lists come from the check's image; Docker builds that image
// from its cache: on 4 Dec they were 10 days old and the Ubuntu archive no longer held the curl they named, so curl
// did not install and every step after it failed (24.04 and 26.04 alike) although the code was right. The lines that
// install curl are run here as the script writes them, against a stand-in `docker` whose container has stale lists:
// its apt-get installs only after an apt-get update, as the real archive did.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const REPO = join(import.meta.dirname, '..', '..')
const script = readFileSync(join(REPO, 'scripts/release/fresh-install-check.sh'), 'utf8')

test('FIC-3 the fresh install check installs curl in its containers also when the image holds stale package lists', () => {
  const lines = script.split('\n').filter(l => /^\s*docker exec "\$C2?"/.test(l) && /apt-get install/.test(l) && /\bcurl\b/.test(l))
  assert.equal(lines.length, 2, `the script installs curl in its two containers:\n${lines.join('\n')}`)
  const dir = mkdtempSync(join(tmpdir(), 'fic3-'))
  try {
    const bin = join(dir, 'bin')
    const apt = join(dir, 'apt')
    mkdirSync(bin)
    mkdirSync(apt)
    // Inside "the container": apt-get as the archive answered with the image's old lists.
    writeFileSync(join(apt, 'apt-get'), [
      '#!/usr/bin/env bash',
      'case " $* " in',
      '  *" update "*) touch "$FIC3_STATE/$FIC3_C.lists"; exit 0 ;;',
      '  *" install "*" curl "*)',
      '    [ -e "$FIC3_STATE/$FIC3_C.lists" ] || { echo "E: Failed to fetch http://archive.ubuntu.com/ubuntu/pool/main/c/curl/curl_old.deb  404  Not Found" >&2; exit 100; }',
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
      execFileSync('bash', ['-c', `set -uo pipefail\nC=fox-fresh\nC2=fox-fresh-nosd\n${line}\nexit 0`], {
        env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, FIC3_STATE: dir },
        stdio: ['ignore', 'pipe', 'pipe'],
      })
    }
    for (const c of ['fox-fresh', 'fox-fresh-nosd']) assert.ok(existsSync(join(dir, `${c}.curl`)), `curl was installed in ${c}`)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
