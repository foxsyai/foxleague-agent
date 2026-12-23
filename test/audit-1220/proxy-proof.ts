// The proof nginx gives the dashboard (SEC-44), for the tests that stand in for nginx: the file deploy/bootstrap.sh makes,
// in a throwaway folder (removed by noProxy) and the header that nginx sends from it.
import { rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { tmp } from '../update-fixtures.ts'

export const PROOF = '0123456789abcdef'.repeat(4)
export const viaNginx = { 'x-foxagent-proxy': PROOF }

/** The folders behindNginx made since the last noProxy, which removes them (R134T-1). */
const made: string[] = []

/** A server behind nginx; with `content` null its nginx has no proof yet. Returns the path of the proof file. */
export function behindNginx(content: string | null = `proxy_set_header X-Foxagent-Proxy "${PROOF}";\n`): string {
  const file = join(tmp('fox-proof-'), 'nginx-proxy.conf')
  made.push(dirname(file))
  if (content !== null) writeFileSync(file, content)
  process.env.WEB_UI_TRUST_PROXY = '1'
  process.env.WEB_UI_PROXY_FILE = file
  return file
}

/** Back to no nginx with the proof folders made since the last call removed: call it once a test file is done with them. */
export function noProxy(): void {
  delete process.env.WEB_UI_TRUST_PROXY
  delete process.env.WEB_UI_PROXY_FILE
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true })
}
