// The runs-less guard of a hosted team (plan of 2026-12-12, section 4.5). Every plan and chat message is metered per
// team per paid period by FoxLeague's backend. The tick is fixed, so a normal team never meets the guard: it catches a
// huge snapshot, retries or a bug. Past the slow band ($10 unless the Admin band says otherwise) the team gets one
// plan every 6 hours and no chat until the period renews; past the stop band ($15) no plan at all. A spend that cannot
// be read is no spend: no plan this tick (unknown is not zero).

/** Hours between two plans of a team past the slow band. */
export const SLOW_PLAN_HOURS = 6

/** The bands the plan names, used when FoxLeague's Admin values are missing or make no sense. */
const DEFAULT_BANDS = { slowAfterUsd: 10, stopAfterUsd: 15 } as const
/** The most a band may be: a value above it is no band. */
const MAX_BAND_USD = 1_000

export interface Bands {
  slowAfterUsd: number
  stopAfterUsd: number
}

/** FoxLeague's Admin bands (agent.period_ai_cap_usd, agent.period_ai_stop_usd) when both are sane, the defaults otherwise. */
export function bandsOf(raw: { slowAfterUsd?: unknown; stopAfterUsd?: unknown }): Bands {
  const ok = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= MAX_BAND_USD
  const { slowAfterUsd: slow, stopAfterUsd: stop } = raw
  return ok(slow) && ok(stop) && slow <= stop ? { slowAfterUsd: slow, stopAfterUsd: stop } : { ...DEFAULT_BANDS }
}

export interface PeriodUsage {
  /** The team's AI cost in its paid period so far, in USD, as FoxLeague's backend metered it; null when unread. */
  usd: number | null
  /** When the team's last plan was asked, in ms; null for none in the period. */
  lastPlanAt: number | null
  /** When the paid period ends (the renewal), in ms; null when unread. */
  periodEndsAt: number | null
}

export interface Gate {
  /** Whether a plan may be asked now. */
  plan: boolean
  /** Whether the manager chat is open. */
  chat: boolean
  /** When the next plan may be asked, when it may not now; null when not before the renewal and that is unread. */
  nextPlanAt?: number | null
  /** Why not, in words for the player and the Admin card. */
  why?: string
}

const usdText = (n: number) => `$${n.toFixed(2)}`

/** Whether a team may plan and chat now, by its AI spend in the paid period. */
export function planGate(usage: PeriodUsage, raw: { slowAfterUsd?: unknown; stopAfterUsd?: unknown }, now: number): Gate {
  const { slowAfterUsd, stopAfterUsd } = bandsOf(raw)
  const usd = usage.usd
  if (typeof usd !== 'number' || !Number.isFinite(usd) || usd < 0) {
    return { plan: false, chat: false, nextPlanAt: null, why: "the team's AI spend this period could not be read: no plan this tick (unknown is not zero)" }
  }
  if (usd >= stopAfterUsd) {
    return { plan: false, chat: false, nextPlanAt: usage.periodEndsAt, why: `past ${usdText(stopAfterUsd)} of AI this period: no plan until it renews` }
  }
  if (usd >= slowAfterUsd) {
    const next = usage.lastPlanAt === null ? now : usage.lastPlanAt + SLOW_PLAN_HOURS * 3600_000
    if (next > now) return { plan: false, chat: false, nextPlanAt: next, why: `past ${usdText(slowAfterUsd)} of AI this period: one plan every ${SLOW_PLAN_HOURS} hours and no chat until it renews` }
    return { plan: true, chat: false }
  }
  return { plan: true, chat: true }
}
