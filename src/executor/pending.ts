// Payments that left the wallet but were not confirmed with FoxLeague yet (a shop confirm that answered
// tx_pending, a tournament seat whose POST /join failed). Confirmed again with the SAME transaction hash, never
// paid again: by the service's own timer about every minute (whatever the active hours, a pause, a retirement or
// the kill switch say, since a confirm signs and pays nothing) and at the start of every tick. FoxLeague's answer
// for a hash it knows is final at any age (used, refunded, already processed), so every row is asked once more
// whatever its age; a row is given up only when the answer is still not final (tx_pending, no answer, an answer of
// unknown meaning) after ABANDON_AFTER_MIN.

import type { Chain } from '../chain/gateway.ts'
import { shopPaymentMark } from '../chain/players.ts'
import { ApiRefusal, NotSent, type FoxLeague } from '../foxleague/api.ts'
import type { Store } from '../store/db.ts'
import { agentName } from '../names.ts'
import type { AgentWallet } from '../wallet/wallet.ts'
import { cut } from '../util/text.ts'
import { seatsText } from '../foxleague/stadiums.ts'

export interface PendingDeps {
  store: Store
  fox: Pick<FoxLeague, 'shopConfirm' | 'joinTournament'> & Partial<Pick<FoxLeague, 'buyRankedTicket' | 'buyMedicine' | 'bookStadium'>>
  /** Where a refund FoxLeague speaks of is proven (SEC-16). Without it no refund is: the payment keeps counting. */
  chain?: Pick<Chain, 'query'>
  /** Routine news (a payment confirmed after all). */
  notify: (text: string) => void
  /** A payment given up on: said at once (defaults to notify). */
  alert?: (text: string) => void
}

/**
 * Past FoxLeague's own 30-minute grace for an unconfirmed shop payment and its 5-minute refund sweep
 * (docs/FOXLEAGUE-INTEGRATION.md 12.1), so a payment it refunded is heard as refunded, not given up on first; well past
 * the 60-second pass in which its reconciler seats a paid wallet (10.4).
 */
export const ABANDON_AFTER_MIN = 60

/** A final answer for a shop payment's hash: used, refunded or held by FoxLeague's support team. */
export const SHOP_FINAL = /already processed|refunded|cannot be used/i
/**
 * FoxLeague's final refusal of a stadium booking (routes/divisions_stadiums.rs PAYMENT_COMES_BACK, at the end of each):
 * nothing was booked and its unconfirmed-payment net returns the price. Its other answers are SHOP_FINAL's or tx_pending.
 */
const STADIUM_REFUSED = /If you paid for it, the payment comes back to your wallet automatically\.$/i
/** Of those, the one for a payment that bought its product. Every other one means the whole payment comes back. */
const SHOP_USED = /already processed/i

/**
 * FoxLeague's own answer about an organizer payment's hash or its create, at the start of a create refusal (shop.rs
 * record_organizer_payment_locked and the payment gates before it; tournaments.rs for a creation still pending on
 * chain). A create refusal can quote another player's title (a time slot clash, tournament_slots.rs): a word inside
 * it is no answer about the payment, so SHOP_FINAL is read only after these openings (MON-U7, rule 6). Also the two
 * answers of shop.rs verify_organizer_payment when the amount paid is not the one the create computes (its fee setting
 * saved between the quote and the create): "Transaction paid {paid} but this tournament needs {amount} FOXSY." and
 * "Payment ({paid} FOXSY) is less than required ({expected} FOXSY)", each with its refund's words after it (R2M-1).
 */
export const ORGANIZER_HASH_ANSWER = /^(?:Transaction already processed|This payment |This transaction was already used|Our support team is handling this payment|Organizer payments are not in force|Transaction paid |Payment \()/i
export const CREATE_STILL_PENDING = /^On-chain tournament creation could not be confirmed yet/i

/**
 * FoxLeague's answer to a wallet that holds the seat (tournaments.rs join_seated_before_status), at the start of its
 * refusal: a join refusal can quote another player's title, so the same words inside it are no seat (audit 2026-12-20, SEC-11).
 */
export const JOIN_SEATED = /^You are already in this tournament\b/i

/**
 * A final answer for a seat's hash: seated, used, refunded, or the tournament closed (a paid entry is refunded). Read
 * only at the start of FoxLeague's own answers (docs/FOXLEAGUE-INTEGRATION.md 10.4): a refusal can quote another
 * player's title, and a word inside it is no answer about the payment (audit 2026-12-20, SEC-12).
 */
// "Do NOT pay again" is not final: the entry is verified but the seat not recorded yet (tournaments.rs; OPEN-6).
const JOIN_FINAL = /^(?:You are already in this tournament|You already have an active 1v1|Tournament is not open for registration|Transaction was rejected on chain .*refunded|This entry payment was (?:already used|refunded))/i

/**
 * "Registration deadline has passed": final too, but only as the answer to the ask that carried the payment's hash.
 * FoxLeague's deadline gate (tournaments.rs join_tournament: refund_failed_join(.., join_hash(&req), "deadline_passed")
 * before the refusal) refunds the entry in that same request, or logs it for its orphan reconcile when the refund
 * itself fails; without a hash it refunds nothing (refund_failed_join_with returns at once). The deadline cannot
 * un-pass, so the seat is settled; the ledger row keeps counting until the refund checks see the entry gone
 * (audit 2026-11-11, EDGE-5).
 */
const JOIN_DEADLINE_PASSED = /^Registration deadline has passed/i

/** A shop purchase as the executor keeps it with its payment (the pending row's payload). */
export interface ShopOrder { product: string; player_nonces?: number[]; quantity?: number; tournament_id?: number; tournament_match_id?: string; seats?: number }

const isStadium = (payload: unknown): boolean => (payload as Partial<ShopOrder> | null)?.product === 'stadium'

/**
 * A shop payment that bought its product is done, but a booked stadium's price still comes back, whole, when its match is
 * not played: the players contract's mark says which (open until the match is played, then used or refunded), so it is
 * asked about like a payment on its way back (refunds.ts).
 */
export function settleBought(store: Store, hash: string, payload: unknown): void {
  store.resolvePending(hash, isStadium(payload) ? 'refund_due' : 'done')
}

/**
 * Confirms a settled shop payment with FoxLeague and answers its words. Medicine has a route of its own
 * (POST /api/shop/medicine; /shop/confirm refuses the product): one card, `quantity` days. So does a home stadium
 * (POST /api/stadiums/book): one match, its seats.
 */
export async function confirmShop(fox: PendingDeps['fox'], wallet: AgentWallet, order: ShopOrder & { tx_hash: string }): Promise<string> {
  if (order.product === 'stadium') {
    if (!fox.bookStadium) throw new Error('no stadium booking in this client')
    if (typeof order.tournament_match_id !== 'string' || typeof order.seats !== 'number') throw new Error('a stadium payment without its match or its seats')
    const r = await fox.bookStadium(wallet, { tx_hash: order.tx_hash, bookings: [{ tournament_match_id: order.tournament_match_id, seats: order.seats }] })
    // Numbers only, as below: no raw server text in the activity log.
    return `a home stadium of ${seatsText(order.seats)} seats booked${typeof r?.total_foxsy === 'number' && Number.isFinite(r.total_foxsy) ? ` for ${r.total_foxsy} FOXSY` : ''}; the price comes back if the match is not played`
  }
  if (order.product !== 'medicine') return (await fox.shopConfirm(wallet, order)).message
  if (!fox.buyMedicine) throw new Error('no medicine confirm in this client')
  const nonce = order.player_nonces?.[0]
  if (typeof nonce !== 'number' || typeof order.quantity !== 'number') throw new Error('a medicine payment without its card or its days')
  const r = await fox.buyMedicine(wallet, { player_nonce: nonce, days: order.quantity, tx_hash: order.tx_hash })
  // Numbers and a parsed time only: no raw server text in the activity log.
  const end = Date.parse(String(r?.injured_until))
  return `${order.quantity} day${order.quantity === 1 ? '' : 's'} of medicine for #${nonce}: ${Number.isFinite(end) ? `injured until ${new Date(end).toISOString().slice(0, 16)} UTC now` : 'its new end could not be read'}`
}

/** Credits the FOXSY row (shop:<product>) booked for this payment, once its refund is proven; true when one was still counting. */
export function creditShopPayment(store: Store, agentIndex: number, hash: string): boolean {
  let credited = false
  for (const r of store.openSpend(agentIndex, 'shop:', false)) {
    if (r.txHash !== hash || !/^shop:[a-z_]+$/.test(r.action)) continue
    store.creditSpend(r.id)
    credited = true
  }
  return credited
}

/**
 * Whether the mark `02` can prove that this payment came back whole. The mark says no amount: the part of a condition
 * recovery FoxLeague did not apply and an organizer's deposit given back without the private fee come back under it too
 * (docs/FOXLEAGUE-INTEGRATION.md 12.1), so such a payment keeps counting whatever the mark (review of PR #134, R134A-1 and
 * R134A-1b). An organizer payment is whole only when FoxLeague's quote at the payment owed no private fee (`private_fee`
 * 0 in its row); a row without it is not. A stadium payment is for one match, so it comes back whole or not at all. `kind`
 * and `payload` as the pending row keeps them.
 */
export function refundedWhole(kind: string, payload: unknown): boolean {
  if (kind === 'ranked_ticket') return true
  if (kind === 'shop') return (payload as Partial<ShopOrder> | null)?.product !== 'condition_recovery'
  if (kind === 'organizer_fee') return (payload as { private_fee?: unknown } | null)?.private_fee === 0
  return false
}

/**
 * What became of a shop payment on its way back (R134A-2): `credited` (the chain shows its refund and it stopped
 * counting now), `watching` (open or unread: asked about again at every tick) or `closed` (never asked about again: the
 * mark is 01, it is 02 with nothing of it still counting or the payment can come back in part; what still counts keeps counting).
 */
export type RefundState = 'credited' | 'watching' | 'closed'

/**
 * A shop payment on its way back stops counting once the players contract marks its hash refunded, never on FoxLeague's
 * word alone (audit 2026-12-20, SEC-16). Open or unread it keeps counting and is asked about again at every tick
 * (refunds.ts): FoxLeague can send the refund hours later. `used` never changes, so nothing is asked after it. One that
 * can come back in part (`whole` false, refundedWhole) is not asked about: it keeps counting.
 */
export async function creditShopRefund(store: Store, chain: Pick<Chain, 'query'> | undefined, agentIndex: number, hash: string, whole: boolean): Promise<RefundState> {
  if (!whole) {
    store.resolvePending(hash, 'done')
    return 'closed'
  }
  const mark = chain ? await shopPaymentMark(chain, hash).catch(() => null) : null
  if (mark !== 'refunded' && mark !== 'used') {
    store.resolvePending(hash, 'refund_due')
    return 'watching'
  }
  const credited = mark === 'refunded' && creditShopPayment(store, agentIndex, hash)
  store.resolvePending(hash, 'done')
  return credited ? 'credited' : 'closed'
}

/**
 * FoxLeague's final answer (SHOP_FINAL) for a shop payment: `used`, one that can come back in part (`whole` false) as
 * `part` (closed and still counting) and one coming back as what creditShopRefund made of it.
 */
export async function settleShopAnswer(store: Store, chain: Pick<Chain, 'query'> | undefined, agentIndex: number, hash: string, said: string, whole: boolean): Promise<'used' | 'part' | RefundState> {
  if (SHOP_USED.test(said)) {
    store.resolvePending(hash, 'done')
    return 'used'
  }
  if (!whole) {
    store.resolvePending(hash, 'done')
    return 'part'
  }
  return creditShopRefund(store, chain, agentIndex, hash, true)
}

/** The end of what the owner reads of a refund no longer looked for (R134A-2): true whether anything of it still counts. */
export const REFUND_CLOSED = 'the players contract shows no refund left to credit (it marks the payment used or nothing of it still counts), so it is not looked for again: whatever of it still counts keeps counting against the budget until its game day and its calendar month are over'

/** What the owner is told about a payment given up on: what is known, no promise FoxLeague did not make. */
function givenUp(agentIndex: number, p: { hash: string; kind: string; payload: unknown }, ageMin: number, last: string): string {
  const said = `FoxLeague's last answer, ${Math.round(ageMin)} minutes after the payment: "${cut(last, 200)}"`
  if (p.kind === 'shop' || p.kind === 'ranked_ticket') {
    const { product } = p.kind === 'shop' ? (p.payload as { product?: string }) : { product: 'ranked ticket' }
    return `${agentName(agentIndex)}: shop payment ${p.hash} was never confirmed (${product ?? 'unknown product'}). ${said}. FoxLeague returns a shop payment it did not deliver (by itself or through its support team); until the refund is seen its FOXSY keeps counting against the budget.`
  }
  const { tournamentId } = p.payload as { tournamentId?: number }
  return `${agentName(agentIndex)}: tournament seat payment ${p.hash} was never confirmed (T${tournamentId ?? '?'}). ${said}. FoxLeague may still seat the team from its paid entry or refund it; the seat keeps counting against the budget until the tournament shows which.`
}

export async function retryPendingPayments(d: PendingDeps, agentIndex: number, wallet: AgentWallet, now = Date.now()): Promise<void> {
  for (const p of d.store.pending(agentIndex)) {
    // No route confirms an organizer payment: only a create uses it (the executor). Past the window FoxLeague's net has
    // refunded one that stayed unused, and the next create may pay again.
    if (p.kind === 'organizer_fee') {
      if ((now - new Date(p.sentAt).getTime()) / 60_000 > ABANDON_AFTER_MIN) {
        d.store.resolvePending(p.hash, 'abandoned')
        ;(d.alert ?? d.notify)(`${agentName(agentIndex)}: organizer payment ${p.hash} was not used by a create. FoxLeague's unconfirmed-payment net refunds a payment that stays unused; it stays counted against the budget here.`)
      }
      continue
    }
    if (p.kind !== 'shop' && p.kind !== 'join' && p.kind !== 'ranked_ticket') continue
    const ageMin = (now - new Date(p.sentAt).getTime()) / 60_000
    let last: string
    // A seat's last ask carried the payment's hash (the second ask, after "Do NOT pay again", carries none).
    let askedWithHash = true
    try {
      if (p.kind === 'ranked_ticket') {
        if (!d.fox.buyRankedTicket) throw new Error('no ranked ticket confirm in this client')
        await d.fox.buyRankedTicket(wallet, p.hash)
        d.store.resolvePending(p.hash, 'done')
        d.notify(`${agentName(agentIndex)}: pending ranked ticket confirmed`)
      } else if (p.kind === 'shop') {
        // The row's hash is the payment's; rows kept before 2026-11-04 carry it in the payload too.
        const message = await confirmShop(d.fox, wallet, { ...(p.payload as ShopOrder), tx_hash: p.hash })
        settleBought(d.store, p.hash, p.payload)
        d.notify(`${agentName(agentIndex)}: pending shop payment confirmed: ${message}`)
      } else {
        const { tournamentId } = p.payload as { tournamentId: number }
        try {
          await d.fox.joinTournament(wallet, tournamentId, p.hash)
        } catch (err) {
          // The entry is verified and the seat not recorded yet: asked for without the hash, as FoxLeague's app does
          // (paidJoin.ts) and as payAndJoin does; a failure there leaves the row for the next pass (OPEN-6). A join never
          // sent (its sign-in failed) is no such answer, whatever its words (R135C-1).
          if (!(err instanceof ApiRefusal && !(err instanceof NotSent) && /Do NOT pay again/i.test(err.message))) throw err
          askedWithHash = false
          await d.fox.joinTournament(wallet, tournamentId)
        }
        d.store.resolvePending(p.hash, 'done')
        d.notify(`${agentName(agentIndex)}: paid seat in T${tournamentId} confirmed`)
      }
      continue
    } catch (err) {
      last = err instanceof Error ? err.message : String(err)
      // FoxLeague's tx_pending code: the payment is kept and may still be confirmed with this hash, whatever words
      // come with it (its timeout and retry texts say "refunded", "already" and "do not pay again" too).
      // No answer at all (a transport error, a TypeError) is not final either, nor a confirm never sent: its sign-in
      // failed (NotSent) and the words that come with it say nothing about the payment (R135C-1).
      const final = err instanceof ApiRefusal && !err.isTxPending && !(err instanceof NotSent)
      if (final && p.kind === 'shop' && isStadium(p.payload) && SHOP_USED.test(last)) {
        // The booking went in and its answer was lost: the stadium is booked.
        settleBought(d.store, p.hash, p.payload)
        continue
      }
      if (final && (p.kind === 'shop' || p.kind === 'ranked_ticket') && (SHOP_FINAL.test(last) || (isStadium(p.payload) && STADIUM_REFUSED.test(last)))) {
        // A refund the chain shows stops counting against the caps. The gas, booked in its own row, stays.
        const settled = await settleShopAnswer(d.store, d.chain, agentIndex, p.hash, last, refundedWhole(p.kind, p.payload))
        if (settled === 'credited') d.notify(`${agentName(agentIndex)}: shop payment ${p.hash} was refunded by FoxLeague; it no longer counts against the budget`)
        if (settled === 'watching') d.notify(`${agentName(agentIndex)}: FoxLeague says shop payment ${p.hash} comes back; it keeps counting against the budget until the players contract shows the refund`)
        if (settled === 'closed') d.notify(`${agentName(agentIndex)}: FoxLeague says shop payment ${p.hash} comes back, but ${REFUND_CLOSED}`)
        if (settled === 'part') d.notify(`${agentName(agentIndex)}: FoxLeague says shop payment ${p.hash} comes back. A condition recovery can come back in part and the players contract does not say how much, so it keeps counting against the budget until its game day and its calendar month are over`)
        continue
      }
      // "not open for registration": the tournament closed before the seat; FoxLeague refunds a paid entry (2026-10-07).
      // "deadline has passed": the registration closed before the seat; refunded in the request that carried the hash.
      if (final && p.kind === 'join' && (JOIN_FINAL.test(last) || (askedWithHash && JOIN_DEADLINE_PASSED.test(last)))) {
        d.store.resolvePending(p.hash, 'done')
        continue
      }
    }
    // Not final (tx_pending, no answer, an answer of unknown meaning): asked again next time, given up after the window.
    if (ageMin > ABANDON_AFTER_MIN) {
      // FoxLeague's net returns a shop payment nobody confirmed, whole and marked on the chain, so it is still looked for.
      // Not a condition recovery's: the part it did not apply comes back under the same mark.
      d.store.resolvePending(p.hash, refundedWhole(p.kind, p.payload) ? 'refund_due' : 'abandoned')
      ;(d.alert ?? d.notify)(givenUp(agentIndex, p, ageMin, last))
    }
  }
}
