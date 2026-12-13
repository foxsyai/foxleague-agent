// The count_tokens measure of the hosted prompt (HOST-1's open point): the requests scripts/count-tokens.ts asks
// Anthropic's free count_tokens route about, and the report it prints. Pure: nothing here holds a key or sends a
// request. The size rules of the hosted request (request.ts, edition.ts) estimate 2.97 bytes a token, measured on the
// system block alone; this measures the requests themselves.

import { TOOLS, systemText } from '../strategist/strategist.ts'
import { HOSTED } from './constants.ts'

/** The body of one count_tokens request: the hosted model, effort, system block and tools, as a plan sends them. */
export interface CountParams {
  model: string
  system: { type: 'text'; text: string }[]
  tools: typeof TOOLS
  messages: { role: 'user'; content: string }[]
  thinking: { type: 'adaptive' }
  output_config: { effort: typeof HOSTED.effort }
}

/** What the base is asked with: the shortest message, so its count is the system block and the tools. */
const BASE_MESSAGE = 'Hi'

/** The count requests: the base first (the system block and the tools), then each request named. */
export function countParams(requests: { name: string; text: string }[]): { name: string; bytes: number; params: CountParams }[] {
  const of = (content: string): CountParams => ({
    model: HOSTED.model,
    system: [{ type: 'text', text: systemText({ hosted: true }) }],
    tools: TOOLS,
    messages: [{ role: 'user', content }],
    thinking: { type: 'adaptive' },
    output_config: { effort: HOSTED.effort },
  })
  return [{ name: 'system block and tools', bytes: Buffer.byteLength(systemText({ hosted: true }), 'utf8') + Buffer.byteLength(JSON.stringify(TOOLS), 'utf8'), params: of(BASE_MESSAGE) }, ...requests.map(r => ({ name: r.name, bytes: Buffer.byteLength(r.text, 'utf8'), params: of(r.text) }))]
}

/** The lines printed: the base's tokens, then each request's bytes and tokens with its bytes a token over the base. */
export function countReport(rows: { name: string; bytes: number; tokens: number }[]): string[] {
  const [base, ...rest] = rows
  if (!base) return []
  return [
    `${base.name}: ${base.tokens} tokens`,
    ...rest.map(r => {
      const over = r.tokens - base.tokens
      return `${r.name}: ${r.bytes} bytes, ${r.tokens} tokens in all, ${over} over the base: ${over > 0 ? (r.bytes / over).toFixed(2) : 'n/a'} bytes a token`
    }),
  ]
}
