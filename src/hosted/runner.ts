// The free moves of a team FoxLeague hosts (plan of 2026-12-12, sections 5.4 and 5.5): a free proposal the player
// approved (or auto-approve did) is carried out on the host's next tick through the team's hosted client, then its
// outcome goes to the backend (POST /api/agent/host/proposals/{id}/outcome). Nothing here signs, pays or holds a key.
//
// - Only an approved free proposal the backend lists is ever run. Each move names it in `x-agent-proposal-id`, as the
//   backend requires on every move of the agent token (audit finding tier5-agent-10); the client of the team's reads
//   names none and refuses any move before it is sent (fox.ts).
// - The move is checked again on a fresh snapshot by the same rules as its proposal (proposals.ts proposePlan):
//   a move the rules refuse now, one that would pay FOXSY, or one that would use up a good the player bought (a held
//   ranked ticket, a banked paid training slot) is reported refused and never run. The backend does not say yet who
//   approved a proposal, and such a move runs only after the player's own tap (crafted-6), so the host runs none.
// - One move a team a tick: the next one is checked on a fresh snapshot of the next tick, as the self-hosted executor
//   reads one before each action (and the moves of a team are 5 minutes apart, never a burst).
// - A proposal is never run twice. The host writes that a run began before the first move is sent; a run that began
//   and has no result (the host stopped during it) is reported refused as unknown, never run again. An outcome the
//   backend did not take is sent again on later ticks while the backend still lists the proposal.
// - FoxLeague's match servers busy: no match started, so the proposal stays approved and the start is pressed again on
//   the next tick, three presses at most (the self-hosted executor's BUSY_RETRIES pressed again, without its minute's
//   wait inside one tick: the host's other teams do not wait for one team's match servers).
// - Only FoxLeague's own refusal says a move was not made. An answer lost on the way is read back where FoxLeague lets
//   the agent read it (the team, the active match); otherwise the move may have gone through: reported refused with
//   that said, and a start that may have happened counts as a start (the cooldowns read it from the host's log).

import { describeAction, parseAction, type Action, type ActionType } from '../executor/actions.ts'
import type { BudgetView } from '../executor/budget.ts'
import { checkAction, type RulesContext, type Verdict } from '../executor/rules.ts'
import { BUSY_RETRIES, ServersBusy, putBack, refusedByFoxLeague, saveEleven, saveFormation, serversBusy, startReadBack } from '../executor/free-moves.ts'
import type { FoxLeague } from '../foxleague/api.ts'
import type { AgentSnapshot } from '../snapshot/snapshot.ts'
import type { ActivityStatus, Store } from '../store/db.ts'
import type { AgentSettings } from '../store/settings.ts'
import { cut } from '../util/text.ts'
import type { AgentWallet } from '../wallet/wallet.ts'
import { HostBackendError, type HostBackendClient, type ProposalView } from './backend.ts'
import type { HostedContext } from './context.ts'
import { proposePlan } from './proposals.ts'

export { PROPOSAL_HEADER } from './fox.ts'

/** The moves of the agent token: every other kind is a transaction the player signs, or no hosted team's. */
export const FREE_MOVES: ReadonlySet<ActionType> = new Set<ActionType>(['train', 'set_formation', 'set_lineup', 'play_match', 'leave_tournament', 'widen_range', 'join_tournament'])

/**
 * The routes each kind of free move sends, all with its proposal's id: what the backend's check of
 * `x-agent-proposal-id` must accept for that kind. A formation with its eleven is one lineup save; a casual test saves
 * its eleven before the start and puts the team's own back after it; leaving an own challenge closes it.
 */
export const MOVE_ROUTES: Readonly<Record<string, readonly string[]>> = Object.freeze({
  train: ['POST /api/training/train'],
  set_formation: ['POST /api/teams/formation', 'POST /api/teams/lineup'],
  set_lineup: ['POST /api/teams/lineup'],
  play_match: ['POST /api/matches/play', 'POST /api/teams/lineup'],
  join_tournament: ['POST /api/tournaments/{id}/join'],
  leave_tournament: ['POST /api/tournaments/{id}/leave', 'POST /api/tournaments/{id}/cancel'],
  widen_range: ['POST /api/tournaments/{id}/ovr-range'],
})

/** Presses of a start FoxLeague answered busy, one a tick: the first and BUSY_RETRIES more. */
export const BUSY_PRESSES = BUSY_RETRIES + 1

const UNKNOWN_RUN = 'a run of this move began before the host stopped and its result is unknown: it is not run again (the team in the app shows whether it went through)'

// ---- what the host remembers of each run ----

interface RunRecord {
  /** running: a move may have been sent; busy: the match servers were busy, pressed again next tick; finished: an outcome. */
  state: 'running' | 'busy' | 'finished'
  presses: number
  at: number
  outcome?: 'done' | 'refused'
  refusal?: string | null
  /** The backend took the outcome (or had already decided the proposal). */
  reported?: boolean
}

const RUNS_KEY = 'hosted_runs'
/** A run is remembered three days: longer than any proposal lives (48 hours). */
const KEEP_MS = 3 * 86_400_000

export function loadRuns(store: Store): Map<number, RunRecord> {
  const out = new Map<number, RunRecord>()
  let raw: Record<string, unknown> = {}
  try {
    raw = JSON.parse(store.getKv(RUNS_KEY) ?? '{}') as Record<string, unknown>
  } catch {
    // An unreadable record of runs is no record: but a run it held may have begun, so the moves wait for an operator.
    throw new Error('the record of the free moves run cannot be read: no move is run until it is repaired (a move could run twice)')
  }
  for (const [k, v] of Object.entries(raw)) {
    const r = v as RunRecord
    if (!Number.isSafeInteger(Number(k)) || !r || typeof r !== 'object' || !['running', 'busy', 'finished'].includes(r.state)) continue
    out.set(Number(k), { state: r.state, presses: Number.isInteger(r.presses) ? r.presses : 0, at: typeof r.at === 'number' ? r.at : 0, ...(r.outcome ? { outcome: r.outcome, refusal: r.refusal ?? null, reported: r.reported === true } : {}) })
  }
  return out
}

function saveRuns(store: Store, runs: Map<number, RunRecord>, now: number): void {
  for (const [id, r] of runs) if (now - r.at > KEEP_MS) runs.delete(id)
  store.setKv(RUNS_KEY, JSON.stringify(Object.fromEntries(runs)))
}

// ---- one team's approved moves ----

export interface RunnerDeps {
  backend: Pick<HostBackendClient, 'postOutcome'>
  userId: number
  /** The team's client for the moves of one approved proposal: each of them names its id. */
  mover(proposalId: number): FoxLeague
  wallet: AgentWallet
  /** A fresh snapshot of the team (taken once a tick, only when a move is to be checked). */
  snapshot(): Promise<AgentSnapshot>
  rules(s: AgentSnapshot, a: Action): Promise<HostedContext>
  settings: AgentSettings
  /** The budget the check sees: nothing while the backend serves no spend of the team. */
  view: BudgetView
  /** Why nothing that pays FOXSY goes (process.ts SPEND_UNREAD). */
  paidRefusal: string
  store: Store
  now(): Date
  log(line: string): void
}

export type RunState = 'done' | 'refused' | 'busy' | 'reported' | 'waiting' | 'not the runner\'s'

/** What a move came to: done, refused by FoxLeague, its servers busy, or unknown (it may have gone through). */
interface Carried {
  kind: 'done' | 'refused' | 'busy' | 'unknown'
  text: string
  /** A start that may have happened: it counts as one. */
  startUnknown?: boolean
  /** Done, but the casual test's formation could not be put back. */
  warn?: boolean
}

/** Runs the team's approved free proposals, in the backend's order: one move a tick, every outcome reported. */
export async function runApproved(approved: ProposalView[], d: RunnerDeps): Promise<Map<number, RunState>> {
  const runs = loadRuns(d.store)
  const out = new Map<number, RunState>()
  const now = d.now()
  const save = () => saveRuns(d.store, runs, now.getTime())
  const report = async (id: number, r: RunRecord): Promise<void> => {
    try {
      await d.backend.postOutcome(id, { outcome: r.outcome!, refusal: r.outcome === 'refused' ? (r.refusal ?? null) : null })
      r.reported = true
    } catch (err) {
      // The proposal is no longer approved (withdrawn by a newer plan, or decided): there is nothing left to tell.
      if (err instanceof HostBackendError && err.code === 'AGENT_OUTCOME_STATE') r.reported = true
      else d.log(`team ${d.userId}: the outcome of proposal ${id} was not taken: sent again next tick (${err instanceof Error ? cut(err.message, 200) : String(err)})`)
    }
    save()
  }
  const finish = async (p: ProposalView, outcome: 'done' | 'refused', refusal: string | null): Promise<void> => {
    const r: RunRecord = { state: 'finished', presses: runs.get(p.id)?.presses ?? 0, at: now.getTime(), outcome, refusal: refusal === null ? null : cut(refusal, 500), reported: false }
    runs.set(p.id, r)
    save()
    out.set(p.id, outcome)
    await report(p.id, r)
  }
  let snap: AgentSnapshot | null = null
  let moved = false
  for (const p of approved) {
    const rec = runs.get(p.id)
    if (rec?.state === 'finished') {
      if (!rec.reported) await report(p.id, rec)
      out.set(p.id, 'reported')
      continue
    }
    if (rec?.state === 'running') {
      await finish(p, 'refused', UNKNOWN_RUN)
      continue
    }
    // A payment is the player's signature (the tray), never a move of the host.
    if (p.paid || p.state !== 'approved') {
      out.set(p.id, 'not the runner\'s')
      continue
    }
    let action: Action
    try {
      action = parseAction(p.action)
    } catch (err) {
      await finish(p, 'refused', `not an action the agent knows (${err instanceof Error ? err.message : String(err)}): nothing done`)
      continue
    }
    if (!FREE_MOVES.has(action.type)) {
      await finish(p, 'refused', `${action.type} is not a free move: the host carries out free moves only, a payment is signed by the player`)
      continue
    }
    if (!(Date.parse(p.expires_at) > now.getTime())) {
      await finish(p, 'refused', 'it expired before it could run: nothing done')
      continue
    }
    // One move a tick: the next is checked on the next tick's fresh snapshot.
    if (moved) {
      out.set(p.id, 'waiting')
      continue
    }
    snap ??= await d.snapshot()
    const ctx = await d.rules(snap, action)
    const [checked] = proposePlan([{ action, reason: p.reason }], { snapshot: snap, settings: d.settings, view: d.view, prices: null, planAt: now, now, rules: () => ctx, paidRefusal: d.paidRefusal })
    if (!checked) throw new Error('the fresh check gave no verdict')
    if (!checked.ok) {
      await finish(p, 'refused', `${describeAction(action)}: ${checked.refusal}`)
      continue
    }
    if (checked.proposal.signed) {
      await finish(p, 'refused', `${describeAction(action)}: it would pay FOXSY now; a payment is signed by the player, never run by the host`)
      continue
    }
    if (checked.proposal.uses) {
      const good = checked.proposal.uses === 'ranked_ticket' ? 'ranked ticket' : 'paid training slot'
      await finish(p, 'refused', `${describeAction(action)}: it would use up a ${good} the player bought; the host runs such a move only after the player's own tap; FoxLeague's backend does not say yet who approved it (play or train it in the app)`)
      continue
    }
    // The same verdict proposePlan reached (same snapshot, same details, same time): its facts say how the move is made.
    const verdict = checkAction(action, snap, { ...ctx, settings: d.settings, now } as RulesContext)
    // The run is written down before the first move is sent: a stop during it is never taken for "not run".
    const presses = rec?.state === 'busy' ? rec.presses : 0
    runs.set(p.id, { state: 'running', presses, at: now.getTime() })
    save()
    moved = true
    const r = await carryOut(d.mover(p.id), d.wallet, action, verdict, snap)
    d.store.log({ agentIndex: d.userId, kind: action.type, status: statusOf(r), summary: r.text, detail: { proposalId: p.id, ...(r.startUnknown ? { startUnknown: true } : {}), ...(r.kind === 'busy' ? { busy: true } : {}) } })
    if (r.kind === 'busy') {
      if (presses + 1 >= BUSY_PRESSES) {
        await finish(p, 'refused', `${r.text} (${presses + 1} presses on ${presses + 1} ticks): no match started`)
        continue
      }
      runs.set(p.id, { state: 'busy', presses: presses + 1, at: now.getTime() })
      save()
      out.set(p.id, 'busy')
      continue
    }
    await finish(p, r.kind === 'done' ? 'done' : 'refused', r.kind === 'done' ? null : r.text)
  }
  return out
}

function statusOf(r: Carried): ActivityStatus {
  if (r.kind === 'done') return r.warn ? 'error' : 'confirmed'
  return r.kind === 'refused' ? 'refused' : 'error'
}

const message = (err: unknown): string => (err instanceof Error ? err.message : String(err))

/** An error this runner wrote itself (a casual test whose put-back failed): its text is the whole story. */
class Told extends Error {
  readonly startUnknown: boolean
  constructor(text: string, startUnknown: boolean) {
    super(text)
    this.startUnknown = startUnknown
  }
}

/** One free move through the team's client for its proposal. Never throws: every end is a Carried. */
async function carryOut(fox: FoxLeague, wallet: AgentWallet, a: Action, v: Verdict, snap: AgentSnapshot): Promise<Carried> {
  const desc = describeAction(a)
  try {
    switch (a.type) {
      case 'train':
        await fox.train(wallet, a.player_nonce, a.attribute)
        return { kind: 'done', text: `${desc}: done` }
      case 'set_formation': {
        if (!a.lineup) {
          await fox.setFormation(wallet, a.formation)
          return { kind: 'done', text: `${desc}: saved` }
        }
        const saved = await saveFormation(fox, wallet, a.formation, a.lineup, a.substitutes ?? [])
        if (!saved.saved) return { kind: 'unknown', text: `${desc}: save unknown (${saved.unknown}) and the team could not be read back: it may have been saved, so it is not sent again` }
        return { kind: 'done', text: saved.readBack !== undefined ? `${desc}: saved (the call answered ${saved.readBack}, the team read back shows it saved)` : `${desc}: saved` }
      }
      case 'set_lineup':
        await fox.setLineup(wallet, a.lineup, a.substitutes)
        return { kind: 'done', text: `${desc}: saved` }
      case 'play_match':
        return await play(fox, wallet, a, snap)
      case 'leave_tournament': {
        const r = await fox.leaveTournament(wallet, a.tournament_id)
        let closed = ''
        if (v.facts.cancel) {
          try {
            closed = `; challenge closed (${(await fox.cancelTournament(wallet, a.tournament_id)).message})`
          } catch (err) {
            // The stake is back either way; an open challenge without a seat simply expires at its deadline.
            closed = `; the challenge stays listed until its deadline (${message(err)})`
          }
        }
        return { kind: 'done', text: `${desc}: ${r.message}${r.refund_tx_hash ? ` refund ${r.refund_tx_hash}` : ''}${closed}` }
      }
      case 'widen_range': {
        const body = { ...(a.ovr_min !== undefined ? { ovr_min: a.ovr_min } : {}), ...(a.ovr_max !== undefined ? { ovr_max: a.ovr_max } : {}) }
        await fox.widenOvrRange(wallet, a.tournament_id, body)
        return { kind: 'done', text: `${desc}: widened` }
      }
      case 'join_tournament':
        // A seat with a fee is a payment the player signs: never here, whatever the check said.
        if (v.foxsy > 0n) return { kind: 'refused', text: `${desc}: it has an entry fee; the player signs a paid seat` }
        await fox.joinTournament(wallet, a.tournament_id)
        return { kind: 'done', text: `${desc}: seated (free)` }
      default:
        return { kind: 'refused', text: `${desc}: not a free move` }
    }
  } catch (err) {
    if (err instanceof ServersBusy) return { kind: 'busy', text: `${desc}: ${err.message}` }
    if (err instanceof Told) return err.startUnknown ? { kind: 'unknown', text: `${desc}: ${err.message}`, startUnknown: true } : { kind: 'refused', text: `${desc}: ${err.message}` }
    if (refusedByFoxLeague(err)) return { kind: 'refused', text: `${desc}: ${message(err)}` }
    if ((err as { startUnknown?: boolean } | null)?.startUnknown) return { kind: 'unknown', text: `${desc}: the start got no answer and the active match could not be read (${message(err)}): it may have started, so it counts as a start`, startUnknown: true }
    return { kind: 'unknown', text: `${desc}: no answer (${message(err)}): it may have gone through, so it is not sent again` }
  }
}

/** A casual or ranked start, and a casual test around it: its eleven saved, the game started, the team's own put back. */
async function play(fox: FoxLeague, wallet: AgentWallet, a: Extract<Action, { type: 'play_match' }>, snap: AgentSnapshot): Promise<Carried> {
  const desc = describeAction(a)
  const start = async (): Promise<string> => {
    const pressed = Date.now()
    let matchId: number
    let readBack = ''
    let paid: boolean | undefined
    try {
      const r = await fox.playMatch(wallet, a.match_type)
      matchId = r.match_id
      paid = r.ranked_paid
    } catch (err) {
      if (serversBusy(err)) throw new ServersBusy("FoxLeague's match servers are busy: no match started, pressed again next tick")
      const found = await startReadBack(fox, wallet, err, pressed)
      matchId = found.matchId
      readBack = found.readBack
    }
    return `${desc}: match #${matchId} started (${a.match_type})${readBack}${paid === false ? '; the AI filled it: free (the ticket stays for the next start)' : ''}`
  }
  if (!a.test || !snap.team) return { kind: 'done', text: await start() }
  const t = a.test
  const back = { formation: snap.team.formation, lineup: [...snap.team.lineup], substitutes: [...snap.team.substitutes] }
  const same = (x: number[], y: number[]) => x.join(',') === y.join(',')
  if (back.formation === t.formation && same(back.lineup, t.lineup) && same(back.substitutes, t.substitutes)) return { kind: 'done', text: await start() }
  try {
    await saveEleven(fox, wallet, t.formation, t.lineup, t.substitutes)
  } catch (err) {
    // Only FoxLeague's own refusal says nothing was saved; after any other failure the team's own goes back.
    if (!refusedByFoxLeague(err)) {
      const restored = await putBack(fox, wallet, back, t.formation)
      if (restored) throw new Told(`${message(err)}; ${restored}`, false)
    }
    throw err
  }
  let text: string
  try {
    text = await start()
  } catch (err) {
    const restored = await putBack(fox, wallet, back, t.formation)
    // Busy with the team's own back: pressed again next tick. Busy with the test still saved: never pressed again (the
    // next snapshot would take the test for the team's own).
    if (restored) throw new Told(`${message(err)}; ${restored}`, (err as { startUnknown?: boolean } | null)?.startUnknown === true)
    throw err
  }
  const restored = await putBack(fox, wallet, back, t.formation)
  return restored ? { kind: 'done', text: `${text}; ${restored}`, warn: true } : { kind: 'done', text: `${text}; ${back.formation} put back` }
}
