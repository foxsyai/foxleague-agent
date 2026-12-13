// The count_tokens measure of the hosted prompt (HOST-1's open point; the owner runs it, nothing else does):
//
//   ANTHROPIC_API_KEY=... node --disable-warning=ExperimentalWarning scripts/count-tokens.ts
//
// It asks Anthropic's count_tokens route (free of charge, rate-limited) how many tokens the hosted system block with the
// tools takes, and each request a hosted team sends: the busiest fixture plan (test/hosted/busy-team.ts), a quiet plan
// (test/fixtures.ts) and a chat message. It prints only names, bytes and token counts, with the bytes a token of each
// request: the size rules of the hosted request (src/hosted/request.ts) estimate 2.97.
//
// The key is read from ANTHROPIC_API_KEY only and passed to the client explicitly, with no other token and no saved
// sign-in: it is never printed, logged or written anywhere. Without it the script stops before any client exists.
// count_tokens is the only route it calls: no message is created.

import Anthropic from '@anthropic-ai/sdk'
import { countParams, countReport } from '../src/hosted/measure.ts'
import { renderHostedRequest } from '../src/hosted/request.ts'
import { renderHostedChat } from '../src/hosted/chat.ts'
import { renderDigest } from '../src/snapshot/digest.ts'
import { HOSTED } from '../src/hosted/constants.ts'
import { DEFAULT_SETTINGS } from '../src/store/settings.ts'
import { busyPlanInput } from '../test/hosted/busy-team.ts'
import { snapshot } from '../test/fixtures.ts'

const key = process.env.ANTHROPIC_API_KEY?.trim()
if (!key) {
  console.error('ANTHROPIC_API_KEY is not set: the measure asks Anthropic and reads it from the environment only (its value is never printed)')
  process.exit(1)
}
// Taken out of the environment once read: nothing later reads it from there.
delete process.env.ANTHROPIC_API_KEY

/** What the strategist adds after a plan request. */
const CALL = '\n\nCall submit_plan now.'

const busy = busyPlanInput()
const quiet = { ...busy, snapshot: snapshot(), settings: { ...DEFAULT_SETTINGS }, recent: [], watch: null }
const chatSnap = snapshot()
const requests = [
  { name: 'busiest plan (fixture)', text: `${renderHostedRequest(busy).text}${CALL}` },
  { name: 'quiet plan (fixture)', text: `${renderHostedRequest(quiet).text}${CALL}` },
  {
    name: 'chat message (fixture)',
    text: renderHostedChat({
      message: 'Play more casual games and keep the older cards rested before the cup.',
      strategy: quiet.settings.strategy,
      digest: renderDigest(chatSnap, { hosted: true, tickMinutes: HOSTED.tickMinutes }),
      recent: [{ from: 'player', text: 'How is the squad?' }, { from: 'manager', text: 'Fit and ready; two cards need rest.' }],
      own: { address: chatSnap.agent.address, userId: chatSnap.profile?.id ?? null },
    }),
  },
]

const client = new Anthropic({ apiKey: key, authToken: null, profile: null, maxRetries: 2, timeout: 60_000 })
const rows: { name: string; bytes: number; tokens: number }[] = []
for (const r of countParams(requests)) {
  try {
    const counted = await client.beta.messages.countTokens(r.params)
    rows.push({ name: r.name, bytes: r.bytes, tokens: counted.input_tokens })
  } catch (err) {
    // The status and the error's type only: nothing of the request or the client's settings.
    const status = err instanceof Anthropic.APIError ? `HTTP ${err.status ?? '?'}` : 'no answer'
    console.error(`${r.name}: count_tokens failed (${status}, ${err instanceof Error ? err.constructor.name : typeof err})`)
    process.exit(1)
  }
}
for (const line of countReport(rows)) console.log(line)
