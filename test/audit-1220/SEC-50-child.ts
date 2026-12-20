// Child of SEC-50.test.ts: one Update now in a process that may write no file as large as the archive (ulimit -f), the
// way the service is a process of its own. The release is served from memory, so only the download meets the limit.
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { detectLayout } from '../../src/update/install.ts'
import { archiveName, manifestBytes, signManifest, type Manifest } from '../../src/update/release.ts'
import { Updater } from '../../src/update/updater.ts'
import { managedInstall, serve, testKey, tmp } from '../update-fixtures.ts'

const KEY = testKey()
const inst = managedInstall('1.1.0')
const body = Buffer.alloc(1024 * 1024, 7)
const manifest: Manifest = { name: 'foxleague-agent', version: '1.2.0', sha256: '0'.repeat(64), size: body.length, published: '2026-12-20T10:00:00Z', notes: 'New.' }
const bytes = manifestBytes(manifest)
const web = await serve(tmp(), {
  rewrite: p => ({ body: p.endsWith('release.json') ? bytes : p.endsWith('.sig') ? Buffer.from(signManifest(bytes, KEY.privatePem)) : p.endsWith(archiveName('1.2.0')) ? body : Buffer.from('?') }),
})
const said: string[] = []
const kv = new Map<string, string>()
const up = new Updater({
  layout: detectLayout(inst.code), installed: '1.1.0', keys: [KEY.publicPem], source: web.base, isServer: false, enabled: true,
  dataDir: join(inst.root, 'data'), kv: { get: k => kv.get(k) ?? null, set: (k, v) => void kv.set(k, v) },
  notify: t => void said.push(t), restart: async () => void said.push('RESTART'),
})
await up.begin('web UI, owner')
const end = Date.now() + 15_000
while (up.view().state !== 'idle' && !said.includes('RESTART') && Date.now() < end) await new Promise(r => setTimeout(r, 50))
console.log(`told: ${said.at(-1)}`)
console.log(`left: ${JSON.stringify(readdirSync(join(inst.root, 'data', 'update')))}`)
console.log(`versions: ${JSON.stringify(readdirSync(join(inst.root, 'versions')).sort())}`)
console.log(`active: ${readFileSync(join(inst.root, 'versions', 'active'), 'utf8').trim()}`)
console.log('ALIVE')
await web.close()
