// The proof nginx gives the dashboard (SEC-44), for the tests that stand in for nginx: the file deploy/bootstrap.sh makes,
// in a throwaway folder, and the header that nginx sends from it.
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmp } from '../update-fixtures.ts'

export const PROOF = '0123456789abcdef'.repeat(4)
export const viaNginx = { 'x-foxagent-proxy': PROOF }

/** A server behind nginx; with `content` null its nginx has no proof yet. Returns the path of the proof file. */
export function behindNginx(content: string | null = `proxy_set_header X-Foxagent-Proxy "${PROOF}";\n`): string {
  const file = join(tmp('fox-proof-'), 'nginx-proxy.conf')
  if (content !== null) writeFileSync(file, content)
  process.env.WEB_UI_TRUST_PROXY = '1'
  process.env.WEB_UI_PROXY_FILE = file
  return file
}

export function noProxy(): void {
  delete process.env.WEB_UI_TRUST_PROXY
  delete process.env.WEB_UI_PROXY_FILE
}
