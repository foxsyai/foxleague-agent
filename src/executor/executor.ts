// The executor: the only code that builds, signs and sends. For each proposed action it checks
// the kill switch, the game rules, the per-action limits and the USD caps, builds the exact
// transaction the web app would, and then either simulates it (dry run: "would do X, cost Y") or
// signs, sends, waits for the real outcome and confirms with the backend (live).
//
// Live needs BOTH the platform in live mode (one switch for all agents) AND AGENT_LIVE_ENABLED=1 in the environment.

import { randomUUID } from 'node:crypto'
import { winChance } from '../snapshot/winchance.ts'
import { Address, Transaction, TransactionComputer } from '@multiversx/sdk-core'
import { MAINNET, type Config } from '../config.ts'
import { BroadcastRefused, HALT_REREAD_MS, METACHAIN, chainHalt, chainHaltCheck, type Chain, type PlainTx, type TxOutcome } from '../chain/gateway.ts'
import { quoteEgldForFoxsy } from '../chain/xexchange.ts'
import { ApiRefusal, NotSent, rivalStrength, type FoxLeague } from '../foxleague/api.ts'
import type { FusionPrepared, Tournament, TournamentDetail } from '../foxleague/types.ts'
import { banTimeLive, cardBansLive, fusionMode, levelsLive, organizerFeesLive } from '../foxleague/levels.ts'
import { disciplineOf, transferLockEnd, type AgentSnapshot } from '../snapshot/snapshot.ts'
import { CALENDAR_WINDOW_DAYS } from '../snapshot/calendar.ts'
import type { AgentRow, Store } from '../store/db.ts'
import { atomicToFloat, b64ToBigInt, decimalToAtomic, formatAtomic, u64Hex, wholeToAtomic } from '../util/encoding.ts'
import { sleep } from '../util/http.ts'
import { agentName } from '../names.ts'
import { shardOf, type AgentWallet } from '../wallet/wallet.ts'
import { createStartMs, describeAction, type Action, type PlannedAction } from './actions.ts'
import { budgetView, capRefusal, costUsd, gameDayKey, withoutRegistrationFees, type Prices } from './budget.ts'
import { CREATE_STILL_PENDING, JOIN_SEATED, ORGANIZER_HASH_ANSWER, REFUND_CLOSED, SHOP_FINAL, confirmShop, refundedWhole, settleBought, settleShopAnswer } from './pending.ts'
import { FUSION_UNASKED, MAX_UNANSWERED_PER_OPPONENT_WEEK, XP_BOOSTER_RENEW_HOURS, afterLeaving, checkAction, elevenChanges, elevenFor1v1, ownWaiting1v1s, type RulesContext, type Verdict } from './rules.ts'
import { oneVOnesThisWeek, ownCreationDeposits, ownCreations, readOpenTakers, targetedRecord, weeklyFreeAt } from './rivals.ts'
import { lastMatchStarts } from './match-starts.ts'
import { holdRefusal } from './hold.ts'
import {
  buildTransaction,
  claimRefundTx,
  joinTournamentTx,
  maxFeeAtomic,
  registerAndPayTx,
  shardOfPubkeyLastByte,
  shopPayTx,
  swapEgldTx,
  swapWegldTx,
  syncTx,
  toPlain,
  fusionTx,
  fusionMintTx,
  fusionMintBound,
  auctionBidTx,
  auctionListTx,
  auctionCancelTx,
  fusionWaiverTx,
  type TxSpec,
} from './tx.ts'
import { fusionCooldownQuote, fusionPoolCount, getAuction, RARITY_LEVEL } from '../chain/players.ts'

export type ResultStatus = 'dry_run' | 'refused' | 'confirmed' | 'failed' | 'unconfirmed' | 'error'

export interface ExecutionResult {
  action: Action
  reason: string
  status: ResultStatus
  summary: string
  costUsd: number
  txHash?: string
  /** A payment was signed and handed to the network or the relay: with an error, its outcome is unclear. */
  sent?: boolean
  /** FoxLeague's match servers stayed busy (BUSY-2): no match started, nothing lost and nothing unclear. */
  busy?: boolean
}

/**
 * A result the owner hears at once on Telegram: a payment signed and handed on whose outcome is unclear (an error after
 * it or not confirmed yet). FoxLeague's match servers staying busy after a ticket bought is not one (BUSY-2).
 */
export function urgentResult(r?: ExecutionResult): boolean {
  return Boolean(r && !r.busy && (r.txHash || r.sent) && (r.status === 'error' || r.status === 'unconfirmed'))
}

/**
 * FoxLeague runs at most 3 match simulations at once for the whole game (`match.sim_max_concurrent`): a start that finds
 * every slot busy waits up to 30 s there, then is refused with this text (its API description, POST /api/matches/play).
 * The start is pressed again after BUSY_PAUSE_MS, at most BUSY_RETRIES times (BUSY-1): a minute lets a running
 * simulation end. Nothing is paid again: a ticket bought before the first press stays for the next one.
 */
export const BUSY_RETRIES = 2
export const BUSY_PAUSE_MS = 60_000
const serversBusy = (err: unknown): boolean => err instanceof ApiRefusal && /^Servers are busy\b/.test(err.message)
const ordinal = (n: number): string => `${n}${n === 2 ? 'nd' : n === 3 ? 'rd' : 'th'}`

/** FoxLeague's match servers stayed busy or a stop came while the start waited for them: no match started (BUSY-2). */
class ServersBusy extends Error {
  readonly busy = true
}

export interface ExecutorDeps {
  cfg: Config
  chain: Chain
  fox: FoxLeague
  store: Store
  /** Every action's result as text; the result too, so a payment with an unclear outcome can be said at once. */
  notify?: (agentIndex: number, text: string, result?: ExecutionResult) => void
  /** The service is stopping (SIGTERM, a deploy): nothing more is signed; an action already sent finishes. */
  stopping?: () => boolean
  /**
   * The manual pages whose actions the owner's pause holds now (P-W7): the pages the agents' copy is behind on while the
   * owner chose to pause them, else none. Only the agents' own actions are held (hold.ts).
   */
  held?: () => readonly string[]
}

interface Built {
  txs: TxSpec[]
  /** EGLD (atomic) the transactions move as value (the swap). */
  egldValue: bigint
  /** WEGLD (atomic) a swap pays from the wallet's own WEGLD, at most. */
  wegldValue?: bigint
  /** Extra USD counted as spend beyond FOXSY and fees (the swap's pool fee). */
  extraUsd: number
  /** USD value of the EGLD or WEGLD a swap sends away, counted against the daily swap allowance. */
  swapUsd?: number
  notes: string[]
  /** A transaction not built yet whose gas is counted, never simulated or signed (a fusion FoxLeague has not prepared). */
  counted?: TxSpec[]
}

/** A live payment booked before it is signed: its spend rows, and whether it may have left the wallet. */
interface Booking {
  ids: number[]
  sent: boolean
  /** FoxLeague was asked to create or seat: a tournament, a 1v1 or a seat may exist from then on, whatever the answer. */
  reached?: boolean
  /** What a tournament's organizer pays apart from its seat: its own rows and its own transaction. */
  organizer?: Booking
}

/**
 * The HTTP statuses of the relay's own refusals that prove it did not broadcast (FoxLeague, routes/onboarding.rs
 * relay_registration; its app's RELAY_REFUSED_BEFORE_BROADCAST_STATUSES, frontend/src/lib/signingNonce.ts): every guard
 * before the broadcast answers 403 (G2 to G13, G16's nonce, G18's failed relay, already paid, not whitelisted, too
 * little FOXSY), 409 (G17: a relay of this wallet still in flight; G16: another transaction of the wallet waiting in
 * the pool; FoxLeague #717, mainnet since 2026-11-11), 429 (the rate limit) or 503 (the daily cap, no relayer, a fee it
 * cannot read). Its 500 is not among them: it is also what a failed broadcast answers ("could not be sent to the
 * network"), and a broadcast that failed for FoxLeague may still have reached the network. Its 400 (the wallet address)
 * stays on the careful side too (audit 2026-11-11, MONEY-3): an agent's own address never fails that check.
 */
const RELAY_REFUSED_BEFORE_BROADCAST = new Set([403, 409, 429, 503])

/** The actions whose rows say `untouched` when they end in an error before FoxLeague was asked or anything was signed. */
const REACH_TRACKED = new Set<Action['type']>(['create_tournament', 'create_challenge', 'join_tournament'])

/** The server's permission to sign at all: AGENT_LIVE_ENABLED=1 in its env. */
export function liveSigningAllowed(): boolean {
  const v = process.env.AGENT_LIVE_ENABLED?.trim().toLowerCase()
  return v === '1' || v === 'true'
}

/**
 * The shards every signature waits on besides the signing wallet's own (HALT, owner's rule after the MultiversX halt
 * of 17 Nov 2026): the metachain, which notarizes the blocks of every shard (a payment that crosses shards needs it
 * and so does the finality the executor waits for), and the shard of the contracts the agent pays, where each payment
 * executes (FoxLeague's players and tournaments contracts, xExchange's pair and its composable tasks contract: all on
 * shard 1 today). The wallet's own shard takes its nonce, its gas and the FOXSY it sends.
 */
const SIGNING_SHARDS = [METACHAIN, ...new Set([MAINNET.playersContract, MAINNET.tournamentsContract, MAINNET.composableTasks, MAINNET.foxsyWegldPair].map(shardOf))]

export class Executor {
  private readonly d: ExecutorDeps
  /** One action at a time per agent, whatever started it (a plan, Telegram /do, the web UI). */
  private readonly locks = new Map<number, Promise<void>>()

  constructor(deps: ExecutorDeps) {
    this.d = deps
  }

  get liveEnabled(): boolean {
    return liveSigningAllowed()
  }

  /** No action running or queued for any agent (a graceful stop waits for this, whatever started the action). */
  get idle(): boolean {
    return this.locks.size === 0
  }

  /** No action running or queued for this agent. */
  idleFor(index: number): boolean {
    return !this.locks.has(index)
  }

  /** Runs a plan in order; each action sees the local effect of the ones before it. */
  async run(agent: AgentRow, wallet: AgentWallet, snapshot: AgentSnapshot, plan: PlannedAction[]): Promise<ExecutionResult[]> {
    const snap = structuredClone(snapshot)
    const results: ExecutionResult[] = []
    for (const p of plan) {
      const r = await this.runOne(agent, wallet, snap, p)
      results.push(r)
      if (r.action.type === 'register' && r.status !== 'refused') break // the squad is unknown until it lands
    }
    return results
  }

  /** Serialized per agent, so the cap check and the booking of one action never interleave with another's. */
  runOne(agent: AgentRow, wallet: AgentWallet, snap: AgentSnapshot, planned: PlannedAction): Promise<ExecutionResult> {
    return this.exclusive(agent.index, () => this.runOneLocked(agent, wallet, snap, planned))
  }

  /**
   * Runs `fn` under the agent's lock, in turn with its actions: the pending-payment retry uses it, so a confirm of a
   * hash never runs while the action that sent it is still waiting for its outcome or confirming it.
   */
  async exclusive<T>(index: number, fn: () => Promise<T>): Promise<T> {
    const before = this.locks.get(index) ?? Promise.resolve()
    let release!: () => void
    const mine = new Promise<void>(r => (release = r))
    const tail = before.then(() => mine)
    this.locks.set(index, tail)
    await before
    try {
      return await fn()
    } finally {
      release()
      if (this.locks.get(index) === tail) this.locks.delete(index)
    }
  }

  private async runOneLocked(queued: AgentRow, wallet: AgentWallet, snap: AgentSnapshot, planned: PlannedAction): Promise<ExecutionResult> {
    const { store } = this.d
    const a = planned.action
    const desc = describeAction(a)
    // The row as it is now, after the lock: an action that waited behind another one uses the caps
    // the owner has set since, and stops if the mode changed while it waited.
    const fresh = store.agent(queued.index)
    const agent = fresh ?? queued
    const dry = agent.dryRun || !this.liveEnabled
    const logExtra: Record<string, unknown> = {}
    let booking: Booking | null = null
    // A create checked without FoxLeague's calendar (ORG-2): its note goes with FoxLeague's own refusal of a taken slot.
    let calendarNote = ''
    // What the rules noted about a join (the field check skipped for the owner's own one, OWNER-JOIN-2), for one that
    // throws after they let it through (R170A-1): the catch below ends its answer and its log line with it.
    let joinNotes: string[] = []
    // The registration fees booked before this registration, which stand for the same one fee (see the cap check).
    let earlierFees: { id: number; usd: number }[] = []
    /** Lets the earlier bookings go once this registration's own is kept (`kept`): never before, so one always stands. */
    const replaceEarlierFees = (kept: boolean): void => {
      if (kept) {
        for (const r of earlierFees) {
          try {
            store.replaceRegistrationFee(r.id)
          } catch {
            // conservative: a booking that cannot be let go only over-counts
          }
        }
      }
      earlierFees = []
    }
    const finish = (status: ResultStatus, summary: string, costUsdValue = 0, txHash?: string, detail?: unknown): ExecutionResult => {
      // An error before FoxLeague was asked to create or seat and before any signature (the kill switch, a pause or a
      // stop before the signature, a booking that failed) left nothing on FoxLeague, as a refusal (audit A1, 2026-10-23).
      const untouched = status === 'error' && REACH_TRACKED.has(a.type) && !booking?.sent && !booking?.reached
      // The organizer's payment counts: it may have left the wallet whatever became of the seat.
      const sent = booking?.sent || booking?.organizer?.sent
      // `sent`: the payment was signed and handed to the network, so with an error it may have landed (the bid limit reads it).
      // `untouched`: the 1v1 checks after a restart know that this error left no challenge and no seat.
      store.log({ agentIndex: agent.index, kind: a.type, status, summary, detail: { action: a, reason: planned.reason, ...logExtra, ...((detail as object) ?? {}), ...(sent ? { sent: true } : {}), ...(untouched ? { untouched: true } : {}) }, costUsd: costUsdValue || null, txHash })
      const busy = (detail as { busy?: boolean } | undefined)?.busy === true
      const result: ExecutionResult = { action: a, reason: planned.reason, status, summary, costUsd: costUsdValue, ...(txHash ? { txHash } : {}), ...(sent ? { sent: true } : {}), ...(busy ? { busy: true } : {}) }
      // A piece that went through stays in the activity log; Telegram hears the last one of its group, and any failure.
      const quietPiece = planned.piece && planned.piece.index < planned.piece.of && (status === 'confirmed' || status === 'dry_run')
      if (!quietPiece) this.d.notify?.(agent.index, formatResult(agent.index, result), result)
      return result
    }

    try {
      if (store.killSwitch) return finish('refused', `${desc}: kill switch is on`)
      // Pause stops the agent's own actions; the owner may still take a seat or stake back (the kill switch stops everything).
      const ownerLeave = a.type === 'leave_tournament' && planned.byOwner === true
      if (!fresh || (fresh.paused && !ownerLeave)) return finish('refused', `${desc}: the agent is paused`)
      if (fresh.dryRun !== queued.dryRun) return finish('refused', `${desc}: the mode changed to ${fresh.dryRun ? 'dry run' : 'live'} while this action waited; the next plan starts fresh`)
      if (wallet.address !== agent.address) return finish('refused', `${desc}: wallet does not match ${agentName(agent.index)}`)
      // The owner's pause of the actions whose rules FoxLeague changed (P-W7): the agents' own only. A join is judged
      // once its tournament is read (below), the rest before anything is asked.
      const held = planned.byOwner ? [] : (this.d.held?.() ?? [])
      const paused = a.type === 'join_tournament' ? null : holdRefusal(a, held)
      if (paused) return finish('refused', `${desc}: ${paused}`)

      const now = new Date()
      const ctx = await this.context(agent, wallet, snap, a, now, dry)
      if (a.type === 'join_tournament' && held.length) {
        // A 1v1 is a tournament of two teams; one whose size could not be read is held by either page.
        const size = ctx.tournament?.tournament?.max_teams
        const joinPaused = holdRefusal(a, held, typeof size === 'number' ? size === 2 : undefined)
        if (joinPaused) return finish('refused', `${desc}: ${joinPaused}`)
      }
      if (planned.piece) ctx.piece = { index: planned.piece.index, of: planned.piece.of }
      if (planned.byOwner) {
        ctx.byOwner = true
        // Kept with the row: a League + Knockout seat the owner took (Telegram /do) is the owner's to leave.
        logExtra.byOwner = true
      }
      if (ctx.opponent) {
        logExtra.opponentUserId = ctx.opponent.userId
        // The win chance this 1v1 was taken at, kept with its result to calibrate the estimate on real matches.
        logExtra.winChance = winChance({ myElo: snap.profile?.elo_rating ?? null, oppElo: ctx.opponent.elo, myStrength: elevenFor1v1(snap, now).strength || null, oppStrength: ctx.opponent.strength ?? null })
      }
      let verdict = checkAction(a, snap, ctx)
      if (!verdict.ok) return finish('refused', `${desc}: ${verdict.refusal}`)
      if (a.type === 'join_tournament') joinNotes = verdict.notes
      if (a.type === 'create_tournament') calendarNote = verdict.notes.find(n => n.startsWith("FoxLeague's calendar could not be read")) ?? ''
      // FoxLeague is asked about the name before the fee is paid: a taken name costs nothing.
      if (a.type === 'register') {
        const taken = await this.nameRefusal(wallet, a.team_name)
        if (taken) return finish('refused', `${desc}: ${taken}`)
      }

      const prices = this.valuationPrices(snap.prices)
      /** Builds what the verdict allows and holds it to the caps, the swap allowances and the wallet's EGLD: its cost, or why not. */
      const weigh = async (v: Verdict): Promise<{ refusal: string } | { built: Built; seat: TxSpec[]; fees: bigint; usd: number }> => {
        const built = await this.build(a, v, snap, wallet, prices, dry)
        // A created tournament or 1v1 pays its seat after the create call: its gas is counted now.
        const seat = a.type === 'create_tournament' || a.type === 'create_challenge' ? [joinTournamentTx(1, v.foxsy)] : []
        const gas = [...built.txs, ...(built.counted ?? []), ...seat]
        const fees = gas.reduce((s, t) => s + maxFeeAtomic(t), 0n)
        const moneyMoves = v.foxsy > 0n || gas.length > 0
        if (moneyMoves && !prices) return { refusal: 'prices unavailable, refusing to spend without a USD value' }
        const usd = prices ? costUsd(v.foxsy, fees, prices) + built.extraUsd : 0

        const view = budgetView(store, agent.index, agent.settings, dry, now, snap.gameDay.resetHourUtc)
        // A registration fee booked earlier in this ledger while the chain says the fee is NOT paid (a dry run's simulated
        // registration; a relay that gave no answer, or its 500) is the same one fee as this one, not a second: the
        // contract takes the fee once per wallet ("Already paid registration", player_nft.rs register_and_pay), so no two
        // can ever leave. It is left out of this check, or the one-time setup budget would refuse every later
        // registration for good (audit 2026-11-11, EDGE-3). It is not released here: the earlier transaction may still
        // execute after this snapshot was read, so its booking goes only once this registration's own booking is kept
        // (replaceEarlierFees). Refused, unsigned, turned away by a relay guard or reverted, this one's booking goes and
        // the earlier one stays: from the first signature on, one booking always stands for the fee.
        if (a.type === 'register' && v.foxsy > 0n && snap.registration.feePaidOnChain === false) earlierFees = store.openRegistrationFees(agent.index, dry)
        const earlierUsd = earlierFees.reduce((sum, r) => sum + r.usd, 0)
        const cap = capRefusal(earlierUsd > 0 ? withoutRegistrationFees(view, earlierUsd) : view, v.category, usd)
        if (cap) return { refusal: cap }
        if (built.swapUsd) {
          const pushed = this.overUsualPrice(built.swapUsd / atomicToFloat(v.facts.foxsyOut as bigint))
          if (pushed) return { refusal: pushed }
          // EGLD swapped away per game day is bounded like spending: the daily cap (the setup budget before registration).
          const swapped = store.spentUsd(agent.index, { gameDay: view.gameDay, category: 'swap', dryRun: dry })
          const allowance = snap.registration.registered ? agent.settings.dailyCapUsd : Math.max(agent.settings.dailyCapUsd, agent.settings.setupBudgetUsd)
          if (swapped + built.swapUsd > allowance + 1e-9) return { refusal: `daily swap allowance: $${(swapped + built.swapUsd).toFixed(2)} needed, $${swapped.toFixed(2)} of $${allowance.toFixed(2)} already swapped today` }
          // And per calendar month by the monthly budget (the owner's choice after review finding MM8).
          const swappedMonth = store.spentUsd(agent.index, { month: view.month, category: 'swap', dryRun: dry })
          const monthAllowance = snap.registration.registered ? agent.settings.monthlyBudgetUsd : Math.max(agent.settings.monthlyBudgetUsd, agent.settings.setupBudgetUsd)
          if (swappedMonth + built.swapUsd > monthAllowance + 1e-9) return { refusal: `monthly swap allowance: $${(swappedMonth + built.swapUsd).toFixed(2)} needed, $${swappedMonth.toFixed(2)} of $${monthAllowance.toFixed(2)} already swapped this month` }
        }

        if (gas.length) {
          // The reserve is kept for gas: EGLD sent away (a swap) must leave it in the wallet, fees may draw on it.
          const reserve = decimalToAtomic(agent.settings.egldGasReserve)
          const egld = snap.chain?.egld ?? 0n
          if (built.egldValue > 0n && egld < fees + built.egldValue + reserve) {
            return { refusal: `needs ${formatAtomic(fees + built.egldValue + reserve, 4)} EGLD (fees + value + ${agent.settings.egldGasReserve} gas reserve), wallet has ${formatAtomic(egld, 4)}` }
          }
          if (egld < fees) return { refusal: `needs ${formatAtomic(fees, 4)} EGLD for gas, wallet has ${formatAtomic(egld, 4)}` }
        }
        return { built, seat, fees, usd }
      }
      let weighed = await weigh(verdict)
      if ('refusal' in weighed) return finish('refused', `${desc}: ${weighed.refusal}`)
      // HALT: nothing is booked, prepared or signed while MultiversX produces no block or that cannot be read, in a dry
      // run as live (it tells what live would do). An action that signs nothing (lineups, training, a casual game, a free
      // seat) does not wait on the chain. send() checks once more right before each signature.
      if (weighed.built.txs.length || weighed.seat.length || weighed.built.counted?.length) {
        const halt = await this.haltReason(wallet)
        if (halt) return finish('refused', `${desc}: ${halt}`)
      }
      if (a.type === 'fuse' && verdict.facts.unprepared && !dry) {
        // From FoxLeague's fusion switch FoxLeague prepares the fusion (a write on its side, up to 45 s under this wallet's
        // lock; R73A-2): asked only now that every check of the agent's own passed with the least a fusionMint can cost,
        // and never in a dry run. Its answer goes through every check again, and only its data is built to be signed.
        ctx.fusionPrepared = await this.prepareFusion(wallet, a.player_nonces, a.position_of)
        verdict = checkAction(a, snap, ctx)
        if (!verdict.ok) return finish('refused', `${desc}: ${verdict.refusal}`)
        weighed = await weigh(verdict)
        if ('refusal' in weighed) return finish('refused', `${desc}: ${weighed.refusal}`)
      }
      const { built, seat, fees, usd } = weighed

      const costText = `cost ~$${usd.toFixed(2)}${verdict.foxsy > 0n ? ` (${formatAtomic(verdict.foxsy, 0)} FOXSY + fees)` : ''}`
      const notes = [...verdict.notes, ...built.notes]

      if (dry) {
        const sims: string[] = []
        let simOk = true
        let nonce = snap.chain?.nonce ?? 0
        for (const spec of built.txs) {
          const tx = buildTransaction(spec, wallet.address, nonce++)
          const sim = await this.d.chain.simulate(toPlain(tx))
          sims.push(`${spec.label}: ${sim.ok ? `simulation ok (${sim.detail})` : `simulation FAILED (${sim.detail})`}`)
          if (!sim.ok) simOk = false
        }
        const api = apiCallsFor(a, verdict.facts)
        const summary = [`would ${desc}, ${costText}`, ...sims, ...(api ? [`then ${api}`] : []), ...notes].join('; ')
        if (!simOk) return finish('failed', `DRY RUN ${summary}`, 0, undefined, { simulated: true })
        this.book(agent, verdict, usd, fees, built.swapUsd, true, now, snap, a, prices)
        // The simulated registration just booked stands for the one fee: an earlier simulation's booking goes.
        replaceEarlierFees(true)
        applyEffect(a, verdict, snap, built)
        if (a.type === 'leave_tournament' || a.type === 'claim_refund') this.creditEntry(agent.index, a.tournament_id, true)
        return finish('dry_run', `DRY RUN ${summary}`, usd)
      }

      // Live: book the spend before anything is signed. A crash after the send can then never
      // under-count the caps, and when the booking itself fails nothing is signed or sent.
      // The owner's leave signs no transaction (a Champions seat's text is checked right before its signature, in live());
      // send() still checks before any signature.
      if (!ownerLeave) this.assertNotStopped(agent.index)
      if (built.txs.length || seat.length || verdict.foxsy > 0n) booking = this.book(agent, verdict, usd, fees, built.swapUsd, false, now, snap, a, prices)
      // A free action gets one too: it says when FoxLeague was asked (`reached`).
      booking ??= { ids: [], sent: false }
      if (planned.planPlatformFeePercent !== undefined) verdict.facts.planPlatformFeePercent = planned.planPlatformFeePercent
      const result = await this.live(agent, wallet, snap, a, verdict, built, usd, fees, desc, costText, finish, now, booking)
      // Signed and still booked (confirmed, not final yet, or an answer lost after the signature): it stands for the fee.
      replaceEarlierFees(booking.sent && booking.ids.length > 0)
      return result
    } catch (err) {
      // Nothing was signed: the booking goes. Signed (maybe sent): it stays, the conservative side.
      if (booking && !booking.sent) this.unbook(booking)
      if (booking?.organizer && !booking.organizer.sent) this.unbook(booking.organizer)
      replaceEarlierFees(Boolean(booking?.sent && booking.ids.length > 0))
      const slot = calendarNote && err instanceof ApiRefusal && /time slot/i.test(err.message) ? `; ${calendarNote}` : ''
      const msg = err instanceof ApiRefusal ? `refused by FoxLeague: ${err.message}${slot}` : err instanceof Error ? err.message : String(err)
      // A payment signed and maybe sent: its row carries the hash the ledger rows are booked under.
      const maybeSent = booking?.sent || booking?.organizer?.sent ? txHashOf(err) : undefined
      return finish('error', [`${desc}: ${msg}`, ...joinNotes].join('; '), 0, maybeSent, (err as { startUnknown?: boolean } | null)?.startUnknown ? { startUnknown: true } : err instanceof ServersBusy ? { busy: true } : undefined)
    }
  }

  /**
   * FOXSY valued at the higher of its spot price and the median of recent observations (kv
   * foxsy_usd_seen, one per 10 minutes, two days), so a dump on the pool cannot make FOXSY look cheap
   * to the caps. EGLD comes from the MultiversX API, sanity-checked in Chain.egldUsd.
   */
  private valuationPrices(p: AgentSnapshot['prices']): Prices | null {
    if (!p) return null
    const now = Date.now()
    const readings = this.foxsyUsdReadings()
    let seen = readings.filter(o => now - o.t < PRICE_WINDOW_MS)
    // A frozen price (xExchange paused the pair) is no new observation: sampling it would let a price moved just
    // before the pause take over the median within a day (review of PR #3).
    if (!p.frozen && (!seen.length || now - Math.max(...seen.map(o => o.t)) >= 600_000)) {
      seen = [...seen, { t: now, p: p.foxsyUsd }].slice(-288) // two days at one sample per 10 minutes
      // The newest reading older than the two days stays too: after days without a reading it is the last price seen,
      // the swap's reference (R1220A-2). The caps' median reads the two days alone.
      const last = newestOf(readings.filter(o => now - o.t >= PRICE_WINDOW_MS))
      this.d.store.setKv('foxsy_usd_seen', JSON.stringify(last && seen.length < 288 ? [last, ...seen] : seen))
    }
    return { egldUsd: p.egldUsd, foxsyUsd: Math.max(p.foxsyUsd, medianOf(seen.map(o => o.p)) ?? p.foxsyUsd) }
  }

  /** Every FOXSY price in USD kept (valuationPrices keeps them): the last two days and the newest reading before them. */
  private foxsyUsdReadings(): { t: number; p: number }[] {
    try {
      const all: unknown = JSON.parse(this.d.store.getKv('foxsy_usd_seen') ?? '[]')
      return Array.isArray(all) ? all.filter((o): o is { t: number; p: number } => Number.isFinite(o?.t) && Number.isFinite(o?.p) && o.p > 0) : []
    } catch {
      return []
    }
  }

  /**
   * Why a swap at this price is not paid, or null. The quote's own check (priceImpactOk) knows only the pool as it is at
   * that moment, so a pool pushed up right before would pass it: the price is also held to the median of the last two
   * days, without the reading taken for this very action (audit 2026-12-20, SEC-2). After two days without a reading (a
   * pause, the kill switch, no funds, a paused pool) the last price seen is the reference, however old (R1220A-2). An
   * agent that has seen no price yet has nothing to compare with: its first swap is bounded by the swap allowances alone.
   */
  private overUsualPrice(usdPerFoxsy: number): string | null {
    const now = Date.now()
    const before = this.foxsyUsdReadings().filter(o => now - o.t >= 600_000)
    const window = before.filter(o => now - o.t < PRICE_WINDOW_MS)
    const last = window.length ? null : newestOf(before)
    // The lower one of two middle prices: the caps value FOXSY at the higher one, a price to pay is held to the lower.
    const usual = window.length ? medianOf(window.map(o => o.p), 'lower') : (last?.p ?? null)
    if (usual === null || usdPerFoxsy <= usual * SWAP_MAX_OVER_USUAL) return null
    const reference = last ? `the last price seen, ${Math.round((now - last.t) / 3_600_000)} hours ago` : 'its usual price of the last two days'
    return `the swap asks $${usdPerFoxsy.toFixed(6)} per FOXSY, ${Math.round((usdPerFoxsy / usual - 1) * 100)} percent over ${reference} ($${usual.toFixed(6)}): the next plan tries again`
  }

  // ---- context and building ----

  private async context(agent: AgentRow, wallet: AgentWallet, snap: AgentSnapshot, a: Action, now: Date, dry: boolean): Promise<RulesContext> {
    const { store, fox } = this.d
    let tournament: TournamentDetail | null | undefined
    // A home stadium: the tournament's terms and its match, as FoxLeague shows them right before the payment.
    const stadium = a.type === 'buy' && a.product === 'stadium' && a.tournament_id !== undefined && a.tournament_match_id !== undefined && a.seats !== undefined ? { tournamentId: a.tournament_id, matchId: a.tournament_match_id, seats: a.seats } : null
    const readId = a.type === 'join_tournament' || a.type === 'leave_tournament' || a.type === 'claim_refund' || a.type === 'widen_range' ? a.tournament_id : stadium?.tournamentId
    if (readId !== undefined) {
      try {
        tournament = await fox.tournament(readId, wallet)
      } catch (err) {
        // FoxLeague's refusal of the read leaves the tournament unknown to the rules; a read never sent (its sign-in
        // failed) ends the action with its own words, never as "not found" (R135C-1).
        if (!(err instanceof ApiRefusal) || err instanceof NotSent) throw err
        tournament = null
      }
    }
    let entryAmount: bigint | undefined
    if (a.type === 'claim_refund' && tournament) {
      const scId = tournament.tournament.sc_tournament_id ?? tournament.tournament.id
      const [amount] = await this.d.chain.query(MAINNET.tournamentsContract, 'getEntryAmount', [u64Hex(scId), Address.newFromBech32(agent.address).toHex()])
      entryAmount = b64ToBigInt(amount)
    }
    // Activity of the same ledger (dry run or live) this action is judged in.
    const counted = (st: string) => (dry ? st === 'dry_run' : st === 'confirmed' || st === 'unconfirmed')
    const since = (ms: number) => new Date(now.getTime() - ms)
    const detailOf = (r: { detail: string | null }) => {
      try {
        return JSON.parse(r.detail ?? '{}') as { opponentUserId?: number; sent?: boolean; untouched?: boolean; action?: { nonce?: number; target_user_id?: number | null; product?: string; quantity?: number; deadline_minutes?: number; tournament_match_id?: string } }
      } catch {
        return {}
      }
    }
    const market: Partial<RulesContext> = {}
    /** A lookup whose failure only means "unknown" (the rules then refuse where it matters). */
    const soft = async <T>(fn: () => Promise<T>): Promise<T | null> => {
      try {
        return await fn()
      } catch {
        return null
      }
    }
    // 1v1: who is on the other side, how strong, how often already this week.
    let opponentId: number | null = null
    let opponentWallet: string | undefined
    if (a.type === 'join_tournament' && tournament?.tournament.max_teams === 2) {
      const creator = tournament.participants.find(p => p.user_id !== snap.profile?.id)
      opponentId = creator?.user_id ?? tournament.tournament.creator_user_id ?? null
      opponentWallet = creator?.wallet_address
    }
    if (a.type === 'create_challenge' && a.target_user_id !== null) opponentId = a.target_user_id
    /** A rival's ELO and strongest eleven, read now; null where it could not be read. */
    const readRival = async (id: number, known?: string): Promise<{ elo: number | null; strength: number | null }> => {
      let address = known
      let elo: number | null = null
      if (address) elo = (await soft(() => fox.user(address!)))?.elo_rating ?? null
      const neighbour = snap.leaderboardNeighbours.find(u => u.id === id)
      if (elo === null) elo = neighbour?.elo_rating ?? null
      address ??= neighbour?.wallet_address
      if (elo === null || !address) {
        const listed = (await soft(() => fox.leaderboard(200)))?.users.find(u => u.id === id)
        elo ??= listed?.elo_rating ?? null
        address ??= listed?.wallet_address
      }
      return { elo, strength: address ? await soft(() => rivalStrength(fox, address!)) : null }
    }
    if (opponentId !== null) {
      market.opponent = { userId: opponentId, ...(await readRival(opponentId, opponentWallet)) }
      // The count the plan request shows too (src/executor/rivals.ts): this agent's 1v1s against the rival this week, the
      // open challenges of ours it took among them (SEC-13; a dry run creates none on FoxLeague).
      if (!dry) market.openTakersUnread = await readOpenTakers(store, fox, wallet, agent.index, now)
      market.oneVOneWithOpponentThisWeek = oneVOnesThisWeek(store, agent.index, dry, now).get(opponentId)?.length ?? 0
      // A targeted challenge: how many of this agent's own the rival let expire this week (P-V1; its own log only).
      if (a.type === 'create_challenge') {
        const ignored = targetedRecord(store, agent.index, dry, now).get(opponentId)?.unanswered ?? []
        market.opponentUnanswered = { count: ignored.length, freeAt: weeklyFreeAt(ignored, MAX_UNANSWERED_PER_OPPONENT_WEEK) }
      }
    }
    // While an open challenge may still wait (its longest deadline is 4 hours), a change that tires or weakens the eleven
    // is checked against its range; when our tournaments cannot be read, the log says whether one may wait (R54A-3).
    // A targeted one is checked against its rival, read now (SEC-14). A listing and a fusion take cards of the wallet its
    // lock counts (R162A-1); the rival is read for the ones that change the eleven, by the test the rules make (R169A-2).
    const leaves = a.type === 'list_card' || a.type === 'fuse'
    const changesEleven = a.type === 'play_match' || a.type === 'train' || a.type === 'set_lineup' || a.type === 'set_formation' || (leaves && elevenChanges(snap, afterLeaving(snap, a), now))
    if (changesEleven || leaves) {
      const targets = store
        .activityOf(agent.index, ['create_challenge'], since(4 * 3_600_000))
        // On the safe side: a create that failed or errored may still have left a challenge on FoxLeague (an untouched one did not).
        .filter(r => counted(r.status) || r.status === 'failed' || (r.status === 'error' && !detailOf(r).untouched))
        .map(r => detailOf(r).action?.target_user_id)
      market.openChallengeRecent = targets.includes(null)
      market.targetedChallengeRecent = targets.some(t => typeof t === 'number')
      market.waitingRivals = new Map()
      if (changesEleven) for (const t of ownWaiting1v1s(snap)) if (typeof t.target_user_id === 'number') market.waitingRivals.set(t.id, await readRival(t.target_user_id))
    }
    if (a.type === 'join_tournament') market.pendingJoin = store.pending(agent.index).some(p => p.kind === 'join' && (p.payload as { tournamentId?: number }).tournamentId === a.tournament_id)
    if (a.type === 'play_match' && a.match_type === 'ranked' && levelsLive(snap.config, now)) {
      market.rankedTicket = await soft(() => fox.rankedTicket(wallet))
      market.pendingTicket = store.pending(agent.index).some(p => p.kind === 'ranked_ticket')
    }
    if (a.type === 'create_tournament') {
      const held = store.pending(agent.index).find(p => p.kind === 'organizer_fee')
      if (held) market.pendingOrganizer = { hash: held.hash, total: Number((held.payload as { total?: number }).total) }
    }
    if (a.type === 'create_tournament' && organizerFeesLive(snap.config, now)) {
      // At the start the rules check (theirs is the same instant); a start that cannot be read is refused by them, unquoted.
      const start = createStartMs(a, now.getTime())
      if (start !== null) {
        market.organizerQuote = await soft(() =>
          fox.organizerFeeQuote(wallet, { format: a.format, max_teams: a.max_teams, home_and_away: Boolean(a.home_and_away), has_third_place_match: a.format === 'knockout', private: Boolean(a.invite_user_ids?.length), developer_mode: false, starts_at: new Date(start).toISOString() }),
        )
      }
    }
    if (a.type === 'create_tournament') {
      // FoxLeague's calendar for this very start, every booking counted (ORG-2): null when unread, and the clash check
      // from the public lists decides.
      const start = createStartMs(a, now.getTime())
      if (start !== null) market.startCalendar = await soft(() => fox.tournamentAvailability({ format: a.format, teams: a.max_teams, ...(a.home_and_away ? { home_and_away: true } : {}), from: new Date(start).toISOString(), days: CALENDAR_WINDOW_DAYS }))
    }
    if (a.type === 'buy') market.pendingShop = new Set(store.pending(agent.index).filter(p => p.kind === 'shop').map(p => String((p.payload as { product?: string }).product)))
    if (a.type === 'buy' && a.product === 'xp_booster') {
      // The agent's own booster purchase that may have paid (simulated, in the dry-run ledger): FoxLeague's status
      // alone reads "none active" when its own booster query fails. As for the bid limit: confirmed, unconfirmed (the
      // pending retry may have confirmed it since; the log row keeps its first status) and sent with the answer lost.
      // A refused, reverted or unsigned purchase paid nothing, and one FoxLeague refunded (the pending retry heard
      // so and credited its ledger row; the log row keeps "unconfirmed") delivered nothing and the FOXSY came back.
      const refunded = store.refundedHashes(agent.index, 'shop:xp_booster')
      const last = store
        .activityOf(agent.index, ['buy'], since((24 - XP_BOOSTER_RENEW_HOURS) * 3600_000))
        .find(r => !(r.txHash && refunded.has(r.txHash)) && (counted(r.status) || r.status === 'sent' || (r.status === 'error' && detailOf(r).sent === true)) && detailOf(r).action?.product === 'xp_booster')
      market.lastBoosterAt = last ? new Date(last.at) : null
    }
    // The level's counts (owner, 2026-11-06): the agent's own purchases of the last 7 days, on the safe side as above.
    if (a.type === 'buy' && (a.product === 'xp_booster' || a.product === 'common_pack')) {
      const refunded = store.refundedHashes(agent.index, `shop:${a.product}`)
      const bought = store
        .activityOf(agent.index, ['buy'], since(7 * 86_400_000))
        .filter(r => !(r.txHash && refunded.has(r.txHash)) && (counted(r.status) || r.status === 'sent' || (r.status === 'error' && detailOf(r).sent === true)) && detailOf(r).action?.product === a.product).length
      if (a.product === 'xp_booster') market.boostersThisWeek = bought
      else market.packsThisWeek = bought
    }
    // Medicine counts in days (owner, 2026-11-10), on the same safe side; a purchase whose days cannot be read leaves the count unknown.
    if (a.type === 'buy' && a.product === 'medicine') {
      const refunded = store.refundedHashes(agent.index, 'shop:medicine')
      const days = store
        .activityOf(agent.index, ['buy'], since(7 * 86_400_000))
        .filter(r => !(r.txHash && refunded.has(r.txHash)) && (counted(r.status) || r.status === 'sent' || (r.status === 'error' && detailOf(r).sent === true)) && detailOf(r).action?.product === 'medicine')
        .map(r => detailOf(r).action?.quantity)
      market.medicineDaysThisWeek = days.every(d => typeof d === 'number' && Number.isFinite(d)) ? (days as number[]).reduce((sum, d) => sum + d, 0) : undefined
    }
    if (stadium) {
      // One payment a match, on the same safe side: a booking cannot be changed while FoxLeague's page can still show the
      // free stadium for a moment. One that came back (the ledger's refund) bought nothing.
      const refunded = store.refundedHashes(agent.index, 'shop:stadium')
      market.stadiumPaid = store
        .activityOf(agent.index, ['buy'], since(31 * 86_400_000))
        .some(r => !(r.txHash && refunded.has(r.txHash)) && (counted(r.status) || r.status === 'sent' || (r.status === 'error' && detailOf(r).sent === true)) && detailOf(r).action?.product === 'stadium' && detailOf(r).action?.tournament_match_id === stadium.matchId)
      market.stadiumFoxsyThisWeek = store.foxsySpentSince(agent.index, 'shop:stadium', since(7 * 86_400_000), dry) ?? undefined
      market.stadiumQuote = await soft(() => fox.stadiumQuote(wallet, [{ tournament_match_id: stadium.matchId, seats: stadium.seats }]))
    }
    if (a.type === 'fuse') {
      // FoxLeague's fusion switch decides what is asked: from it the fusion is prepared by FoxLeague (its can-fuse refuses
      // three nonces and its pool is emptied), but only once every check of the agent's own passed, and only live
      // (runOneLocked; R73A-2); before it, the old pre-check and the pool stock; closed, nothing.
      const mode = fusionMode(snap.config, now).mode
      if (mode === 'mint') market.fusionPrepared = FUSION_UNASKED
      if (mode === 'pool') {
        market.canFuse = await soft(() => fox.canFuse(wallet, a.player_nonces))
        const first = snap.players.find(p => p.nonce === a.player_nonces[0])
        const chosen = snap.players.find(p => p.nonce === a.player_nonces[a.position_of])
        if (first && chosen && first.rarity !== 'Legendary') market.fusionPool = await fusionPoolCount(this.d.chain, RARITY_LEVEL[first.rarity] + 1, chosen.position)
      }
    }
    if (a.type === 'buy' && a.product === 'medicine' && a.player_nonces?.length === 1 && a.quantity) market.medicineQuote = await soft(() => fox.medicineQuote(wallet, a.player_nonces![0]!, a.quantity!))
    if (a.type === 'fusion_cooldown_waiver') market.cooldownQuote = await soft(() => fusionCooldownQuote(this.d.chain, a.nonce))
    if (a.type === 'fusion_match_waiver') market.matchQuote = await soft(() => fox.matchWaiverQuote(wallet, a.nonce))
    if (a.type === 'bid' || a.type === 'cancel_listing') market.auction = await getAuction(this.d.chain, a.nonce)
    if (a.type === 'bid') {
      // On the safe side: a bid that errored after its signature (sent, the answer lost) may have landed. An error
      // before any signature (an unreadable auction, the kill switch, a refusal released) is no bid.
      market.priorBids = store.activityOf(agent.index, ['bid'], since(48 * 3600_000)).filter(r => (counted(r.status) || r.status === 'sent' || (r.status === 'error' && detailOf(r).sent === true)) && detailOf(r).action?.nonce === a.nonce).length
      try {
        const c = await fox.player(a.nonce)
        const hours = (c as { transfer_cooldown_hours?: number | null }).transfer_cooldown_hours
        const at = (c as { transferred_at?: string | null }).transferred_at
        // A moved card whose hours FoxLeague leaves null carries its default lock, as the snapshot reads the agent's
        // own cards (audit 2026-11-11, EDGE-1). A move whose time is no time is unread: no bid on it.
        const until = transferLockEnd(at, hours, snap.config)
        if (until && Number.isNaN(until.getTime())) throw new Error('transfer time unreadable')
        // The card's injury, read as the snapshot reads its own cards: a sale keeps it.
        const view = disciplineOf(c, now, cardBansLive(snap.config, now), banTimeLive(snap.config, now))
        market.cardLock = { until, injuredUntil: view.injuredUntil ? new Date(view.injuredUntil) : null, ...(view.disciplineUnread ? { injuryUnread: true } : {}) }
        if (typeof c.rarity === 'string') market.cardRarity = c.rarity
      } catch {
        market.cardLock = null
      }
    }
    if (a.type === 'list_card') {
      market.canList = await soft(() => fox.canList(wallet, a.nonce))
      const rarity = snap.players.find(p => p.nonce === a.nonce)?.rarity
      const floors = await soft(() => fox.floorPrices())
      market.floorPrice = floors ? (floors.find(f => f.rarity === rarity)?.floor_price ?? 0) : null
    }
    // An OVR range: the best XI OVR read right now (null: unreadable, refused).
    const t1 = tournament?.tournament
    const createsRange = (a.type === 'create_tournament' || a.type === 'create_challenge') && (a.ovr_min !== undefined || a.ovr_max !== undefined)
    // A widen that moves the top of the agent's own range is measured on it (WIDEN-TOP, WIDEN-REMOVE); a lower minimum is not.
    const movesTop = a.type === 'widen_range' && a.ovr_max !== undefined
    if (createsRange || movesTop || (a.type === 'join_tournament' && t1 && ((t1.ovr_min ?? null) !== null || (t1.ovr_max ?? null) !== null))) {
      const best = await soft(() => fox.bestXiOvr(wallet))
      market.bestXiOvr = typeof best?.best_xi_ovr === 'number' && Number.isFinite(best.best_xi_ovr) ? best.best_xi_ovr : null
    }
    // Widening a range: only one this agent created itself (its own live create in its log), never the owner's.
    if (a.type === 'widen_range') market.ownCreation = ownCreations(store, agent.index, now).has(a.tournament_id)
    // Removing the top (WIDEN-REMOVE, R140A-1): the organizer deposit this agent paid at the create, from that create's
    // own row (null: no record, refused). Never FoxLeague's quote for a new tournament of that shape.
    if (a.type === 'widen_range' && a.ovr_max === null) market.ownDepositFoxsy = ownCreationDeposits(store, agent.index, now).get(a.tournament_id) ?? null
    // A League + Knockout seat is paid only on an invitation read right now (null: unreadable, refused).
    if (a.type === 'join_tournament' && tournament?.tournament.format === 'league_knockout') {
      const pending = await soft(() => fox.leagueInvitations(wallet))
      market.invitation = pending === null ? null : (pending.find(i => i.tournament_id === a.tournament_id) ?? 'not invited')
    }
    // The field is read only for an entry the cheap checks would allow (open, before its deadline, a seat left).
    const t0 = tournament?.tournament
    const worthReading = t0 && t0.max_teams > 2 && t0.status === 'open' && new Date(t0.deadline) > now && tournament!.participants.length < t0.max_teams && !tournament!.participants.some(p => p.user_id === snap.profile?.id)
    // Every level's join reads the seated field (Zeus's rule until 2026-11-06): the podium. A League + Knockout's invited
    // teams are no longer read (LK-ALL, the owner, 2026-12-02: every invitation is taken, rules.ts).
    if (a.type === 'join_tournament' && tournament && worthReading && t0.format !== 'league_knockout') {
      // Every seated team, not the first 32: one left out is neither judged nor counted unread (grand audit 2026-11-06, MONEY-1).
      const seated = tournament.participants.filter(p => p.user_id !== snap.profile?.id)
      market.field = await Promise.all(seated.map(async p => {
        const known = snap.leaderboardNeighbours.find(u => u.id === p.user_id)
        // One profile read for both: its best XI OVR goes on to rivalStrength, which asks for it otherwise.
        const profile = typeof known?.elo_rating === 'number' || !p.wallet_address ? null : await soft(() => fox.user(p.wallet_address!))
        const elo = known?.elo_rating ?? profile?.elo_rating ?? null
        const strength = typeof known?.strength === 'number' ? known.strength : p.wallet_address ? await soft(() => rivalStrength(fox, p.wallet_address!, profile?.best_xi_ovr)) : null
        return { userId: p.user_id, strength, elo }
      }))
    }
    const starts = lastMatchStarts(store, agent.index, now)
    return {
      settings: agent.settings,
      ...(tournament !== undefined ? { tournament } : {}),
      ...(entryAmount !== undefined ? { entryAmount } : {}),
      ...market,
      lastMatchStartAt: starts.match,
      lastRankedStartAt: starts.ranked,
      now,
    }
  }

  private async build(a: Action, v: Verdict, snap: AgentSnapshot, wallet: AgentWallet, prices: Prices | null, dry: boolean): Promise<Built> {
    const none: Built = { txs: [], egldValue: 0n, extraUsd: 0, notes: [] }
    switch (a.type) {
      case 'swap_egld_for_foxsy': {
        const q = await quoteEgldForFoxsy(this.d.chain, v.facts.foxsyOut as bigint, (v.facts.slippageBps as number | undefined) ?? 100)
        const poolFeeUsd = prices ? atomicToFloat(q.amountIn) * 0.003 * prices.egldUsd : 0
        const swapUsd = prices ? atomicToFloat(q.maxIn) * prices.egldUsd : 0
        // WEGLD in the wallet goes first, when it covers the whole swap: it pays no gas, so no reserve is kept
        // of it, and the pair returns what it does not use. The caps and swap allowances count it like EGLD.
        if ((snap.chain?.wegld ?? 0n) >= q.maxIn) {
          return {
            txs: [swapWegldTx(q.foxsyOut, q.maxIn)],
            egldValue: 0n,
            wegldValue: q.maxIn,
            extraUsd: poolFeeUsd,
            swapUsd,
            notes: [`quote ${formatAtomic(q.amountIn, 4)} WEGLD from the wallet, pays at most ${formatAtomic(q.maxIn, 4)} WEGLD (${q.slippageBps / 100}% slippage)`],
          }
        }
        return {
          txs: [swapEgldTx(q.foxsyOut, q.maxIn)],
          egldValue: q.maxIn,
          extraUsd: poolFeeUsd,
          swapUsd,
          notes: [`quote ${formatAtomic(q.amountIn, 4)} EGLD, pays at most ${formatAtomic(q.maxIn, 4)} EGLD (${q.slippageBps / 100}% slippage)`],
        }
      }
      case 'register': {
        if (v.facts.feePaid) return none
        const relayer = snap.config?.relayer_addresses.find(r => shardOfPubkeyLastByte(lastByte(r)) === shardOfPubkeyLastByte(lastByte(wallet.address)))
        if (!relayer) throw new Error(`no relayer served for shard ${wallet.shard}`)
        // Simulated in its relayed v3 form (the relayer pays the fee, the wallet pays the FOXSY).
        const spec = registerAndPayTx(v.facts.feeAtomic as bigint, relayer, snap.config?.relayer_max_gas_limit)
        return { txs: [spec], egldValue: 0n, extraUsd: 0, notes: [`relayed through ${relayer.slice(0, 12)}... (shard ${wallet.shard})`, `then name "${a.team_name}" via POST /api/register`] }
      }
      case 'sync': {
        const prep = await this.d.fox.syncPrepare(wallet, a.nonce)
        const { spec, foxsy } = this.checkedSync(wallet, prep, snap, v)
        return { txs: [spec], egldValue: 0n, extraUsd: 0, notes: [`${prep.nonces.length} cards, ${formatAtomic(foxsy, 0)} FOXSY`] }
      }
      case 'join_tournament':
        if (v.facts.free) return none
        return { ...none, txs: [joinTournamentTx(v.facts.scId as number, v.foxsy)] }
      case 'buy':
        return { ...none, txs: [shopPayTx(v.foxsy)] }
      case 'claim_refund':
        return { ...none, txs: [claimRefundTx(v.facts.scId as number)] }
      case 'fuse':
        // From FoxLeague's switch: its prepared fusionMint, checked again here as it is signed (rules.ts mintFusion).
        if (v.facts.prepared) return { ...none, txs: [fusionMintTx(wallet.address, v.facts.prepared as FusionPrepared, { feeAtomic: v.foxsy, nonces: v.facts.nonces as number[], positionChoice: v.facts.positionChoice as number, now: new Date() })] }
        // From the switch before FoxLeague prepared it (R73A-2): nothing to sign or simulate, its gas only counted. Live, the
        // least a fusionMint costs (the checks before the prepare refuse only what its answer could not pass); in a dry
        // run, which never asks the prepare, the most.
        if (v.facts.unprepared) {
          const counted = fusionMintBound(wallet.address, v.foxsy, v.facts.nonces as number[], v.facts.positionChoice as number, dry ? 'most' : 'least', new Date())
          return { ...none, counted: [counted], notes: dry ? ['FoxLeague prepares the new card only for a live fusion: not asked in a dry run, so no fusionMint is simulated (its gas counted at the most one takes)'] : [] }
        }
        return { ...none, txs: [fusionTx(wallet.address, v.foxsy, v.facts.nonces as number[], v.facts.positionChoice as number)] }
      case 'bid':
        // The amount the rules allowed: the plan's, or the fresh minimum up to its ceiling (P2).
        return { ...none, txs: [auctionBidTx(a.nonce, Number(v.facts.bid))] }
      case 'list_card':
        return { ...none, txs: [auctionListTx(wallet.address, a.nonce, a.reserve_foxsy)] }
      case 'cancel_listing':
        return { ...none, txs: [auctionCancelTx(a.nonce)] }
      case 'fusion_cooldown_waiver':
        return { ...none, txs: [fusionWaiverTx(wallet.address, a.nonce, v.facts.costAtomic as bigint, 'payFusionCooldownWaiver', v.facts.days as number | undefined)] }
      case 'fusion_match_waiver':
        return { ...none, txs: [fusionWaiverTx(wallet.address, a.nonce, v.facts.costAtomic as bigint, 'payFusionMatchWaiver', a.matches)] }
      case 'play_match':
        // Only once FoxLeague asks for a ticket (live, below); simulated in a dry run.
        return v.facts.ticket === 'buy' ? { ...none, txs: [shopPayTx(v.foxsy)] } : none
      case 'create_tournament':
      case 'create_challenge': {
        // The seat is paid after the create answers with the on-chain id; nothing to simulate before. What the
        // organizer owes goes first, its hash with the create.
        const organizer = wholeToAtomic(Number(v.facts.organizerFoxsy ?? 0))
        return { ...none, txs: organizer > 0n ? [shopPayTx(organizer)] : [], notes: ['seat payment (joinTournament) follows the create'] }
      }
      default:
        return none
    }
  }

  /**
   * Saves a formation with its eleven and bench in one call (FoxLeague rc.78). Only FoxLeague's own refusal says nothing
   * was saved; after any other failure the team read back decides, and a team that cannot be read back is no save. The
   * bench counts too, as a test may change only the bench: every card named must be on it (FoxLeague completes a bench
   * of fewer than 7 itself) (audit of PR #51, R52A-M1).
   */
  private async saveEleven(wallet: AgentWallet, formation: string, lineup: number[], substitutes: number[]): Promise<void> {
    try {
      await this.d.fox.setLineup(wallet, lineup, substitutes, formation)
    } catch (err) {
      if (err instanceof ApiRefusal && !/^unexpected answer/.test(err.message)) throw err
      const team = await this.d.fox.team(wallet.address, wallet).then(t => (t && !t.hidden ? t : null), () => null)
      if (!team || team.formation !== formation || team.lineup.join(',') !== lineup.join(',')) throw err
      if (!Array.isArray(team.substitutes) || substitutes.some(n => !team.substitutes.includes(n))) throw err
    }
  }

  /**
   * Puts the team's own formation, eleven and bench back after a casual test: tried twice, then read back. Null when it
   * is back; otherwise what the next plan must do (the test formation would play every match until then).
   */
  private async putBack(wallet: AgentWallet, back: { formation: string; lineup: number[]; substitutes: number[] }, test: string): Promise<string | null> {
    let why = ''
    for (let i = 0; i < 2; i++) {
      try {
        await this.saveEleven(wallet, back.formation, back.lineup, back.substitutes)
        return null
      } catch (err) {
        why = err instanceof Error ? err.message : String(err)
      }
    }
    return `the test formation ${test} may still be saved: ${back.formation} could not be put back (${why}); put back ${back.formation} with set_formation, lineup ${back.lineup.join(',')} | bench ${back.substitutes.join(',')}`
  }

  /** Why a team name cannot be registered (FoxLeague's check before the fee), or null when it is free. */
  private async nameRefusal(wallet: AgentWallet, name: string): Promise<string | null> {
    try {
      const r = await this.d.fox.nameAvailable(wallet, name)
      return r.available ? null : `FoxLeague does not confirm the name "${name}" is free; nothing paid, the next plan picks another`
    } catch (err) {
      // A check never sent (its sign-in failed: NotSent) is no answer about the name, whatever its words (R135C-1).
      if (err instanceof ApiRefusal && !(err instanceof NotSent)) return /already taken/i.test(err.message) ? `the name "${name}" is taken (FoxLeague checked it before any payment); the next plan picks another` : `FoxLeague refuses the name "${name}": ${err.message}`
      // An unanswered check is never read as a free name in front of a payment.
      return `the name could not be checked (${err instanceof Error ? err.message : String(err)}); nothing paid, the next plan tries again`
    }
  }

  /**
   * FoxLeague's fusionMint of these cards (POST /api/fusion/prepare), its refusal in its own words or null when it gave
   * no answer (a timeout, a 5xx, an answer that is not its envelope). Its pace refusal (a new signature at most every 2
   * seconds a wallet) is asked once more after the interval, as its own Fusion tab does.
   */
  private async prepareFusion(wallet: AgentWallet, nonces: number[], positionChoice: number): Promise<FusionPrepared | { refusal: string } | null> {
    for (let i = 0; i < 2; i++) {
      try {
        return await this.d.fox.fusionPrepare(wallet, nonces, positionChoice)
      } catch (err) {
        if (err instanceof ApiRefusal && err.code === 'fusion_prepare_pace' && i === 0) {
          await sleep(2_100)
          continue
        }
        if (err instanceof ApiRefusal && !/^unexpected answer/.test(err.message)) return { refusal: err.message }
        return null
      }
    }
    return null
  }

  /** The sync payload as signed: exactly a sync (syncTx) and never more FOXSY than the caps allowed. */
  private checkedSync(wallet: AgentWallet, prep: Parameters<typeof syncTx>[1], snap: AgentSnapshot, v: Verdict) {
    const out = syncTx(wallet.address, prep, snap.config?.sync_cost_foxsy ?? 10)
    if (out.foxsy > v.foxsy) throw new Error(`sync would pay ${formatAtomic(out.foxsy, 0)} FOXSY, the check allowed ${formatAtomic(v.foxsy, 0)}: retry next tick`)
    return out
  }

  // ---- the spend ledger ----

  /**
   * Books the spend (and a swap's EGLD) in the ledger of the mode; returns the rows for a live payment.
   * A bid's, an entry's or a shop payment's FOXSY gets its own row tagged bid:<nonce>, join:<tournament> or
   * shop:<product>, so the budget gets it back when it is refunded (outbid, left, cancelled, a shop payment
   * FoxLeague could not use); the gas stays in an untagged row.
   */
  private book(agent: AgentRow, v: Verdict, usd: number, fees: bigint, swapUsd: number | undefined, dryRun: boolean, now: Date, snap: AgentSnapshot, a?: Action, prices?: Prices | null): Booking {
    const booking: Booking = { ids: [], sent: false }
    const gameDay = gameDayKey(now, snap.gameDay.resetHourUtc)
    // Tagged so a refund can be credited later; a created tournament gets its id once the create answers.
    const tag =
      a?.type === 'bid' ? `bid:${a.nonce}`
      : a?.type === 'play_match' ? 'shop:ranked_ticket'
      : a?.type === 'join_tournament' ? `join:${a.tournament_id}`
      : a?.type === 'create_tournament' || a?.type === 'create_challenge' ? 'join:new'
      : a?.type === 'buy' ? `shop:${a.product}`
      : null
    // The organizer's payment has its own row: a refunded seat credits the entry, never the deposit.
    const organizer = a?.type === 'create_tournament' ? wholeToAtomic(Number(v.facts.organizerFoxsy ?? 0)) : 0n
    const organizerUsd = organizer > 0n && prices ? costUsd(organizer, 0n, prices) : 0
    // Its gas with it: a sent organizer payment keeps both, whatever becomes of the seat.
    const organizerGas = organizer > 0n ? maxFeeAtomic(shopPayTx(organizer)) : 0n
    const organizerGasUsd = organizer > 0n && prices ? costUsd(0n, organizerGas, prices) : 0
    try {
      if (organizer > 0n && prices) {
        booking.organizer = { ids: [this.d.store.recordSpend({ agentIndex: agent.index, at: now, gameDay, category: v.category, action: 'shop:organizer_fee', foxsyAtomic: organizer, egldAtomic: 0n, usd: organizerUsd, txHash: null, dryRun })], sent: false }
        booking.organizer.ids.push(this.d.store.recordSpend({ agentIndex: agent.index, at: now, gameDay, category: v.category, action: '', foxsyAtomic: 0n, egldAtomic: organizerGas, usd: organizerGasUsd, txHash: null, dryRun }))
      }
      const entry = v.foxsy - organizer
      if (tag && entry > 0n && prices) {
        const foxsyUsd = costUsd(entry, 0n, prices)
        booking.ids.push(this.d.store.recordSpend({ agentIndex: agent.index, at: now, gameDay, category: v.category, action: tag, foxsyAtomic: entry, egldAtomic: 0n, usd: foxsyUsd, txHash: null, dryRun }))
        const restUsd = usd - foxsyUsd - organizerUsd - organizerGasUsd
        if (restUsd > 0) booking.ids.push(this.d.store.recordSpend({ agentIndex: agent.index, at: now, gameDay, category: v.category, action: '', foxsyAtomic: 0n, egldAtomic: fees - organizerGas, usd: restUsd, txHash: null, dryRun }))
      } else if (usd > 0 || v.foxsy > 0n) booking.ids.push(this.d.store.recordSpend({ agentIndex: agent.index, at: now, gameDay, category: v.category, action: '', foxsyAtomic: v.foxsy, egldAtomic: fees, usd, txHash: null, dryRun }))
      if (swapUsd) booking.ids.push(this.d.store.recordSpend({ agentIndex: agent.index, at: now, gameDay, category: 'swap', action: '', foxsyAtomic: 0n, egldAtomic: 0n, usd: swapUsd, txHash: null, dryRun }))
    } catch (err) {
      this.unbook(booking)
      if (booking.organizer) this.unbook(booking.organizer)
      throw new Error(`could not book the spend (${err instanceof Error ? err.message : err}); nothing signed`)
    }
    return booking
  }

  /** An entry that came back (left before the deadline, refund claimed): its FOXSY stops counting. */
  private creditEntry(agentIndex: number, tournamentId: number, dryRun: boolean): void {
    for (const r of this.d.store.openSpend(agentIndex, `join:${tournamentId}`, dryRun)) if (r.action === `join:${tournamentId}`) this.d.store.creditSpend(r.id)
  }

  /**
   * A seat FoxLeague says was left: its FOXSY stops counting once the tournaments contract holds nothing for this wallet
   * any more (getEntryAmount), never on FoxLeague's word alone (audit 2026-12-20, SEC-16). Read up to three times: the
   * refund may land a moment later. Still held or unread, it keeps counting (said in the returned note) until the refund
   * checks find it gone (refunds.ts, once the tournament is over).
   */
  private async creditLeft(agent: AgentRow, tournamentId: number, scId: number): Promise<string> {
    if (!this.d.store.openSpend(agent.index, `join:${tournamentId}`, false).some(r => r.action === `join:${tournamentId}`)) return ''
    let why = ''
    for (let read = 1; read <= 3; read++) {
      if (read > 1) await this.haltPause(HALT_REREAD_MS)
      try {
        const [amount] = await this.d.chain.query(MAINNET.tournamentsContract, 'getEntryAmount', [u64Hex(scId), Address.newFromBech32(agent.address).toHex()])
        if (amount !== undefined && b64ToBigInt(amount) === 0n) {
          this.creditEntry(agent.index, tournamentId, false)
          return ''
        }
        why = amount === undefined ? 'the contract\'s entry could not be read' : 'the contract still holds the entry'
      } catch {
        why = 'the contract\'s entry could not be read'
      }
    }
    return `; ${why}: it keeps counting against the caps until the refund shows on chain`
  }

  private unbook(booking: Booking): void {
    for (const id of booking.ids) {
      try {
        this.d.store.deleteSpend(id)
      } catch {
        // conservative: a booking that cannot be removed only over-counts
      }
    }
    booking.ids = []
  }

  private settle(booking: Booking, hash: string): void {
    for (const id of booking.ids) this.d.store.setSpendHash(id, hash)
  }

  /** A reverted transaction: nothing left the wallet but the gas, which stays in the ledger. */
  private revert(booking: Booking, agent: AgentRow, v: Verdict, fees: bigint, hash: string, now: Date, snap: AgentSnapshot): number {
    this.unbook(booking)
    const prices = snap.prices
    const gasUsd = prices ? costUsd(0n, fees, prices) : 0
    if (gasUsd > 0) this.d.store.recordSpend({ agentIndex: agent.index, at: now, gameDay: gameDayKey(now, snap.gameDay.resetHourUtc), category: v.category, action: 'gas', foxsyAtomic: 0n, egldAtomic: fees, usd: gasUsd, txHash: hash, dryRun: false })
    return gasUsd
  }

  // ---- live ----

  /**
   * Why nothing more may be signed or asked for this agent now (the kill switch, its removal, a pause, Back to dry run, a
   * stop), or null. Only the live path asks: its action began live, so a row in dry run now means the owner took the
   * right to sign back since (audit 2026-12-20, SEC-10). A row that is gone is no "not paused". `ownerLeave`: the
   * owner's own leave, which a pause does not stop (LR3); every other stop still does.
   */
  private stopReason(agentIndex: number, ownerLeave = false): string | null {
    if (this.d.store.killSwitch) return 'the kill switch was turned on'
    const row = this.d.store.agent(agentIndex)
    if (!row) return 'the agent was removed'
    if (row.paused && !ownerLeave) return 'the agent was paused'
    if (row.dryRun) return 'the platform went back to dry run'
    if (this.d.stopping?.()) return 'the service is stopping (a restart or a deploy)'
    return null
  }

  private assertNotStopped(agentIndex: number, ownerLeave = false): void {
    const why = this.stopReason(agentIndex, ownerLeave)
    if (why) throw new Stopped(why)
  }

  /**
   * HALT: why nothing may be signed for this wallet now, or null: a shard it waits on (SIGNING_SHARDS and its own) has
   * produced no block for BLOCK_STALE_MS, or its block time cannot be read (chainHalt).
   */
  private haltReason(wallet: AgentWallet): Promise<string | null> {
    return chainHalt(this.d.chain, [...SIGNING_SHARDS, wallet.shard])
  }

  /**
   * HALT, right before a signature: a chain that stopped since the check before the booking throws ChainHalted, and the
   * caller's catch releases the booking (nothing was signed, AGENTS.md rule 3). A status that could not be read is asked
   * once more after HALT_REREAD_MS (R80A-1): the seat after an organizer payment is signed up to a minute after it, and
   * one gateway blip there left a created tournament without its seat. Never more than once, and never a stale block
   * (a halt): unknown still refuses, a little later.
   */
  private async assertChainLive(wallet: AgentWallet): Promise<void> {
    const shards = [...SIGNING_SHARDS, wallet.shard]
    let why = await chainHaltCheck(this.d.chain, shards)
    if (why?.unread) {
      await this.haltPause(HALT_REREAD_MS)
      why = await chainHaltCheck(this.d.chain, shards)
    }
    if (why) throw new ChainHalted(why.text)
  }

  /** The pause before the chain is read once more, its status or a left seat (a method, so a test can take it without the wait). */
  private haltPause(ms: number): Promise<void> {
    return sleep(ms)
  }

  /**
   * The pause before a start FoxLeague answered busy is pressed again (BUSY-1), in steps of a second so the kill switch, a
   * pause or a stop of the service ends it early (a method, so a test can take it without the wait).
   */
  private async busyPause(ms: number, halted: () => string | null): Promise<void> {
    for (let left = ms; left > 0 && !halted(); left -= 1000) await sleep(Math.min(1000, left))
  }

  /**
   * Signs and sends; from the signature on the payment counts as possibly sent. `keep` holds its hash as a pending payment
   * from the signature on, under the hash computed here: an answer lost on the way may still have landed, so the next plan
   * must find it and not pay again.
   */
  private async send(wallet: AgentWallet, spec: TxSpec, booking: Booking, keep?: { kind: string; payload: unknown }): Promise<string> {
    const account = await this.d.chain.account(wallet.address)
    const tx = buildTransaction(spec, wallet.address, account.nonce)
    await this.assertChainLive(wallet)
    this.assertNotStopped(wallet.index)
    wallet.signTransaction(tx)
    const sentBefore = booking.sent
    booking.sent = true
    const plain = toPlain(tx)
    // The hash of what was signed, computed here as the network computes it. The booked rows carry it from the
    // signature on, before the broadcast: whatever the broadcast answers (nothing, a 5xx, an unreadable body), the refund
    // checks can read what became of the payment and credit a refund (a bid outbid, a shop payment FoxLeague returned).
    // Without it such a row counted for good (audit 2026-11-11, EDGE-4). A row is credited only on the chain's own word
    // about this payment, and a credited row is out of every later check: once, never twice.
    const local = transactionHash(plain)
    if (local) this.settle(booking, local)
    const held = keep ? local : null
    if (keep && held) this.d.store.addPending(held, wallet.index, keep.kind, keep.payload)
    let hash: string
    try {
      hash = await this.d.chain.send(plain)
    } catch (err) {
      // No answer at all (or an unclear one) may still have reached the network: the payment stays booked, under its
      // hash, and the activity row of the error carries the hash too.
      if (!(err instanceof BroadcastRefused)) throw withTxHash(err, local)
      // The gateway's refusal releases the booking (in the caller's catch) only when it names the transaction itself
      // and the gateway does not know the signed transaction. A nonce or duplicate answer, an unknown one, a known
      // transaction or a failed look-up: it may have gone out after all (the gateway retries another observer), so
      // it stays booked under its own hash, where the refund check can still read what became of it.
      if (local && err.definite && (await this.lookup(local)) === 'not_found') {
        booking.sent = sentBefore
        if (held) this.d.store.resolvePending(held, 'failed')
        throw err
      }
      throw withTxHash(new Error(`${err.message}; it may have gone out all the same, so it stays counted${local ? ` (transaction ${local})` : ''}`), local)
    }
    this.settle(booking, hash)
    if (keep) {
      // The network's hash is the one FoxLeague knows.
      if (held && held !== hash) this.d.store.resolvePending(held, 'failed')
      if (held !== hash) this.d.store.addPending(hash, wallet.index, keep.kind, keep.payload)
    }
    return hash
  }

  /** The gateway's answer for a transaction hash, or null when the look-up failed. */
  private async lookup(hash: string): Promise<'known' | 'not_found' | null> {
    try {
      return await this.d.chain.lookupTransaction(hash)
    } catch {
      return null
    }
  }

  /** The outcome, or 'unconfirmed' when it cannot be read (the payment stays booked). */
  private async outcome(hash: string): Promise<TxOutcome> {
    try {
      return await this.d.chain.waitForOutcome(hash)
    } catch (err) {
      return { kind: 'unconfirmed', reason: `outcome unreadable: ${err instanceof Error ? err.message : err}` }
    }
  }

  private async sendAndWait(wallet: AgentWallet, spec: TxSpec, booking: Booking): Promise<{ hash: string; outcome: TxOutcome }> {
    const hash = await this.send(wallet, spec, booking)
    return { hash, outcome: await this.outcome(hash) }
  }

  private async live(
    agent: AgentRow,
    wallet: AgentWallet,
    snap: AgentSnapshot,
    a: Action,
    v: Verdict,
    built: Built,
    usd: number,
    fees: bigint,
    desc: string,
    costText: string,
    finish: (status: ResultStatus, summary: string, costUsd?: number, txHash?: string, detail?: unknown) => ExecutionResult,
    now: Date,
    booking: Booking,
  ): Promise<ExecutionResult> {
    const { fox, store, chain } = this.d
    const outcomeResult = (hash: string, o: TxOutcome, after?: () => Promise<string>): Promise<ExecutionResult> | ExecutionResult => {
      if (o.kind === 'failed') return finish('failed', `${desc}: reverted (${o.reason})`, this.revert(booking, agent, v, fees, hash, now, snap), hash)
      if (o.kind === 'unconfirmed') return finish('unconfirmed', `${desc}: sent, not final yet (${o.reason}); ${costText}`, usd, hash)
      if (!after) return finish('confirmed', `${desc}: done, ${costText}`, usd, hash)
      return after().then(
        msg => finish('confirmed', `${desc}: ${msg}, ${costText}`, usd, hash),
        err => finish('error', `${desc}: paid (${hash}) but the backend step failed: ${err instanceof Error ? err.message : err}`, usd, hash),
      )
    }

    switch (a.type) {
      case 'swap_egld_for_foxsy': {
        const { hash, outcome } = await this.sendAndWait(wallet, built.txs[0]!, booking)
        if (outcome.kind === 'success') applyEffect(a, v, snap, built) // a register later in the plan sees the FOXSY
        // The result says which coin paid: the owner's WEGLD, or EGLD above the reserve.
        return outcomeResult(hash, outcome, async () => `done, paid with ${built.wegldValue ? 'WEGLD from the wallet' : 'EGLD'} (at most ${formatAtomic(built.wegldValue ?? built.egldValue, 4)})`)
      }
      case 'register': {
        // The relayed fee's hash, kept for every answer after it: a fee paid without a team is not routine.
        let relayed: string | undefined
        if (built.txs.length) {
          const relayer = snap.config!.relayer_addresses.find(r => shardOfPubkeyLastByte(lastByte(r)) === shardOfPubkeyLastByte(lastByte(wallet.address)))!
          const spec = registerAndPayTx(v.facts.feeAtomic as bigint, relayer, snap.config?.relayer_max_gas_limit)
          const account = await chain.account(wallet.address)
          const tx = buildTransaction(spec, wallet.address, account.nonce)
          await this.assertChainLive(wallet)
          this.assertNotStopped(wallet.index)
          wallet.signTransaction(tx)
          booking.sent = true
          try {
            relayed = await fox.relay(wallet, tx.toPlainObject())
          } catch (err) {
            // Only a guard the relay runs before its broadcast proves that nothing left the wallet: FoxLeague's own
            // refusal (its envelope) with one of those statuses. Its 500 after a failed broadcast, an answer that is not
            // its envelope and no answer at all may come after the transaction went out: the fee stays booked (audit
            // 2026-11-11, INTEG-4 and MONEY-3). The next registration reads the chain and counts the fee once (EDGE-3).
            if (err instanceof ApiRefusal && err.httpStatus !== undefined && RELAY_REFUSED_BEFORE_BROADCAST.has(err.httpStatus)) {
              this.unbook(booking)
              // Nothing was handed to the network: no payment with an unclear outcome (audit 2026-11-16, CHN-2).
              booking.sent = false
              throw err
            }
            const why = err instanceof ApiRefusal ? `FoxLeague's relay answered: ${err.message}` : err instanceof Error ? err.message : String(err)
            throw new Error(`the relay did not confirm the registration payment (${why}); it may have gone out all the same, so the fee stays counted; the next plan reads from the chain whether it was paid`)
          }
          this.settle(booking, relayed)
          const outcome = await this.outcome(relayed)
          if (outcome.kind === 'failed') return finish('failed', `${desc}: registration payment reverted (${outcome.reason})`, this.revert(booking, agent, v, 0n, relayed, now, snap), relayed)
        }
        let lastErr = ''
        for (let i = 0; i < 6; i++) {
          try {
            const r = await fox.register(wallet, a.team_name)
            return finish('confirmed', `${desc}: team "${r.team_name}" created, ${r.nonces.length} cards; ${costText}`, usd)
          } catch (err) {
            lastErr = err instanceof Error ? err.message : String(err)
            if (/already taken/i.test(lastErr)) return finish('failed', `${desc}: name taken; the fee stays recorded on chain, retry with another name (no second payment)`, usd, relayed)
            if (!retryable(err, /not paid on-chain|Unable to verify|retry/i)) break
            await sleep(8000)
          }
        }
        return finish('error', `${desc}: ${lastErr}`, usd, relayed)
      }
      case 'sync': {
        const prep = await fox.syncPrepare(wallet, a.nonce)
        const { spec } = this.checkedSync(wallet, prep, snap, v)
        // This is a second answer: the caps, the EGLD check and the booking saw the first one's fee. A dearer one is not
        // signed, and the booking goes with the throw (audit 2026-12-20, SEC-17 and SEC-20).
        if (maxFeeAtomic(spec) > fees) throw new Error(`the sync to sign has a higher network fee than the one checked (up to ${formatAtomic(maxFeeAtomic(spec), 6)} EGLD, checked ${formatAtomic(fees, 6)}): nothing signed, retry next tick`)
        if (prep.wait_seconds > 0) {
          await sleep(Math.min(prep.wait_seconds, 30) * 1000)
          if (store.killSwitch || store.agent(agent.index)?.paused) throw new Error('stopped (kill switch or pause) while waiting to sync')
        }
        const { hash, outcome } = await this.sendAndWait(wallet, spec, booking)
        return outcomeResult(hash, outcome, async () => {
          const r = await fox.syncConfirm(wallet, hash, prep.nonces)
          return `${r.players_synced} cards synced`
        })
      }
      case 'train': {
        await fox.train(wallet, a.player_nonce, a.attribute)
        applyEffect(a, v, snap, built)
        return finish('confirmed', `${desc}: done`)
      }
      case 'set_formation': {
        if (!a.lineup) {
          await fox.setFormation(wallet, a.formation)
          applyEffect(a, v, snap, built)
          return finish('confirmed', `${desc}: saved`)
        }
        // One save (FoxLeague rc.78): the formation and its eleven are written together or not at all.
        try {
          await fox.setLineup(wallet, a.lineup, a.substitutes ?? [], a.formation)
        } catch (err) {
          // Only FoxLeague's own refusal says nothing was saved. A timeout, a 502 or an answer that is not its envelope
          // may come after the save: the team read back says.
          if (err instanceof ApiRefusal && !/^unexpected answer/.test(err.message)) throw err
          const why = err instanceof Error ? err.message : String(err)
          const team = await fox.team(wallet.address, wallet).then(t => (t && !t.hidden ? t : null), () => null)
          if (!team) return finish('error', `${desc}: save unknown (${why}) and the team could not be read back: nothing is changed blind`)
          if (team.formation !== a.formation || team.lineup.join(',') !== a.lineup.join(',')) throw err
          applyEffect(a, v, snap, built)
          return finish('confirmed', `${desc}: saved (the call answered ${why}, the team read back shows it saved)`)
        }
        applyEffect(a, v, snap, built)
        return finish('confirmed', `${desc}: saved`)
      }
      case 'set_lineup':
        await fox.setLineup(wallet, a.lineup, a.substitutes)
        applyEffect(a, v, snap, built)
        return finish('confirmed', `${desc}: saved`)
      case 'play_match': {
        // The kill switch, a pause, Back to dry run, the agent no longer there or a stop of the service: a start FoxLeague
        // answered busy is not pressed again (BUSY-1, R100A-2).
        const halted = (): string | null => {
          const row = store.agent(agent.index)
          if (store.killSwitch) return 'the kill switch'
          if (!row) return 'the agent\'s removal'
          if (row.paused) return 'a pause'
          if (row.dryRun !== agent.dryRun) return 'the switch to dry run'
          return this.d.stopping?.() ? 'a stop of the service' : null
        }
        const start = async (): Promise<string> => {
          let matchId: number | undefined
          let readBack = ''
          let paid: boolean | undefined
          let pressed = Date.now()
          let tries = 1
          try {
            // FoxLeague's match servers busy: pressed again after a pause, at most BUSY_RETRIES times (BUSY-1).
            for (;;) {
              try {
                const r = await fox.playMatch(wallet, a.match_type)
                matchId = r.match_id
                paid = r.ranked_paid
                break
              } catch (err) {
                if (!serversBusy(err)) throw err
                if (tries > BUSY_RETRIES) throw new ServersBusy(`FoxLeague's match servers stayed busy (${tries} tries in about ${Math.round((BUSY_RETRIES * BUSY_PAUSE_MS) / 60_000)} minutes): no match started`)
                await this.busyPause(BUSY_PAUSE_MS, halted)
                const why = halted()
                if (why) throw new ServersBusy(`FoxLeague's match servers were busy and ${why} came during the wait: not pressed again`)
                tries++
                pressed = Date.now()
              }
            }
          } catch (err) {
            if (err instanceof ServersBusy) throw err
            // Only FoxLeague's own refusal says no match started. An answer lost on the way (a timeout after its wait
            // for a match slot, a 502) may come after the start: the active match read back says (audit C2).
            if (err instanceof ApiRefusal && !/^unexpected answer/.test(err.message)) throw err
            // A read-back that fails too leaves the start unknown, which counts as a start (audit 2026-11-04, MONEY-2).
            const active = await fox.activeMatch(wallet).catch(() => {
              throw Object.assign(err instanceof Error ? err : new Error(String(err)), { startUnknown: true })
            })
            if (typeof active?.match_id !== 'number') throw err
            // The previous match still airs is no start (FoxLeague's #638: the active match read returns it, 'finished',
            // for its whole broadcast; a start is refused until then). Ours was created after the press (a minute for the
            // two clocks), or without a readable time is still being played (R85-2).
            const created = Date.parse(active.created_at)
            if (Number.isFinite(created) ? created < pressed - 60_000 : active.status !== 'pending' && active.status !== 'simulating') throw err
            matchId = active.match_id
            readBack = ` (the answer was lost: ${err instanceof Error ? err.message : String(err)}; the active match read back shows it)`
          }
          applyEffect(a, v, snap, built)
          const after = tries > 1 ? ` after FoxLeague's match servers were busy (${ordinal(tries)} try)` : ''
          return `${desc}: match #${matchId} started (${a.match_type})${after}${readBack}${paid === false ? '; the AI filled it: free (the ticket stays for the next start)' : ''}`
        }
        if (a.test && snap.team) {
          // The casual test bench (owner, 2026-11-04): FoxLeague plays a casual game with the formation and eleven saved
          // at its start, so the test is saved, the game started and the team's own put back at once.
          const t = a.test
          const back = { formation: snap.team.formation, lineup: [...snap.team.lineup], substitutes: [...snap.team.substitutes] }
          const same = (x: number[], y: number[]) => x.join(',') === y.join(',')
          if (back.formation === t.formation && same(back.lineup, t.lineup) && same(back.substitutes, t.substitutes)) return finish('confirmed', await start())
          try {
            await this.saveEleven(wallet, t.formation, t.lineup, t.substitutes)
          } catch (err) {
            // Only FoxLeague's own refusal says nothing was saved; after any other failure the team's own goes back, and a
            // put-back that fails too says what the next plan must do (agent review of PR #49).
            if (!(err instanceof ApiRefusal && !/^unexpected answer/.test(err.message))) {
              const restored = await this.putBack(wallet, back, t.formation)
              if (restored) throw new Error(`${err instanceof Error ? err.message : String(err)}; ${restored}`)
            }
            throw err
          }
          let text: string
          try {
            // The kill switch, a pause or a stop between the save and the start: no game, the team's own goes back (OPEN-2).
            if (store.killSwitch) throw new Error('the kill switch was turned on during the test: no game started')
            if (store.agent(agent.index)?.paused) throw new Error('the agent was paused during the test: no game started')
            if (this.d.stopping?.()) throw new Error('the service is stopping during the test: no game started')
            text = await start()
          } catch (err) {
            const restored = await this.putBack(wallet, back, t.formation)
            if (restored) throw Object.assign(new Error(`${err instanceof Error ? err.message : String(err)}; ${restored}`), { startUnknown: (err as { startUnknown?: boolean }).startUnknown })
            throw err
          }
          const restored = await this.putBack(wallet, back, t.formation)
          return restored ? finish('error', `${text}; ${restored}`) : finish('confirmed', `${text}; ${back.formation} put back`)
        }
        if (v.facts.ticket !== 'buy') return finish('confirmed', await start())
        // Pressed first, as FoxLeague's own app does: any other gate refuses with nothing paid, and only a real need for
        // a ticket reaches the payment. A refusal here goes to the caller's catch, which releases the booking.
        try {
          const text = await start()
          this.unbook(booking)
          return finish('confirmed', text)
        } catch (err) {
          if (!(err instanceof ApiRefusal && err.code === 'ranked_ticket_required')) throw err
        }
        // Pending from the signature on: a lost answer, a stop or a crash keeps the hash, and the retry confirms it.
        const hash = await this.send(wallet, built.txs[0]!, booking, { kind: 'ranked_ticket', payload: {} })
        const outcome = await this.outcome(hash)
        if (outcome.kind === 'failed') {
          store.resolvePending(hash, 'failed')
          return finish('failed', `${desc}: ticket payment reverted (${outcome.reason})`, this.revert(booking, agent, v, fees, hash, now, snap), hash)
        }
        if (outcome.kind === 'unconfirmed') return finish('unconfirmed', `${desc}: ticket paid, outcome not read yet (${outcome.reason}); the confirm is retried, the start waits for the next plan`, usd, hash)
        try {
          await fox.buyRankedTicket(wallet, hash)
          store.resolvePending(hash, 'done')
        } catch (err) {
          // tx_pending or no answer: the same hash is confirmed again later (pending.ts), never paid twice.
          return finish('unconfirmed', `${desc}: ticket paid, confirm pending (${err instanceof Error ? err.message : err}); will retry the same hash`, usd, hash)
        }
        try {
          return finish('confirmed', `${await start()}; ${costText}`, usd, hash)
        } catch (err) {
          // No answer and no read-back: the game may have started with the ticket, so it counts as a start (R51A-1).
          // FoxLeague's match servers stayed busy (BUSY-2): the ticket's payment is confirmed and kept, nothing is unclear.
          if (err instanceof ServersBusy) return finish('error', `${desc}: ${err.message}; the ticket bought stays for the next start; ${costText}`, usd, hash, { busy: true })
          if ((err as { startUnknown?: boolean }).startUnknown) return finish('error', `${desc}: ticket bought; the start got no answer and the active match could not be read (${err instanceof Error ? err.message : err}): it may have started, so it counts as a start; ${costText}`, usd, hash, { startUnknown: true })
          return finish('error', `${desc}: ticket bought but the start was refused (${err instanceof Error ? err.message : err}); the ticket stays for the next start; ${costText}`, usd, hash)
        }
      }
      case 'leave_tournament': {
        // A Champions FoxLeague seat goes with the wallet's signature of FoxLeague's text for exactly this leave (FoxLeague
        // #931, the owner's decision of 21 Dec 2026; fox.leaveTournament asks for it and checks it). Like a payment, it
        // is checked for a stop right before that signature; a pause alone does not stop the owner's leave (LR3).
        const r = await fox.leaveTournament(wallet, a.tournament_id, v.facts.champions === true ? { champions: true, beforeSign: () => this.assertNotStopped(agent.index, v.facts.byOwner === true) } : {})
        let closed = ''
        if (v.facts.cancel) {
          try {
            closed = `; challenge closed (${(await fox.cancelTournament(wallet, a.tournament_id)).message})`
          } catch (err) {
            // The stake is back either way; an open challenge without a seat simply expires at its deadline.
            closed = `; the challenge stays listed until its deadline (${err instanceof Error ? err.message : err})`
          }
        }
        const counting = await this.creditLeft(agent, a.tournament_id, v.facts.scId as number)
        return finish('confirmed', `${desc}: ${r.message}${r.refund_tx_hash ? ` refund ${r.refund_tx_hash}` : ''}${closed}${counting}`)
      }
      case 'widen_range': {
        // Only the sides the plan named: a side left out keeps its bound at FoxLeague.
        const body = { ...(a.ovr_min !== undefined ? { ovr_min: a.ovr_min } : {}), ...(a.ovr_max !== undefined ? { ovr_max: a.ovr_max } : {}) }
        const r = await fox.widenOvrRange(wallet, a.tournament_id, body)
        // The range FoxLeague answers with; the one the rules checked when the answer leaves it out.
        const side = (k: 'ovr_min' | 'ovr_max', checked: unknown) => (typeof r === 'object' && r !== null && k in r ? r[k] : checked) ?? 'any'
        return finish('confirmed', `${desc}: OVR range of T${a.tournament_id} widened to ${side('ovr_min', v.facts.min)} to ${side('ovr_max', v.facts.max)}`)
      }
      case 'join_tournament': {
        // What the rules noted (the field check skipped for the owner's own join, OWNER-JOIN-2) ends the answer and the
        // log's line, whatever became of the seat: here where the join answers, in the caller's catch where it throws
        // (R170A-1).
        const told: typeof finish = (status, summary, ...rest) => finish(status, [summary, ...v.notes].join('; '), ...rest)
        if (!built.txs.length) {
          booking.reached = true
          await fox.joinTournament(wallet, a.tournament_id)
          return told('confirmed', `${desc}: seated (free)`)
        }
        return this.payAndJoin(agent, wallet, snap, a.tournament_id, built.txs[0]!, v, usd, fees, desc, costText, told, now, booking)
      }
      case 'buy': {
        // Pending from the signature on, as the ranked ticket and the organizer payment (R41-3; audit 2026-11-04,
        // MONEY-1): a broadcast that may have gone out is confirmed later with its hash, never paid again.
        const order = { product: a.product, ...(a.player_nonces ? { player_nonces: a.player_nonces } : {}), ...(a.quantity ? { quantity: a.quantity } : {}), ...(a.product === 'stadium' ? { tournament_id: a.tournament_id, tournament_match_id: a.tournament_match_id, seats: a.seats } : {}) }
        const hash = await this.send(wallet, built.txs[0]!, booking, { kind: 'shop', payload: order })
        const body = { tx_hash: hash, ...order }
        const outcome = await this.outcome(hash)
        if (outcome.kind === 'failed') {
          store.resolvePending(hash, 'failed')
          return finish('failed', `${desc}: payment reverted (${outcome.reason})`, this.revert(booking, agent, v, fees, hash, now, snap), hash)
        }
        if (outcome.kind === 'unconfirmed') return finish('unconfirmed', `${desc}: paid, outcome not read yet (${outcome.reason}); the confirm is retried`, usd, hash)
        try {
          const message = await confirmShop(fox, wallet, body)
          settleBought(store, hash, order)
          applyEffect(a, v, snap, built)
          return finish('confirmed', `${desc}: ${message}; ${costText}`, usd, hash)
        } catch (err) {
          // tx_pending or a timeout: the payment is kept and confirmed again later (within 30 min).
          return finish('unconfirmed', `${desc}: paid, confirm pending (${err instanceof Error ? err.message : err}); will retry the same hash`, usd, hash)
        }
      }
      case 'claim_refund': {
        const { hash, outcome } = await this.sendAndWait(wallet, built.txs[0]!, booking)
        if (outcome.kind === 'success') this.creditEntry(agent.index, a.tournament_id, false)
        return outcomeResult(hash, outcome)
      }
      case 'fuse': {
        // Only a built fusion is signed: FoxLeague's checked fusionMint, or the old fusion before the switch (R73A-2).
        if (!built.txs[0]) throw new Error('no fusion transaction was built (FoxLeague did not prepare it): nothing signed')
        const { hash, outcome } = await this.sendAndWait(wallet, built.txs[0], booking)
        if (outcome.kind === 'failed' && /new NFT data on sender/i.test(outcome.reason)) {
          return finish('failed', `${desc}: a card was updated moments ago on another shard; nothing was burned, retry in a minute`, this.revert(booking, agent, v, fees, hash, now, snap), hash)
        }
        return outcomeResult(hash, outcome, async () => {
          applyEffect(a, v, snap, built)
          const r = await fox.fusionConfirm(wallet, hash, a.player_nonces).catch(err => ({ message: `fused; the indexer records it (${err instanceof Error ? err.message : err})` }))
          return r.message || 'fused'
        })
      }
      case 'bid':
      case 'list_card':
      case 'cancel_listing':
      case 'fusion_cooldown_waiver':
      case 'fusion_match_waiver': {
        const { hash, outcome } = await this.sendAndWait(wallet, built.txs[0]!, booking)
        if (outcome.kind === 'success') applyEffect(a, v, snap, built)
        return outcomeResult(hash, outcome)
      }
      case 'create_tournament':
      case 'create_challenge': {
        const nowMs = Date.now()
        // The start the rules checked against the time slots, the bounds and the schedule, never one counted again here.
        const startsAt = a.type === 'create_tournament' ? Date.parse(String(v.facts.startsAt)) : NaN
        if (a.type === 'create_tournament' && !Number.isFinite(startsAt)) throw new Error('the start the rules checked is missing: nothing was asked or paid')
        const body: Record<string, unknown> =
          a.type === 'create_challenge'
            ? {
                title: `${a.tier === 'gold' ? 'Gold' : 'Silver'} 1v1 ${a.stake_foxsy}`,
                format: 'knockout',
                tier: a.tier,
                max_teams: 2,
                min_teams: 2,
                entry_fee_foxsy: a.stake_foxsy,
                target_user_id: a.target_user_id,
                challenge_deadline_minutes: a.deadline_minutes,
                ...(a.ovr_min !== undefined ? { ovr_min: a.ovr_min } : {}),
                ...(a.ovr_max !== undefined ? { ovr_max: a.ovr_max } : {}),
                deadline: new Date(nowMs + a.deadline_minutes * 60_000).toISOString(),
                starts_at: new Date(nowMs + (a.deadline_minutes + 5) * 60_000).toISOString(),
              }
            : {
                title: a.title,
                format: a.format,
                tier: a.tier,
                max_teams: a.max_teams,
                min_teams: a.min_teams,
                entry_fee_foxsy: a.entry_fee_foxsy,
                starts_at: new Date(startsAt).toISOString(),
                deadline: new Date(startsAt - a.registration_closes_minutes_before * 60_000).toISOString(),
                round_interval_minutes: a.round_interval_minutes,
                has_third_place_match: a.format === 'knockout',
                ...(a.home_and_away ? { home_and_away: true } : {}),
                // A non-empty invite list makes it private (FoxLeague's whitelist_user_ids): the one the rules kept.
                ...(Array.isArray(v.facts.invites) && v.facts.invites.length ? { whitelist_user_ids: v.facts.invites } : {}),
                // The platform fee the plan was told, as FoxLeague's own page sends it: another percent is refused before anything is written.
                // An action no plan made (Telegram /do) states the one read just now; none served, none stated.
                ...(() => {
                  const served = snap.config?.private_tournament_prize_split?.platform_fee_percent
                  return Array.isArray(v.facts.invites) && v.facts.invites.length && a.entry_fee_foxsy > 0 && typeof served === 'number' ? { expected_platform_fee_percent: v.facts.planPlatformFeePercent ?? served } : {}
                })(),
                // An OVR range the rules checked against the team's best XI OVR (FoxLeague's ovr_min / ovr_max).
                ...(a.ovr_min !== undefined ? { ovr_min: a.ovr_min } : {}),
                ...(a.ovr_max !== undefined ? { ovr_max: a.ovr_max } : {}),
              }
        // One idempotency key for the whole action (audit 2026-11-04, INTEG-1): FoxLeague stores only a create that
        // succeeded and replays it for the same key (idempotency.rs), so the same key after a refusal or a tx_pending
        // runs the create again, and after an answer lost on the way returns the tournament it made.
        const key = `agent${agent.index}-${randomUUID()}`
        const newKey = () => key
        // An earlier organizer payment no create used goes with this one: never a second payment.
        let organizerHash = typeof v.facts.organizerHash === 'string' ? v.facts.organizerHash : undefined
        if (organizerHash) {
          body.organizer_fee_tx_hash = organizerHash
          // A held payment goes with any create that owes its total, whatever the split. Its row remembers each one before
          // the create is asked: one that owes a private fee or whose fee is unknown makes the payment never whole again,
          // whatever a later create owes, since FoxLeague can give that create's deposit back without its fee (R148A-1).
          const row = store.pending(agent.index).find(p => p.hash === organizerHash)
          const was = (row?.payload as { private_fee?: unknown } | null | undefined)?.private_fee
          const owes = v.facts.organizerPrivateFeeFoxsy
          if (row && !(was === 0 && owes === 0)) {
            const kept = typeof was === 'number' && typeof owes === 'number' ? Math.max(was, owes) : null
            store.setPendingPayload(organizerHash, { ...(typeof row.payload === 'object' && row.payload ? row.payload : {}), private_fee: kept })
          }
        }
        booking.reached = true // from here a tournament or a 1v1 may exist, whatever the answer
        let created: Tournament | undefined
        if (booking.organizer && built.txs.length) {
          // Pressed first, as the ranked ticket: FoxLeague runs its other checks (the time slot too) before it asks for the
          // payment, so a refusal here costs nothing. A refusal goes to the caller's catch, which releases the bookings.
          try {
            created = await fox.createTournament(wallet, body, newKey())
            this.unbook(booking.organizer)
            // FoxLeague asked no organizer payment: what the owner reads names the seat it pays, not 1150 for 1000 (MON-U5).
            const organizer = wholeToAtomic(Number(v.facts.organizerFoxsy ?? 0))
            const prices = this.valuationPrices(snap.prices)
            usd = Math.max(0, usd - (prices ? costUsd(organizer, maxFeeAtomic(built.txs[0]!), prices) : 0))
            costText = `cost ~$${usd.toFixed(2)} (${formatAtomic(v.foxsy - organizer, 0)} FOXSY + fees; FoxLeague asked no organizer payment)`
          } catch (err) {
            if (!(err instanceof ApiRefusal && err.code === 'organizer_fee_required')) throw err
            // Kept from the signature on, as FoxLeague's own app does: a create that does not use it leaves it for the next one.
            // With the private fee of the quote paid: a refund under the mark 02 proves the whole payment back only without one (R134A-1b).
            const hash = await this.send(wallet, built.txs[0]!, booking.organizer, { kind: 'organizer_fee', payload: { total: v.facts.organizerFoxsy, private_fee: v.facts.organizerPrivateFeeFoxsy } })
            const outcome = await this.outcome(hash)
            if (outcome.kind === 'failed') {
              store.resolvePending(hash, 'failed')
              this.unbook(booking)
              return finish('failed', `${desc}: organizer payment reverted (${outcome.reason})`, this.revert(booking.organizer, agent, v, maxFeeAtomic(built.txs[0]!), hash, now, snap), hash)
            }
            if (outcome.kind === 'unconfirmed') {
              this.unbook(booking)
              return finish('unconfirmed', `${desc}: organizer payment sent, not final yet (${outcome.reason}); nothing was created; the next create of this amount uses this payment`, 0, hash)
            }
            organizerHash = hash
            body.organizer_fee_tx_hash = hash
          }
        }
        let lost = 0
        for (let i = 0; !created; i++) {
          // After the organizer payment nothing more is asked under the kill switch, a pause, dry run or a stop: a payment no create
          // uses is refunded by FoxLeague, a tournament with no seat keeps the deposit when unfilled (audit of PR #51, R52A-M2b).
          const stop = organizerHash ? this.stopReason(agent.index) : null
          if (stop) {
            this.unbook(booking)
            return finish(
              'error',
              lost
                ? `${desc}: organizer payment ${organizerHash} made; the create got no answer and was not asked again (${stop}): FoxLeague may have created it all the same, so the next plan reads your tournaments; if it did not, the next create of this amount uses this payment (FoxLeague refunds one that stays unused)`
                : `${desc}: organizer payment ${organizerHash} made, nothing created (${stop}); the next create of this amount uses this payment (FoxLeague refunds one that stays unused)`,
              0,
              organizerHash,
            )
          }
          try {
            created = await fox.createTournament(wallet, body, newKey())
          } catch (err) {
            if (!organizerHash) throw err
            // FoxLeague cannot verify it yet: the same hash again, never a second payment.
            if (err instanceof ApiRefusal && err.isTxPending && i < 5) {
              await sleep(6000)
              continue
            }
            // No answer is no refusal (an answer that is not FoxLeague's envelope neither, R51A-2): FoxLeague may have
            // created it, so the same create (same key) is asked again.
            const noAnswer = !(err instanceof ApiRefusal) || /^unexpected answer/.test(err.message)
            if (noAnswer && lost < 3) {
              lost++
              await sleep(6000)
              continue
            }
            const why = err instanceof ApiRefusal && !noAnswer ? `refused by FoxLeague: ${err.message}` : err instanceof Error ? err.message : String(err)
            this.unbook(booking)
            // An ask never sent (its sign-in failed: NotSent) says nothing about the asks before it: after an answer lost
            // the create may exist all the same. Not asked again while the sign-in is held (R135C-1).
            if (err instanceof NotSent && lost > 0) return finish('error', `${desc}: organizer payment ${organizerHash} made; the create got no answer and could not be asked again (${err.message}): FoxLeague may have created it all the same, so the next plan reads your tournaments; if it did not, the next create of this amount uses this payment (FoxLeague refunds one that stays unused)`, 0, organizerHash)
            // FoxLeague committed the tournament pending on chain with this payment on it ("could not be confirmed yet ...
            // stays pending", tournaments.rs), and its reconcile opens it later: the payment is used, not refunded (grand
            // audit 2026-11-06, INTEG-2). The plan is shown a tournament it created without a seat (OPEN-8).
            if (err instanceof ApiRefusal && CREATE_STILL_PENDING.test(err.message)) {
              store.resolvePending(organizerHash, 'done')
              return finish('error', `${desc}: organizer payment ${organizerHash} made; FoxLeague may have created it: its creation is still pending on chain (${why}); the payment is on that tournament, not refunded, so the next plan reads your tournaments`, 0, organizerHash)
            }
            // An answer that settles the hash (used or refunded): it is forgotten, and a refund the chain shows stops counting.
            // Not one with a private fee: FoxLeague can give the deposit back without it under the same mark (R134A-1b).
            if (err instanceof ApiRefusal && !err.isTxPending && ORGANIZER_HASH_ANSWER.test(err.message) && SHOP_FINAL.test(err.message)) {
              const held = store.pending(agent.index).find(p => p.hash === organizerHash)
              const settled = await settleShopAnswer(store, chain, agent.index, organizerHash, err.message, refundedWhole('organizer_fee', held?.payload))
              // Worded from what became of its row: watched only while it is open or unread (R134A-2).
              const counting = {
                used: '',
                credited: '; the players contract shows its refund, so it no longer counts against the budget',
                watching: '; it keeps counting against the budget until the players contract shows its refund',
                closed: `; ${REFUND_CLOSED}`,
                part: '; FoxLeague can keep its private fee and the players contract does not say how much came back, so it keeps counting against the budget until its game day and its calendar month are over',
              }[settled]
              return finish('error', `${desc}: organizer payment ${organizerHash} cannot be used: ${why}${counting}`, 0, organizerHash)
            }
            if (noAnswer) return finish('error', `${desc}: organizer payment ${organizerHash} made; the create got no answer (${why}): FoxLeague may have created it all the same, so the next plan reads your tournaments; if it did not, the next create of this amount uses this payment (FoxLeague refunds one that stays unused)`, 0, organizerHash)
            return finish('error', `${desc}: organizer payment ${organizerHash} made, nothing created: ${why}; the next create of this amount uses this payment (FoxLeague refunds one that stays unused)`, 0, organizerHash)
          }
        }
        if (organizerHash) store.resolvePending(organizerHash, 'done')
        store.retagSpend(booking.ids, 'join:new', `join:${created.id}`)
        // Its row keeps the id it made, whatever comes after: what this agent created itself (ownCreations). With it the
        // organizer deposit this create paid, what an unfilled one keeps (R140A-1, ownCreationDeposits): the one the rules
        // read when a payment went with the create, 0 when FoxLeague asked none (the fees not live, nothing owed or the
        // create pressed first went through without one); left out when the rules could not read it.
        const deposit = organizerHash ? (typeof v.facts.organizerDepositFoxsy === 'number' ? v.facts.organizerDepositFoxsy : undefined) : 0
        const done: typeof finish = (st, summary, cost, hash, extra) => finish(st, summary, cost, hash, { ...((extra as object) ?? {}), createdTournamentId: created.id, ...(deposit !== undefined ? { organizerDepositFoxsy: deposit } : {}) })
        try {
          let detail: TournamentDetail | undefined
          for (let i = 0; i < 20; i++) {
            detail = await fox.tournament(created.id, wallet)
            if (detail.tournament.status === 'open' && detail.tournament.sc_tournament_id !== null) break
            await sleep(3000)
          }
          if (!detail || detail.tournament.sc_tournament_id === null) {
            // Nothing was signed for the seat: it is not spent (it would otherwise stay counted until the tournament ends).
            if (!booking.sent) this.unbook(booking)
            return done('error', `${desc}: created T${created.id} but it is not on chain yet; seat not paid`)
          }
          const spec = joinTournamentTx(detail.tournament.sc_tournament_id, v.foxsy - wholeToAtomic(Number(v.facts.organizerFoxsy ?? 0)))
          return await this.payAndJoin(agent, wallet, snap, created.id, spec, v, usd, fees, `${desc} (T${created.id})`, costText, done, now, booking)
        } catch (err) {
          // Anything after the create (the kill switch, a pause or a stop before the seat's signature, a read that fails):
          // the row keeps the tournament it made and says it exists (audit of PR #51, R52A-M2a). The bookings as in the
          // caller's catch: a seat not signed is released, one signed stays counted.
          if (!booking.sent) this.unbook(booking)
          if (booking.organizer && !booking.organizer.sent) this.unbook(booking.organizer)
          const why = err instanceof Stopped ? `${err.reason} before the seat was signed` : err instanceof ApiRefusal ? `refused by FoxLeague: ${err.message}` : err instanceof Error ? err.message : String(err)
          const paid = organizerHash ? ` with organizer payment ${organizerHash}` : ''
          // A seat payment signed and maybe sent: the row carries its hash (the organizer payment's is in the text).
          return done('error', booking.sent
            ? `${desc}: created T${created.id}${paid}; the seat payment: ${why}`
            : `${desc}: created T${created.id}${paid}, its seat not paid: ${why}; T${created.id} waits with no seat of yours${organizerHash ? ' (unfilled at its deadline it keeps the organizer\'s deposit)' : ''}`, 0, booking.sent ? (txHashOf(err) ?? organizerHash) : organizerHash)
        }
      }
    }
  }

  /** Pay the seat, then POST /join; "Do NOT pay again" means retry without a hash (paidJoin.ts). */
  private async payAndJoin(
    agent: AgentRow,
    wallet: AgentWallet,
    snap: AgentSnapshot,
    tournamentId: number,
    spec: TxSpec,
    v: Verdict,
    usd: number,
    fees: bigint,
    desc: string,
    costText: string,
    finish: (status: ResultStatus, summary: string, costUsd?: number, txHash?: string) => ExecutionResult,
    now: Date,
    booking: Booking,
  ): Promise<ExecutionResult> {
    // Pending from the signature on (R41-3; audit 2026-11-04, MONEY-1): a broadcast that may have gone out, a stop or a
    // crash in the outcome wait (up to 2 min) keeps the hash, so the pending retry (src/executor/pending.ts) confirms this
    // seat with it and the next plan does not pay it again.
    const hash = await this.send(wallet, spec, booking, { kind: 'join', payload: { tournamentId } })
    const outcome = await this.outcome(hash)
    if (outcome.kind === 'failed') {
      this.d.store.resolvePending(hash, 'failed')
      return finish('failed', `${desc}: seat payment reverted (${outcome.reason})`, this.revert(booking, agent, v, fees, hash, now, snap), hash)
    }
    let withHash = true
    for (let i = 0; i < 6; i++) {
      try {
        const r = await this.d.fox.joinTournament(wallet, tournamentId, withHash ? hash : undefined)
        this.d.store.resolvePending(hash, 'done')
        return finish('confirmed', `${desc}: seated${r.condition_warning ? ` (${r.condition_warning})` : ''}; ${costText}`, usd, hash)
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err)
        // FoxLeague answers a wallet that holds the seat this way before any other gate (tournaments.rs
        // join_seated_before_status): after a lost answer the seat is the fact (audit 2026-11-04, INTEG-2).
        if (err instanceof ApiRefusal && JOIN_SEATED.test(msg)) {
          this.d.store.resolvePending(hash, 'done')
          return finish('confirmed', `${desc}: seated (FoxLeague answers that the team is already in it, after an answer lost on the way); ${costText}`, usd, hash)
        }
        // A join never sent (its sign-in failed: NotSent) is no answer about the seat, whatever its words (R135C-1).
        if (!(err instanceof NotSent) && /Do NOT pay again/i.test(msg)) withHash = false
        else if (!retryable(err, /not confirmed on chain yet|retry/i)) return finish('error', `${desc}: paid ${hash} but not seated: ${msg} (FoxLeague refunds an unseated entry; the creator of a 1v1 is seated from it instead)`, usd, hash)
        await sleep(6000)
      }
    }
    return finish('unconfirmed', `${desc}: paid ${hash}, seat not confirmed yet; the join is retried with the same hash, never paid again`, usd, hash)
  }
}

/**
 * The most a swap pays per FOXSY, slippage included, against its usual price of the last two days. From May 2024 to
 * December 2026 the daily price rose by more than 15 percent from one day to the next on 5 of 956 days.
 */
const SWAP_MAX_OVER_USUAL = 1.15

/** How long the FOXSY prices seen count toward the usual price: two days. */
const PRICE_WINDOW_MS = 2 * 86_400_000

/** The newest of these readings (null for none). */
function newestOf<T extends { t: number }>(readings: T[]): T | null {
  return readings.reduce<T | null>((a, o) => (a === null || o.t > a.t ? o : a), null)
}

/** The median, of two middle values the upper or the lower one, or null for no values. */
function medianOf(values: number[], middle: 'upper' | 'lower' = 'upper'): number | null {
  return [...values].sort((x, y) => x - y)[Math.floor((values.length - (middle === 'lower' ? 1 : 0)) / 2)] ?? null
}

/** HALT, right before a signature: MultiversX produces no block (or that cannot be read). Nothing was signed or sent. */
class ChainHalted extends Error {}

/** The kill switch, a pause or a stop before a signature: nothing was sent. */
class Stopped extends Error {
  readonly reason: string
  constructor(reason: string) {
    super(`${reason} before signing: nothing sent`)
    this.reason = reason
  }
}

/**
 * A confirm worth asking again with the same hash: FoxLeague's tx_pending code (its one signal that the payment
 * was not refused, only not verifiable yet; its wording changes), a transport failure (no answer is no refusal),
 * a confirm never sent (its sign-in failed: NotSent, R135A-2) or the older wording.
 */
function retryable(err: unknown, wording: RegExp): boolean {
  if (err instanceof NotSent) return true
  if (err instanceof ApiRefusal) return err.isTxPending || wording.test(err.message)
  return true
}

/** An error after a signature, marked with the hash of the signed transaction for the activity row of the action. */
function withTxHash<E>(err: E, hash: string | null): E {
  if (hash && err !== null && typeof err === 'object') (err as { txHash?: string }).txHash = hash
  return err
}

/** The hash a send error carries (withTxHash), when the transaction was signed and may have gone out. */
function txHashOf(err: unknown): string | undefined {
  const hash = err !== null && typeof err === 'object' ? (err as { txHash?: unknown }).txHash : undefined
  return typeof hash === 'string' && hash ? hash : undefined
}

const txComputer = new TransactionComputer()

/** The hash of the signed transaction a broadcast carried, computed locally as the network does; null when it cannot be. */
function transactionHash(plain: PlainTx): string | null {
  try {
    return txComputer.computeTransactionHash(Transaction.newFromPlainObject(plain))
  } catch {
    return null
  }
}

/** Last byte of the public key, which the relayer shard rule reads. */
function lastByte(bech32: string): number {
  return parseInt(Address.newFromBech32(bech32).toHex().slice(-2), 16)
}

/**
 * The API calls an action makes after (or instead of) its transaction, for the dry-run log. The leave of a Champions
 * FoxLeague seat names the signature of FoxLeague's text the wallet makes for it (R135A-3).
 */
function apiCallsFor(a: Action, facts: Verdict['facts']): string | null {
  switch (a.type) {
    case 'register': return 'POST /api/onboarding/relay, POST /api/register'
    case 'sync': return 'POST /api/sync/confirm'
    case 'train': return `POST /api/training/train {player_nonce: ${a.player_nonce}, attribute: ${a.attribute}}`
    case 'set_formation': return a.lineup ? `POST /api/teams/lineup {formation: ${a.formation}}` : `POST /api/teams/formation {formation: ${a.formation}}`
    case 'set_lineup': return 'POST /api/teams/lineup'
    case 'play_match': return a.test ? `POST /api/teams/lineup {formation: ${a.test.formation}}, POST /api/matches/play {match_type: casual}, POST /api/teams/lineup (the team's own back)` : `POST /api/matches/play {match_type: ${a.match_type}}`
    case 'join_tournament': return `POST /api/tournaments/${a.tournament_id}/join`
    case 'leave_tournament': return facts.champions === true
      ? `POST /api/auth/action-challenge {action: champions-leave, target: ${a.tournament_id}}, the wallet's signature of FoxLeague's text for this leave, POST /api/tournaments/${a.tournament_id}/leave {code, signature}`
      : `POST /api/tournaments/${a.tournament_id}/leave (and /cancel for your own unaccepted 1v1)`
    case 'widen_range': return `POST /api/tournaments/${a.tournament_id}/ovr-range`
    case 'create_tournament':
    case 'create_challenge': return 'POST /api/tournaments/create, joinTournament, POST /join'
    case 'buy': return a.product === 'medicine' ? 'POST /api/shop/medicine' : a.product === 'stadium' ? 'POST /api/stadiums/book' : `POST /api/shop/confirm {product: ${a.product}}`
    default: return null
  }
}

/** Local effect of an action on the working snapshot, so later actions of the same plan validate against it. */
export function applyEffect(a: Action, v: Verdict, s: AgentSnapshot, built: { egldValue: bigint; wegldValue?: bigint }): void {
  if (s.chain) {
    s.chain.foxsy -= v.foxsy
    s.chain.egld -= built.egldValue
    s.chain.wegld -= built.wegldValue ?? 0n
    if (a.type === 'swap_egld_for_foxsy') s.chain.foxsy += v.facts.foxsyOut as bigint
  }
  const card = (n: number) => s.players.find(p => p.nonce === n)
  switch (a.type) {
    case 'sync':
      for (const p of s.players) if (p.listed === false && (a.nonce === undefined || p.nonce === a.nonce)) { p.dirty = false; p.synced = { ...p.live } }
      break
    case 'train': {
      const p = card(a.player_nonce)
      if (p) p.condition = Math.max(0, p.condition - 5)
      const t = s.auth?.shop?.training
      if (t) {
        // A paid session takes a banked slot; it is no purchase, so FoxLeague's premium_used_today stays (TRAIN-1).
        if (v.facts.usesPaidSlot) t.slots_banked--
        t.used_today++
      }
      if (p) p.dirty = true
      break
    }
    case 'set_formation':
    case 'set_lineup':
      if (s.team && a.type === 'set_formation') s.team.formation = a.formation
      if (s.team && a.lineup) {
        const substitutes = a.substitutes ?? []
        s.team.lineup = [...a.lineup]
        s.team.substitutes = [...substitutes]
        for (const p of s.players) {
          const slot = a.lineup.indexOf(p.nonce)
          p.role = slot >= 0 ? 'starter' : substitutes.includes(p.nonce) ? 'bench' : 'reserve'
          if (slot >= 0) p.slot = slot
          else delete p.slot
        }
      }
      break
    case 'play_match':
      if (s.auth?.allowance) s.auth.allowance.today_count++
      // A casual test is played by its own eleven; the team's own is back afterwards.
      for (const n of a.test?.lineup ?? s.team?.lineup ?? []) {
        const p = card(n)
        if (p) { p.condition = Math.max(0, p.condition - 5); p.dirty = true }
      }
      break
    case 'fuse':
      s.players = s.players.filter(p => !a.player_nonces.includes(p.nonce))
      if (s.chain && s.chain.nftCount !== null) s.chain.nftCount -= 3
      break
    case 'list_card':
    case 'cancel_listing': {
      const p = card(a.nonce)
      if (p) p.listed = a.type === 'list_card'
      break
    }
    case 'fusion_cooldown_waiver': {
      // As the contract sets it: earlier by the days bought, never inside the 3-day floor.
      const p = card(a.nonce)
      const floor = Date.now() + 3 * 86_400_000
      if (p) p.fusionReadyAt = new Date(a.days && p.fusionReadyAt ? Math.max(Date.parse(p.fusionReadyAt) - a.days * 86_400_000, floor) : floor).toISOString()
      break
    }
    case 'fusion_match_waiver': {
      const p = card(a.nonce)
      if (p) p.fusionMatchCredit += a.matches
      break
    }
    case 'buy':
      if (a.product === 'condition_recovery') for (const n of a.player_nonces ?? []) { const p = card(n); if (p) p.condition = 100 }
      if (a.product === 'medicine') {
        // Each day bought ends the injury one day earlier (the next snapshot reads FoxLeague's own end).
        const p = card(a.player_nonces?.[0] ?? -1)
        if (p?.injuredUntil) p.injuredUntil = new Date(Date.parse(p.injuredUntil) - (a.quantity ?? 0) * 86_400_000).toISOString()
      }
      if (a.product === 'training_slot' && s.auth?.shop?.training) s.auth.shop.training.slots_banked += a.quantity ?? 1
      if (a.product === 'xp_booster' && s.auth?.shop) {
        s.auth.shop.xp_booster_active = true
        s.auth.shop.xp_booster_expires_at = new Date(Date.now() + 86_400_000).toISOString()
      }
      break
    default:
      break
  }
}

export function formatResult(agentIndex: number, r: ExecutionResult): string {
  // FoxLeague's match servers staying busy is said calmly: nothing was lost and nothing is unclear (BUSY-2).
  const icon = r.busy ? '[busy]' : { dry_run: '[dry]', refused: '[refused]', confirmed: '[ok]', failed: '[FAILED]', unconfirmed: '[pending]', error: '[ERROR]' }[r.status]
  return `${agentName(agentIndex)} ${icon} ${r.summary}${r.txHash ? `\nhttps://explorer.multiversx.com/transactions/${r.txHash}` : ''}${r.reason ? `\nwhy: ${r.reason}` : ''}`
}
