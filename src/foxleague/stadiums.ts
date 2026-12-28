// Home stadiums (FoxLeague's round robins with home and away created once its stadiums open): the terms its tournament
// page serves, the price of a bigger stadium and what it does to the visitors (docs/FOXLEAGUE-INTEGRATION.md 39).
// Every other match is played on neutral ground.

import type { FoxConfig, TournamentStadiums } from './types.ts'

/** Each 10,000 seats make the visitors' seven stats 1 percent lower, after the condition (stadiums.rs edge_pct). */
const SEATS_PER_PERCENT = 10_000

/** The visitors' loss in percent in a stadium of `seats`. */
export function stadiumEdge(seats: number): number {
  return Math.floor(seats / SEATS_PER_PERCENT)
}

/**
 * What one percent of edge adds to the odds of the home team (their logarithm). FoxLeague's simulations of even matches:
 * of the matches one team won the home team won 52 percent at 1 percent of edge, 58 at 5 and 64 at 10.
 */
const LOG_ODDS_PER_PERCENT = 0.055

/**
 * The home team's win chance in a stadium of `seats` from its chance on neutral ground. By the odds, so an even match gains
 * the most and one that is as good as decided next to nothing. The curve of winChance is not used for the seats: it turned
 * 10 percent into 18 points, FoxLeague measured 12.
 */
export function stadiumChance(neutral: number | null, seats: number): number | null {
  if (neutral === null || neutral <= 0 || neutral >= 1) return neutral
  return 1 / (1 + Math.exp(-Math.log(neutral / (1 - neutral)) - LOG_ODDS_PER_PERCENT * stadiumEdge(seats)))
}

/** From when a round robin with home and away created then has home stadiums; null while no time is served. */
export function stadiumsFrom(cfg: Pick<FoxConfig, 'stadiums'> | null | undefined): number | null {
  const at = Date.parse(String(cfg?.stadiums?.new_tournaments_from ?? cfg?.stadiums?.tournaments_live_from ?? ''))
  return Number.isFinite(at) ? at : null
}

/** Whether a tournament is one of those: a round robin with home and away, created once the stadiums were open. */
export function hasStadiums(t: { format?: unknown; home_and_away?: unknown; created_at?: unknown }, cfg: Pick<FoxConfig, 'stadiums'> | null | undefined): boolean {
  const from = stadiumsFrom(cfg)
  return from !== null && t.format === 'round_robin' && t.home_and_away === true && typeof t.created_at === 'string' && Date.parse(t.created_at) >= from
}

const whole = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v > 0

/** The stadium terms of a tournament's page; null when they are not exactly that (unknown: nothing is booked). */
export function stadiumTerms(v: unknown): TournamentStadiums | null {
  if (!v || typeof v !== 'object') return null
  const t = v as Record<string, unknown>
  if (typeof t.booking_open !== 'boolean' || !whole(t.step_price_foxsy) || !whole(t.free_seats) || !whole(t.max_seats) || !whole(t.step_seats) || t.max_seats <= t.free_seats) return null
  return { booking_open: t.booking_open, step_price_foxsy: t.step_price_foxsy, free_seats: t.free_seats, max_seats: t.max_seats, step_seats: t.step_seats }
}

/** What a stadium of `seats` costs by these terms: one price for each step above the free seats. Null: no such stadium. */
export function stadiumPrice(t: TournamentStadiums, seats: number): number | null {
  if (!Number.isSafeInteger(seats) || seats <= t.free_seats || seats > t.max_seats || (seats - t.free_seats) % t.step_seats !== 0) return null
  return ((seats - t.free_seats) / t.step_seats) * t.step_price_foxsy
}

/** A match's public id as FoxLeague serves it (random, url-safe; 22 characters today). */
export const MATCH_ID = /^[A-Za-z0-9_-]{8,64}$/

/** Seats as people read them: "60,000". */
export const seatsText = (n: number): string => n.toLocaleString('en-US')
