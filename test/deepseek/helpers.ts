// Shared by the DeepSeek tests: a recorder in the place of the global fetch, so a test sees every request as it leaves
// the process (address, headers and the bytes of the body), and a service whose agents plan without FoxLeague or the
// chain. No test here reaches the network and every key is made up.

import { once } from 'node:events'
import { mkdtempSync, readFileSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import type { Config } from '../../src/config.ts'
import type { Service } from '../../src/service.ts'
import { Store } from '../../src/store/db.ts'
import { DEFAULT_SETTINGS } from '../../src/store/settings.ts'
import { budgetView } from '../../src/executor/budget.ts'
import type { PlanInput } from '../../src/strategist/strategist.ts'
import { setup, snapshot } from '../fixtures.ts'

/** Made-up keys, each with a mark of its own that no other text holds. */
export const CLAUDE_KEY = 'sk-ant-api03-claudemark-not-a-real-key-000000'
export const CLAUDE_KEY_2 = 'sk-ant-api03-claudemark-second-not-real-11111'
export const DEEP_KEY = 'sk-deepmark0000not0a0real0key0000'
export const DEEP_KEY_2 = 'sk-deepmark1111second0not0real111'

export const HAIKU = 'claude-haiku-5-5'
export const SONNET = 'claude-sonnet-5-5'
export const OPUS = 'claude-opus-5-5'
export const FLASH = 'deepseek-flash'
export const PRO = 'deepseek-v4-pro'

export interface Sent {
  url: string
  host: string
  method: string
  headers: Record<string, string>
  body: string
  redirect: string | undefined
}
export type Answer = (sent: Sent, n: number) => Response | Promise<Response>
export interface Usage {
  input_tokens: number
  output_tokens: number
  cache_read_input_tokens?: number
  cache_creation_input_tokens?: number
}

const line = (event: object): string => `event: ${(event as { type: string }).type}\ndata: ${JSON.stringify(event)}\n\n`

/**
 * An answer as both APIs stream it: one submit_plan call, or one text. `cut`: the connection closes in the middle of
 * the call, before message_delta and message_stop; `after` is what the stream still holds then. `noReason`: the answer
 * ends in order but never says why it stopped. `stop`: the reason it gives instead of the usual one; `chop`: that many
 * characters are missing at the end of the call, as when a model is stopped in the middle of it.
 */
export function streamed(o: { model?: string; usage?: Usage; text?: string; summary?: string; actions?: unknown[]; cut?: boolean; noReason?: boolean; stop?: string; chop?: number; after?: string } = {}): Response {
  const usage = { cache_read_input_tokens: 0, cache_creation_input_tokens: 0, ...(o.usage ?? { input_tokens: 1000, output_tokens: 200 }) }
  const input = JSON.stringify({ summary: o.summary ?? 'nothing to do', actions: (o.actions ?? []).map(action => ({ action, reason: 'because' })) })
  const block = o.text !== undefined
    ? [{ type: 'content_block_start', index: 1, content_block: { type: 'text', text: '' } }, { type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text: o.text } }]
    : [{ type: 'content_block_start', index: 1, content_block: { type: 'tool_use', id: 't', name: 'submit_plan', input: {} } }, { type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: input.slice(0, input.length - (o.chop ?? (o.cut ? 2 : 0))) } }]
  const end = [
    { type: 'content_block_stop', index: 1 },
    ...(o.noReason ? [] : [{ type: 'message_delta', delta: { stop_reason: o.stop ?? (o.text !== undefined ? 'end_turn' : 'tool_use'), stop_sequence: null }, usage }]),
    { type: 'message_stop' },
  ]
  const events = [
    { type: 'message_start', message: { id: 'm', type: 'message', role: 'assistant', model: o.model ?? 'm', content: [], stop_reason: null, stop_sequence: null, usage: { ...usage, output_tokens: 1 } } },
    { type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '', signature: '' } },
    { type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: 'hm' } },
    { type: 'content_block_stop', index: 0 },
    ...block,
    ...(o.cut ? [] : end),
  ]
  return new Response(events.map(line).join('') + (o.after ?? ''), { status: 200, headers: { 'content-type': 'text/event-stream' } })
}

/** An error as the APIs answer it. */
export const refused = (status: number, message: string, type = 'invalid_request_error'): Response =>
  new Response(JSON.stringify({ type: 'error', error: { type, message } }), { status, headers: { 'content-type': 'application/json', 'retry-after-ms': '1' } })

/**
 * Runs `body` with the global fetch replaced by a recorder and with `env` set (undefined: removed), then puts both
 * back. The keys of the machine the tests run on are never used: they are removed unless `env` sets them. A request to
 * this computer (the dashboard of a test) goes through as it is.
 */
export async function wire<T>(answer: Answer, body: (sent: Sent[]) => Promise<T>, env: Record<string, string | undefined> = {}): Promise<T> {
  const sent: Sent[] = []
  const realFetch = globalThis.fetch
  const wanted: Record<string, string | undefined> = { ANTHROPIC_API_KEY: undefined, DEEPSEEK_API_KEY: undefined, ANTHROPIC_BASE_URL: undefined, ANTHROPIC_AUTH_TOKEN: undefined, ANTHROPIC_CUSTOM_HEADERS: undefined, AGENT_MODEL: undefined, AGENT_MODEL_EFFORT: undefined, ...env }
  const before = Object.fromEntries(Object.keys(wanted).map(k => [k, process.env[k]]))
  const set = (values: Record<string, string | undefined>): void => {
    for (const [k, v] of Object.entries(values)) {
      if (v === undefined) delete process.env[k]
      else process.env[k] = v
    }
  }
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input)
    if (new URL(url).hostname === '127.0.0.1') return realFetch(input, init)
    const one: Sent = { url, host: new URL(url).host, method: init?.method ?? 'GET', headers: Object.fromEntries(new Headers(init?.headers)), body: typeof init?.body === 'string' ? init.body : '', redirect: init?.redirect }
    sent.push(one)
    return answer(one, sent.length)
  }) as typeof fetch
  set(wanted)
  try {
    return await body(sent)
  } finally {
    globalThis.fetch = realFetch
    set(before)
  }
}

export function planInput(over: Partial<PlanInput> = {}): PlanInput {
  return { snapshot: snapshot(), settings: DEFAULT_SETTINGS, budget: budgetView(setup().store, 0, DEFAULT_SETTINGS, true, new Date(), 14), recent: [], dryRun: true, ...over }
}

export const WORDS = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about'

export function config(over: Partial<Config> & { deepseekApiKey?: string } = {}): Config {
  return {
    mnemonic: WORDS, dataDir: mkdtempSync(join(tmpdir(), 'foxagent-deepseek-')), gatewayUrl: 'http://127.0.0.1:9', apiUrl: 'http://127.0.0.1:9', foxleagueUrl: 'http://127.0.0.1:9',
    gatewayRps: 5, apiRps: 1, foxleagueRps: 5, anthropicApiKey: undefined, deepseekApiKey: undefined, model: HAIKU, telegramToken: undefined, telegramChatId: undefined,
    isServer: false, defaultDryRun: true, maxAgents: 12, ...over,
  } as Config
}

/** A service with `agents` agents that plan on the wire recorder: no schedule, no chain, no FoxLeague, no action carried out. */
export async function service(cfg: Config, o: { agents?: number; own?: Record<number, { aiModel?: string; aiEffort?: string }>; before?: (store: Store) => void } = {}) {
  const { Service } = await import('../../src/service.ts')
  if (o.before) {
    const first = new Store(cfg.dataDir)
    o.before(first)
    first.db.close()
  }
  const svc = new Service(cfg)
  ;(svc as unknown as { started: boolean }).started = true // as start() sets it: the cache rule reads the schedule (R128A-4)
  svc.ensureAgents()
  const agents = o.agents ?? 1
  for (let i = 1; i < agents; i++) svc.store.addAgent(i, svc.wallet(i).address)
  for (let i = 0; i < agents; i++) svc.store.updateSettings(i, { tickMinutes: 60, tickJitterMinutes: 10, ...(o.own?.[i] ?? {}) })
  const said: string[] = []
  const snaps: number[] = []
  Object.assign(svc as object, {
    schedule: () => undefined, notify: (t: string) => void said.push(t), report: () => undefined, inActiveHours: () => true,
    waitingForFunds: () => null, retryPending: async () => undefined, noticeInvitations: async () => undefined,
    snapshot: async (i: number) => (snaps.push(i), snapshot()), pause: async () => undefined,
  })
  ;(svc.executor as unknown as { run: unknown }).run = async (_a: unknown, _w: unknown, _s: unknown, actions: unknown[]) => actions.map(() => ({ status: 'dry_run', summary: 'DRY RUN ok' }))
  const shadows = async (): Promise<void> => void (await Promise.all([...(svc as unknown as { shadows: Map<string, Promise<void>> }).shadows.values()]))
  const tick = (i: number): Promise<string> => svc.tick(i, undefined, { scheduled: true })
  return { svc, said, snaps, tick, shadows }
}

/** The service's dashboard on a free port, with a signed-in session. */
export async function dashboard(svc: Service) {
  const { Sessions, hashPassword } = await import('../../src/web/auth.ts')
  const { startWeb } = await import('../../src/web/server.ts')
  const password = 'correct-horse-battery'
  const creds = { username: 'admin', passwordHash: hashPassword(password), secretKey: 'k'.repeat(64) }
  const server = startWeb(svc, creds, 0)
  if (!server.listening) await once(server, 'listening')
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  const sessions = new Sessions(creds.secretKey, creds.passwordHash)
  const cookie = sessions.issue('admin')
  const post = async (path: string, body: unknown): Promise<{ status: number; text: string }> => {
    const res = await fetch(`${url}${path}`, { method: 'POST', headers: { cookie: `foxagent_session=${cookie}`, origin: url, 'x-csrf-token': sessions.csrfFor(cookie), 'content-type': 'application/json' }, body: JSON.stringify(body) })
    return { status: res.status, text: await res.text() }
  }
  const get = async <T>(path: string): Promise<T> => (await (await fetch(`${url}${path}`, { headers: { cookie: `foxagent_session=${cookie}` } })).json()) as T
  return { server, password, post, get }
}

export const HTML = readFileSync(new URL('../../src/web/dashboard.html', import.meta.url), 'utf8')

/** Functions of the dashboard's script, taken from the page itself, the last one returned. `names`: what they read. */
export function pageFunctions<T>(functions: string[], names: Record<string, unknown>): T {
  const src = functions.map(name => {
    const found = HTML.match(new RegExp(`\\nfunction ${name}\\([^)]*\\) \\{[\\s\\S]*?\\n\\}`))?.[0]
    assert.ok(found, `the dashboard defines ${name}()`)
    return found
  })
  return new Function(...Object.keys(names), `${src.join('\n')}; return ${functions.at(-1)}`)(...Object.values(names)) as T
}
