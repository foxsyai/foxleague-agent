// Response shapes of the FoxLeague routes the agent reads (subset of the backend's ts-rs types,
// frontend/src/types/generated; checked against live mainnet answers on 2026-09-28).

/** One value per level of competition. */
export interface LevelValues {
  ranked: number
  bronze: number
  silver: number
  gold: number
}

/** GET /api/config `competition_levels`: what a ranked game costs its starter and what each level earns. */
export interface CompetitionLevels {
  live: boolean
  live_from?: string | null
  ranked_ticket_price_foxsy: number
  xp_factor_pct: LevelValues
  elo_k: LevelValues
  private_bronze_earns: boolean
  competitive_daily_cap: number
}

/** How a tournament's pool is shared, in whole percents summing to 100. */
export interface PrizeSplit {
  winner_percent: number
  runner_up_percent: number
  third_percent: number
  platform_fee_percent: number
}

/** GET /api/config `organizer_fees`: the calendar deposit and the private fee of a tournament's organizer. */
export interface OrganizerFees {
  live: boolean
  live_from?: string | null
  private_match_fee_foxsy: number
  calendar_deposit_per_match_foxsy: number
  calendar_deposit_min_foxsy: number
  calendar_deposit_grace_minutes: number
}

/** GET /api/shop/ranked-ticket. */
export interface RankedTicketView {
  live: boolean
  live_from?: string | null
  /** The full price; `discounted_price_foxsy` is what this wallet pays, the only amount the sale accepts. */
  price_foxsy: number
  tickets: number
  /** The MetaStaking Shop discount of this wallet (FoxLeague 2026-11-16): basis points off, 0 to 1,000. An older answer leaves them out. */
  discount_bp?: number
  discounted_price_foxsy?: number
}

/** POST /api/tournaments/organizer-fee/quote: what a tournament of this shape owes its organizer, before anything is signed. */
export interface OrganizerFeeQuote {
  owed: boolean
  games: number
  private_fee_foxsy: number
  deposit_foxsy: number
  total_foxsy: number
  grace_minutes: number
  no_free_cancel: boolean
}

export interface FoxConfig {
  registration_fee_foxsy: number
  registration_fee_wei: string
  registration_fee_foxsy_wei?: string
  relayer_v3_enabled: boolean
  relays_remaining_today: number
  relayer_max_gas_limit?: number
  relayer_addresses: string[]
  dex_swap_enabled: boolean
  dex_swap_slippage_bps?: number
  dex_swap_max_foxsy?: number
  shop_prices_foxsy: { condition: number; xp_booster: number; training: number }
  common_pack_price_foxsy: number
  common_pack_per_wallet_per_week?: number
  common_pack_available: boolean
  common_pack_unavailable_reason?: string | null
  common_pack_epoch_remaining?: number
  sync_cost_foxsy: number
  /** bronze_min and bronze_max: the band of a paid Bronze, served since FoxLeague's competition levels. */
  tournament_fee_bounds: { silver_min: number; silver_max: number; gold_min: number; bronze_min?: number; bronze_max?: number }
  competition_levels?: CompetitionLevels
  organizer_fees?: OrganizerFees
  /**
   * Yellow card bans and injuries (one switch): live from `live_from`; a ban at `yellow_cards_per_ban` tournament yellow
   * cards. The injury numbers in force (FoxLeague's Admin settings, routes/config.rs CardBansConfig): the chance one
   * called foul injures the card fouled, in basis points, at condition 100 and at condition 30 and below (linear
   * between), and the days out for 1, 2 and 3 or more injuries in one match. An older answer leaves them out.
   * `ban_min_hours` (FoxLeague #923, 21 Dec 2026): a ban made by a match that kicks off from `ban_min_hours_live_from`
   * also lasts at least these hours from that kickoff (0: no time; the moment null while off). From
   * `ban_min_hours_next_live_from` (#983 and #991, 29 Dec 2026) it lasts `ban_min_hours_next` hours and one minute, so a
   * match exactly that many hours later is missed too; both are null while that moment is off, and `ban_min_hours` gives
   * the hours of a match that kicks off now. A card's own time is its `suspended_until`.
   */
  card_bans?: { live: boolean; live_from?: string | null; yellow_cards_per_ban: number; injury_chance_bp_full_condition?: number; injury_chance_bp_condition_floor?: number; injury_days_out?: number[]; ban_min_hours?: number; ban_min_hours_live_from?: string | null; ban_min_hours_next?: number | null; ban_min_hours_next_live_from?: string | null }
  tournament_prize_split: PrizeSplit
  /** The split a private tournament created now pays; the public one until FoxLeague raises its platform fee. */
  private_tournament_prize_split?: PrizeSplit | null
  one_v_one_prize_split: { winner_percent: number; platform_fee_percent: number }
  tournament_defaults: {
    match_stagger_minutes: number
    deadline_grace_minutes: number
    knockout_min_participants: number
    swiss_min_participants: number
    groups_knockout_group_size: number
    one_v_one_max_active_per_user: number
    one_v_one_prize_delivery_seconds: number
    /** FoxLeague's League + Knockout format (admin-created, by invitation) is on; it ships off. */
    league_knockout_enabled?: boolean
    /** A team may leave only if the tournament keeps its min_teams. */
    leave_lock_live?: boolean
  }
  min_field_condition: number
  condition_regen_points_per_day: number
  condition_loss_per_match: number
  condition_loss_per_match_ranked: number
  fusion_costs_foxsy: number[]
  /** The single gate of before 2026-10-12 (still served, no longer what the contract applies once the rows are live). */
  fusion_min_matches?: number
  fusion_match_waiver_floor?: number
  fusion_match_waiver_price_per_match?: number
  /** One match gate per rarity for fusion inputs, listing and the match waiver (live on mainnet from 2026-10-12 16:30 UTC). */
  rarity_match_gate?: RarityMatchGate
  /** How long a fused card waits before it can be a fusion input again (1,209,600 s, 14 days, on mainnet). */
  fusion_card_cooldown_seconds?: number
  /** FOXSY per day of that wait bought off (75 on mainnet, down to a 3-day floor). */
  fusion_cooldown_waiver_price_per_day?: number
  /**
   * The fusion that mints its result (FoxLeague #711 + #736, routes/config.rs FusionMintConfig): from `live_from` the
   * players contract refuses the old fusion and every fusion is a fusionMint prepared by POST /api/fusion/prepare.
   * `paused`: the contract speaks another fusion version than FoxLeague's server, so no fusion can run at all. Read by
   * fusionMode (levels.ts); a block that is not exactly this is unknown, and no fusion is signed.
   */
  fusion_mint?: { live: boolean; live_from: string | null; paused: boolean }
  /**
   * The MetaStaking Shop discount (FoxLeague #744, #765, routes/config.rs): from `live_from` a wallet with FOXSY in
   * MetaStaking pays less in the Shop, and FoxLeague's confirm takes only that wallet's price (shopDiscountLive).
   */
  metastaking_discount?: { live: boolean; live_from: string | null; foxsy_per_step?: number; bp_per_step?: number; max_bp?: number; quote_valid_seconds?: number }
  /**
   * Home stadiums (routes/config.rs): from `new_tournaments_from` a round robin with home and away gets them for good at
   * its create; `tournaments_live_from` is the same time and null while their booking is off too.
   */
  stadiums?: { tournaments_live_from: string | null; new_tournaments_from?: string | null } | null
  /**
   * The ELO pair cap (FoxLeague #746, #751, routes/config.rs): from `live_from` the same two teams move ELO in at most
   * `per_day` meetings a game day (from `reset_hour_utc`), ranked, 1v1s and tournaments together; a later meeting that day
   * moves no ELO for either team and earns everything else.
   */
  elo_pair_cap?: { live: boolean; live_from: string | null; per_day: number; reset_hour_utc: number }
  /**
   * FoxLeague's referral programme, Invite Friends (FoxLeague #755, #779, routes/config.rs): open from `live_from`. The
   * agents take no part in it (owner, 2026-11-19): the snapshot's Referral line says so, and no request of the agent
   * carries an invitation (FoxLeague.register sends the team name and the wallet only).
   */
  referral?: { live: boolean; live_from: string | null }
  /**
   * A card of the saved 18 that is in an auction at a lock or left the wallet is replaced by the game (FoxLeague #980 and
   * #993), while 18 cards of the wallet are outside auctions (squadReplacementLive).
   */
  squad_replacement?: { live: boolean; live_from: string | null }
  auction_enabled: boolean
  /** The percent a bid must stand over the top bid (the players contract's setting, 1 to 50; 5 when unset). */
  auction_min_increment_percent?: number
  marketplace_min_list_price_foxsy?: number
  transfer_cooldown_hours?: number
  league_thresholds?: Record<string, number>
  foxsy_token_id: string
  [key: string]: unknown
}

export interface UserProfile {
  id: number
  wallet_address: string
  /** The team's best XI OVR (FoxLeague's one team OVR since 2026-10-25; leaderboard rows and team answers). */
  best_xi_ovr?: number | null
  username: string | null
  elo_rating: number
  league: string
  matches_won: number
  matches_lost: number
  matches_drawn: number
  team_name: string | null
  badge: string | null
  verified: boolean
  tournament_wins: number
  active_title: string | null
  player_count: number
}

export interface Team {
  id: number
  user_id: number
  name: string
  coach_name: string | null
  formation: string
  lineup: number[]
  substitutes: number[]
  /** Gone from FoxLeague's team answer since 2026-10-25 (kept 0 by the client): best_xi_ovr replaced it. */
  team_overall: number
  best_xi_ovr?: number | null
  badge: string | null
  badge_ipfs_uri?: string | null
  /**
   * True when FoxLeague answered its public view: the formation, the eleven, the bench and the overall go to
   * the team's own session only (since 2026-09-30), so for anyone else they are empty here.
   */
  hidden?: boolean
}

export const STATS = ['speed', 'accuracy', 'defense', 'power', 'control', 'vision', 'stamina'] as const
export type Stat = (typeof STATS)[number]

export type Rarity = 'Common' | 'Uncommon' | 'Rare' | 'Epic' | 'Legendary'
export type Position = 'GK' | 'DEF' | 'MID' | 'FWD'

export const RARITY_CAP: Record<Rarity, number> = { Common: 30, Uncommon: 55, Rare: 75, Epic: 90, Legendary: 100 }

export interface PlayerCard {
  id: number
  nft_nonce: number
  owner_address: string
  name: string
  position: Position
  rarity: Rarity
  shirt_number: number
  level: number
  experience: number
  speed: number
  accuracy: number
  defense: number
  power: number
  control: number
  vision: number
  stamina: number
  speed_synced: number
  accuracy_synced: number
  defense_synced: number
  power_synced: number
  control_synced: number
  vision_synced: number
  stamina_synced: number
  speed_xp: number
  accuracy_xp: number
  defense_xp: number
  power_xp: number
  control_xp: number
  vision_xp: number
  stamina_xp: number
  condition: number
  condition_updated_at: string
  stats_dirty: boolean
  matches_played: number
  competitive_matches: number
  fusion_match_credit: number
  fusion_ready_at: string | null
  goals: number
  assists: number
  listed_for_sale: boolean
  sale_price: number | null
  transferred_at: string | null
  transfer_cooldown_hours: number | null
  minted_at: string | null
  /**
   * Discipline (served since 2026-11-07; the last three move only once `card_bans` is live). `bans_pending` above 0:
   * suspended for the team's next tournament match of more than 2 teams. `injured_until` in the future: out of every
   * match until then (null or a past time: not injured). `suspended_until` in the future (FoxLeague #923, from 25 Dec
   * 2026): the ban's time, out of every tournament match of more than 2 teams that kicks off before it (null or a past
   * time: no time to wait).
   */
  yellow_cards?: number
  fouls_suffered?: number
  ban_yellow_cards?: number
  bans_pending?: number
  injured_until?: string | null
  suspended_until?: string | null
  created_at: string
}

export interface Tournament {
  id: number
  creator_user_id: number
  title: string
  description: string | null
  /** The four formats the agent creates and joins; league_knockout (since 2026-10-15) it joins by invitation only, others never. */
  format: 'knockout' | 'groups_knockout' | 'round_robin' | 'swiss' | (string & {})
  tier: 'bronze' | 'silver' | 'gold'
  featured: boolean
  max_teams: number
  min_teams: number
  entry_fee_foxsy: number
  status: string
  deadline: string
  starts_at: string
  round_interval_minutes: number | null
  has_third_place_match: boolean
  sc_tournament_id: number | null
  winner_user_id: number | null
  runner_up_user_id: number | null
  third_place_user_id: number | null
  created_at: string
  started_at: string | null
  /** The OVR range (FoxLeague, 2026-10-24): the lowest and highest best XI OVR a joining team may have; absent for none. */
  ovr_min?: number | null
  ovr_max?: number | null
  completed_at: string | null
  cancelled_at: string | null
  participant_count?: number
  /** Named only to the 1v1's creator and its target (their own session); null for everyone else, see `targeted`. */
  target_user_id: number | null
  /** A targeted 1v1, whoever asks (FoxLeague hides the target itself from other teams). */
  targeted?: boolean
  /** The 1v1 targets the caller's own team (only with its session). */
  targeted_to_you?: boolean
  challenge_deadline_minutes: number | null
  is_private: boolean
  /** Set by the agent from the tournament's own answer: the split its platform fee pays, fixed when it was created. */
  prize_split?: PrizeSplit | null
  /** Set by the agent: a private tournament its own team is invited to (FoxLeague tells this to the team's session only). */
  invited?: boolean
  home_and_away: boolean
  developer_mode: boolean
}

/**
 * The stadium terms of a tournament (routes/divisions_stadiums.rs): null on neutral ground. Each `step_seats` above the
 * free ones cost `step_price_foxsy` for one match.
 */
export interface TournamentStadiums {
  booking_open: boolean
  step_price_foxsy: number
  free_seats: number
  max_seats: number
  step_seats: number
}

/** A match on the tournament's page: `stadium_seats` null on neutral ground, `stadium_booking_open` as FoxLeague judges it for its home team now. */
export interface TournamentMatchRow {
  id: string
  home_team_name?: string | null
  away_team_name?: string | null
  scheduled_at?: string | null
  stadium_seats?: number | null
  stadium_booking_open?: boolean
}

/** POST /api/stadiums/quote and /book: the price of each named home match and the total. */
export interface StadiumQuote {
  bookings: { tournament_match_id: string; seats: number; price_foxsy: number }[]
  total_foxsy: number
}

export interface TournamentDetail {
  tournament: Tournament
  participants: { id?: number; user_id: number; team_name?: string; wallet_address?: string; elo_rating?: number }[]
  /** The table of a format that has one, from revealed matches only, the first team first. */
  standings?: { participant_id: number; played: number; points: number }[] | null
  matches?: TournamentMatchRow[]
  stadiums?: TournamentStadiums | null
  user_is_participant?: boolean
  /** Only filled for the caller's own session: true when that team is invited to this private tournament. */
  user_can_join_private?: boolean | null
  /** The split this tournament pays, from the platform fee the contract fixed at its creation; null while unknown. */
  prize_split?: PrizeSplit | null
  /**
   * A 1v1 read with the caller's wallet: true when FoxLeague's join gate would refuse it because the team is busy with
   * a tournament (the same rows, matches.rs tournament_busy_exists_sql). FoxLeague answers false on its own failed read.
   */
  viewer_blocked_tournament_window?: boolean | null
  /** A 1v1 read with the caller's wallet: the seconds until that same gate turns on for the team (null: none ahead, or unread). */
  viewer_tournament_window_opens_in_secs?: number | null
  /**
   * Read with the caller's wallet: the sentence a join of this tournament would be refused with now, before any payment;
   * null when it would go on to the payment or FoxLeague could not judge it. It can quote a title a player wrote.
   */
  viewer_join_refusal?: string | null
  [key: string]: unknown
}

export interface LeaderboardPage {
  users: UserProfile[]
  total: number
  limit: number
  offset: number
}

export interface RarityMatchGate {
  rows_live: boolean
  rules_live: boolean
  live_from: string | null
  transfer_lock_hours_per_missing_match: number
  rarities: {
    rarity: string
    level: number
    /** Competitive matches (played plus waived credit) a card needs to be fused or listed. */
    gate: number
    /** Of those, the matches that must really be played. */
    floor: number
    price_per_match: number
    price_per_match_wei: string
    waiver_enabled: boolean
    row_set: boolean
  }[]
}

/**
 * GET /api/shop/medicine/quote (your own injured card): what `days_paid` whole days of medicine cost, and the most
 * days it sells (a third of every injury is always served). POST /api/shop/medicine re-quotes and takes that exact amount.
 */
export interface MedicineQuote {
  player_nonce: number
  injured_until: string
  served_until: string
  price_per_day: number
  max_days: number
  days_paid: number
  /** What to pay: the days' cost less the wallet's MetaStaking discount (FoxLeague 2026-11-16), next to the full cost and the rate. */
  cost_foxsy: number
  full_cost_foxsy?: number
  discount_bp?: number
}

/** GET /api/players/nonce/{nonce}/match-waiver-quote (your own card). */
export interface MatchWaiverQuote {
  max_purchasable: number
  chain_played: number
  credit: number
  price_wei: string
  /** Since 2026-10-12: the gate the contract holds this card to. */
  rarity?: string
  gate?: number
  floor?: number
  price_per_match?: number
  meets_gate?: boolean
}

export interface ShopStatus {
  prices?: Record<string, number>
  /** The wallet's training allowance. FoxLeague may answer null since 30 Dec 2026 (R166A-1): unknown, like a field left out. */
  training?: { daily_free: number; premium_cap: number; used_today: number; premium_used_today: number; slots_banked: number } | null
  /**
   * The XP booster, flat as FoxLeague serialises it (backend/src/routes/shop.rs ShopStatus, :810-816): active when a
   * booster was verified within the last 24 h, and then its expiry (verified_at + 24 h, RFC 3339). Optional only
   * because a missing field is unknown: the rules refuse a purchase unless `xp_booster_active` is a boolean.
   */
  xp_booster_active?: boolean
  xp_booster_expires_at?: string | null
  common_pack_available?: boolean
  common_pack_remaining_this_week?: number
  /** When the pack week starts again: the next Monday at the daily reset (FoxLeague 2026-11-16; it was a rolling 7 days). */
  common_pack_week_resets_at?: string
  common_pack_epoch_remaining?: number
  /**
   * The MetaStaking Shop discount (FoxLeague 2026-11-16, shop_discount.rs): the basis points off every Shop price for this
   * wallet now (0 before the switch and under 10,000 FOXSY of 30-day MetaStaking average), the prices after it (one unit
   * each; several units take the discount once, on their total) and the pack's. FoxLeague's confirm takes only this price.
   */
  metastaking_discount_bp?: number
  discounted_prices?: Record<string, number>
  common_pack_discounted_price_foxsy?: number
  [key: string]: unknown
}

/** GET /api/matches/elo-pair/{user_id} (FoxLeague's elo_pair_cap.rs EloPairStatus): this team and that one this game day. */
export interface EloPairStatus {
  live: boolean
  cap: number
  reset_hour_utc: number
  /** Meetings that moved ELO this game day (applied results only, counted from the switch). */
  meetings: number
  /** A result applied now would move no ELO, until `no_elo_until` (the next daily reset). */
  no_elo: boolean
  opponent_team: string | null
  no_elo_until: string | null
}

export interface DailyAllowance {
  today_count: number
  daily_limit: number
  reset_hour_utc: number
}

export interface ActiveMatch {
  /** A ranked or casual match's id; null for a tournament or 1v1 match (FoxLeague 2026-10-07: see tournament_match_id). */
  match_id: number | null
  /** A tournament or 1v1 match's public id (random, not a sequence); null for a ranked or casual match. */
  tournament_match_id?: string | null
  kind: 'ranked' | 'challenge' | 'tournament'
  status: string
  tournament_id: number | null
  created_at: string
}

export interface MyTournaments {
  active: Tournament[]
  completed: Tournament[]
}

export interface UpcomingMatch {
  tournament_id: number
  tournament_title: string
  round_label: string | null
  /**
   * The group of a group-stage fixture ("A", "B", ...); null for a knockout one, "3rd Place" for the third place match.
   * Optional only because a missing field is unknown: the 1v1 busy rule then cannot tell a group fixture and refuses.
   */
  group_name?: string | null
  is_home: boolean
  opponent_name: string | null
  scheduled_at: string
  strategy_locks_at: string
  locked: boolean
  phase: 'upcoming' | 'locked' | 'live' | 'finished'
  /** The match's public id (random, not a sequence; replaced match_id on 2026-10-07). */
  tournament_match_id?: string | null
  home_score: number | null
  away_score: number | null
}

export interface UpcomingMatches {
  lead_minutes: number
  my_team_name: string | null
  matches: UpcomingMatch[]
}

/**
 * A row of GET /api/matches/history (public for any wallet, newest first, at most 50): revealed matches only, with
 * scores and ELO null until the reveal (backend/src/models.rs MatchHistoryView). A tournament or 1v1 match has its
 * public `tournament_match_id` and no `id`; a ranked or casual match has its `id`.
 */
export interface MatchHistoryRow {
  id: number | null
  tournament_match_id: string | null
  home_user_id: number | null
  away_user_id: number | null
  home_team_name: string
  away_team_name: string
  home_score: number | null
  away_score: number | null
  match_type: string
  status: string
  finished_at: string | null
  home_elo_at_match: number | null
  away_elo_at_match: number | null
  tournament_id: number | null
}

/**
 * What a match's public statistics tell after its reveal: both formations as played, and each eleven's strength as
 * the engine fielded it (the sum over the starters of their seven stats scaled by condition, the unit of "lineup
 * strength"); null when that side's eleven is not in the statistics.
 */
export interface MatchFormations {
  home: string
  away: string
  homeStrength: number | null
  awayStrength: number | null
  /**
   * When the statistics were read (kept with the facts since 2026-10-23). A ranked or casual match's statistics
   * rebuild both elevens at read time from the cards' current synced stats and condition (FoxLeague keeps no kickoff
   * copy for them, matches.rs launch_squad), so its strengths are the match's only when read soon after it.
   */
  readAt?: string
}

export interface ChallengeForMe {
  tournament_id: number
  title: string
  creator_user_id: number
  creator_team_name: string
  entry_fee_foxsy: number
  deadline: string
}

/** GET /api/fusion/can-fuse?nonces=a,b,c (auth, advisory; docs 13.2). */
export interface CanFuse {
  can_fuse: boolean
  reason?: string
  /** FoxLeague serves the wallet spacing left as text ("0d 19h", routes/marketplace.rs can_fuse); seconds in older answers. */
  cooldown_remaining?: number | string | null
  cooldown_end?: string
  dirty_players?: number[]
  blocked_players?: number[]
  min_matches_required?: number
  match_floor_required?: number
}

/**
 * POST /api/fusion/prepare (auth; FoxLeague routes/fusion_mint.rs FusionPrepareResponse): the fusionMint transaction to
 * sign from the switch on. `sc_call_data` is the whole data field (a self MultiESDTNFTTransfer to `receiver`, the players
 * contract), signed with `gas_limit`; FoxLeague's signature in it is accepted until `expiry` (UNIX seconds, 10 minutes).
 * `preview` is the stats part of the card it mints, exactly as the contract will mint it.
 */
export interface FusionPrepared {
  sc_call_data: string
  receiver: string
  gas_limit: number
  expiry: number
  cost_raw: string
  foxsy_token_id: string
  nonces: number[]
  position_choice: number
  preview?: { position: string; rarity: string; ovr: number; stats: { stat: string; value: number; input_values?: number[]; scaled_value?: number }[] }
}

/** GET /api/marketplace/can-list?nonce= (auth, advisory; docs 14.1). */
export interface CanList {
  can_list: boolean
  reason?: string
  can_relist_at?: string | null
  cooldown_remaining_seconds?: number
}

/** A row of GET /api/marketplace/listings (marketplace.rs:99-160); prices in whole FOXSY. */
export interface MarketListing {
  nft_nonce: number
  owner_address: string
  name: string
  position: Position
  rarity: Rarity
  level: number
  speed: number
  accuracy: number
  defense: number
  power: number
  control: number
  vision: number
  stamina: number
  condition: number
  is_auction: boolean
  min_price: number | null
  highest_bid: number | null
  ends_at: string | null
  transferred_at: string | null
  transfer_cooldown_hours: number | null
  /** The card's discipline, as on PlayerCard: a sale keeps its yellow cards, its ban with its time and its injury. */
  yellow_cards?: number
  fouls_suffered?: number
  ban_yellow_cards?: number
  bans_pending?: number
  injured_until?: string | null
  suspended_until?: string | null
}

export interface FloorPrice {
  rarity: Rarity
  floor_price: number
  count: number
}

/** One pending League + Knockout invitation of the signed-in team (GET /api/tournaments/invitations, league_invitations.rs). */
export interface PendingLeagueInvitation {
  tournament_id: number
  title: string
  tier: string
  entry_fee_foxsy: number
  wave: number
  expires_at: string
  seats_lock_at: string
  can_accept: boolean
  refusal: string | null
  prize_atomic: string | null
  /**
   * The held prize is on the tiered terms (FoxLeague #605/#608, owner of FoxLeague 2026-11-02): the top 24, 4 shares
   * to each quarter-finalist, 2 to each round-of-16 loser, 1 to each play-off loser. False (or absent, from an older
   * FoxLeague): split equally among the 8 quarter-finalists.
   */
  prize_tiered?: boolean
}

/** GET /api/tournaments/{id}/invitations (league_invitations.rs LeagueInvitationsView): the parts the agent reads. */
export interface LeagueInvitationsView {
  invitations: { user_id: number; team_name?: string; state: string }[]
  /** When the seats lock (the third wave): leaving refunds the whole entry before it and is refused after it. */
  seats_lock_at?: string
}

/** GET /api/teams/best-xi-ovr: the team's best XI OVR, what an OVR range is checked against at the join. */
export interface BestXiOvr {
  best_xi_ovr: number | null
  formation?: string | null
  complete?: boolean
  cards?: number
}
