// The running service of the tests of 1 Jan 2027 (KO-1, R0101-1): one agent on a mocked clock, FoxLeague's two answers on
// our matches played from a list and a model that takes 90 seconds. Everything in between is the real code.
import { mock } from 'node:test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Mnemonic } from '@multiversx/sdk-core'
import type { Config } from '../../src/config.ts'
import { Service } from '../../src/service.ts'
import { snapshot } from '../fixtures.ts'

export const MIN = 60_000
export const at = (time: string, day = '2026-12-31') => Date.parse(`${day}T${time.length === 5 ? `${time}:00` : time}Z`)
export const night = (time: string) => at(time, '2027-01-01')
export const hhmmss = (ms: number) => new Date(ms).toISOString().slice(11, 19)
export const hhmm = (ms: number) => hhmmss(ms).slice(0, 5)
export const iso = (ms: number) => new Date(ms).toISOString()

export interface Match { id: string; kickoff: number; drawnAt?: number; tournament?: number; label?: string; group?: string | null; score?: [number, number] }

/** T7802 as FoxLeague played it: our five matches, each of the knockout ones listed from the moment it was drawn. */
export const T7802: Match[] = [
  { id: 'group-1', kickoff: at('18:45'), label: 'Group A - Matchday 1', group: 'A' },
  { id: 'group-2', kickoff: at('19:45'), label: 'Group A - Matchday 2', group: 'A' },
  { id: 'group-3', kickoff: at('23:20'), label: 'Group A - Matchday 3', group: 'A' },
  { id: 'semi', kickoff: night('00:50'), drawnAt: night('00:01:30'), label: 'Semifinal' },
  { id: 'final', kickoff: night('01:50'), drawnAt: night('01:01:35'), label: 'Final' },
]
const CUP = { id: 7802, title: 'Cup', format: 'groups_knockout', tier: 'bronze', max_teams: 8, min_teams: 6, entry_fee_foxsy: 100, status: 'active', has_third_place_match: true, creator_user_id: 900, target_user_id: null, deadline: iso(at('17:00')), starts_at: iso(at('17:45')), started_at: iso(at('17:00:31')) }

/** FoxLeague's answer to our coming matches at this moment: a match is listed from its draw, its phase goes by the clock. */
function listedAt(matches: Match[], now: number) {
  return matches.filter(m => (m.drawnAt ?? 0) <= now).map(m => {
    const lock = m.kickoff - 30 * MIN
    const over = now >= m.kickoff + 11 * MIN + 13_000
    return {
      tournament_id: m.tournament ?? 7802, tournament_title: 'T', round_label: m.label ?? null, group_name: m.group ?? null, is_home: true, opponent_name: 'Rival',
      scheduled_at: iso(m.kickoff), strategy_locks_at: iso(lock), locked: now >= lock, phase: now < lock ? 'upcoming' : now < m.kickoff ? 'locked' : over ? 'finished' : 'live',
      tournament_match_id: m.id, home_score: over ? (m.score?.[0] ?? 2) : null, away_score: over ? (m.score?.[1] ?? 1) : null,
    }
  })
}

export const flush = async () => { for (let i = 0; i < 4; i++) await new Promise(r => setImmediate(r)) }

/**
 * A running service with one agent on a mocked clock from `t0`. Everything between the clock and the two answers of
 * FoxLeague is the real code: the schedule, the tick, the snapshot and runPlan. The model takes 90 s to answer. `plans`
 * is when each plan's model call began with the match ids its snapshot listed, `reads` each time our coming matches
 * were asked for, `ran` each action.
 */
export async function world(t: { mock: { method: typeof mock.method }; after: (fn: () => Promise<void> | void) => void }, t0: number, o: { hours?: [number, number]; matches?: Match[]; tick?: number; cup?: () => object } = {}) {
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: t0 })
  const svc = new Service({
    mnemonic: Mnemonic.generate().toString(), dataDir: mkdtempSync(join(tmpdir(), 'foxagent-ko-')), gatewayUrl: 'http://127.0.0.1:9', apiUrl: 'http://127.0.0.1:9', foxleagueUrl: 'http://127.0.0.1:9',
    gatewayRps: 5, apiRps: 1, foxleagueRps: 5, anthropicApiKey: 'test-key', model: 'claude-haiku-5-5', telegramToken: undefined, telegramChatId: undefined,
    isServer: false, defaultDryRun: true, maxAgents: 5,
  } as Config)
  svc.ensureAgents()
  svc.store.setPaused(0, false)
  svc.store.updateSettings(0, { tickMinutes: o.tick ?? 60, tickJitterMinutes: 0, minGapSeconds: 30, activeHoursUtc: o.hours ?? [0, 24], actionProbability: 1 })
  const s = snapshot()
  const matches = o.matches ?? T7802
  const w = {
    svc, matches, plans: [] as { at: number; knew: string[] }[], reads: [] as number[], ran: [] as { type: string; at: number }[],
    /** The actions the model answers with, per plan. */
    answer: (): unknown[] => [], fails: () => false, readFails: () => false,
    /** What FoxLeague serves for our coming matches and our tournaments, from the good answer. */
    serveMatches: (rows: unknown[]): unknown[] => rows, serveTournaments: (rows: unknown[]): unknown[] => rows,
  }
  const answers: Record<string, () => unknown> = {
    config: () => s.config, user: () => s.profile, team: () => s.team, players: () => [], dailyAllowance: () => s.auth!.allowance, shopStatus: () => s.auth!.shop,
    upcomingMatches: () => {
      w.reads.push(Date.now())
      if (w.readFails()) throw new Error('HTTP 502')
      return { lead_minutes: 30, my_team_name: 'Agent', matches: w.serveMatches(listedAt(matches, Date.now())) }
    },
    myTournaments: () => {
      const cup = { ...CUP, ...o.cup?.() } as { status: string }
      return cup.status === 'completed' ? { active: [], completed: w.serveTournaments([cup]) } : { active: w.serveTournaments([cup]), completed: [] }
    },
  }
  const offline = (known: Record<string, () => unknown>) => new Proxy({}, { get: (_x, k) => async () => { const f = known[String(k)]; if (!f) throw new Error('offline'); return f() } })
  Object.assign(svc as object, { fox: offline(answers), chain: offline({}), started: true, notify: () => undefined, report: () => undefined, waitingForFunds: () => null, retryPending: async () => undefined })
  Object.assign((svc as unknown as { executor: object }).executor, {
    run: async (_a: unknown, _w: unknown, _s: unknown, p: { action: { type: string } }[]) => { w.ran.push({ type: p[0]!.action.type, at: Date.now() }); return [] },
  })
  ;(svc.strategist as unknown as { plan: unknown }).plan = async (input: { snapshot: { auth: { upcoming: { matches: { tournament_match_id: string }[] } | null } | null } }) => {
    w.plans.push({ at: Date.now(), knew: (input.snapshot.auth?.upcoming?.matches ?? []).map(m => m.tournament_match_id) })
    await new Promise(r => setTimeout(r, 90_000))
    if (w.fails()) throw new Error('529 overloaded')
    return { summary: 'x', actions: w.answer(), rejected: [], usage: { inputTokens: 1, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0, usd: 0.001, servedBy: 'claude-haiku-5-5' }, stopReason: 'tool_use' }
  }
  let draw = 0.5
  const random = Math.random
  Math.random = () => draw
  t.after(async () => {
    Math.random = random
    const stopped = svc.stop()
    for (let i = 0; i < 400 && (svc as unknown as { busy: Set<number> }).busy.size; i++) { mock.timers.tick(1000); await flush() }
    mock.timers.tick(1000)
    await flush()
    await stopped
    mock.timers.reset()
  })
  return Object.assign(w, {
    draws: (r: number) => { draw = r },
    schedule: (ms: number) => (svc as unknown as { schedule: (i: number, d: number) => void }).schedule(0, ms),
    until: async (when: number) => { while (Date.now() < when) { mock.timers.tick(Math.min(5000, when - Date.now())); await flush() } },
    info: () => svc.store.activity(0, 200).filter(r => r.status === 'info').map(r => `${r.at.slice(11, 16)} ${r.summary}`).reverse(),
  })
}
