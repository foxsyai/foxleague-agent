// Hosted mode (Tier 5, option B): the agent FoxLeague runs for a team whose owner signs every payment. The choices
// below are FoxLeague's, fixed in code (plan of 2026-12-12, sections 4.3 and 5.7): a change is a cost change made in
// code and shipped through FoxLeague's deploy. No setting, level, Admin key or stored value changes them
// (src/hosted/settings.ts puts them back over any stored settings; test/hosted/A2-fixed.test.ts).

export const HOSTED = Object.freeze({
  /** Claude Haiku 5.5: the live agents won as often with it as with Sonnet and Opus, at a third and a sixth of the cost. */
  model: 'claude-haiku-5-5',
  /** High: the effort the live agents measured. Never xhigh: it once filled 48,000 tokens and cut the plan off. */
  effort: 'high',
  /** The most one plan may write: the strategist's room at high (2 x 16,000). */
  roomTokens: 32_000,
  /** The system block is cached for an hour: every hosted team reads the same bytes. */
  cacheTtl: '1h',
  /** A plan every 120 minutes, give or take 10, inside a 16-hour window: 8 plans a game day. */
  tickMinutes: 120,
  tickJitterMinutes: 10,
  windowHours: 16,
  /** The window a team starts with: 06:00 to 22:00 UTC, around the 14:00 UTC game-day reset. */
  windowStartHourUtc: 6,
  /** 30 seconds between actions, every planned action carried out (the self-hosted defaults). */
  minGapSeconds: 30,
  actionProbability: 1,
  /** Chat messages a team may send its manager in a game day. */
  chatPerDay: 10,
  /** The longest strategy a player may write (as propose_strategy). */
  strategyMaxChars: 1_500,
} as const)
