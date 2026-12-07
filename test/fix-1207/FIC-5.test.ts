// FIC-5 (low, the maintainers' release check; 7 Dec 2026): a run of `scripts/release/fresh-install-check.sh` refuses to
// start while a container of an earlier run is there ("a container named fox-fresh or fox-fresh-nosd exists", status 2),
// since a run that failed leaves its containers for a look. Its exit trap was already set: with no check failed it removed
// those very containers and the image. On 7 Dec the 26.04 run, started right after the 24.04 run had failed, removed
// what the 24.04 run had left. The refusal now comes before the trap and before the work folder: it removes nothing and
// leaves nothing behind. The release server's container of FIC-4 (fox-fresh-rel) is refused the same way.
// The script runs here as it is written, against a stand-in docker that lists one container of an earlier run.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const SCRIPT = join(import.meta.dirname, '..', '..', 'scripts/release/fresh-install-check.sh')

/** Runs the script while a container of that name is there: its status, what it printed, the docker calls and what it left. */
function runWith(name: string): { status: number | null; out: string; calls: string[]; left: string[] } {
  const dir = mkdtempSync(join(tmpdir(), 'fic5-'))
  try {
    const bin = join(dir, 'bin')
    const tmp = join(dir, 'tmp')
    for (const d of [bin, tmp]) mkdirSync(d)
    writeFileSync(join(bin, 'docker'), [
      '#!/usr/bin/env bash',
      'printf "%s\\n" "$*" >> "$FIC5_DIR/calls"',
      'case "$1" in',
      '  ps) printf "fl-halt-pg\\n%s\\n" "$FIC5_NAME" ;;',
      '  *) echo "unexpected: docker $*" >&2; exit 2 ;;',
      'esac',
    ].join('\n'))
    chmodSync(join(bin, 'docker'), 0o755)
    const r = spawnSync('bash', [SCRIPT], {
      env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, TMPDIR: tmp, FIC5_DIR: dir, FIC5_NAME: name, FRESH_UBUNTU: '24.04' },
      encoding: 'utf8',
      timeout: 30_000,
    })
    let calls: string[] = []
    try { calls = readFileSync(join(dir, 'calls'), 'utf8').trim().split('\n') } catch { /* no docker call */ }
    return { status: r.status, out: `${r.stdout}${r.stderr}`, calls, left: readdirSync(tmp) }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

for (const name of ['fox-fresh', 'fox-fresh-nosd', 'fox-fresh-rel']) {
  test(`FIC-5 a run refuses to start while ${name} of an earlier run is there and removes nothing`, () => {
    const r = runWith(name)
    assert.deepEqual(r.calls.filter(c => /^(rm|rmi|stop|kill)\b/.test(c)), [], 'no container and no image of the earlier run is removed')
    assert.equal(r.status, 2, r.out)
    assert.match(r.out, /exists: docker rm -f fox-fresh fox-fresh-nosd fox-fresh-rel/, 'it says what is there and how to remove it')
    assert.deepEqual(r.left, [], 'no work folder is left behind')
  })
}
