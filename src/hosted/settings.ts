// The settings of a team FoxLeague hosts (plan of 2026-12-12, section 5.7). The player sets limits and the strategy;
// the model, the effort, the tick, the window's length, the pace and everything a hosted team never does (registering,
// swapping) are FoxLeague's (constants.ts). A settings body naming one of those is refused, never quietly ignored, so
// the player's page and the host can never disagree about who decides.

import { DEFAULT_SETTINGS, LEVEL_SETTINGS, STRATEGY_PRESETS, validateSettingsPatch, type AgentSettings } from '../store/settings.ts'
import { HOSTED } from './constants.ts'

/** What a player may set for a hosted team. `level` applies a level's money limits and counts, never its tick. */
export const HOSTED_SETTABLE = [
  'strategy',
  'level',
  'windowStartHourUtc',
  'dailyCapUsd',
  'monthlyBudgetUsd',
  'topUpWarningUsd',
  'maxEntryFeeFoxsy',
  'maxShopPaymentFoxsy',
  'maxBidFoxsy',
  'maxBidCommonFoxsy',
  'maxBidUncommonFoxsy',
  'maxBidRareFoxsy',
  'maxBidEpicFoxsy',
  'maxBidLegendaryFoxsy',
  'entryFeesBronze',
  'entryFeesSilver',
  'entryFeesGold',
  'paidTrainingPerDay',
  'boostersPerWeek',
  'packsPerWeek',
  'medicineDaysPerWeek',
] as const

/** The settings FoxLeague fixes for every hosted team, with the window's start left to the player. */
const FIXED = {
  tickMinutes: HOSTED.tickMinutes,
  tickJitterMinutes: HOSTED.tickJitterMinutes,
  minGapSeconds: HOSTED.minGapSeconds,
  actionProbability: HOSTED.actionProbability,
  aiModel: HOSTED.model,
  aiEffort: HOSTED.effort,
  // No registration and no swap: the player registers in the app, and a hosted plan never trades FOXSY.
  setupBudgetUsd: 0,
  maxSwapFoxsy: 0,
  egldGasReserve: DEFAULT_SETTINGS.egldGasReserve,
} satisfies Partial<AgentSettings>

/** The keys of FIXED and the window, named in a refusal. */
const FIXED_KEYS = new Set<string>([...Object.keys(FIXED), 'activeHoursUtc'])

/** Unicode White_Space, what Rust's str::trim takes off both ends (U+0085 is in it, U+FEFF is not: unlike String.trim). */
const SPACE = '[\\t\\n\\v\\f\\r \\u0085\\u00a0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000]'
const TRIM = new RegExp(`^${SPACE}+|${SPACE}+$`, 'g')

/**
 * The player's strategy as FoxLeague's backend accepts and stores it (backend/src/agent/limits.rs `check`): at most
 * 1,500 characters counted as code points (Rust chars, Postgres char_length) before the trim, something left after
 * Rust's trim, kept trimmed. The website and the host must never disagree (tier5-agent-8: the host counted UTF-16
 * units, so a text with emoji the website took was refused on every tick and the team never got a plan). The shared
 * cases are test/hosted/strategy-cases.json. Throws otherwise.
 */
export function strategyOf(v: unknown): string {
  const text = typeof v === 'string' ? v.replace(TRIM, '') : ''
  if (typeof v !== 'string' || !text || [...v].length > HOSTED.strategyMaxChars) throw new Error(`strategy must be 1 to ${HOSTED.strategyMaxChars} characters`)
  return text
}

/** The window of a start hour: 16 hours from it, ending at 24 rather than 0. */
export function windowFrom(start: number): [number, number] {
  return [start, (start + HOSTED.windowHours) % 24 || 24]
}

/** Any settings with FoxLeague's fixed values put back: the stored window keeps its start and takes the fixed length. */
export function fixedHosted(s: AgentSettings): AgentSettings {
  const start = Number.isInteger(s.activeHoursUtc?.[0]) && s.activeHoursUtc[0] >= 0 && s.activeHoursUtc[0] <= 23 ? s.activeHoursUtc[0] : HOSTED.windowStartHourUtc
  return { ...s, ...FIXED, activeHoursUtc: windowFrom(start) }
}

/** A hosted team's settings from a player's body: known settable keys only, each within its range. Throws otherwise. */
export function hostedSettings(raw: Record<string, unknown>): AgentSettings {
  for (const k of Object.keys(raw)) {
    if (FIXED_KEYS.has(k)) throw new Error(`${k} is fixed for a team FoxLeague hosts`)
    if (!(HOSTED_SETTABLE as readonly string[]).includes(k)) throw new Error(`unknown setting ${k}`)
  }
  let s: AgentSettings = { ...DEFAULT_SETTINGS }
  if ('level' in raw) {
    const level = raw.level
    const preset = typeof level === 'string' && Object.hasOwn(LEVEL_SETTINGS, level) ? LEVEL_SETTINGS[level] : undefined
    if (!preset) throw new Error(`level must be one of ${Object.keys(LEVEL_SETTINGS).join(', ')}`)
    // The level's money limits and counts; its tick and its swap limit are not a hosted team's.
    const money = Object.fromEntries(Object.entries(preset).filter(([k]) => (HOSTED_SETTABLE as readonly string[]).includes(k)))
    s = { ...s, ...money, strategy: STRATEGY_PRESETS[level as string] ?? s.strategy }
  }
  const limits = Object.fromEntries(Object.entries(raw).filter(([k]) => k !== 'level' && k !== 'strategy' && k !== 'windowStartHourUtc'))
  s = { ...s, ...validateSettingsPatch(limits) }
  if ('strategy' in raw) s.strategy = strategyOf(raw.strategy)
  let start: number = HOSTED.windowStartHourUtc
  if ('windowStartHourUtc' in raw) {
    const v = raw.windowStartHourUtc
    if (typeof v !== 'number' || !Number.isInteger(v) || v < 0 || v > 23) throw new Error('windowStartHourUtc must be a whole hour from 0 to 23')
    start = v
  }
  return fixedHosted({ ...s, activeHoursUtc: windowFrom(start) })
}
