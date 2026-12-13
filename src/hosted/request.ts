// The plan request of a team FoxLeague hosts (plan of 2026-12-12, sections 5.2 and 5.11, stream A-1). What goes to
// Anthropic names no wallet: the team's own address is "your team" and any other address a rival wrote into a name or
// a title is "a wallet". It holds no swap, no gas reserve and no setup budget (renderPlanRequest's hosted form), and
// FoxLeague's fixed settings (settings.ts).
//
// Its size keeps every plan on Haiku 5.5's cheaper card (a prompt of 100,000 tokens or fewer). The request's share is
// 30,000 tokens (edition.ts): the text of the manual pages that changed since the agents' copy fills only what the
// share leaves (the last page kept is cut on whole characters, a page that would keep under 500 characters is left
// out). A request over its share without any page is still sent while the whole prompt stays under 95,000 tokens.
// Above that the squad list is shortened (tier5-agent-11): the reserve cards go, weakest by synced total first, and one
// line says how many are left out, so a collector's team still gets its plan. The eleven and the bench always stay. A
// request still above 95,000 tokens without any reserve is never sent (HostedRequestTooLarge): no plan this tick, and
// the host says why.

import type { PlayerView } from '../snapshot/snapshot.ts'
import { TOOLS, renderPlanRequest, systemText, type PlanInput } from '../strategist/strategist.ts'
import { BYTES_PER_TOKEN, REQUEST_TOKENS_MAX } from '../strategist/edition.ts'
import { shapePages, type PageText } from '../strategist/page-text.ts'
import { cut } from '../util/text.ts'
import { fixedHosted } from './settings.ts'

/** The most tokens the whole prompt (system block, tools and request) may take: 5,000 under the card change. */
export const HARD_TOTAL_TOKENS = 95_000
/** The request's share, in bytes at 2.97 bytes a token. */
const SHARE_BYTES = Math.floor(REQUEST_TOKENS_MAX * BYTES_PER_TOKEN)
/** The shortest start of a changed page worth keeping. */
const MIN_PAGE_CHARS = 500
/** What the strategist adds after the request. */
const CALL = '\n\nCall submit_plan now.'

const bytes = (s: string) => Buffer.byteLength(s, 'utf8')
const tokensOf = (n: number) => Math.ceil(n / BYTES_PER_TOKEN)

let system: number | undefined
/** The tokens of the hosted system block and the tools, as the strategist sends them. */
export function systemTokens(): number {
  system ??= tokensOf(bytes(systemText({ hosted: true })) + bytes(JSON.stringify(TOOLS)))
  return system
}

/** A request that would take the prompt over HARD_TOTAL_TOKENS: never sent. */
export class HostedRequestTooLarge extends Error {}

export interface HostedRequest {
  text: string
  bytes: number
  /** Tokens of the whole prompt, estimated at 2.97 bytes a token. */
  totalTokens: number
  /** The changed pages whose text the request holds (the last one possibly cut). */
  pagesKept: number
  /** Over the request's share without any page: sent, and said to the Admin card. */
  overShare: boolean
  /** Reserve cards left out of the squad list to keep the prompt under HARD_TOTAL_TOKENS (0 when none). */
  cardsLeftOut: number
}

/**
 * Any MultiversX address, also a part of one a rival wrote (erd1 and at least 6 of its characters), in any case: an
 * address in capitals is valid bech32 too (privacy-9).
 */
const ANY_ADDRESS = /erd1[02-9ac-hj-np-z]{6,}/gi

/**
 * The text with the team's own address and its own user id as "your team", and any other address as "a wallet". The
 * user id leads to the wallet through FoxLeague's public data; the plan needs only to know a line is the team's.
 */
export function scrub(text: string, own: { address: string; userId: number | null }): string {
  // An address is letters and digits only; anything else would be read as a pattern.
  const address = own.address.replace(/[^0-9a-z]/gi, '')
  const named = address ? text.replace(new RegExp(address, 'gi'), 'your team') : text
  const unnamed = Number.isSafeInteger(own.userId) ? named.replace(new RegExp(`\\buser ${own.userId}\\b`, 'g'), 'your team') : named
  return unnamed.replace(ANY_ADDRESS, 'a wallet')
}

/** The hosted request of a plan input. Throws HostedRequestTooLarge when it may not be sent. */
export function renderHostedRequest(p: PlanInput): HostedRequest {
  const input: PlanInput = { ...p, settings: fixedHosted(p.settings), dryRun: false }
  const own = { address: p.snapshot.agent.address, userId: p.snapshot.profile?.id ?? null }
  const render = (pages: PageText[]): string => scrub(renderPlanRequest({ ...input, watchPages: pages }, { hosted: true }), own)
  let pages = shapePages(p.watchPages)
  let text = render(pages)
  while (bytes(text) > SHARE_BYTES && pages.length) {
    const without = pages.slice(0, -1)
    const textWithout = render(without)
    if (bytes(textWithout) > SHARE_BYTES) {
      pages = without
      text = textWithout
      continue
    }
    // The last page fits in part: the longest start of it that keeps the request within its share.
    const last = pages[pages.length - 1]!
    let lo = 0
    let hi = last.text.length
    while (hi - lo > 1) {
      const mid = (lo + hi) >>> 1
      if (bytes(render([...without, { ...last, text: cut(last.text, mid) }])) <= SHARE_BYTES) lo = mid
      else hi = mid
    }
    if (lo < MIN_PAGE_CHARS) {
      pages = without
      text = textWithout
    } else {
      pages = [...without, { ...last, text: cut(last.text, lo) }]
      text = render(pages)
    }
    break
  }
  const total = (t: string) => systemTokens() + tokensOf(bytes(t) + bytes(CALL))
  let cardsLeftOut = 0
  if (total(text) > HARD_TOTAL_TOKENS) {
    // Over the hard size: the most reserves, strongest first, that keep it under (the list shrinks as fewer are kept).
    const strength = (x: PlayerView) => (Number.isFinite(x.syncedTotal) ? x.syncedTotal : -Infinity)
    const reserves = p.snapshot.players.filter(x => x.role === 'reserve').sort((a, b) => strength(b) - strength(a) || a.nonce - b.nonce)
    const keeping = (k: number): string => {
      const kept = new Set(reserves.slice(0, k))
      const snapshot = { ...p.snapshot, players: p.snapshot.players.filter(x => x.role !== 'reserve' || kept.has(x)) }
      return scrub(renderPlanRequest({ ...input, snapshot, watchPages: pages }, { hosted: true, leftOut: reserves.slice(k) }), own)
    }
    let lo = 0
    let hi = reserves.length
    while (hi - lo > 1) {
      const mid = (lo + hi) >>> 1
      if (total(keeping(mid)) <= HARD_TOTAL_TOKENS) lo = mid
      else hi = mid
    }
    if (reserves.length) {
      text = keeping(lo)
      cardsLeftOut = reserves.length - lo
    }
  }
  const size = bytes(text)
  const totalTokens = total(text)
  if (totalTokens > HARD_TOTAL_TOKENS) {
    throw new HostedRequestTooLarge(`the plan request is ${size} bytes, about ${totalTokens} tokens with the system block${cardsLeftOut ? ` with every reserve card left out` : ''}, more than ${HARD_TOTAL_TOKENS}: not sent, no plan this tick`)
  }
  return { text, bytes: size, totalTokens, pagesKept: shapePages(pages).length, overShare: size > SHARE_BYTES, cardsLeftOut }
}
