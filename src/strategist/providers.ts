// The companies whose models can play, the one place where a key meets an address. Both speak the same Messages API,
// so both use the Anthropic SDK; everything else about them is kept apart here. A key is only ever sent to its own
// provider: the address is written out for both, so nothing in the environment can move one (the SDK reads
// ANTHROPIC_BASE_URL, ANTHROPIC_AUTH_TOKEN and ANTHROPIC_CUSTOM_HEADERS by itself), and a key that looks like the
// other provider's is refused before anything is sent.

import Anthropic from '@anthropic-ai/sdk'

export type Provider = 'anthropic' | 'deepseek'
export type AiKeys = { [P in Provider]?: string | undefined }

/** `models`: what the owner calls the provider's models. `env`: where its key is kept. `console`: where its account is looked after. */
export const PROVIDERS: Record<Provider, { name: string; models: string; env: 'ANTHROPIC_API_KEY' | 'DEEPSEEK_API_KEY'; baseURL: string; console: string }> = {
  anthropic: { name: 'Anthropic', models: 'Claude', env: 'ANTHROPIC_API_KEY', baseURL: 'https://api.anthropic.com', console: 'the Anthropic console' },
  deepseek: { name: 'DeepSeek', models: 'DeepSeek', env: 'DEEPSEEK_API_KEY', baseURL: 'https://api.deepseek.com/anthropic', console: 'platform.deepseek.com' },
}
const DEEPSEEK_ORIGIN = new URL(PROVIDERS.deepseek.baseURL).origin

/**
 * Why this provider cannot be asked: its key is not set, or the place of its key holds the other provider's. Null when
 * there is a key to use. Anthropic's keys begin with sk-ant-, DeepSeek's with sk- alone; a key of any other shape is
 * left to its provider to judge, as before.
 */
export function keyGap(provider: Provider, keys: AiKeys): string | null {
  const key = keys[provider]
  if (!key) return `no ${PROVIDERS[provider].env}`
  if (provider === 'deepseek' && key.startsWith('sk-ant-')) return 'DEEPSEEK_API_KEY holds an Anthropic key'
  if (provider === 'anthropic' && /^sk-(?!ant-)/.test(key)) return 'ANTHROPIC_API_KEY holds a key that is not an Anthropic one'
  return null
}

/**
 * The fetch of the DeepSeek client. The request the SDK built is not trusted to be clean (its headers can hold what the
 * environment adds for Anthropic), so only its method, body and signal go on: to DeepSeek's own address, with headers
 * written here and this key. A redirect is an error, because fetch would carry the key on to wherever it points.
 */
function deepseekFetch(apiKey: string): typeof fetch {
  return async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input)
    if (url.origin !== DEEPSEEK_ORIGIN) throw new Error(`a DeepSeek request was about to go to ${url.host}: nothing was sent`)
    const headers = { accept: 'application/json', 'content-type': 'application/json', 'anthropic-version': '2023-06-01', 'user-agent': 'foxleague-agent', 'x-api-key': apiKey }
    return fetch(url, { method: init?.method ?? 'GET', body: init?.body ?? null, signal: init?.signal ?? null, headers, redirect: 'error' })
  }
}

/**
 * The connection to one provider with that provider's key. For Anthropic it sends what it always sent: the address
 * written here is the SDK's own default, and a token in the environment (ANTHROPIC_AUTH_TOKEN, which DeepSeek's guide
 * for other tools has people fill with their DeepSeek key) does not ride along.
 */
export function aiClient(provider: Provider, keys: AiKeys, o: { maxRetries: number; timeout?: number }): Anthropic {
  const gap = keyGap(provider, keys)
  if (gap) throw new Error(`${gap}: nothing was sent to ${PROVIDERS[provider].name}`)
  const apiKey = keys[provider]!
  return new Anthropic({ apiKey, authToken: null, baseURL: PROVIDERS[provider].baseURL, ...o, ...(provider === 'deepseek' ? { fetch: deepseekFetch(apiKey) } : {}) })
}

/** An error's text without any AI key in it: the two in use as they are, and whatever else has their shape. */
export function redactKeys(text: string): string {
  let out = text
  for (const { env } of Object.values(PROVIDERS)) {
    const key = process.env[env]?.trim()
    if (key && key.length >= 8) out = out.replaceAll(key, 'sk-…')
  }
  return out.replace(/\bsk-[A-Za-z0-9_-]{12,}/g, 'sk-…')
}
