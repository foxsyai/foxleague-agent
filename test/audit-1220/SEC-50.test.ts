// SEC-50 (audit 2026-12-20): two updates started from different processes (Update now and `./install.sh --update`)
// wrote the same file data/update/<archive>. The SHA-256 was computed on the bytes that came from the network, not on
// the file that is unpacked, and versions/update.lock was taken only after the download. A release source could let
// one process check the signed bytes while the other put its own into the file: they were unpacked and run.

import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { createServer, type ServerResponse } from 'node:http'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { gunzipSync, gzipSync } from 'node:zlib'
import { detectLayout, run, stage, type Runner } from '../../src/update/install.ts'
import { archiveName, downloadArchive } from '../../src/update/release.ts'
import { terminalUpdate } from '../../src/update/updater.ts'
import { buildRelease, codeTree, managedInstall, publish, serve, testKey, tmp, type BuiltRelease } from '../update-fixtures.ts'

const KEY = testKey()
const FOREIGN = '// not signed by anybody\n'

const until = async (ok: () => boolean, ms = 10_000): Promise<boolean> => {
  const end = Date.now() + ms
  while (!ok() && Date.now() < end) await new Promise(r => setTimeout(r, 10))
  return ok()
}

/** A signed 1.2.0 and an archive nobody signed, of exactly its size (a gzip header holds a field of any length). */
function releases(): { dir: string; good: BuiltRelease; foreign: Buffer } {
  const dir = tmp()
  const filler = Array.from({ length: 3000 }, (_, i) => `${i}:${Math.random()}`).join('\n')
  const good = buildRelease(dir, codeTree(tmp(), '1.2.0', { extra: { 'docs/filler.txt': filler } }), '1.2.0', KEY.privatePem)
  const bad = buildRelease(tmp(), codeTree(tmp(), '1.2.0', { extra: { 'src/service.ts': FOREIGN } }), '1.2.0', KEY.privatePem)
  const gz = gzipSync(gunzipSync(readFileSync(bad.archive)))
  const extra = good.manifest.size - gz.length - 2
  assert.ok(extra > 0 && extra < 65_536 && gz[3] === 0, 'the foreign archive can be brought to the signed size')
  const length = Buffer.alloc(2)
  length.writeUInt16LE(extra)
  const foreign = Buffer.concat([gz.subarray(0, 3), Buffer.from([4]), gz.subarray(4, 10), length, Buffer.alloc(extra), gz.subarray(10)])
  assert.equal(foreign.length, good.manifest.size)
  return { dir, good, foreign }
}

const downloads = (root: string): string[] => (existsSync(join(root, 'data', 'update')) ? readdirSync(join(root, 'data', 'update')) : [])
const service = (root: string): string => readFileSync(join(root, 'versions', 'v1.2.0', 'src', 'service.ts'), 'utf8')

test('SEC-50: of two updates from different processes one downloads and the other is refused, so a source cannot swap the checked archive', async () => {
  const { dir, good, foreign } = releases()
  const site = publish(tmp(), [{ dir, version: '1.2.0' }], '1.2.0')
  const inst = managedInstall('1.1.0')
  // The source: the first to ask for the archive gets every signed byte, the second the foreign ones; both answers
  // stay open until the test ends them.
  const asked: ServerResponse[] = []
  const server = createServer((req, res) => {
    const path = new URL(req.url ?? '/', 'http://x').pathname
    if (!path.endsWith(archiveName('1.2.0'))) return void res.end(readFileSync(join(site, path)))
    asked.push(res)
    res.writeHead(200)
    res.write(asked.length === 1 ? readFileSync(good.archive) : foreign)
  })
  await new Promise<void>(done => server.listen(0, '127.0.0.1', done))
  const source = `http://127.0.0.1:${(server.address() as { port: number }).port}`
  // terminalUpdate keeps nothing in memory between two calls: two of them share only the disk, as two processes do.
  const update = (): Promise<string | null> =>
    terminalUpdate({ layout: detectLayout(inst.code), installed: '1.1.0', keys: [KEY.publicPem], source, dataDir: join(inst.root, 'data'), say: () => undefined })
  const written = (): boolean => downloads(inst.root).some(f => statSync(join(inst.root, 'data', 'update', f)).size === good.manifest.size)
  try {
    const first = update()
    assert.ok(await until(() => asked.length === 1 && written()), 'the first download is on the disk')
    const second = update().then(v => v, (err: Error) => err)
    const refused = await Promise.race([second, until(() => asked.length === 2).then(() => null)])
    if (refused === null) await new Promise(r => setTimeout(r, 300)) // the foreign bytes reach the file
    asked[0]!.end()
    assert.equal(await first, '1.2.0')
    assert.equal(service(inst.root), '// release 1.2.0\n', 'the release in place is the one that was signed')
    assert.ok(refused instanceof Error && /another update is being installed right now/.test(refused.message), `the second update is refused before it downloads: ${refused}`)
    assert.equal(asked.length, 1, 'the archive was asked for once')
    assert.deepEqual(downloads(inst.root), [], 'no download is left behind')
    assert.equal(existsSync(join(inst.root, 'versions', 'update.lock')), false, 'the lock is released')
  } finally {
    for (const res of asked) res.destroy()
    server.closeAllConnections()
    await new Promise<void>(done => server.close(() => done()))
  }
})

test('SEC-50: the archive is hashed on the disk right before it is unpacked: one that changed after its download is refused', async () => {
  const { good, foreign } = releases()
  const inst = managedInstall('1.1.0')
  // Changed at the last moment the old code looked at the file, between the two listings and the unpack.
  const swapped: Runner = async (cmd, args, o) => {
    const r = await run(cmd, args, o)
    if (args[0] === '-tvzf') writeFileSync(good.archive, foreign)
    return r
  }
  await assert.rejects(stage(detectLayout(inst.code), good.manifest, good.archive, { run: swapped }), /not the one that was signed/)
  assert.deepEqual(readdirSync(join(inst.root, 'versions')).sort(), ['active', 'v1.1.0'], 'nothing was unpacked and the lock is released')
})

test('SEC-50: a download goes only into a file it makes itself, never through a file or a link that is there', async () => {
  const { dir, good } = releases()
  const web = await serve(publish(tmp(), [{ dir, version: '1.2.0' }], '1.2.0'))
  try {
    const there = join(tmp(), 'a.tar.gz')
    writeFileSync(there, 'somebody else writes here')
    await assert.rejects(downloadArchive(web.base, good.manifest, there), /could not be written/)
    assert.equal(readFileSync(there, 'utf8'), 'somebody else writes here', 'the file is left as it was')
    const target = join(tmp(), 'target')
    const link = join(tmp(), 'b.tar.gz')
    symlinkSync(target, link)
    await assert.rejects(downloadArchive(web.base, good.manifest, link), /could not be written/)
    assert.equal(existsSync(target), false, 'nothing was written through the link')
  } finally {
    await web.close()
  }
})

test('SEC-50: what a killed update left in the download folder goes with the next update, and nothing stays after a refused one', async () => {
  const { dir, good, foreign } = releases()
  const site = publish(tmp(), [{ dir, version: '1.2.0' }], '1.2.0')
  const inst = managedInstall('1.1.0')
  const folder = join(inst.root, 'data', 'update')
  mkdirSync(folder, { recursive: true })
  writeFileSync(join(folder, archiveName('1.1.5')), 'cut short')
  const update = (source: string): Promise<string | null> =>
    terminalUpdate({ layout: detectLayout(inst.code), installed: '1.1.0', keys: [KEY.publicPem], source, dataDir: join(inst.root, 'data'), say: () => undefined })
  const tampered = await serve(site, { rewrite: p => (p.endsWith(archiveName('1.2.0')) ? { body: foreign } : undefined) })
  try {
    await assert.rejects(update(tampered.base), /SHA-256 differs/)
    assert.deepEqual(readdirSync(folder), [])
    assert.deepEqual(readdirSync(join(inst.root, 'versions')).sort(), ['active', 'v1.1.0'], 'and the lock is released')
  } finally {
    await tampered.close()
  }
  const web = await serve(site)
  try {
    assert.equal(await update(web.base), '1.2.0')
    assert.equal(service(inst.root), `// release ${good.manifest.version}\n`)
    assert.deepEqual(readdirSync(folder), [])
  } finally {
    await web.close()
  }
})

test('SEC-50: a disk that takes no more bytes in the middle of the download refuses the update, leaves no file and the agent runs on', () => {
  // A limit on the size of a file stands for the full disk: the write fails there (EFBIG) as it does on one (ENOSPC).
  const child = join(dirname(fileURLToPath(import.meta.url)), 'SEC-50-child.ts')
  const r = spawnSync('bash', ['-c', 'ulimit -f 64 && exec "$0" --disable-warning=ExperimentalWarning "$1"', process.execPath, child], { encoding: 'utf8', timeout: 60_000 })
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stdout, /^told: The update to 1\.2\.0 was not installed: the archive could not be written to the agent's folder \(EFBIG\)\. You run 1\.1\.0 as before\.$/m)
  assert.match(r.stdout, /^left: \[\]$/m)
  assert.match(r.stdout, /^versions: \["active","v1\.1\.0"\]$/m)
  assert.match(r.stdout, /^ALIVE$/m)
})
