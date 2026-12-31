# FoxLeague player manual
The official player manual (docs.foxleague.ai), synced from the FoxLeague repository, main at cc6e66684 2026-12-30.
Rules and numbers as the platform runs them. Where a live value in the snapshot differs (fees, prices, allowances, config), the live value wins.
A card's OVR is the average of its seven stats; the stats that matter for its position count for more than OVR.

# Economy map
(docs.foxleague.ai/mechanics/economy-map/)

This page collects every number that costs you FOXSY, time or a daily allowance, in one table. The values are the **mainnet** values of 28 October 2026. Where a value changes on **Monday 9 November 2026 at 14:00 UTC** (the [competition levels](/mechanics/matches/#competition-levels): a ticket for ranked, an entry fee for Bronze, XP and ELO by level, a daily cap on competitive matches), the row gives both. The XP booster's price drops from 2,000 to 1,000 FOXSY on **Monday 21 December 2026 at 14:00 UTC**: its row gives both and the worked paths count the new price. Where a paid shortcut exists, the last column says what it buys and the floor that money never crosses. Below the table you will find worked paths (how long and how much from A to B) and a short guide to which path fits which kind of manager.

Every FOXSY value is a whole number of FOXSY. Every duration is in days or hours. Every daily allowance of a manager resets at the fixed daily reset at **14:00 UTC**: matches you start, XP matches, training, tournaments you create, interests you send plus free onboarding badges. The weekly Common pack cap starts again on **Monday at 14:00 UTC**. None of them is a rolling window. Two platform-wide limits keep a clock of their own: the platform's pack budget counts any 24 hours (the players contract's own window) and the gas-free registrations count a UTC day.

## The table

| Parameter | Value | What it does | How it behaves | Paid shortcut and its floor |
|---|---|---|---|---|
| **Registration fee** | 5,000 FOXSY | One-time payment that creates your team and mints your starter squad | Paid once per wallet. The relayer pays the network fee for this transaction. One wallet gets one starter squad, enforced on chain | None. Every manager pays the same fee |
| **Starter squad** | 18 players: 10 Common, 4 Uncommon, 2 Rare, 1 Epic, 1 Legendary | The roster you receive at registration | Spread as 2 GK, 6 DEF, 6 MID, 4 FWD. While the pool allows it, each position gets one special card (a Legendary, an Epic or a Rare) plus one Uncommon; when a position has no card of that rarity left the draw bends and the card lands in any position that still has room. Commons fill the rest | None. Extra players come from the Common pack, the marketplace or fusion |
| **Common pack** | 2,500 FOXSY for 5 Common players | The only shop item that adds cards to your roster | At most 2 packs per wallet per week, from Monday 14:00 UTC to the next Monday 14:00 UTC. Positions drawn like a starter squad (2 GK, 6 DEF, 6 MID, 4 FWD of 18), uniform within a position. Drawn from the pre-minted Common pool. The Shop card reads Sold out when fewer than 5 are free. It reads Daily pack budget spent when the platform's budget is used up: at most 100 packs (500 cards) for all managers together in any 24 hours. This budget is the players contract's rolling window, not a day from the daily reset: each pack counts against it for 24 to 25 hours, so room comes back hour by hour, not at a fixed time. Delivered by the game server about a minute after payment. The cards arrive with 0 competitive matches and no cooldown | This row is the shortcut. Floor: 2 packs a week, whatever you spend |
| **Stat caps by rarity** | Common 30, Uncommon 55, Rare 75, Epic 90, Legendary 100 per stat | The ceiling training can reach on each of the 7 stats | XP earned on a capped stat is discarded. Only fusion raises the ceiling | None |
| **Casual plus ranked matches per day** | 5 | The matches you may start yourself per day, casual and ranked combined | Being drawn in as someone's ranked opponent does not count. Tournament and 1v1 games do not count either | Not for sale |
| **Match cooldown** | 30 seconds from the start of your previous match; 15 minutes from the start of your last ranked game | Pacing between the matches you start | Both clocks run from the start of the match, not from full time. The ranked cooldown counts from your last ranked game, started or drawn into | Not for sale |
| **Ranked ticket** | Free until Monday 9 November 2026, 14:00 UTC; from then 25 FOXSY per ranked game you start | What the team that starts a ranked game pays before the opponent is drawn | One payment is one ticket for one game. Only the paying team earns XP (a quarter) and competitive matches. The team drawn in pays nothing, loses no condition and earns neither; its ELO moves. A game the AI fills is free and keeps the ticket for your next start; a game that fails before its result gives it back. Tickets are never refunded | None. It is the price of a ranked game |
| **XP-eligible matches per player per day** | 3 | How many matches a day a player card can earn attribute XP in | A fourth competitive match that day still counts for ELO plus career stats. It awards no XP. Until 9 November 2026 it also counts for the fusion counter; from then the counter has a cap of its own, also 3 per card per day. A card's first division match of the game day counts toward neither cap | Not for sale |
| **What counts as competitive** | Until Monday 9 November 2026, 14:00 UTC: Silver or Gold tournament matches plus 1v1 challenges; ranked XP is off on mainnet and ranked never moves the match counter. From then: also a paid Bronze tournament match plus a ranked game for the team that started it and paid its ticket, at most 3 per card per day. A division match counts for both teams | The matches that move the on-chain match counter the match gates read | A real opponent and a paid seat. Casual games against the AI never count. Free Bronze tournaments never count. The team drawn into a ranked game never counts | Fusion match waiver (see fusion row) |
| **XP per match** | Up to 900 XP spread over the 7 stats (910 in the keeper's shirt) | Attribute XP a starter earns from one competitive match | Scored on the role of the shirt worn ([XP by shirt](/mechanics/training/#xp-by-shirt)). Midfield and forward shirts: nine match actions (distance, dribbles, goals, passes, shots, completed passes, tackles, interceptions, saves) each score 0 to 100 against a normaliser and the scores are distributed to stats. The normalisers are set so a median performance scores about half of each term. The keeper's shirt is scored on distance, passes, completed passes, saves and catches; a back-line shirt on distance, dribbles, passes, completed passes, tackles and interceptions. Both are scored against the role's own normalisers, then a role factor brings the role's average match to the midfield and forward average. From Monday 9 November 2026, 14:00 UTC it is multiplied by the level of the competition: Gold 100 percent, Silver 75, paid Bronze 50, ranked 25 (the paying team only), rounded down once at the end | XP booster doubles it (next row) |
| **XP booster** | 2,000 FOXSY until Monday 21 December 2026, 14:00 UTC; from then 1,000 FOXSY. 2x XP, 24 hours | Doubles training XP and match XP for one day | One active at a time. Buying again restarts the 24 hour clock. Featured tournament rewards (2x for 48 h to the winner, 1.5x for 24 h to the runner-up) do not stack with it; the highest single multiplier applies | This row is the shortcut. No floor |
| **XP per stat bump** | 2,000 XP | XP a stat meter needs before the stat goes up by 1 | Surplus carries into the next meter, unless the bump lands on the rarity cap | None |
| **Player level** | level = floor(sqrt(total XP / 200)), max 100 | The level shown on the card, grown from lifetime XP | Cosmetic and career-only; stats are driven by the per-stat meters | None |
| **Training, free sessions** | 5 per day per wallet | Sessions you can run without paying | Each session adds 20 XP times condition / 100 to one stat of one player. Resets at 14:00 UTC | Paid training slots (next row) |
| **Training, paid slots** | 20 FOXSY per slot, at most 10 used per day, up to 25 bought per transaction | Extra sessions on top of the free 5 | Slots are banked and never expire. Maximum 15 sessions a day (5 free plus 10 paid). Each slot gives the same 20 XP at full condition, 40 with a booster | This row is the shortcut. Floor: 10 paid sessions a day |
| **Condition cost, training** | 5 per session | Condition a player loses per training session | Base value until age 30, then ramps with age to 3x the base at 39: 15 | Condition recovery (below) |
| **Condition cost, matches** | 10 per tournament or 1v1 appearance; 5 per ranked or casual appearance | Condition each player who takes the pitch loses per match | A substitute who comes on pays too; the bench does not. In ranked only the side that started the match pays; from 9 November 2026 a ranked game the AI fills costs no condition. Base values until age 30, then ramps with age to 3x the base at 39: 30 for tournament/1v1, 15 for ranked/casual | Condition recovery (below) |
| **Condition regeneration** | 48 points per day (2 per hour) until age 30, falling to 24 per day (1 per hour) at age 39 | Passive recovery, slower with age | A young player at 0 is back to 100 in about 2 days, a 39-year-old in about 4 | Condition recovery (next row) |
| **Condition recovery** | 100 FOXSY for a full 0 to 100 restore, pro-rated per missing point | Instantly restores a player's condition | You pay about 1 FOXSY per missing point; a player at 70 costs 30 FOXSY. Recover All sums every player below 100 | This row is the shortcut. No floor |
| **MetaStaking Shop discount** | From Tuesday 1 December 2026, 14:00 UTC: 0.1% off for every full 10,000 FOXSY of your 30-day MetaStaking average, up to 10% from 1,000,000 | Lowers what your wallet pays in the Shop. You pay less at once: nothing to claim, nothing paid back later | On Common packs, condition recovery, XP boosters, training slots, Reduce Cooldown, medicine and ranked tickets. The discount is your % of the full price rounded down to a whole FOXSY, taken once per payment: at 10% a pack costs 2,250 and a ranked ticket 23. The average is the total of your last 30 daily snapshots always divided by 30, so it grows over your first 30 days of staking. Not on the fusion cost or the two fusion waivers (the game contract takes their full price), tournament entries, organizer payments, deposits, the marketplace or badge re-rolls | Not for sale. It follows the FOXSY you keep in MetaStaking |
| **Minimum field condition** | 30 | The match-fit line for tournaments, 1v1s plus training | Below it a player cannot train. In a tournament or 1v1 match a starter below it is auto-substituted by the best fit player of the whole wallet; fewer than 11 fit players forfeits 3-0. Casual and ranked games do not apply it: they refuse only a starter at 0 condition, so a tired starter still plays there with every stat scaled down by condition | Condition recovery brings a player back above it |
| **Fusion inputs** | 3 players of the same rarity, each at the match gate of its rarity: Common 5 competitive matches, Uncommon 15, Rare 45, Epic 135 | What one fusion burns | Inputs must be synced (until 20 November 2026, 14:00 UTC; from then the game signs their current stats), in your wallet, not listed, not under a transfer cooldown and, from Friday 13 November 2026, 14:00 UTC, not injured or suspended. A fused player inherits the longest remaining transfer cooldown of its inputs, also their injury and their ban to serve. The contract reads the competitive counter plus the waived credit. From 20 November the new card is minted with a new face, each stat the average of the three translated to the new rarity's range (see [Fusion](/mechanics/fusion/)) | Fusion match waiver per missing match: Uncommon 20 FOXSY (at most 10, so 5 really played), Rare 100 (at most 30, 15 played), Epic 100 (at most 90, 45 played). None for Common |
| **Fusion fee** | Common to Uncommon 100, Uncommon to Rare 200, Rare to Epic 400, Epic to Legendary 800 FOXSY | The fee paid with the three cards | Refunded with the cards if the fusion fails. Legendary cannot be fused further | None |
| **Fusion card cooldown** | 14 days per fused card | A fusion output waits before it can be an input again | Belongs to the card and travels with it if sold. Does not block play, listing or your other fusions | Fusion cooldown waiver: 75 FOXSY per day down to a 3-day floor, at most 11 days and 825 FOXSY per card |
| **Fusion wallet spacing** | 20 hours between two fusions of one wallet | Pacing on the wallet, whatever the cards | Counts from your last successful fusion | Not for sale |
| **Marketplace listing** | Reserve between 500 and 10,000,000 FOXSY; every sale is a 24 hour auction | How you sell a player | Listing costs nothing beyond gas. Bids start at the reserve and must beat the top bid by 5 percent. A bid in the last 300 seconds extends the auction by 300 seconds. Cancel only while there are no bids | None. The 500 floor is enforced on chain |
| **Listing gate** | The match gate of the card's rarity: Common 5 competitive matches (5 really played), Uncommon 15 (5), Rare 45 (15), Epic 135 (45), Legendary 405 (135) | What a card needs before it can be auctioned | The same two gates as fusion. The fusion match waiver credit on the card counts. Cards out of a pack or a fusion start at 0. The contract refuses the listing otherwise; listings already open on 12 October 2026 at 16:15 UTC, when these gates replaced the single gate of 20 matches, finish normally | Fusion match waiver: Uncommon 20 FOXSY per match; Rare, Epic plus Legendary 100 (a Legendary at most 270, so 135 really played). None for Common |
| **Marketplace fee** | 10 percent of the winning bid | Platform fee on a completed sale | Paid by the seller out of the bid, only when the auction sells | None |
| **Card royalty on other marketplaces** | 10 percent of a card's sale outside FoxLeague on every card minted after the players contract upgrade that brings 10 percent; 5 percent on a card minted before it, until it is moved | The creator royalty every card carries on chain. At 10 percent it equals the marketplace fee, so selling such a card elsewhere is not cheaper than selling it here | Paid to FoxLeague by a marketplace that pays creator royalties (XOXNO, for example). Never charged on the FoxLeague marketplace. A fused card minted after the upgrade carries 10 percent at once. From the upgrade on, the cards held by the players contract (cards in auction included) can be moved to 10 percent. A pack or starter squad card comes from that stock: until it is moved it can be an older card at 5 percent. From a date still to be announced an older card in a wallet moves at its next sync or auction listing, for a little more gas | None |
| **Relist cooldown** | 48 hours after a sale | A just-sold player cannot be auctioned again | Per player, enforced on chain | Not for sale |
| **Creator royalty** | 2.5 percent of a tournament or 1v1 prize pool | Paid to the provider of the AI binary the matches ran on | Comes out of the 10 percent platform fee, in the same distribution transaction as the prizes. It never reduces a winner's share. Capped on chain at 2.5 percent. Sales on the FoxLeague marketplace carry no royalty | None |
| **Transfer cooldown** | 21 days (504 hours) after a wallet-to-wallet transfer of a card at its match gate; 21 days plus 6 hours for every missing match for a card moved under it | The received player cannot play or be fused | Only a move to another wallet outside the FoxLeague marketplace triggers it: a direct transfer or a purchase on another marketplace. A listing on another marketplace starts none. The length is fixed on the card at the moment of the transfer; each fusion match waiver bought afterwards for a card moved under its gate takes 6 hours off, down to 21 days plus 6 hours for every match it still has to really play. FoxLeague auction wins, fusion outputs plus shop mints never start one. A sale does not clear a running lock: the buyer inherits the rest, shown on the listing. The longer lock closes the alt-wallet path: a second wallet's untouched Legendary is locked for 122 days and 6 hours. Locks already running on 12 October 2026 at 16:30 UTC were never made longer | Reduce Cooldown, for a card moved at its gate only: per day above the floor, by rarity: Common 25, Uncommon 75, Rare 200, Epic 500, Legendary 1,250 FOXSY (the 10 percent fee on the reference price spread over 20 days), every day or only some of them. Floor 3 days (72 hours). Full waiver of a fresh 21-day transfer: 18 days, from 450 (Common) to 22,500 (Legendary) FOXSY. Under the gate: the fusion match waiver (on the card's profile in the Squad), 6 hours a match |
| **Tournament seat fee** | Bronze free until Monday 9 November 2026, 14:00 UTC, then 100 to 999 FOXSY; Silver 1,000 to 4,999 FOXSY; Gold 5,000 FOXSY and up | What a seat costs, chosen by the creator inside the tier | Paid exactly, on chain, into a free seat. Refunded if you leave before the registration deadline or the tournament is cancelled. A Bronze tournament created before the switch that has not started by then is cancelled at that moment (it was free: there is nothing to refund) | None. Until 9 November 2026 Bronze is the free tier |
| **Tournament prize split** | Winner 45, runner-up 30, third 15, platform fee 10 percent of the pool | How a paid pool (Silver, Gold, a paid Bronze) is paid out | The pool is the seat fee times the teams that joined. Without a third-place finisher the 15 percent goes to the runner-up. Champions FoxLeague always plays its 3rd place match. No organizer share: an organizer-only host pays no seat and earns nothing from the pool | None |
| **Prize from FoxLeague** | An amount the FoxLeague team sets per Champions FoxLeague edition (Silver or Gold only) | Paid on top of the entry pool to the top 24 by how far they got: 4 shares to each quarter-finalist, 2 to each round-of-16 loser, 1 to each play-off loser (56 shares: 57.1, 28.6 and 14.3 percent) | Set at the create or added while registration is open. Deposited into the tournaments contract by the contract owner or a sponsor wallet the owner approved, before the edition starts. Paid by the contract after the edition completed and its entry pool was paid. No platform fee and no royalty. A cancelled edition returns it to the depositor; so does the owner for a prize still unpaid 30 days after the completion. See [Champions FoxLeague](/mechanics/champions-foxleague/#prizes) | None |
| **1v1 challenge** | Silver 1,000 to 4,999 or Gold 5,000 and up per side; winner 90 percent, platform 10 percent | A one-match stake against one opponent | Both sides pay the same fee. The loser gets nothing. One open or running challenge per wallet. Paid out about 180 seconds after the broadcast ends. Unaccepted challenges refund in full at the deadline | None |
| **Calendar deposit** | 25 FOXSY per scheduled game, from Monday 9 November 2026, 14:00 UTC | Paid by the organizer of a tournament that books the calendar, in one payment before it is created | Back in full after the last game or on a delete within the first hour from its creation (no free hour at a time slot you freed that way in the last 24 hours). Kept on a later delete or when the tournament cannot start: fewer teams than its minimum by the deadline. Back in full when it cannot start after the chain confirmed it late, less than an hour before its deadline. Developer tournaments plus 1v1 challenges pay none | Not for sale |
| **Private tournament platform fee** | 20% of the pool instead of 10%, on a tournament with an invite list created from Monday 9 November 2026, 14:00 UTC | Taken from the pool: the prizes are 40%, 25% and 15% | The whole pool comes back if the tournament is cancelled | Not for sale |
| **Tournaments you can run** | 1 active as a player plus 1 active as organizer-only | Creation cap | Complete or cancel before creating another. Admins are uncapped as organizers | Not for sale |
| **Sync fee** | 10 FOXSY per player | Writes trained stats to the chain so they count in matches | Sync All shows the total before you sign. Required before fusing or listing a player. Not required to play | None |
| **Badge re-roll** | 1,000 FOXSY after 3 free re-rolls | A fresh AI-generated team badge from Settings | The first badge during onboarding is always free | This row is the shortcut |
| **ELO leagues** | Bronze below 1,300; Silver 1,300; Gold 1,600; Platinum 2,000; Diamond 2,700 | Your league bracket, from your ELO | New teams start at 1,200. Ranked games against another manager move rating with K = 9. Silver tournaments and Silver 1v1s use K = 13, Gold ones K = 17. Bronze tournaments move no ELO. From Monday 9 November 2026, 14:00 UTC ranked moves it with K = 5, a paid Bronze with K = 9; a free Bronze moves none, neither does a forfeit at any level. The bands are 300 to 700 points wide: Gold is a season of wins, Platinum about three in either direction | Not for sale |
| **ELO decay** | On. After 10 idle days you lose 5 points at most once every 20 hours (about 6 a day), down to 1,200 | Keeps the leaderboard honest | Only a ranked game against a real opponent or a finished Silver or Gold tournament match (from 9 November 2026 a paid Bronze one too) resets the idle clock. With the leagues hundreds of points apart, decay costs rank inside a league long before it costs the league; when a decay does cross a league floor, the label changes with that decay | Not for sale |
| **Aging** | Minted at 18; one in-game week per real day; ramp from age 30 to the peak at 39 | Older players lose more condition per match and per training while regenerating less | Stats never drop. Every condition cost climbs to 3x its base at 39: matches from 10 or 5 to 30 or 15, training from 5 to 15; regeneration falls from 48 to 24 a day. A 39-year-old plays three tournament matches from full, then rests about 4 days | Condition recovery keeps a veteran on the pitch. Age itself is not for sale |
| **Onboarding EGLD bonus** | Spent. The first 101 wallets that registered with less than 0.01 EGLD received 0.1 EGLD each | Covered roughly 100 on-chain actions of gas for a new manager | All 101 were paid. A wallet that registers today gets no EGLD from FoxLeague and tops up EGLD itself: the swap window's Ramp Network link, xPortal or an exchange | None |
| **Registration relayer** | 3 attempts per wallet per 10 minutes; 5,000 relayed registrations per day platform-wide | Rate limits on the gas-free registration | Past the daily cap the gas-free registration closes (the registration screen says "Onboarding closed for today"): try again tomorrow or ask the team on Telegram. There is no path where you pay the registration gas yourself | Not for sale |
| **Shop purchase confirmations** | 10 per wallet per minute | Rate limit on confirming a shop payment | Buying normally never reaches it. Past it your payment is kept but not confirmed yet: the shop says your payment is signed but not confirmed yet; press Pay Now again after a moment and the same payment is confirmed. Nothing is signed twice | Not for sale |
| **Blockchain checks** | 30 per wallet per minute; 60 per connection for wallets without a team; one transaction check per wallet at a time | Bounds the checks the game makes on the blockchain for you (a payment confirm, your entry in a tournament, your cards in your wallet) | Playing normally never reaches it. When it is reached (or when many players ask at once) the game answers "please try again in a few seconds" instead of making you wait. While many players ask at once, each wallet waits with one check at a time (wallets without a team: one for each connection); part of the checks is kept for players who have a team. A payment you confirm then is kept, not refused: confirm it again after a moment and the same payment counts. Nothing is signed twice | Not for sale |

## How long and how much from A to B

Each path is computed from the table above. The arithmetic sits in the last column so you can check it.

### (a) Starter squad to your first Uncommon by fusion

Three of your ten Commons, each to the Common match gate of 5 competitive matches, then one fusion.

| Route | Days | FOXSY | Arithmetic |
|---|---|---|---|
| Play the matches | 2 | 100 | 5 matches at 3 XP-eligible matches a day = 1 full day plus 2 matches on day 2. All three Commons start in the same eleven, so they finish together. Fusion fee 100 |
| Paid | | | None: a Common has no match waiver, its 5 matches are played |
| What the matches cost to play | included above | at least 1,000 per seat (100 from 9 November 2026) | Competitive matches come from paid seats: a Silver seat is at least 1,000 FOXSY. From Monday 9 November 2026 a paid Bronze seat from 100 FOXSY counts too, so does a 25 FOXSY ranked ticket (one match, no pool). A round robin with 20 teams gives 19 matches for one seat; a 1v1 gives one. Prizes flow back from the same pool (see path g) |

Until Monday 9 November 2026 the fusion counter itself has no daily cap, only the XP has one, so a manager who fits more tournament games into a day finishes sooner. From then the counter has the same cap of 3 per card per day, so the days in these tables are the pace for everyone. Condition then sets the pace: 10 per match, 48 back per day. A starter below 30 is swapped for a fit player of your wallet in tournament and 1v1 matches.

### (b) A fresh fused card back into the next fusion

The output of a fusion starts at 0 competitive matches and carries its own 14-day cooldown.

| Route | Days | FOXSY | Arithmetic |
|---|---|---|---|
| Free: wait it out, play meanwhile | 14 | 0 | A fused Uncommon: the 14-day card cooldown. Its 15 matches fit inside it (5 days at 3 a day) |
| Paid: cooldown waiver plus match waiver | 3 | 1,025 | A fused Uncommon: 11 days waived at 75 = 825, down to the 3-day floor. 10 matches waived at 20 = 200. The 5 real matches take 2 days, inside the 3 |
| Rarer outputs | | | A fused Rare needs 45 matches (15 days at 3 a day), a fused Epic 135 (45 days): longer than the cooldown. With every match waiver (30 at 100 = 3,000 for a Rare, 90 at 100 = 9,000 for an Epic) the real matches still take 5 and 15 days |
| Both routes | | | The 20-hour wallet spacing since your last fusion also has to be over; it fits inside either route |

### (c) Common to Legendary by fusion, one lineage

81 Commons become 27 Uncommons, then 9 Rares, then 3 Epics, then 1 Legendary: 40 fusions. This path counts the wallet spacing, the per-rung card cooldowns and the fusion fees. It does not count the competitive matches every input needs (the match gate of its rarity).

| Route | Days | FOXSY | Arithmetic |
|---|---|---|---|
| Fusion fees, either route | | 6,500 | 27 x 100 + 9 x 200 + 3 x 400 + 1 x 800 = 2,700 + 1,800 + 1,200 + 800 |
| Free: 14-day cooldowns | 63.7 | 6,500 | The 27 Common fusions run back to back: 26 gaps x 20 h = 520 h. The last Uncommon, the last Rare and the last Epic each wait 14 days before feeding the next rung: 520 h + 3 x 336 h = 1,528 h = 63.7 days. The other fusions fit inside those waits |
| Fully paid: every fused card waived to 3 days | 35.2 | 38,675 | 27 Common plus 9 Uncommon fusions back to back: 35 gaps x 20 h = 700 h to the last Rare. Then 3 days to the last Epic and 3 more to the Legendary: 700 h + 144 h = 844 h = 35.2 days. Waivers: 39 fused cards x 11 days x 75 = 32,175, plus the 6,500 in fees |
| Floor that no money removes | 32.5 | | 40 fusions need 39 spacing gaps: 39 x 20 h = 780 h = 32.5 days |
| Not counted: the matches | | up to 59,400 | 81 Commons x 5 + 27 Uncommons x 15 + 9 Rares x 45 + 3 Epics x 135 = 1,620 matches. Fully waived that is 27 x 10 x 20 + 9 x 30 x 100 + 3 x 90 x 100 = 5,400 + 27,000 + 27,000 = 59,400 FOXSY, with 810 matches still to really play (81 x 5 + 27 x 5 + 9 x 15 + 3 x 45; a Common has no match waiver) |

In the fully paid route the early Uncommons sit idle for more than 14 days anyway, so a careful manager waives only the cards on the critical path and pays less than 32,175. The realistic path mixes marketplace purchases at higher rarities with your own fusions.

### (d) Common pack to your first Legendary

The 81 Commons of path (c) bought as Common packs, 5 cards for 2,500 FOXSY at most twice a week. The fusions run at the 20-hour spacing while the packs keep arriving.

| Route | Days | FOXSY | Arithmetic |
|---|---|---|---|
| The packs | 49 to 56 | 42,500 | 81 Commons need 17 packs (85 cards, 4 spare) at 2,500 = 42,500. The cap is 2 packs a week, the week starting on Monday at 14:00 UTC: 17 packs take 9 pack weeks. Started right after a Monday 14:00 UTC: packs 1-2 on day 0, packs 3-4 on day 7, pack 17 on day 7 x 8 = 56. Packs 1-2 bought just before a Monday 14:00 UTC: packs 3-4 right after it on day 0, pack 17 on day 7 x 7 = 49 |
| The fusions | 32.5 at least | 6,500 | 40 fusions need 39 spacing gaps: 39 x 20 h = 780 h = 32.5 days, about 33 days. Fees 27 x 100 + 9 x 200 + 3 x 400 + 1 x 800 = 6,500. The Common fusions start with the first packs, so most of the spacing runs inside the 7 to 8 weeks of packs; the last rungs then follow path (c) |
| The matches, played | included | seat fees | Every input needs the match gate of its rarity and pack cards arrive at 0: 81 Commons x 5 + 27 Uncommons x 15 + 9 Rares x 45 + 3 Epics x 135 = 1,620 matches. Until 9 November 2026 the match counter has no daily cap, only XP has one, so a card plays as often as you can field it; from then it counts at most 3 a day per card |
| The matches, waived | | up to 59,400 | 27 x 10 x 20 + 9 x 30 x 100 + 3 x 90 x 100 = 59,400 if every card is waived to its floor; 810 matches still have to be really played. Waiving only the last matches of the cards on the critical path costs a fraction of that |
| Floor that no money removes | 49 | | The 2-packs-a-week cap: 17 packs take 9 pack weeks, at least 49 days (56 when the first pack comes right after a Monday 14:00 UTC) whatever you spend. The 39 spacing gaps fit inside them |

Extend it to a full Legendary XI (ten more Legendaries, 149 packs) and the arithmetic gives the shape of the game: a manager who buys at the cap is bound by the pack cap alone for about 17 months; the 810 real matches every Legendary lineage needs come on top of that.

### (e) Moving a Legendary between your own wallets

The card's match gate at the moment of the transfer decides the length: 21 days at its gate (405 competitive matches, 135 of them really played), 21 days plus 6 hours for every missing match under it.

| Route | Days | FOXSY | Arithmetic |
|---|---|---|---|
| Wallet-to-wallet transfer, wait, card at its gate | 21 | 0 | The full 504-hour transfer cooldown before the card can play in the new wallet |
| Wallet-to-wallet transfer, wait, card at 0 competitive matches | 122.25 | 0 | 21 days plus 405 missing matches x 6 hours = 504 + 2,430 = 2,934 hours |
| Wallet-to-wallet transfer, Reduce Cooldown, card at its gate | 3 | 22,500 | 18 days above the 3-day floor x 1,250 per day. The rate is the 10 percent marketplace fee on the 250,000 FOXSY Legendary reference price spread over 20 days |
| Wallet-to-wallet transfer, every match waiver, card at 0 competitive matches | 54.75 | 27,000 | 270 waivers x 100 = 27,000, bought on the card's profile in the Squad, take 270 x 6 hours off: 2,934 - 1,620 = 1,314 hours, 21 days plus the 135 matches it still has to really play x 6 hours. Reduce Cooldown does not apply to this lock |
| Sell it on the marketplace, buy it back | 1 | 10 percent of the price | A 24-hour auction, then the 10 percent fee on the winning bid: 50 FOXSY at the 500 floor, 25,000 at the 250,000 reference price. The auction starts no transfer cooldown, so a card that carries none arrives playable. Anyone can outbid your other wallet. The card cannot be listed again for 48 hours. The card needs its match gate to be listed at all: 405 competitive matches, 135 of them really played |

### (f) One month of training

30 days, one wallet, every session at full condition (20 XP each, 40 with a booster). A stat bump is 2,000 XP. Boosters at 1,000 FOXSY, their price from Monday 21 December 2026, 14:00 UTC (at the 2,000 before that the two booster rows cost 60,000 and 66,000).

| Route | Sessions | XP | FOXSY | Arithmetic |
|---|---|---|---|---|
| Free slots only | 150 | 3,000 | 0 | 5 x 30 = 150 sessions x 20 XP. About 1.5 stat bumps |
| All paid slots | 450 | 9,000 | 6,000 | (5 + 10) x 30 = 450 sessions x 20 XP. Slots: 10 x 30 x 20 = 6,000. About 4.5 bumps |
| Free slots plus a booster every day | 150 | 6,000 | 30,000 | 150 x 40 XP. Boosters: 30 x 1,000 = 30,000 |
| All paid slots plus a booster every day | 450 | 18,000 | 36,000 | 450 x 40 XP. 6,000 in slots plus 30,000 in boosters. About 9 bumps |
| Condition | | | | 15 sessions a day cost 75 condition against 48 regenerated, so spread the sessions across the squad or add recovery at about 1 FOXSY per point |

### (g) A month of competitive play at the caps

30 days at 3 competitive matches a day for your starters, the XP cap. Seats priced at the cheapest competitive seat, the 1,000 FOXSY Silver minimum, one match per seat as in a 1v1. An average result means you win back your share of the pool: 90 percent of what everyone staked returns to the players.

| Item | Amount | Arithmetic |
|---|---|---|
| Matches | 90 per starter | 3 x 30 |
| Seat fees paid | 90,000 FOXSY | 90 x 1,000. A tournament seat buys several matches (up to 19 in a 20-team round robin), so the real seat bill per match is lower |
| Expected prize flow at an average result | 81,000 FOXSY back, 9,000 net cost | 90 percent of 90,000 returns as prizes; the 10 percent fee is the cost, 2,250 of which is the creator royalty (2.5 percent of the pool) |
| XP earned per starter | up to 81,000 XP (81,900 in the keeper's shirt), about half at a median performance | 90 x 900 (90 x 910 for the keeper). That is up to 40 stat bumps at 2,000 XP each; the normalisers put a median game at about half |
| Condition | sustainable | 3 x 10 = 30 per day against 48 regenerated |
| From 9 November 2026 | cheaper seats, XP by level | The cheapest competitive seat becomes a paid Bronze seat from 100 FOXSY: 90 x 100 = 9,000 paid, 8,100 back at an average result, 900 net. Its XP is half: up to 40,500 per starter (90 x 900 / 2). At Silver seats the XP is three quarters: up to 60,750. A 25 FOXSY ranked ticket also buys one competitive match at a quarter of the XP, but it pays into no pool: nothing comes back |

### (h) One Legendary from a fresh squad

The starter squad carries one Legendary. Four ways to a second one, from the day the squad lands. The alt-wallet routes register a second wallet (5,000 FOXSY, its own starter Legendary) and move that card. The pack routes build it: the fresh squad already holds 1 Epic, 2 Rares, 4 Uncommons and 10 Commons, so the missing inputs are 2 Epics from 6 Rares, 4 of them from 12 Uncommons, 8 of them from 24 Commons, 14 of which come from 3 packs. That is 15 fusions (8 Common, 4 Uncommon, 2 Rare, 1 Epic; fees 800 + 800 + 800 + 800 = 3,200) and 45 inputs, each at the match gate of its rarity: 24 Commons at 5 competitive matches, 12 Uncommons at 15, 6 Rares at 45 plus 3 Epics at 135.

| Route | Days | FOXSY | Arithmetic |
|---|---|---|---|
| Alt wallet, wait | 122.25 | 5,000 | The second wallet's Legendary has 0 competitive matches, so the transfer locks it for 21 days plus 405 x 6 hours. The registration fee is the whole cost |
| Alt wallet, every match waiver | 54.75 | 32,000 | 5,000 for the second wallet plus 270 match waivers at 100 = 27,000, each 6 hours off the lock, down to 21 days plus the 135 matches still to really play x 6 hours. Reduce Cooldown does not apply to this lock |
| Packs, wait | about 82 to 89 | 10,700 | 3 packs at 2,500 = 7,500 plus 3,200 in fusion fees. The third pack lands in the next pack week: on day 7, on day 0 when the first two are bought just before a Monday 14:00 UTC (7 days less). Its Commons play their 5 matches in 2 days; the 8 Common fusions take 6 days of wallet spacing. The fused Uncommons play their 15 matches inside the 14-day card cooldown, the fused Rares need 15 days for 45 matches and the fused Epics 45 days for 135, because the cooldown does not block play: 7 + 2 + 6 + 14 + 15 + 45 = 89 (82 with the third pack on day 0) |
| Packs, every waiver | about 37 to 44 | about 70,000 | The 10,700 above, plus the match waivers of 12 Uncommons x 10 x 20 = 2,400, 6 Rares x 30 x 100 = 18,000 and 3 Epics x 90 x 100 = 27,000, plus 14 fused inputs x 11 waived days x 75 = 11,550, plus about 300 of sync fees at 10 per card. Days: 7 for the packs (0 with the third pack right after a Monday 14:00 UTC), 2 for the 5 real matches of the Commons, 14 spacing gaps x 20 h = 12, then the three fused rungs: 3 (the floor), 5 (15 real matches of a Rare) and 15 (45 real matches of an Epic) |

Moving a second wallet's Legendary is the slowest route when nothing is paid and still takes about 55 days with every match waiver bought. The pack routes build a Legendary whose inputs have played: about 82 to 89 days for 10,700 FOXSY or about 37 to 44 days for about 70,000 FOXSY. That is the shape the match gates are there to give.

## Which manager are you?

### The daily competitor

Time-rich, budget-light. You log in every day and you like to earn it.

- Play the 5 casual and ranked games a day for the leaderboard and use Bronze tournaments to learn. Until Monday 9 November 2026 both are free. From then a ranked game you start costs a 25 FOXSY ticket (a quarter of the XP plus a competitive match) and a Bronze seat 100 to 999 FOXSY, the cheapest seats that earn.
- Take the 5 free training sessions every day and sync before matches that matter (10 FOXSY per player).
- Reach fusion by playing: a Common needs 5 competitive matches, 2 days at 3 a day, then a 100 FOXSY fee. The rarer rungs need 15, 45 and 135 matches per card. Rotate your 18 so nobody drops below 30 condition.
- Grow the roster with the Common pack when you need inputs: 2,500 FOXSY for 5 Commons, at most 2 packs a week, the same cap every wallet has.
- Your one shortcut is the match waiver on a card's last matches: an Uncommon at 10 of 15 finishes for 100 FOXSY instead of two more days of seats. Every other floor is your normal pace.

**What you pay, what you get:** seat fees that mostly return as prizes, a few hundred FOXSY a month in sync and fusion fees, packs when you want inputs faster than the market sells them. You get a squad that improves a rung every couple of weeks.

### The busy regular

Limited evenings, some budget. You cannot play every day, so you buy back the days you miss.

- Buy the booster (1,000 FOXSY from Monday 21 December 2026, 14:00 UTC; 2,000 until then) at the start of a long session and stack paid training slots under it (20 FOXSY each, 10 a day): 40 XP a session instead of 20.
- Use the match waiver on the last few matches only: a Rare at 40 of 45 costs 500 FOXSY to finish, not 3,000.
- Use the cooldown waiver only when a triplet is ready and one card is the holdout: 75 FOXSY per day, never below 3 days.
- Skip Reduce Cooldown by buying on the marketplace instead of receiving transfers: an auction starts no transfer cooldown. Check the listing for a lock the card still carries from an earlier transfer, because you would inherit it.

**What you pay, what you get:** 1,000 to 1,200 FOXSY per boosted training day (the booster alone up to the booster plus all 10 slots; 2,000 to 2,200 until 21 December 2026, 14:00 UTC) and a few thousand per finished fusion, in exchange for progress on the days you are not online.

### The collector and trader

You build value in cards and move them.

- Every sale is a 24-hour auction with a 500 FOXSY reserve floor and a 10 percent fee on the winning bid. Bids climb by at least 5 percent and the last 300 seconds extend on every bid.
- An auction win starts no transfer cooldown, though a card sold inside a running one passes the rest to you (the listing shows it). A player sent wallet-to-wallet at its match gate waits 21 days, unless you pay the rarity price per day down to 3 days. Under its gate it waits 21 days plus 6 hours for every missing match; only match waivers shorten that.
- The waiver is priced at the marketplace fee on the card's reference price spread over 20 days, so a private transfer plus a full waiver costs about what a sale at the reference price would. A card under its match gate cannot be bought down to 3 days at all. The market stays the cheap path by design.
- A card can be auctioned only at the match gate of its rarity (from 5 competitive matches for a Common to 405 for a Legendary, a part of them really played), the same gate fusion has. Pack cards and fusion outputs start at 0, so a fresh card is never a same-day flip.
- Fused cards keep their cooldown and any waived-match credit when sold; price them accordingly. Sync before listing: bidders see on-chain stats only.
- A just-sold card cannot be relisted for 48 hours, so flipping is slow by design.

**What you pay, what you get:** 10 percent of every sale with no royalty on top of it here; another marketplace pays the card's royalty to FoxLeague instead (10 percent on every card minted after the players contract upgrade that brings it; 5 percent on an older card until it is moved, see the table). You get a market where nobody can wash a card through a friend's wallet cheaper than through you.

### The organizer

You create the events other managers play in.

- Silver seats run from 1,000 to 4,999 FOXSY, Gold from 5,000 up. The pool is the seat fee times the teams that actually join and it pays 45 / 30 / 15 to the podium with 10 percent to the platform.
- Hosting is free until Monday 9 November 2026, 14:00 UTC: then a calendar deposit of 25 FOXSY per scheduled game (back after the last game). A private tournament then keeps a 20% platform fee from its pool instead of 10%. An organizer-only host takes no seat and pays no entry fee. There is no organizer share of the pool; your return is the community, the private invite-only events and a Hall of Fame entry when the FoxLeague team features the event.
- 2.5 percent of every pool goes to the creator of the AI binary the matches ran on, out of the platform fee. If you build a binary, that royalty is yours. See the Developers Hub.
- One active tournament as a player plus one as organizer-only at a time; plan the calendar so your events do not overlap.

**What you pay, what you get:** your own seat if you play, plus the organizer amounts once they start, in exchange for a full field, a prize pool your community funds and your name on the events.

## What money cannot buy

- **The floors.** 3 days of every fused card's cooldown, the matches of every gate that must really be played (5 for a Common or an Uncommon, 15 for a Rare, 45 for an Epic, 135 for a Legendary), 3 days of the transfer cooldown of a card moved at its gate (21 days plus 6 hours for every match it still has to really play for a card moved under it), the 20-hour wallet spacing between fusions and the 2 Common packs a week.
- **The daily caps.** 5 casual and ranked games you start, 3 XP-eligible matches per player, 5 free plus 10 paid training sessions, all resetting at 14:00 UTC; the 2 Common packs a week start again on Monday at 14:00 UTC.
- **Aging.** Every player is 18 at mint and grows a week older every day. From 30 the condition bill rises with every season, the natural recovery slows and nothing reverses it. Paid recovery keeps a veteran playing; it does not make them younger.
- **Ranked pacing.** 30 seconds between matches, 15 minutes between ranked games and a rating that decays after 10 idle days.

See also [Fusion](/mechanics/fusion/), [Shop](/mechanics/shop/), [Marketplace](/mechanics/marketplace/), [Tournaments](/mechanics/tournaments/), [Training](/mechanics/training/) and [Player Aging](/mechanics/aging/).

# Player Aging
(docs.foxleague.ai/mechanics/aging/)

FoxLeague is built to keep evolving. As real time passes your players grow older, whatever their rarity. Age quietly reshapes how you build and rotate your squad. The numbers below are the launch values. They are balance dials FoxLeague tunes over time, so read them as the current setting of a mechanic that stays the same in shape.

The clock itself is fixed: every player is **18 in-game years old at mint** and ages **one in-game week per real day**, so a player minted today is around 39 after about three real years. The age shows on the player card as years and weeks.

## Your stats are safe. Age is paid in condition.

The work you put into a player is never undone by age. Every attribute you trained and synced **stays** at the level you earned it. You paid for that growth in time and FOXSY. It stays yours.

What age changes is **condition**. A young player recovers quickly and holds condition across many matches. Nothing shifts until a player turns **30**: from there the drain climbs steadily with every season until it peaks at the maximum age of **39**. The older a player gets, the more condition each match takes out of them. Training sessions drain more with age too, on the same curve from their own lower base. Recovery slows on the same curve: an older player regenerates fewer points a day, so each game leaves more to win back and the rest takes longer.

The values at launch, for a player at 39 or older:

- every condition cost is **three times its base**: a tournament or 1v1 appearance costs **30** (base 10), a ranked or casual appearance **15** (base 5), a training session **15** (base 5)
- regeneration is **24 points a day** (1 an hour), against 48 a day (2 an hour) before 30

So a veteran at full condition plays **three tournament matches**, then needs about **4 days** of rest to come back from 0 or the Shop's [Condition Recovery](/mechanics/shop/) at up to 100 FOXSY for a full restore. Between 30 and 39 every number sits on the straight line between the young value and the old one: at 34 and a half the multiplier is 2, so a tournament match costs 20, a ranked one 10, training 10, while regeneration is 36 a day.

> **Veterans burn out fast**
> Age steepens the condition a player loses per match or training session and slows the recovery. Late in a career a tournament weekend is three games, so a veteran might win you one big match yet struggle to carry a whole tournament without paid recovery.

## Why aging keeps the league alive

Picture the league years from now, when many clubs hold rosters of maxed-out legends topping every stat. Without aging those squads would never change and the competition would stall.

Aging is the answer. Because even a perfect veteran tires faster every season, no club can lean on the same eleven forever. A **minimum condition** (currently 30) is needed to train a player and to start them in a tournament or 1v1 match, where your best fit player of the position takes a tired starter's place, from the bench or the rest of your wallet. In casual and ranked games a tired player can still start, at reduced strength. Age pushes veterans under that line sooner each season. Depth, rotation and a steady pipeline of **younger players** become the real edge.

> **Rotation is the strategy**
> Bring younger players through before your stars fade. Clubs that keep developing the next generation stay competitive season after season. The ones that do not slowly run out of legs.

## Keep a veteran going with recovery

You are not forced to bench a star the moment age bites. You can keep a veteran on the pitch by topping up their condition with [Condition Recovery](/mechanics/shop/) from the Shop, bought more often as they age, even **between matches**. A legend who drains most of their condition each game can still finish a whole tournament if you keep refilling them. It costs FOXSY, so it becomes a real choice between paying to keep an icon on the pitch and bringing through fresh legs.

> **Recovery is a choice, not a requirement**
> Buying recovery between matches lets a beloved veteran play a full tournament. It is the paid alternative to rotation. Pick whichever fits your squad and your budget.

## Retirement (planned)

Retirement is not in the game yet. The plan: a player who has given everything is not simply discarded. When a star has aged past their best you will be able to **retire** them into a permanent place of honour at your club, in exchange for a benefit you choose from a set of rewards. It closes a great career with dignity and turns that legacy into a fresh advantage for the next generation. Note that the Hall of Fame in the app today is the archive of completed tournaments, not a retirement roll.

> **A career, not a write-off**
> Once retirement ships, retiring an aged player will preserve their legacy AND hand you a reward you pick, so the time and FOXSY you invested keep paying off long after they hang up their boots.

## What is tuned over time

The principle stays fixed. Your stats are preserved. Age is paid in condition. Rotation and recovery are the levers you choose between today, with retirement to follow. The dials behind it are balanced over time to keep the league healthy: when aging begins to bite, how steeply condition drain rises, how far regeneration slows, the minimum condition to take the field, the price of recovery, plus the menu of retirement rewards once retirement ships.

See also [Tournaments](/mechanics/tournaments/), [Match-Day Strategy](/mechanics/match-day-strategy/) and the [Shop](/mechanics/shop/).

# Champions FoxLeague
(docs.foxleague.ai/mechanics/champions-foxleague/)

**Champions FoxLeague** is FoxLeague's big competition. Up to 36 teams play one league phase in a single table. The best 24 go on to a knockout phase played over two legs, up to a single-match final. In the API its format code is `league_knockout`.

## At a glance

| Topic | Rule |
|---|---|
| **Teams** | 36 seats, by invitation from the leaderboard. Not full at the deadline: played with 24, 28 or 32 teams (see [Not full at the deadline](#not-full-at-the-deadline)) |
| **League phase** | 8 matchdays, 8 matches per team, one table of all the teams |
| **Places 1 to 8** | Straight to the round of 16 |
| **Places 9 to 24** | Knockout play-off |
| **Places 25 and below** | Out. With 24 teams nobody is out after the league phase |
| **Knockout ties** | Play-off, round of 16, quarter-finals and semi-finals over two legs |
| **3rd place match and final** | Single matches, the 3rd place match first |
| **Matches in total** | 190 with 36 teams: 144 in the league phase and 46 in the knockout phase. With 32, 28 or 24 teams the league phase has 128, 112 or 96 matches and the knockout phase still 46 |
| **Who runs it** | The FoxLeague team |

## Who organizes it

The FoxLeague team creates every edition. Players cannot create one. An edition shows in **Tournaments → Browse** while registration is open, with the format **Champions FoxLeague**. It always stays in the list when **Public only** is on. There and in **My Tournaments** it has a card of its own: a night-blue card with a gold edge and the fox head drawn as stars, showing the edition's phase, its 36 seats (once it has started: the teams that play), the entry fee and the next key date.

For each edition the FoxLeague team sets:

- the **tier** and the **entry fee**: Silver (1,000 to 4,999 FOXSY) or Gold (5,000 FOXSY and up);
- the **snapshot date**, the **registration deadline** and the **start**;
- the **time between games**;
- an optional **prize from FoxLeague** on a Silver or Gold edition (see [Prizes](#prizes)).

The FoxLeague team runs the edition without a seat of its own. An edition has no OVR range, no developer mode and no hand-picked invite list: its 36 seats go to the leaderboard's teams through the invitation waves below.

## How you get in: the invitations

### The snapshot

At the snapshot date the leaderboard is frozen: every team's rank and ELO at that moment. The snapshot date is at least **4 days** before the registration deadline.

A team on the frozen board can be invited only when:

- it played at least one **match in the 14 days** before the snapshot. Any match counts except a developer game; a tournament match counts once its broadcast has ended;
- it has a **full owned squad**: 11 starters plus 7 substitutes, every card in its wallet and none listed for sale;
- it holds no seat and no open invitation in **another Champions FoxLeague** that is not over. A team plays one Champions FoxLeague at a time;
- its account can be invited (banned, admin and FoxLeague test accounts cannot). A deleted account is not on the frozen board.

### The current 36

Until the snapshot, an edition's Lobby tab lists **the current 36**: the teams the snapshot would invite right now, in the leaderboard's order, by the same rules as above. Below them come the next eligible teams, with a line where the last seat ends. With your team you see your own place, how much ELO you are behind the last seat or why your team could not be invited. The edition's card says it in one line.

Nothing can be done on this list: it only shows where you stand. It is read again at most every 5 minutes. A tournament match counts once its broadcast has ended. At the snapshot the frozen leaderboard takes over, as below: that board decides.

### The four waves

| Wave | When | Who is invited |
|---|---|---|
| **1** | At the snapshot | The 36 highest eligible teams of the frozen board |
| **2** | Halfway from the snapshot to the deadline | The next eligible teams: two for every empty seat |
| **3** | Three quarters of the way to the deadline | The next eligible teams: three for every empty seat |
| **4** | Seven eighths of the way to the deadline | Every eligible team of the frozen board not invited yet |

With an 8-day window, as Edition I has, the waves start on day 0, 4, 6 and 7. For Edition I that is Tuesday 1, Saturday 5, Monday 7 and Tuesday 8 December 2026, each at 14:00 UTC. Wave 4 comes one day before the deadline.

Every invitation stays open until the registration deadline, whatever wave sent it. An empty seat is a seat no team has taken yet: an invitation still open does not hold one. So from wave 2 on more teams are invited than there are empty seats: **the first teams to accept take the seats**. Waves 2, 3 and 4 check the next teams again at that wave, in the order of the frozen board. A team left out at the snapshot that is eligible by then is invited in its original rank. A team that declined is never invited again.

When the last seat is taken, every invitation still open closes at once and the tournament page shows the edition as full. An Accept on a full edition is refused before anything is paid. At the deadline every invitation still open ends.

### Accept, decline or leave

- You are told in the bell (and by push, if you turned it on). A banner in the app shows the invitation and the time to accept it by: the registration deadline, unless the edition fills up first.
- **Accept** is the join. On a Silver or Gold edition you pay the entry fee as you accept. There Accept opens once your wallet is on the contract's invite list: within a minute of the invitation, a few minutes for a wave of hundreds of teams (36 wallets go on the list each minute).
- **Decline** closes your invitation for good: no later wave invites your team again. Your wallet signs a short message that names the Decline and the tournament first (free, no transaction).
- You can **leave** after accepting until wave 3 starts. Your wallet signs a short message that names the leave and the tournament first (free, no transaction): a seat given up cannot be taken back. A paid entry is refunded on chain. From the start of wave 3 your seat is locked in. From Monday 9 November 2026, 14:00 UTC a full edition locks every seat at once: once all 36 seats are taken you cannot leave, even before wave 3.
- The tournament page lists every invitation by wave and the frozen leaderboard, with the reason a team could not be invited. An invitation that closed when the edition filled up reads Closed.

### Not full at the deadline

An edition offers 36 seats. What happens when registration closes depends on the teams seated then:

- **36 teams**: the edition is played as planned.
- **24 to 35 teams**: it is played with the largest of 24, 28 and 32 that is not more than the teams seated. 26 teams play with 24, 31 with 28, 35 with 32.
- **Fewer than 24 teams**: it is cancelled. Every entry fee is refunded on chain and so is the prize from FoxLeague.

> **The last teams to join do not play**
> When an edition is played with fewer teams than it seated, the teams that joined last do not play: with 31 teams seated and 28 playing, the 3 latest joiners. Two teams that joined at the same moment go by their seat: the later seat counts as the later joiner. Each of these teams gets its entry fee back on chain. It is told why in the bell and on the tournament page. It is free again at once: it can join other tournaments, another Champions FoxLeague edition included.

The edition keeps its shape with every size: four pots, 8 league matches per team, one table, the same knockout phase and the same 24 places of the prize from FoxLeague. With fewer teams the league phase ends earlier and the knockout phase follows right after it. The start stays the same. The tournament page says how many teams the edition is played with and lists the teams that do not play, with their refund.

### While the edition runs

From the edition's start until your team is out (or the edition ends) you cannot join or create another standard tournament to play in. 1v1 challenges, ranked matches, casual matches and developer tournaments stay open with their usual rules. Before the start nothing changes: keep playing everything. On another tournament's page the Join button is greyed and says why, before you sign anything.

A team that is out is free again at once: places 25 and below when the last league match's broadcast has ended, the loser of a tie when the broadcast of its deciding match has ended. The semi-final losers stay in for the 3rd place match.

## The draw and the pots

When registration closes, the teams that play are seeded by their **ELO at the snapshot** (a team missing from the snapshot keeps its current ELO). On equal ELO the team that joined first goes first. The seeds make four pots, each with a quarter of the teams: 9 each with 36 teams, 8 with 32, 7 with 28 and 6 with 24.

| Pot | Seeds with 36 teams | With 32 | With 28 | With 24 |
|---|---|---|---|---|
| **Pot 1** | 1 to 9 | 1 to 8 | 1 to 7 | 1 to 6 |
| **Pot 2** | 10 to 18 | 9 to 16 | 8 to 14 | 7 to 12 |
| **Pot 3** | 19 to 27 | 17 to 24 | 15 to 21 | 13 to 18 |
| **Pot 4** | 28 to 36 | 25 to 32 | 22 to 28 | 19 to 24 |

The tournament page shows the pots above the table and a pot badge (P1 to P4) next to every team. Tap a team in the pots panel: its 8 league opponents light up in the pots and its 8 league games are listed under them. A game already played shows its match card with the score, the statistics, Watch replay and Copy link; a game on air shows LIVE with Watch live and Copy link; a game not played yet shows its matchday, its kickoff time and the opponent. Tap the opponent's name to open its team card. Tap the team again or anywhere else on the page to clear it (Esc clears it too).

![The Pots panel of a finished edition: four columns of 9 teams in draw order, seeds 1 to 36](/screenshots/champions-foxleague/pots.png)

## The league phase

Every team plays **8 matches on 8 matchdays**, one per matchday:

- **2 opponents from each pot**, your own pot included;
- one of the two at home and one away, so 4 home and 4 away matches in all;
- never the same opponent twice.

All the fixtures are drawn at the deadline and are public from then on: four times the number of teams that play, so 144 with 36 teams, 128 with 32, 112 with 28 and 96 with 24. On each matchday every team plays once. A league match can end in a draw: no extra time, no penalties. Points are **3 for a win, 1 for a draw, 0 for a loss**. A match neither team could play costs each of them 1 point.

### The table and its zones

All the teams that play share one table. A stripe on each row shows its zone:

| Places | Zone | What it means |
|---|---|---|
| **1 to 8** | Round of 16 | Straight into the round of 16 |
| **9 to 24** | Play-off | A two-legged play-off for the 8 remaining round of 16 seats |
| **25 and below** | Out | The edition ends here for these teams: 25 to 36 with 36 teams, 25 to 28 with 28. With 24 teams there is no such zone |

The final places are set once the broadcast of the last league match has ended.

![The league phase table of a finished edition: green stripes for places 1 to 8, blue for 9 to 24, grey from 25, a pot badge next to every team](/screenshots/champions-foxleague/league-table-zones.png)

### Tie-breakers

Teams level on points are separated in this order:

1. **Head-to-head**, only when every one of the level teams has played every other one. Then the points, the goal difference and the goals scored in the matches between them decide. When even one pair of them has not met, this step is skipped.
2. **Goal difference** over all league matches.
3. **Goals scored** over all league matches.
4. **Higher ELO** when the league phase ends.
5. **The team that joined the edition first**.

A team meets only 8 of the others (35 in an edition of 36), so level teams have often not all played each other. Example: X, Y and Z are level on points. X beat Y 1-0 and Z met neither. Their goal differences are Y +12, X +5, Z +3. Not all of them met, so goal difference decides: Y, X, Z.

This head-to-head rule is for Champions FoxLeague only. The other formats keep the rule on [Tournaments](/mechanics/tournaments/#tie-breakers).

## The knockout phase

### The knockout draw

The knockout bracket is drawn when registration closes, over league **places**, not teams. So the Play-off and Knockout tabs show "9th v 24th" style pairings from the first day. The teams take their seats when the league phase ends.

### Play-off (places 9 to 24)

| Group | Pairing |
|---|---|
| A | 9th or 10th v 23rd or 24th |
| B | 11th or 12th v 21st or 22nd |
| C | 13th or 14th v 19th or 20th |
| D | 15th or 16th v 17th or 18th |

Inside each group the draw decides which of the two higher places meets which of the two lower ones. The team placed 9th to 16th plays leg 2 at home.

### Round of 16

| Top 8 | Meets the winner of |
|---|---|
| 1st or 2nd | the 15th or 16th v 17th or 18th tie |
| 3rd or 4th | the 13th or 14th v 19th or 20th tie |
| 5th or 6th | the 11th or 12th v 21st or 22nd tie |
| 7th or 8th | the 9th or 10th v 23rd or 24th tie |

The top-8 team plays leg 2 at home. The draw puts 1st and 2nd into opposite halves of the bracket. It does the same with 3rd and 4th, 5th and 6th, 7th and 8th. So 1st and 2nd can only meet in the final.

### Quarter-finals, semi-finals, 3rd place match and final

- **Quarter-finals**: in each half the tie of 1st or 2nd meets the tie of 7th or 8th. The tie of 3rd or 4th meets the tie of 5th or 6th.
- From the quarter-finals on, the team **higher in the league table** plays leg 2 at home.
- **Semi-finals** are two-legged too.
- The two semi-final losers play the **3rd place match**, a single match before the final. Every edition plays it.
- The **final** is a single match.

| Round | Ties | Matches |
|---|---|---|
| Play-off | 8 | 16 |
| Round of 16 | 8 | 16 |
| Quarter-finals | 4 | 8 |
| Semi-finals | 2 | 4 |
| 3rd place match | 1 | 1 |
| Final | 1 | 1 |

The **Play-off** tab shows the 8 play-off ties. The **Knockout** tab shows the bracket from the round of 16 to the final, one column per round. Each tie lists both legs (**L1**, **L2**) and the aggregate (**Agg**); the team that went through is in green. A shootout score is shown in brackets after the aggregate. A tie on air shows **LIVE**; tap it to watch the match.

![The Knockout tab of a finished edition: round of 16, quarter-finals and semi-finals with L1, L2 and Agg per tie, then the 3rd place match and the final; the final was decided on penalties](/screenshots/champions-foxleague/knockout-bracket.png)

## Two legs and the aggregate

Each team plays one leg at home and one away. The **aggregate** (the goals of both legs added up) decides who goes through. There is **no away goals rule**: 2-2 on aggregate is level, wherever the goals were scored.

- **Leg 1** is a normal match. It can end in a draw.
- **Leg 2** kicks off after leg 1 has ended. The match engine starts it with leg 1's score carried in, so the scoreboard shows the leg's own score and the aggregate (**AGG**) next to it.

![Leg 2 at kickoff: the leg's own score is 0-0 and the AGG chip carries leg 1's 1-0](/screenshots/champions-foxleague/leg-two-kickoff-aggregate.png)

- If the aggregate is **level at the end of leg 2's normal time**, leg 2 goes on to **extra time** (two halves of 100 seconds, 15 minutes each on the match clock). If it is still level, a **penalty shootout** follows: five kicks each, then sudden death for up to 20 more rounds. All of it is part of leg 2's own game and broadcast.

![Leg 2 of a play-off tie after its shootout: the leg ended 1-2, the aggregate 2-2, the shootout 2-1](/screenshots/champions-foxleague/leg-two-penalties.png)

- The **3rd place match** and the **final** are single matches: level at full time goes to extra time, then penalties.
- A tie is never decided by lot. In the rare case of a level aggregate with no shootout (for example when both teams forfeit leg 2, which counts 0-0), the team higher in the league table goes through. The same rule covers the 3rd place match and the final.

The match card of each leg shows that leg's own score. The Play-off and Knockout tabs show each tie with **L1**, **L2** and **Agg** (see [the bracket](#quarter-finals-semi-finals-3rd-place-match-and-final) above).

## What each leg counts for

Each leg is a match of its own. Everything a tournament match moves, a leg moves, measured on that leg alone:

| Effect | What happens per leg |
|---|---|
| **Score on record** | The leg's own goals. Leg 2 never counts the score carried in from leg 1 |
| **Win, draw or loss** | From the leg's own score. A leg level on its own score that ended in a shootout goes to the shootout winner |
| **ELO** | Rated on the leg's own result, like the record. Silver moves ELO with K = 13, Gold with K = 17. From Monday 9 November 2026, 14:00 UTC a forfeited leg moves none. From Friday 13 November 2026, 14:00 UTC each team that forfeits a leg loses the full K of its level (13 or 17) while the other team gains none |
| **Player XP** | Silver and Gold only (from Monday 9 November 2026, 14:00 UTC Silver at three quarters, Gold in full). Each player earns XP from what they did in that game. Leg 2's XP counts only leg 2's play, extra time included, never leg 1 or the aggregate. The daily cap of 3 XP-earning matches per player applies |
| **Condition** | 10 for every player who takes the pitch, per leg (more for older players, see [Player Aging](/mechanics/aging/)) |
| **Competitive matches** | On Silver and Gold, each leg counts as one competitive match for the card's match gate. From Monday 9 November 2026, 14:00 UTC a card counts at most 3 a day |

So a team can go through and still lose leg 2. In the play-off tie in the images above, the team at home in leg 2 lost that leg 1-2 and went through 2-1 on penalties. For the record and ELO, leg 2 is a loss for it.

The league matches, the 3rd place match and the final work the same way as single tournament matches.

## Prizes

### The entry pool (Silver and Gold)

The pool is the entry fee times the number of teams that play: the entries of the last joiners that do not play are refunded, not pooled. When the edition completes, the tournaments contract pays it on chain with the standard split:

| Place | Share of the pool |
|---|---|
| **Winner** | 45% |
| **Runner-up** | 30% |
| **3rd place** (the winner of the 3rd place match) | 15% |
| **Platform fee** | 10% |

A quarter of the platform fee (2.5% of the pool) is the creator royalty, as on every paid tournament. It never reduces a winner's share. Example: a Gold edition at 5,000 FOXSY played with 36 teams gives a pool of 180,000 FOXSY: 81,000 to the winner, 54,000 to the runner-up, 27,000 to 3rd place and 18,000 platform fee. Played with 28 teams it gives 140,000 FOXSY.

The edition completes once the broadcasts of the 3rd place match and the final have ended. Winners receive their share in their wallet with no claim needed.

### The prize from FoxLeague

A Silver or Gold edition can carry a **prize from FoxLeague** on top of the entry pool:

- The FoxLeague team sets the amount when it creates the edition or adds it later while registration is open. It deposits the FOXSY into the tournaments contract while registration is open. Only the contract owner or a wallet it approved as a sponsor (`setSponsorApproved`) can deposit. Before the deposit the contract records that wallet and the weights of the 24 teams that share the prize (`setSponsorTieredTerms`). The deposit states the same weights, so the contract refuses it if the terms changed in between. At payout FoxLeague names the 24 teams in the order of their weights; the contract checks that they are 24 distinct teams seated in the edition.

The prize goes to the **top 24 by how far they got**, in shares (56 in all; the teams placed 25th or lower in the league phase get none). These 24 places exist with every size an edition is played with:

| Teams | Shares each | Share of the prize |
|---|---|---|
| The 8 quarter-finalists (the podium included) | 4 | 57.1% |
| The 8 teams that went out in the round of 16 | 2 | 28.6% |
| The 8 teams that went out in the play-off | 1 | 14.3% |

56,000 FOXSY gives 4,000 to each quarter-finalist, 2,000 to each round-of-16 loser and 1,000 to each play-off loser.

- It has **no platform fee and no royalty**.
- The contract pays it right after the edition completed and its entry pool was paid. Each team gets its shares of the prize rounded down to the smallest unit of FOXSY. It never pays more than was deposited: the remainder, less than one smallest unit per team, goes back to the depositor.
- The contract settles an edition that holds a prize from FoxLeague no sooner than 24 hours after its start.
- If the edition is cancelled, the prize goes back to the depositor. A prize still unpaid 30 days after the edition completed can be returned to the depositor by the contract owner.

The invitation banner shows the prize once it is held. The tournament page shows it as held, then paid, with each group's amount and the transaction.

### The cup

Champions FoxLeague has a cup of its own. When an edition completes, after the broadcast of the final, its winner gets it:

- **The team** shows it next to its name on the Leaderboard, after the trophy with its number of other tournaments won. That number does not count the edition, which has the cup; rest the pointer on it or tap it to see how many were Gold, Silver and Bronze. A team whose only win is an edition shows the cup without the trophy. The window that opens on a team names every edition it won, for example **Champions FoxLeague, Edition I, 2026**.
- **Every card that played** in at least one match of the winner in that edition gets it too. A substitute who came on has it; a player who stayed on the bench in every match does not. A match won or lost by forfeit has no players.

A card with one cup shows the cup. With more it shows their number too, for example **2x** and the cup. You see it in your Squad, on another team's cards, on the Marketplace and in Fusion. The player's page has an **Honours** block: the edition, the team he won it with and how many matches he played in it.

The cup stays with the card for good, also after a sale: the buyer gets the card with its cups. A fusion burns the card with its cups and the new card starts without them. The Fusion tab says so before you sign. A cup changes no stat, no price and no match.

### Featured editions

If the FoxLeague team features an edition (any tier), its podium enters the [Hall of Fame](/mechanics/tournaments/#hall-of-fame) and the featured XP boosts of [Prize distribution](/mechanics/tournaments/#prize-distribution) apply.

## Schedule and your squad

- Matches are played **one at a time**, one every "time between games" that the FoxLeague team set. A matchday has one match for every two teams that play: 18 with 36 teams, 14 with 28. So at one match an hour a team of a full edition plays about every 18 hours and its 190 matches take about 8 days. With fewer teams the league phase ends earlier and the knockout phase follows right after it. A match can move later when a team is busy in another tournament.
- Each match locks your formation, lineup and synced stats at its **strategy lock**, about 30 minutes before kickoff. Change your plan between matches, leg 1 and leg 2 included. See [Match-day strategy](/mechanics/match-day-strategy/).
- At every lock you need 11 starters plus 7 substitutes. A starter who is tired, injured, suspended or in the transfer cooldown is replaced by your best available player from your whole wallet. From **Friday 1 January 2027, 14:00 UTC** so is a player in an auction. The game also fills the place of a player you sold or sent away. Until then replace them in Tactics before the lock: that match is forfeited 3-0 otherwise. Fewer than 11 fit players forfeits a match 3-0, as does fewer than 18 players who are not in an auction. See [Auto-subs and forfeit](/mechanics/tournaments/#auto-subs-and-forfeit).

## When a match ends

When a match ends, these update:

- the league table and its zones;
- the knockout seats: the play-off and round of 16 seats take their teams when the last league match ends; a later seat takes its team when every match of the ties that lead to it has ended;
- each leg's score and the tie's aggregate;
- ELO, XP and condition;
- whether a team is out;
- the final placements and the payouts.

### In the Telegram group

The FoxLeague Telegram group ([t.me/FoxleagueLive](https://t.me/FoxleagueLive)) posts every Champions FoxLeague match under its own **CHAMPIONS FOXLEAGUE** header: "live now" at the kickoff, then "game finished" with the score once the broadcast has ended. The line below the header names the phase: the league phase with its matchday (for example "Matchday 4 of 8"), a knockout round with its leg, the 3rd place match or **THE FINAL**. The result of a league match also gives both teams' places in the league table. These are the places the table in the app shows at that moment: only matches whose broadcast has ended count, so a match still on air never moves a place. The posts of leg 2 of a knockout tie also show leg 1's result, once its broadcast has ended. The result of leg 2 names the team that goes through: on aggregate, on penalties after a level aggregate or as the team higher in the league table when a level aggregate had no shootout. A match a team could not play is posted as a forfeit with no watch link. Every post links the tournament page.

## Reading it through the API or an AI assistant

The [API reference](/api/) and the FoxLeague MCP server ([Connect an AI](/connect-ai/)) read the same public answers the app shows:

- A Champions FoxLeague tournament has `format` `league_knockout` and `max_teams` 36: the seats it offers. Once it has started, its `participants` are the teams that play (36, 32, 28 or 24). The list rows give their number as `participant_count`.
- `GET /api/tournaments/{id}` gives `league_bucket` once the deadline has fixed the size: `teams` (the teams it is played with), `seated` (the teams seated when registration closed), `refunded` (the teams that joined last and do not play, the latest joiner first, each with `refunded_at` once its refund is confirmed) and `viewer_refunded` (with a session: whether your team is one of them). It is absent before the deadline.
- A card's `cups` and a team's `trophies` count the editions won. `GET /api/players/nonce/{nonce}/cups` names each edition a card won.
- In its matches, `group_name` `League` marks a league match. A knockout match has `leg` 1 or 2 (`null` for the 3rd place match and the final). The two legs of a tie share one `round_number` and one `bracket_position`; the home team of leg 2 is the away team of leg 1, so the aggregate adds both legs up from the seats. `home_seed_place` and `away_seed_place` give the league place drawn into a play-off seat or a top-8 seat.
- A team's pot comes from its `seed` and the number of teams T that play: seeds 1 to T/4 are pot 1, the next quarter pot 2 and so on. With 36 teams 1 to 9 is pot 1, 10 to 18 pot 2, 19 to 27 pot 3, 28 to 36 pot 4.
- The league table is the `standings` of the tournament, in table order. Its place gives the zone: 1 to 8, 9 to 24 or 25 to T.
- The invitations (`GET /api/tournaments/{id}/invitations`) and the prize from FoxLeague (`GET /api/tournaments/{id}/prize`) have their own routes. The MCP tool `get_champions_foxleague` reads both.

See also [Tournaments](/mechanics/tournaments/) for the rules every format shares, [Match Types](/mechanics/matches/) and the [Economy map](/mechanics/economy-map/).

# Fusion
(docs.foxleague.ai/mechanics/fusion/)

Fusion is how you **break the rarity ceiling**. Burn three players of the same rarity, pay a FOXSY fee and mint one player of the **next rarity tier up**, with a higher stat cap and room to keep growing.

## What fusion does

- **Burns** 3 player NFTs you own
- **Pays** a FOXSY fee to the player smart contract
- **Gives** you 1 player NFT at the next rarity tier

> **From Friday 20 November 2026, 14:00 UTC: fusion makes a new card**
> Until then a fusion gives you a card drawn from a pre-minted pool, as described in [The fusion flow](#the-fusion-flow). From that moment (the players contract's own switch) every fusion **mints a brand new card** with a new face, a name and a country. Each of its 7 stats is the average of that stat over your three cards, translated to the range of the new rarity. You see its position, OVR and stats before you sign; its face, name, country and shirt are a surprise until it is minted. Your cards no longer need a sync first. See [Fusion that makes a new card](#fusion-that-makes-a-new-card). The FOXSY cost, the match gate and the cooldowns do not change.
>
> While the Fusion tab says **Fusion is being updated. No fusion can be made right now. Try again later.**, the game is being updated: no fusion can be made and nothing is signed. Your cards stay as they are.

## Requirements

All three input players must:

- Be in your wallet (not listed on the marketplace, not in an auction)
- Share the **same rarity** (e.g. three Commons)
- Be **synced** (unsynced players can't be fused). From 20 November 2026, 14:00 UTC no sync is needed: the game signs your cards' current stats and match counts for the contract
- Not be under a **transfer cooldown**. A player still inside its wallet-to-wallet cooldown cannot be selected: the Fusion tab lists it under the grid as locked (**In a transfer lock: these cannot be fused until it ends**), so you cannot use fusion to wash a cooled-down player into a fresh one. Its waivers can still be bought there: matches waived for a locked card count toward its gate and, on a card moved before its gate, each takes 6 hours off its lock. If such a player is fused anyway, the new player inherits the longest remaining transfer cooldown among the three inputs. When any of the three is still inside a cooldown it got by moving before its match gate, the new player's lock is of that kind too: it ends when that longest cooldown ends, neither Reduce Cooldown nor a match waiver shortens it. See [Marketplace](/mechanics/marketplace/) for the cooldown rules
- Have reached the **match gate** of their rarity: Common 5 competitive matches, Uncommon 15, Rare 45, Epic 135 (Legendary 405, for listing). Waived matches count, but a part must really be played: 5 for a Common or an Uncommon, 15 for a Rare, 45 for an Epic, 135 for a Legendary. Until 20 November 2026, 14:00 UTC the contract checks the on-chain match counter, so only synced matches count; from then the game signs the competitive matches your cards show, synced or not. The Fusion tab shows how far every candidate is and lists any selected player still below its gate. A card that still needs matches or is inside its own fusion cooldown carries a red **no-entry sign** (a red disc with a white bar) in its top-left corner. Hover over it (tap it on a phone) to see why. An unsynced card carries no sign: the Fusion tab names it once you select it. The same two gates also apply to listing a card on the [Marketplace](/mechanics/marketplace/)
- Not be inside its own **fusion cooldown**. A player that came out of a fusion waits **14 days** before it can go into another one (see below)
- From Friday 13 November 2026, 14:00 UTC: not be **injured** and not be **suspended** (see [Injuries](/getting-started/players/#injuries) and [Yellow card bans](/getting-started/players/#yellow-card-bans)). The Fusion tab lists such a card under the grid with the reason (**Injured until ...: cannot be fused**, **Suspended: cannot be fused until the ban is served**; a ban is served by the team's next match in a tournament of more than 2 teams, never by a 1v1 challenge or a ranked game; **Suspended until ...: cannot be fused before then** for a card whose ban is served while its hours are not over, see [Yellow card bans](/getting-started/players/#yellow-card-bans)) and it cannot be chosen. Its waivers can still be bought there. When you press **Fuse** the game checks the three cards again and asks nothing to sign if one of them is injured or suspended. The fusion that makes a new card (from 20 November 2026, 14:00 UTC) lists such a card the same way and the game signs nothing for it

You also need enough FOXSY in your wallet to cover the fusion fee. The app reads your FOXSY balance before your wallet opens. When the fee is higher than the balance it tells you so and asks nothing to sign. If your balance cannot be read at that moment the fusion is not blocked: the chain has the last word.

### What counts as a competitive match

A **competitive match** is a match that is eligible for player XP: a **Silver or Gold tournament** match or a **1v1 challenge**. Until Monday 9 November 2026, 14:00 UTC ranked matches never count, whether ranked XP is on or off. All of them are played against a real opponent for a paid seat. Casual games against the AI never count. Bronze tournaments never count either. Until the same moment the daily 3-match XP cap does not apply to the counter: every competitive appearance counts, even one that earned no XP that day.

From **Monday 9 November 2026, 14:00 UTC** the counter follows the [competition levels](/mechanics/matches/#competition-levels): paying FOXSY and spending condition is what counts.

- A **paid Bronze** tournament match counts, for both teams. A free Bronze (created before the switch) never counts.
- A **ranked game** counts for the team that started it and paid its 25 FOXSY ticket, never for the team drawn in. A ranked game the AI fills never counts.
- Silver and Gold tournament matches plus 1v1 challenges count as before.
- A [division match](/mechanics/divisions/) counts for both teams.
- A card counts at most **3 competitive matches per day** at every level, in the same daily window as the XP cap (reset at 14:00 UTC). A fourth match that day still plays and still moves ELO, but it adds nothing to the counter. A card's first division match of the game day is not counted toward the 3.

Your player's career **matches played** stat still counts every appearance, AI games included. Only the fusion counter is limited to competitive play. The on-chain counter written by [Sync](/mechanics/sync/) is the competitive one, which is what the contract reads until 20 November 2026, 14:00 UTC; from then the contract reads the count the game signs with the fusion, the one your card shows.

### Per-card fusion cooldown

Every fused card (the **output** of a fusion) carries its own **14-day fusion cooldown** before it can be used as an input again. The clock starts when the fusion succeeds; a failed fusion starts nothing. Players that never came out of a fusion (the starter squad, a Common pack card or a never-fused card bought at auction) have no fusion cooldown. A fused card bought at auction keeps whatever remains of its cooldown. The Fusion tab shows "ready in N d" on a card that is still waiting.

The cooldown belongs to the card, not to you: it travels with the NFT if you sell it. It does not block your other fusions. There is no longer a wallet-wide 14-day cooldown. What remains at wallet level is **spacing**: one wallet can fuse at most **once every 20 hours**. The spacing cannot be bought down. Until it clears, a line under the **Fuse** button reads **One fusion per wallet every ~20 h.** Once you pick three cards the button itself reads **Next fusion in** with the time left.

## Cost by rarity

| Input rarity | Output rarity | FOXSY cost |
|--------------|---------------|-----------|
| Common | Uncommon | 100 |
| Uncommon | Rare | 200 |
| Rare | Epic | 400 |
| Epic | Legendary | 800 |

> **Legendary is the ceiling**
> You cannot fuse Legendary players as they're already at the top tier. Your Legendary stays a Legendary forever; the only way to improve it is training (up to the 100-per-stat cap). It still has a match gate for listing (405 competitive matches, 135 of them really played): buy the waivable part on its profile in the Squad (**Buy matches**).

## Paid shortcuts and their floors

Two shortcuts let you pay FOXSY instead of waiting or playing, each with a floor that money never crosses. Both are sold **per card** from the Fusion tab. The match waiver is also sold on the card's own profile in the Squad (**Buy matches**), for every rarity that has one: that is where a Legendary, which never appears in the Fusion tab, buys its matches. Prices below are the mainnet values.

| Shortcut | Buys | Price | Floor money cannot cross | Maximum per card |
|----------|------|-------|--------------------------|------------------|
| **Fusion cooldown waiver** | Days off a fused card's own 14-day cooldown | 75 FOXSY per day | The last **3 days** always remain | 11 days, 825 FOXSY (full 14 to 3) |
| **Fusion match waiver** | Competitive matches the card still needs | Uncommon 20 FOXSY per match; Rare, Epic plus Legendary 100. None for Common | The matches of the gate that must really be played: 5 (Uncommon), 15 (Rare), 45 (Epic), 135 (Legendary) | Uncommon 10 matches, 200 FOXSY; Rare 30, 3,000; Epic 90, 9,000; Legendary 270, 27,000 |
| Wallet spacing (20 h) | nothing | not for sale | always waits in full | none |

How each one works:

- **Waive cooldown**. Pick the card in the Fusion tab and click **Waive cooldown**. The quote is the number of whole days between now and the 3-day floor, rounded up, times the per-day price; the button shows the days and the FOXSY before you sign. You can buy every day (the card lands exactly at the floor) or only some of them (its ready time moves that many days earlier). A card already at or below 3 days has nothing to waive. The card must be in your wallet (not listed, not in an auction); nobody can waive a card that sits in escrow.
- **Waive matches**. In the Fusion tab click **Waive matches** on the card; on the card's profile in the Squad click **Buy matches**. Pick how many (1 up to the maximum the card can still take) and sign. The profile shows the card's competitive matches, the gate of its rarity with the part to really play, how many can be bought, the price per match, the total and what the purchase does: whether the card reaches its gate (then it can be listed) and how many hours it takes off its transfer lock (when none runs: off the lock a move to another wallet would give it). When you press **Pay** the app asks the contract again and signs nothing if the answer cannot be read or no longer matches the screen. Each waived match is a **credit** that stays on the card: it is added to the card's competitive matches when the contract checks the match gate, it survives a sale to another wallet and it is consumed when the card is burned in a fusion. You can never credit a card past its gate minus the matches it must really play (10 for an Uncommon, 30 for a Rare, 90 for an Epic, 270 for a Legendary). The card shows its played and waived matches once credit is on it. On a card that moved to your wallet before its gate, each waived match also takes 6 hours off its transfer lock.

Both waivers are FOXSY payments to the players contract, signed the same way as a fusion. A wrong amount is refused by the contract before anything changes.

## The fusion flow

1. Open **Marketplace → Fusion** tab
2. Pick the **rarity** you want to fuse (dropdown shows how many players per rarity you own)
3. Pick **three players** of that rarity from your roster. Each card shows its competitive matches and, when it is still cooling down, its own "ready in" countdown
4. Confirm the **position** of the output player (one of the three input positions). Name and portrait come pre-assigned with the output player rather than being picked from your inputs. From 20 November 2026, 14:00 UTC the Fusion tab shows the new card's position, OVR and stats here; its face, name, country and shirt show once it is minted
5. Review the cost summary
6. Click **Fuse**
7. Approve the fusion transaction in your wallet. A single signature sends the required $FOXSY together with all 3 NFTs in one transaction.
8. Wait for confirmation
9. The new player appears in your Squad at the next rarity tier, with its own 14-day fusion cooldown already running

When a card you pick is one of your saved 18 the Fusion tab says so above **Fuse** before you sign (it names your next match when one still has to lock). For a match that locks from **Friday 1 January 2027, 14:00 UTC** the game fills his place with your strongest player of the same position, else of the nearest one. The note turns red in two cases, because a match that locks then is forfeited 3-0: when fewer than 18 of your players would be left outside an auction and when too few of your other players could come in. A player who comes in is not in an auction or a transfer cooldown. The new card counts too. For a match that locks before that moment the note warns that it is forfeited 3-0 unless you put another player in his place in Tactics first (see [Auto-subs and forfeit](/mechanics/tournaments/#auto-subs-and-forfeit)).

When a card you pick has won a [cup](/mechanics/champions-foxleague/#the-cup) the Fusion tab names the card and its cups above **Fuse**: the fusion burns them with the card and the new card starts without them.

The burned NFTs are destroyed on-chain. Until 20 November 2026, 14:00 UTC the new NFT is not minted on the spot: it is a **random card** of the pre-minted **fusion pool** for the output rarity and your chosen position, drawn by the contract when your fusion is processed: choosing the position does not choose the card. It comes with its own pre-rolled stats inside the new tier's range (expect to train it up to the new cap). If that pool happens to be empty the transaction fails with a "try again later" message; nothing is burned and your FOXSY stays in your wallet. From that moment the flow changes as the next section says.

The new card starts at **0/3** yellow cards toward a ban, whatever its three inputs carried. A card keeps its ban and its injury. Fusing clears neither: the Fusion tab refuses an injured or suspended card. A fusion sent to the contract another way does not clear them either (from Friday 13 November 2026, 14:00 UTC): the new card is injured until the latest end among its three inputs (Medicine counts the third already served) and it has the most bans one of them still had to serve plus the latest end of the hours of a ban one of them still had. When a match still on air at the fusion ends, what it gives one of the three counts for that card: an injury keeps the new card injured until that injury ends, if that is later. A ban counts as one more that card owes, so the new card gets it only if that card then owes the most. See [Yellow card bans](/getting-started/players/#yellow-card-bans) and [Injuries](/getting-started/players/#injuries).

A card that came out of a fusion keeps a **Fused** mark for good, also after a sale: you see it on the card in your Squad, in its profile, on the marketplace plus on the Fusion screen. Cards from a starter squad or a Common pack have no mark. The mark only shows where the card comes from; no rule or price reads it.

## Fusion that makes a new card

From **Friday 20 November 2026, 14:00 UTC** (the players contract's own switch) the contract mints the new card in your fusion transaction:

- **Face, name and country:** a new face never used on any card, framed in the colour of the new rarity, with a generated name and the face's country. They are a surprise: you see them once the card is minted, on the Fusion tab as soon as the chain confirms it (a few seconds), in your Squad and in the fusion history.
- **Position and shirt:** the position of the card you choose among the three; a random shirt number from 1 to 99, like every minted card.
- **Stats:** each of the 7 stats is the **average of that stat over your three cards**, whatever their positions, **translated to the range of the new rarity**: the three values added up, times the new rarity's cap, divided by three times the old cap, rounded down. Then no stat stays below the stat floor of the new rarity (Uncommon 22, Rare 30, Epic 36, Legendary 40). The floors are set on the players contract. See the worked example below.
- **Fresh:** level 1, no XP, condition 100, no matches, goals or assists and 0/3 yellow cards toward a ban. Its age starts at the fusion. An injury or a ban is the exception: fusing clears neither, as [The fusion flow](#the-fusion-flow) says.

**Before you sign** the Fusion tab shows the stats part of the new card: its position, rarity and OVR plus each stat next to its value on each of your three cards (and whether a floor raised it). Its face, name, country and shirt stay a surprise until the card is minted. Change the position and it shows the card again; preparing again never re-rolls the card. The stats you see are exactly what the contract mints. The prepared fusion is valid for 10 minutes. The app prepares it again when you press **Fuse**, so you always have more than 5 minutes to sign in your wallet. If the floors were changed in between, the contract refuses the fusion, nothing is burned and you press Fuse again to see the new card first. The FOXSY you sign is always the cost the **Fuse** button shows: if the fusion cost was changed after the page showed it, the app asks nothing to sign, tells you the cost changed and shows the new cost. Check it and press Fuse again.

**No sync needed:** the game signs your three cards' current stats and competitive matches for the contract, so training not synced yet counts too. An **injured** or **suspended** card cannot be fused: the Fusion tab lists it under the grid with the reason and the game signs nothing for it. A card that turns injured or suspended after the fusion was prepared (inside its 10 minutes) still fuses, like one whose match is still on air at the fusion: the new card then carries the injury and the ban exactly as [The fusion flow](#the-fusion-flow) describes.

If no new face is left for the position you chose, the Fusion tab says so: choose the position of another of the three cards or try again later.

### A worked example

Three Commons (stat cap 30) fused into one Uncommon (stat cap 55). For each stat, add up the three values, multiply by 55, divide by 90 (three times 30) and round down:

| Stat on your three Commons | Their average | The new Uncommon gets |
|----------------------------|---------------|-----------------------|
| 30, 30, 30 | 30 | **55** |
| 30, 30, 29 | 29.67 | **54** |
| 30, 18, 12 | 20 | **36** |
| 12, 15, 18 | 15 | **27** |
| 30, 5, 5 | 13.33 | **24** |
| 3, 3, 3 | 3 | 5, raised to the floor **22** |

- **The new cap needs all three.** A stat lands on the cap of the new rarity only when all three cards hold it at their cap: three Commons at 30 give 55, three Epics at 90 give a Legendary 100. Two Epics at 60 next to one at 90 give 77.
- **One trained card does not carry the other two.** A Common trained to 30 fused with two Commons at 5 gives 24, not 55.
- **A stat of the new card can be lower than the same stat on your best card.** In the table the cards at 30, 5 and 5 give 24 where your best card had 30. This is how the rule works, not an error. The new card has a higher cap (55 in place of 30) and you train it up to that cap. It is never lower than the same stat on your weakest card: in the same row the two cards at 5 give 24.

## Stat caps after fusion

The fused player inherits the new rarity's stat cap, but **not** automatically full stats (from 20 November 2026, 14:00 UTC: the average of your three cards, translated to the new rarity, so a stat can start lower than on your best card, but never lower than on your weakest one). You still need to train the new player toward the new cap:

| Rarity | Stat cap |
|--------|----------|
| Common | 30 |
| Uncommon | 55 |
| Rare | 75 |
| Epic | 90 |
| Legendary | 100 |

## Fusion history

Every fusion you do is recorded in the Fusion tab's history panel: the date, the input rarity, the burned players (struck through after a fox skull), the card you got (with its own picture and its **Fused** mark) and the transaction link. Useful for tracking your long-term team-building investment. When a later fusion burns the card you got (fusing your way up the rarities), its row shows the fox skull in place of its picture, its name struck through and **Burned in a later fusion**.

A fusion still waiting for its on-chain result shows as **Pending**; the platform keeps re-checking it for up to 48 hours. A fusion that reverted on-chain shows as **Failed** with the reason. Your three players and the fee are returned to your wallet in that case. The players come back as they were: their stats, level and XP (synced or not), their matches, their cooldowns and any injury or suspension. A player sent to a fusion leaves your lineup: check your squad in Tactics. A pending or failed fusion has no card yet, so it shows no picture and no Fused mark; a failed one burned nothing, so it has no fox skull either.

The bell tells you the outcome once it is known, never while the fusion still shows as Pending (with a push notification if you turned push on): **Fusion complete** when your new player is ready, **Fusion failed** when the fusion reverted on-chain. The second one reminds you that your three players and the fee are back in your wallet and that the players left your lineup when the fusion was sent. To stop both, turn off **Fusion** in **Settings > Notify me about**.

## Tips

- **Don't fuse your best Common**. Burning a near-cap Common (OVR close to 30) to mint a fresh Uncommon that starts much lower is often a net loss early on. Sell the Common on the marketplace and train an Uncommon you already have.
- **Sync first** (until 20 November 2026, 14:00 UTC). An unsynced player can't be fused (fusion reads on-chain stats only), so any training or matches that aren't synced yet are invisible to it, including the match gate. From then no sync is needed: the new card is made from the stats your cards show.
- **Train all three inputs** (from 20 November 2026, 14:00 UTC). The new card takes the average of each stat of the three, translated to the new rarity, so every point trained on any of the three counts for a third. One trained card next to two untrained ones gives a weak new card.
- **Play the matches where they count**. Casual games against the AI keep your players fit and fill the career stats, but they never move the fusion counter. A card that only ever played the AI stays at 0 competitive matches however many games it has. Silver and Gold tournaments plus 1v1 challenges are what get a card fusion-ready; from Monday 9 November 2026 a paid Bronze tournament plus a ranked game you paid for count too, at most 3 a day per card.
- **Buy time only when the queue is the problem**. The cooldown waiver saves at most 11 days per card and the match waiver at most the waivable part of the card's gate (10 matches for an Uncommon up to 270 for a Legendary); the 20-hour wallet spacing still applies to every fusion. If several cards are cooling down at once, waiving the one you need first is cheaper than waiving all of them.
- **Legendary is a commitment**. Reaching Legendary by pure fusion takes **3⁴ = 81 Commons**, condensed through 27 Uncommons, then 9 Rares, then 3 Epics, then 1 Legendary. That's **40 fusions** in total. Cumulative fees: 27 × 100 + 9 × 200 + 3 × 400 + 1 × 800 = **6,500 FOXSY**. With one fusion per wallet every 20 hours those 40 fusions alone take at least 39 × 20 h = **32.5 days**. On top of that every fused card sits out its own 14-day cooldown (3 days with a paid waiver) before it can be an input at the next tier, before counting the competitive matches each input still has to play: 5 per Common, 15 per Uncommon, 45 per Rare, 135 per Epic. Realistic path is to mix marketplace purchases at higher rarities with your own fusions instead of grinding the whole pyramid from Common.

# Marketplace
(docs.foxleague.ai/mechanics/marketplace/)

The **Marketplace** is where you trade player NFTs for FOXSY. Auction your spares, bid on what other managers are selling and rotate your roster without burning anything.

On mainnet every sale runs as a **24-hour auction**. There is no instant buy: a seller sets a reserve price plus a clock while buyers compete with bids.

![Marketplace Browse (an auction card with its reserve, time left plus the BID button; the filter sidebar on the left)](/screenshots/marketplace-browse.png)

## Listing a player

1. Open the **Marketplace** tab → **Sell** sub-tab
2. Find the player in your roster
3. Enter the **reserve price** in FOXSY, then click **START AUCTION**
4. Approve the listing transaction in your wallet. The NFT moves into the contract's escrow for the 24 hours the auction runs
5. The auction shows under **My Listings** a few seconds later, without a page refresh: the platform reads it from the blockchain once the transaction has run. Meanwhile the tab says it is on its way. If it has not shown after a minute, the tab says so: refresh the page a minute later.

Reserve prices are whole FOXSY with a **minimum of 500**, enforced on chain. The Sell form refuses a price below the minimum and accepts at most **10,000,000**. Above 1,000,000 it asks once more before your wallet opens, with the number written out, so a zero too many does not slip through. That maximum is a limit of the Sell form only: the contract itself does not cap the reserve at 10,000,000. No bid under the reserve is ever accepted, so the reserve is the lowest amount you can be forced to sell at.

A **marketplace fee** (currently **10%**) is charged **only when the auction actually sells**. Listing costs nothing beyond gas. The fee comes out of the winning bid, so the seller receives the bid minus the fee.

Each card also carries a **creator royalty** on chain. Every card minted after the upgrade of the players contract that brings the royalty to **10%** (the same as the fee) carries 10% from the moment it is minted, a fused card included. A card minted before that upgrade was minted at **5%** and keeps 5% until it is moved. A marketplace outside FoxLeague that pays creator royalties (XOXNO, for example) sends it to FoxLeague on every sale of the card there, so a card at 10% is not cheaper to sell elsewhere than here. A sale here pays the fee only, never the royalty on top of it. From the upgrade on, the cards held by the players contract (cards in auction included) can be moved to 10%. A card from a pack or a starter squad comes from that stock, minted earlier: until the stock is moved it can be a card minted before the upgrade that still carries 5%. From a date still to be announced a card in your wallet that still carries 5% moves to 10% at its next sync or auction listing, at no extra cost beyond a little more gas.

A player who has just been sold cannot be auctioned again for **48 hours**. The countdown is per player, enforced on chain, so a card cannot be bounced between wallets to fake volume.

### The listing gate: the match gate of the card's rarity

A card can be put up for auction only once it reaches the **match gate** of its rarity, the same two gates [Fusion](/mechanics/fusion/) uses:

| Rarity | Competitive matches | Really played, at least | Fusion match waiver |
|---|---|---|---|
| Common | 5 | 5 | None |
| Uncommon | 15 | 5 | Up to 10, at 20 FOXSY each |
| Rare | 45 | 15 | Up to 30, at 100 FOXSY each |
| Epic | 135 | 45 | Up to 90, at 100 FOXSY each |
| Legendary | 405 | 135 | Up to 270, at 100 FOXSY each |

- Waived matches count: the **fusion match waiver** credit on the card is added to the card's competitive matches. Buy it on the card's profile in the Squad (**Buy matches**), for every rarity in the table that has a waiver, Legendary included; the Fusion tab sells it to fusion inputs too
- The matches in the third column must **really be played**. No amount of credit takes a card with fewer played matches onto the market

The players contract refuses the listing otherwise, so the Sell form disables the button with the reason, for an Epic: **Epic needs 135 matches (45 played) to be listed**, with what the card has under it (for example **This card has 12 played + 3 waived of 135**). In the Sell grid such a card reads **Not sellable yet** with the same count. Cards straight out of a Common pack or a fusion start at 0. Listings already open on Monday 12 October 2026 at 16:15 UTC, when these gates replaced the single gate of 20 matches, finish normally. What counts as a competitive match is explained on the [Fusion](/mechanics/fusion/) page: Silver or Gold tournament matches plus 1v1 challenges, never games against the AI. From Monday 9 November 2026, 14:00 UTC a paid Bronze match counts too, so does a ranked game your team started and paid for, at most 3 a day per card.

> **Sync first**
> An **unsynced player cannot be listed** as-is. The marketplace shows the on-chain stats to bidders; if your Squad shows newer values than the chain, you'd be advertising a different player than what's actually on sale. If the player has unsynced training, the button reads **SYNC & AUCTION** instead: you sign a sync transaction first (10 FOXSY per unsynced player on your roster), then the listing transaction, so the auction matches what bidders see. The Sell window names the full cost of that sync before you press. If the cost went up in the meantime (another player trained or played), nothing is signed: the window shows the new cost and you press again.

Right before your wallet opens, the listing reads your squad again. A card that is no longer in your wallet (for example one you sent or listed a moment ago) signs nothing: **This player is no longer in your squad. Nothing was signed or sent now.** With **Batch Mode** on, nothing of the batch is signed: the message names each such card and takes it out of your selection. When your squad cannot be read, nothing is signed either: **Your squad could not be reloaded from the server. Nothing was signed or sent now. Try again in a moment.**

For the 24 hours of the auction the contract holds the card, so the player does not play for you. When he is one of your saved 18 the Sell form says before you sign what happens. For a match that locks from **Friday 1 January 2027, 14:00 UTC**: **He does not play while he is in the auction: your best available player takes his place when a tournament or 1v1 match locks. If he is sold, the game fills his place in your squad for these matches.** The warning turns red in two cases, because a match that locks then is forfeited 3-0: when fewer than 18 of your players would be left outside an auction and when too few of your other players could come in once he is sold. A player who comes in is not in an auction or a transfer cooldown: one of the same position first, else of the nearest one. For a match that locks before that moment the form warns that it is forfeited 3-0 unless you replace him in Tactics first. When one of your matches still has to lock, the warning also names it with its lock time. When your team cannot be read the form shows the warning for every card, starting with **Your team could not be read. This player may be in your saved 18**. A second sentence says what the listing does to your other games: **While he is listed your team cannot play a ranked or casual match: to play, cancel the listing or replace him in Tactics.** (A listing leaves him in your saved 11 and bench until you save a change; for a ranked or casual match the game never replaces him for you.) Batch Mode says the same for the cards of your saved 18 among the selection. The listing is never blocked (see [Auto-subs and forfeit](/mechanics/tournaments/#auto-subs-and-forfeit)).

## Bidding on a player

1. **Marketplace** → **Browse** sub-tab
2. Use the sidebar to filter by name, position, rarity, price, OVR, minimum values for each of the 7 stats, level or condition. Filtering is instant (no reload); the grid shows 24 cards per page
3. Every card shows the player's age, its yellow cards (their total until the bans start, followed by its total of fouls suffered with a small grey boot; from the start **1/3** or **2/3** toward a ban, the fouls only in the details, as each foul the referee calls is then a chance of injury, never a count toward one; **Suspended** for a ban to serve, the red cross with the time it is still out for an injury (for example **3d**; hours on its last day), both marks for an injured card with yellow cards or a ban, see [Yellow cards and fouls suffered](/getting-started/players/#yellow-cards-and-fouls-suffered)) and, for a card that came out of a fusion, a **Fused** mark. A card that won a [cup](/mechanics/champions-foxleague/#the-cup) shows it: you buy the card with its cups. Click a card to see the player's full details plus the time left on the auction. The details include the **Discipline** block: yellow cards, the count toward a ban plus fouls suffered
4. Enter a whole-FOXSY amount, click **PLACE BID**, approve the FOXSY transaction

The grid opens sorted by **Ending Soon**: the auction closing next sits on top, the other live auctions follow by time left, then auctions that have ended but are not settled yet. An auction moves down on its own the moment its clock runs out. The **Sort By** menu in the sidebar switches to **Newest First**, to price (low to high or high to low) or to OVR.

The bidding rules are enforced by the smart contract:

- Your first bid on an auction must be **at least the reserve**
- Every later bid must beat the current highest bid by **at least 5%**
- Your FOXSY is held in escrow while you are the top bidder. The moment someone outbids you it is sent straight back to your wallet
- A bid placed in the last **300 seconds** pushes the end time out by another **300 seconds**, so a last-second snipe only buys the other bidders more time to answer
- You cannot bid on your own auction

When the clock runs out the platform settles the auction for you: the NFT goes to the winner, the seller receives the winning bid minus the 10% fee. If no one bid, the player simply goes back to the seller. The platform settles ended auctions in short rounds, so this usually happens within minutes. You pay no settle gas. Until then the auction shows **Being settled automatically** with the time left before a **Claim** button appears. Claim appears only if the auction is still not settled two rounds after the platform first tried: anyone can press it to settle the auction. Whoever presses it pays the gas. Before the transaction is sent the page checks the auction on chain once more; when it was settled meanwhile, nothing is sent and the board refreshes.

The **My bids** chip next to the filters counts the live auctions you have bid on. Tap it to see every auction you bid on in four groups: **Leading** (your bid is the highest, also once the auction has ended and waits to settle), **Outbid** (someone bid more; your FOXSY is already back in your wallet and **Bid again** opens the auction), **Won** plus **Lost**. Tap it again to go back to the grid.

Winning an auction does **not start** a transfer cooldown. It does not clear one either: a card sold while it is still inside a transfer cooldown from an earlier wallet-to-wallet move keeps the rest of that lock, so the buyer inherits it. The listing shows the lock ("Transfer lock") before you bid. When the lock comes from a move before the card's match gate, the listing card, its detail and the bid button also say **Reduce Cooldown does not apply to this lock.** A card lists only once it meets its gate and by then its match waivers have taken such a lock down to its floor, so nothing a buyer does shortens it: it runs to the end shown. A card without a lock can be fielded as soon as the auction settles. The card also keeps its yellow cards toward a ban and any ban it still has to serve (see [Yellow card bans](/getting-started/players/#yellow-card-bans)).

## Canceling a listing

Changed your mind? Open **Marketplace → My Listings** and click **Cancel** on the card. The same **Cancel** button also appears on your own card in the Browse grid plus its detail modal. The player returns to your roster with no fee. The listing disappears from the browse grid a few seconds later, without a page refresh.

Cancelling only works while the auction has **zero bids**. Once a bid lands you are committed until the clock ends, which is what stops a seller pulling a card out from under a bidder.

## Showing interest in another team's player

Like a player you saw in another team's squad (on the Leaderboard or in a tournament lobby)? Press **I'm interested** on the card. Nothing is paid, nothing is reserved and there is no message to write:

- **Your offer (optional)** in whole FOXSY. It binds nobody: no FOXSY moves when you send it.
- **Share my Telegram so they can contact me** (optional). The box shows only when your team has a Telegram account linked in **Settings > Connect Telegram** with a username. Ticked, the owner sees your username; unticked, they see no contact. Your chat id is never shown. To disconnect, use Settings or send /disconnect to the bot.

The owner sees your team name, your coach name, your offer, the time and your Telegram username when you share it. Nobody else sees any of it.

**Limits:** you can show interest in **5 players a day** (from 14:00 UTC to 14:00 UTC, the daily reset) and tell the same owner about the **same player once every 7 days**. If the player changes owner, you can tell the new owner at once. You cannot show interest in your own players or in a player already on the market (buy it there). A visitor without a wallet (Scout first) does not see it.

**As the owner** you get **one notification per player per day** (the same day, from 14:00 UTC to 14:00 UTC), however many managers ask. The first one arrives with a push; every later one that day updates the same notification (for example "5 managers are interested in Maximiliano Romero. Best offer 15,000 FOXSY.") and puts it back on top as unread, without a second push. The next day starts a new one. Open it to see every manager with their offer. It carries two buttons:

- **List for sale** opens the normal listing of that player with the best offer of the day filled in as the price. You can change it.
- **Ignore** puts the notification away.

The player's profile in your Squad also shows **Interested managers** with the list of the last 7 days. If the player changes owner, the new owner never sees the interests sent to the previous one.

**When the owner lists the player**, every manager who showed interest in it during the last 7 days gets a notification that it is on the market, with its price (at most one a day for the same player). The listing is **public**: any manager can bid on it and buy it first, not only the one who made an offer.

**Marketplace → My interests** keeps both sides in one place. Its top line reads **Sent today 2 of 5**.

- **Sent** lists the players you showed interest in during the last 30 days, newest first (the newest 100 at most): the team you told, your price or **No price**, when you sent it, whether you shared your Telegram and when you can ask that owner again. Press a player to open the card. When the owner has listed the player, the row reads **On the market now** and links to the listing. When the player is no longer with that team (sold, transferred or used in a fusion), the row says so.
- **Received** lists your own players that managers asked about during the last 7 days, one row per player: how many managers, the best offer, a link to the managers and **List for sale**.

Only you see these two lists.

Do not want these requests? Turn off **Interest in players** in **Settings > Notify me about**. It also stops the market notice of players you showed interest in. When you do not see the button at all, the feature is not switched on yet.

## Wallet-to-wallet transfers (transfer cooldown)

If someone sends you a player NFT directly (not through the marketplace), the player has a **transfer cooldown** before you can use them in matches. The cooldown is **21 days (504 hours)** for a card that had reached the match gate of its rarity (see the table above) when it moved. A card moved before its match gate is locked for **21 days plus 6 hours for every missing match** in the new wallet: a fresh starter card, a pack card or a fusion output cannot be handed to another wallet and played there the same season. A Legendary moved at 0 matches is locked for 122 days and 6 hours (2,934 hours); an Uncommon moved with 5 played and nothing waived, for 23 days and 12 hours. Each fusion match waiver bought for the card in the new wallet (on its profile in the Squad: **Buy matches**) takes 6 hours off that lock, down to 21 days plus 6 hours for every match it still has to really play (54 days and 18 hours for the Legendary at 0, 21 days for the Uncommon). The length is fixed on the card at the moment of the transfer. Locks already running on Monday 12 October 2026 at 16:30 UTC, when this rule replaced the 63-day lock for a card under 20 competitive matches, were never made longer: each ends at the shorter of its own length and the new length for the card. It encourages fair play plus marketplace use, preventing off-market roster manipulation right before a tournament. FoxLeague auction wins, fusion results, distribute events plus shop mints never start one; only a move to another wallet outside the FoxLeague marketplace does: a direct transfer or a purchase on another marketplace (see Cards listed on another marketplace). A lock that is already running stays on the card through a sale (see above). A transfer also keeps the card's yellow cards toward a ban and any ban it still has to serve. A cooled-down player also cannot be used as a fusion input, so you cannot launder the cooldown through fusion.

The player card shows the cooldown countdown while it's active. The transfer dialog states the rule before you sign.

### Cards listed on another marketplace

You can list a player NFT on a marketplace outside FoxLeague. The listing moves the card into that marketplace's contract: while it sits there it is not in your wallet, so it does not play for you. When he is one of your saved 18 his place is empty, as for a player you sold: from Friday 1 January 2027, 14:00 UTC the game fills it from your other players, until then you do it in Tactics before the next lock. A withdrawn player comes back to your reserves (see [Auto-subs and forfeit](/mechanics/tournaments/#auto-subs-and-forfeit)).

- **Listing starts no transfer cooldown.** Putting a card up for sale is not a move to another wallet. Before this rule a listing there did start one. The cooldowns such listings had started that were still running on 30 November 2026 were lifted from the cards that never changed hands (owner decision of that day). A card bought there keeps the cooldown its seller's listing started. A card listed there after 30 November 2026 but before this rule went live keeps the cooldown that listing started.
- **Withdrawn back to your wallet: no cooldown.** When the card comes back to the wallet that listed it, nothing new starts. A cooldown the card already carried keeps running to its end.
- **Bought there or sent to any other wallet: the wallet-to-wallet cooldown.** The card changed hands outside the FoxLeague marketplace, so the rules above apply in full. The cooldown counts from the moment the card left that marketplace on chain, not from when FoxLeague noticed it. A cooldown the card already carries that ends later keeps running instead: a sale never shortens it.
- **Bought there, listed again, then withdrawn.** The withdraw starts nothing, but the purchase still counts: the card carries the cooldown of that purchase, counted from the moment it was bought on chain. If that cooldown has already run out, nothing is left of it. If the card passed through another wallet before it came back, the withdraw is no withdraw: it counts as a move from that wallet and starts the wallet-to-wallet cooldown from the moment the card left the last outside contract.
- **Moved on before FoxLeague noticed.** A card can leave that marketplace through a router or a second marketplace. It can also be sold on the FoxLeague marketplace or sent on right after it left. The rules above apply to the move out of the last outside contract on its way (the one that hands it to a wallet), counted from that move on chain: FoxLeague records each move out of an outside contract first and then the moves after it, so the new holder usually sees the card in their squad within a few minutes. A card that goes back to the wallet that listed it through two outside contracts starts nothing.
- **A move FoxLeague could not put in order.** Sometimes FoxLeague cannot tell in which order a card's moves happened or where one of them came from, for example when the card left that marketplace and was sent to another wallet in the same second. When such a card turns up in another wallet, that wallet gets the wallet-to-wallet cooldown, counted from the moment FoxLeague corrects the card's owner (the time of the move on chain is not known). That cooldown is started once for each such move, never again for the same one. It never shortens a longer cooldown the card already has. Listing the card on FoxLeague does not avoid it: only a sale of a listing opened by the wallet FoxLeague still showed as the owner counts as a FoxLeague sale. In a rare unclear case this can also lock a card that really went back to the wallet that listed it. While FoxLeague is still finding out which cards such a move carried, it waits before it shows a card in a new wallet rather than show it there without the cooldown it may owe. It waits at least 10 minutes after the move on chain. If it still cannot see which cards the move carried by then, it stops waiting and the FoxLeague team checks that move by hand: a card can then show in the new wallet without the cooldown. A card that FoxLeague finds in that move later, while the move is still being checked, gets the cooldown on its next move between two wallets. A move that another marketplace's contract reports for a card FoxLeague never saw it hold starts no cooldown either: such a report can be forged.

FoxLeague notices the card leaving that marketplace on its own, usually within a few minutes, whether or not its holder opens the app.

When you send a card yourself (**Transfer** on its profile), the dialog reads your squad again right before your wallet opens. A card that is no longer in your wallet signs nothing: **This card is not in your wallet right now: it was sent or listed a moment ago or it is still on its way back from a sync. Nothing was sent by this try. The list refreshes in a moment.** When your squad cannot be read, nothing is signed either: **Your squad could not be reloaded from the server. Nothing was signed or sent now. Try again in a moment.**

You can **pay to reduce** a transfer cooldown down to the floor the shop shows (currently **3 days**, 72 hours; the remaining floor can never be waived). Open **Marketplace → Shop → Reduce Cooldown**, pick the player, then pay the FOXSY price shown for every day or only some of them. The price is per day reduced and depends on the player's rarity (Common 25 up to Legendary 1,250 FOXSY per day). Reduce Cooldown does not apply to a card moved before its match gate: that lock gets shorter only with the fusion match waivers bought for the card on its profile in the Squad. See the [Shop](/mechanics/shop/) for the full table.

The transfer cooldown is not the only clock a player can carry. A card that came out of a fusion has its own 14-day **fusion cooldown**, which only limits fusion, never play or listing. See [Fusion](/mechanics/fusion/).

## Recent Sales feed

The **Recent Sales** widget on Marketplace shows the latest completed sales. What sold, for how much and who bought. Useful for price discovery before you list your own.

The Browse sidebar filters for name, position, rarity, price plus OVR also narrow the feed. The price plus OVR sorts reorder it the same way; under **Ending Soon** or **Newest First** the latest sale stays on top. The OVR of a sale is the card's OVR when it was sold, with one decimal; a sale recorded before sales kept the decimal shows a whole number. The heading shows how many sales match your filters (for example "12 of 20"). The stat, level plus condition filters apply to listings only. The feed loads 20 sales at a time with a **Load More** button.

Two more price signals sit at the top of the page: **floor-price pills** above the tabs show the lowest active listing per rarity (with the listing count) while the header shows the total **24h sales volume**.

## Tips

- **Play before listing**. A card needs the match gate of its rarity to be auctioned: from 5 competitive matches for a Common to 405 for a Legendary, a part of them really played (see the table above). A fresh pack card or a fresh fusion output is not sellable on day one.
- **Sync before listing**. Otherwise the button turns into **SYNC & AUCTION** and you sign two transactions (the sync at 10 FOXSY per unsynced player, then the listing). Bidders only ever see synced stats, not what you've trained since.
- **Wait for the button after listing**. Once a listing confirms, the Sell button stays held for up to 20 seconds until the NFT has visibly left your wallet, so a second listing does not fail on stale wallet state.
- **Watch the Recent Sales feed**. It's the cleanest signal for what the market is paying for similar players today.
- **Set the reserve as your real walk-away price**. The auction can close at the reserve if only one bidder turns up, so never list at a number you would regret. Pricing too high instead ends the 24 hours with no bids and the player back in your squad.
- **Bid early enough to matter**. The last 300 seconds extend on every bid, so waiting for the final tick wins nothing. It only hands the other bidders another five minutes.
- **Avoid wallet-to-wallet for active rosters**. Send via the marketplace if the buyer needs the player immediately; direct transfers cost the recipient the full 21-day (504-hour) cooldown, unless they pay to reduce it down to the 3-day floor. A card under its match gate is locked longer: 21 days plus 6 hours for every missing match.

# Match-Day Strategy
(docs.foxleague.ai/mechanics/match-day-strategy/)

In a tournament you can change your tactics **between matches**. Each game is played with the formation and lineup you have saved shortly before its kickoff, so you can prepare a different plan for every opponent.

## How it works

Every tournament match has a **strategy lock** a fixed number of minutes before kickoff (30 by default). The formation and lineup you have saved at that moment are the ones your team uses for that match.

- Edits you save **before** a match locks count for that match.
- Edits you save **after** it locks roll over to your next match.
- If you change nothing, the match simply uses your current tactics at lock time.

> **One save, many matches**
> You do not need to be online at every kickoff. Save your best lineup ahead of time and it is used for the next match that locks. Come back to change it whenever you want to prepare for a different opponent.

## Upcoming Games

The **Upcoming** page lists every scheduled match you still have to play:

- Tournament, round plus opponent (shown as TBD while a knockout slot is still being decided)
- Kickoff date and time
- A live countdown to the **strategy lock** for that match
- The stadium of a match played in one. On your own home matches it is a button until the lock: press it to book a bigger one (see [Home stadiums](/mechanics/tournaments/#home-stadiums))

A knockout match is listed once the match that sends you there has ended. After a group stage your first knockout match is listed once every match of your own group has ended; its opponent from another group shows once that group has ended.

Use it to see how long you still have to set your plan for each game. A countdown turns orange in the final hour before a lock. Once your lineup is captured the card counts down to kickoff instead. Finished games stay on the list for 24 hours after their broadcast ends.

![Upcoming Games page listing your scheduled matches, each with a live countdown to its tactics lock](/screenshots/upcoming-games.png)

Each coming game says in orange which formation you play, for example **You play 5-2-3**. That is the one you saved in Tactics. Once the game has locked it is the one the lock took, so a change after the lock counts from your next game on. The formation in brackets under **Best XI OVR** is another thing: the one your strongest eleven is built in.

Select that formation to open the full squad behind it. For an upcoming game this is the eleven plus seven you have ready right now. For one already played it is the exact squad that played it, as captured when that game locked. After a game finishes you can also watch it back or open its match statistics from the same row.

## The Tactics reminder

The **Tactics** page shows a banner for your next match with the same lock countdown, so you are reminded to save your best eleven before time runs out.

![The next-match tactics-lock countdown banner at the top of the Tactics page](/screenshots/tactics-next-match-banner.png)

## Squad rule

Your squad must be **complete and fully owned** at lock time: eleven starters plus seven substitutes. A player in an auction does not play: the contract holds his card for the 24 hours of the auction. From **Friday 1 January 2027, 14:00 UTC** he is replaced at the lock as long as **18 of your players are not in an auction**. With fewer than 18 that match is **forfeited 3-0**. When a player leaves your 18 for good (sold, sent away, burned in a fusion or listed on another marketplace) the game fills the empty place too, from the same moment, with your strongest available player of his line, else of the nearest one. Until then a match that locks while one of your saved 18 is in an auction or gone from your wallet is forfeited 3-0, unless you replaced him in Tactics first. Starters must also be match-fit: condition of at least 30, not inside a transfer cooldown. A player of your 18 who is tired (condition below 30), injured, suspended or in the transfer cooldown, starter or substitute, gives his place automatically to your best available player from your whole wallet, the cards outside your 18 included: of his own line first, then of the nearest line for a shirt. A keeper is swapped for a keeper first, an outfield player goes in goal and a keeper plays in the field only when nobody else is left (see [Auto-subs and forfeit](/mechanics/tournaments/#auto-subs-and-forfeit)). If fewer than eleven fit starters remain after those swaps the match is forfeited 3-0 as well. When both teams fail the game is recorded 0-0 as a loss for both sides; in Silver and Gold events both also lose ELO until Monday 9 November 2026, 14:00 UTC. From then a forfeit, by one team or both, moves no ELO until Friday 13 November 2026, 14:00 UTC. From that moment each team that forfeits loses the most ELO one match of its level can move (9 in Bronze, 13 in Silver, 17 in Gold) while the other team gains none. You return to normal play as soon as you complete your squad again. This is the same rule you meet when joining a tournament. From a date still to be announced a player also plays one match at a time: a player still in the locked 18 of another match that has not ended is replaced at your lock like an injured one (see [A player still in another match](/mechanics/tactics/#a-player-still-in-another-match)).

## Your team name

Your team name is **locked during your tournament matches**: from each match's strategy lock until that match ends. A rename in that window is refused with a message that says so. In a tournament with a group stage every team's name stays locked from the strategy lock of the stage's last group match until every group match has ended. In a Swiss tournament it stays locked until every match of your round has ended. Rename before a lock or once the match is over. Developer tournaments play under your dev team name, so they leave your team name free.

## Which player stats are used

The match uses each player's **on-chain synced** attributes as they stand at lock time, so training you sync before a match counts for it. Player **condition** is read live at the same moment. Training or syncing done after a match has locked applies to your following games.

See also [Tactics & Formations](/mechanics/tactics/) for how to build a lineup and [Tournaments](/mechanics/tournaments/) for formats, brackets and prizes.

# Match Types
(docs.foxleague.ai/mechanics/matches/)

FoxLeague offers four competitive contexts. All four follow the same core rule: matches use only your **fully synced on-chain stats**. Every player who takes the pitch loses condition, including a substitute who comes on during the game; a substitute who stays on the bench pays nothing.

| Mode | ELO | Cost | Player XP | Stakes |
|------|-----|------|-----------|--------|
| **Casual** | No change | Condition only (5 per appearance) | None (AI opponent) | None |
| **Ranked** | +/- ELO | Condition (5 per appearance); from 9 November 2026 also a 25 FOXSY ticket per game you start | None; from 9 November 2026 a quarter, for the team that paid | Leaderboard climb |
| **1v1 Challenge** | +/- ELO (varies by tier) | FOXSY entry plus condition (10 per appearance) | Yes | 90% of pool to winner |
| **Tournament** | +/- ELO (Silver/Gold; paid Bronze from 9 November 2026) | FOXSY entry (Silver/Gold; Bronze from 9 November 2026) plus condition (10 per appearance, free Bronze too) | Silver/Gold (paid Bronze from 9 November 2026) | 45/30/15% of pool by placement |

Attribute XP for your players comes only from paid play: Silver and Gold tournaments plus 1v1 challenges. Casual games are played against an AI team and grant none. Until Monday 9 November 2026, 14:00 UTC ranked matches do not award XP and Bronze tournaments grant neither XP nor ELO. From then the [competition levels](#competition-levels) apply: a ranked game you paid for and a paid Bronze tournament earn too, while XP and ELO are scaled by the level of the competition.

How much XP a match gives a player depends on the shirt he wore in it, not on the card's position: the keeper's shirt earns XP for distance run, passes, completed passes, saves and catches; a back-line shirt for distance run, dribbles, passes, completed passes, tackles and interceptions; every other shirt for all nine match actions. Each role has its own scale, so an average match earns about the same XP in every shirt (see [XP by shirt](/mechanics/training/#xp-by-shirt)).

Each player earns attribute XP in at most **3 matches per day**. A fourth XP-earning match that day still counts for career stats and ELO, but it awards no XP. From Monday 9 November 2026, 14:00 UTC it does not count as a competitive match either (below). The daily count resets at 14:00 UTC. A card's first [division match](/mechanics/divisions/#what-a-division-match-counts-as) of the game day is not counted toward the 3.

The same paid play is what counts toward a card's **competitive matches**, the number behind its match gate for fusion, listing and the transfer lock (see [Marketplace](/mechanics/marketplace/)): every Silver or Gold tournament match and every 1v1 challenge the card takes the pitch in. Until Monday 9 November 2026, 14:00 UTC ranked, casual, Bronze and developer games never count. From then a paid Bronze tournament match counts too, so does a ranked game for the team that started it and paid its ticket (never for the team drawn in). A [division match](/mechanics/divisions/) counts for both teams. A card then counts at most **3 competitive matches per day** at every level, in the same daily window as the XP cap (reset at 14:00 UTC). A card's first division match of the game day is not counted toward the 3. Casual, free Bronze (outside the Divisions) and developer games still never count.

## Casual

The relaxed mode. You play against an AI-generated team. No ELO change, no player XP; only career stats update.

- **Best for**: testing tactics, watching your team in action
- **Cost**: match action only consumes player condition (5 per appearance for every player who takes the pitch, substitutes who come on included; that is the base value, older players pay more as the [aging ramp](/mechanics/aging/) kicks in)
- **Award**: regular career stats for every player who takes the pitch, no attribute XP

Pick this when you're learning your squad or experimenting with formation/lineup.

## Ranked

The competitive mode. ELO points move between you and your opponent based on the result.

- **Best for**: climbing the leaderboard, qualifying for league promotions
- **Matchmaking**: a random opponent within 150 ELO of you. The search widens to 300, then 500, if nobody fits; after that an AI team stands in. Your league is not used.
- **Once a day per opponent**: the same two teams meet in ranked at most once every 24 hours, whoever started the game. A team you played in ranked in the last 24 hours is not drawn again; when no other team fits, the AI stands in. A team whose starting XI is not all match-fit right now (each player at condition 30 or more, none in a transfer cooldown) is not drawn either. Nor is a team with one of its 18 (starting XI or bench) in an auction: that card is held by the marketplace contract and does not play. A game still being played counts as a meeting; one that failed or was abandoned does not. Should a second ranked game of the same two teams still take place inside the 24 hours, it records the result but moves no rating. From Friday 20 November 2026, 14:00 UTC a ranked game that moves ELO also counts toward the [ELO pair cap](#the-elo-pair-cap). A team you already met in 3 games that moved ELO since the last daily reset at 14:00 UTC (ranked, 1v1 and tournaments together) is not drawn either.
- **Ranked ticket (from Monday 9 November 2026, 14:00 UTC)**: the team that starts a ranked game pays **25 FOXSY** before the opponent is drawn. **KICK OFF** shows the price with what it buys, then asks your wallet for one payment; the game starts once it is confirmed. One payment is one ticket for one ranked game. Only your team earns XP (a quarter of the Gold rate) and competitive matches. The team drawn in pays nothing, loses no condition and earns neither; its ELO moves like yours. A ranked game that fails before its result gives the ticket back for your next start.
- **AI stand-in**: a ranked game against the AI still records the win, loss or draw. It moves no ELO. From Monday 9 November 2026, 14:00 UTC it is also free: it takes no ticket, costs no condition and earns no XP, so the ticket you hold stays for your next ranked start.
- **Condition**: only you, the player who started the match, pay condition. The opponent drawn into your game pays nothing.
- **ELO**: the winner gains exactly what the loser drops, except where the [pool factor](/mechanics/divisions/#the-pool) halves a pool team's change while a Divisions season runs: its gain always, its loss only against another pool team. The size of the swing depends on the rating gap: beating a stronger opponent moves more points than beating a weaker one. A draw moves a few points from the higher-rated player to the lower-rated one; between equal ratings it changes nothing. Ranked games move your rating with a K-factor of **9**, from Monday 9 November 2026, 14:00 UTC **5** (see [competition levels](#competition-levels)).
- **Inactivity decay**: rating decay is active. After **10 days** without an ELO-affecting match (a ranked game against a real opponent or a finished Silver/Gold tournament match; from Monday 9 November 2026 a paid Bronze one too; a division match too) you lose **5 rating points at most once every 20 hours** (about 6 a day), down to a floor of **1200**. Casual play, ranked games against the AI and free Bronze tournaments outside the Divisions do not stop the decay. A deleted account is not decayed: if its wallet registers a team again, the new account gets the rating the decay would have left it. What was left of its 10 days still counts.

You see your ELO in the header and on the **Leaderboard** tab. The leaderboard is a single global ELO ranking across all leagues.

Every team on the leaderboard also shows its **Best XI OVR** with the formation it comes from, so you can see how strong a team is before you challenge it: a column next to the ELO on a computer, a small chip under the team's record on a phone. Open a team to see its cards with the same number above them. See [your team OVR](/getting-started/players/#your-team-ovr-the-best-xi-ovr).

![Leaderboard (top 3 podium with the ranking table below)](/screenshots/leaderboard-page.png)

## Daily limit and cooldowns

Casual and ranked play share one daily budget with a few pacing rules. Tournament and 1v1 games do not count toward the cap or the ranked cooldown.

- **Daily cap**: 5 casual plus ranked matches per day that you start yourself. Being drawn in as someone's ranked opponent does not count. The allowance resets at 14:00 UTC.
- **Match cooldown**: 30 seconds from the start of your previous match before you can start the next one. A match that is still running blocks a new start anyway.
- **Ranked cooldown**: 15 minutes from the start of your last ranked game, whether you started it or were drawn into it. The clock runs while that game plays, so a 10-minute game leaves about 5 minutes of wait after full time.
- **Pre-match lockout**: for 1 hour before a tournament or 1v1 match you cannot start casual or ranked play. You are not drawn in as a ranked opponent during that hour either. Your first knockout match after a group stage counts once every match of your own group has ended, when it shows on the bracket. Developer tournaments do not trigger it.

## 1v1 Challenge

One-match showdowns against a specific (or open) opponent. You stake FOXSY, your opponent matches it, **winner takes 90% of the pool**, platform takes 10%, loser gets nothing.

- **Best for**: head-to-head stakes, calling out a rival, quick matches (~10 minutes, plus extra time and penalties if needed)
- **Tiers**: Silver (1,000-4,999 FOXSY) or Gold (5,000+). Bronze exists only for free developer challenges.
- **Cap**: one active 1v1 at a time per wallet
- **Resolution**: extra time then penalties if tied (1v1 must produce a winner)

Find them at the **1vs1 Challenges** tab in the sidebar. Full mechanics on [1v1 Challenges](/mechanics/one-v-one/).

## Tournament

Multi-match formal events with locked lineups and FOXSY prize pools. Five formats (Knockout / Groups+KO / Round Robin / Swiss / Champions FoxLeague) and three tiers (Bronze / Silver / Gold). See [Tournaments](/mechanics/tournaments/) for full mechanics.

**The headline rule**: each match captures your formation, lineup plus synced stats at its **strategy lock**, about 30 minutes before that match's kickoff. You can keep training, syncing plus adjusting tactics between games; whatever is synced at a match's lock is what plays.

### Two-legged ties (Champions FoxLeague)

In the knockout phase of [Champions FoxLeague](/mechanics/champions-foxleague/) a tie is two matches, one at each team's home. The aggregate of both legs decides; there is no away goals rule.

- **Leg 1** is a normal match and can end in a draw.
- **Leg 2** kicks off after leg 1's broadcast has ended and starts with leg 1's score carried in. The scoreboard shows the leg's own score plus the aggregate. A level aggregate at the end of normal time goes to extra time (two halves of 100 seconds), then penalties, inside leg 2's own game.
- **Each leg is its own match** for everything else: the score on record, the win, draw or loss, the ELO change, the XP each player earns from what they did in that leg and the condition (10 per appearance). A team can lose leg 2 and still go through on the aggregate or on penalties.

Tournaments are where the most FOXSY trades hands. Entry fees pool into prize money distributed **45% winner / 30% runner-up / 15% third-place / 10% platform fee** (current split). A quarter of that fee (2.5% of the pool) is paid as a creator royalty to the provider of the AI binary your matches were played with. It comes out of the fee, never out of a winner's share.

## Competition levels

From **Monday 9 November 2026, 14:00 UTC** every match that costs FOXSY earns at the level of its competition. Paying FOXSY and spending condition is what earns XP and a competitive match; ELO moves for both teams, by the same level:

| Level | What it costs | XP | ELO K-factor | Who earns XP and competitive matches |
|-------|---------------|----|--------------|--------------------------------------|
| **Ranked** | A 25 FOXSY ticket, paid by the team that starts the game | A quarter (25%) | 5 | Only the team that paid; never the team drawn in |
| **Bronze tournament** | 100 to 999 FOXSY entry | Half (50%) | 9 | Both teams |
| **Silver tournament or 1v1** | 1,000 to 4,999 FOXSY entry | Three quarters (75%) | 13 | Both teams |
| **Gold tournament or 1v1** | 5,000 FOXSY entry and up | Full (100%) | 17 | Both teams |

- **XP**: a player earns the usual XP of his match actions times the level's share, rounded down once at the end. The XP booster and the featured rewards still multiply it; the daily cap of 3 XP-earning matches per player stays.
- **Competitive matches**: at most 3 per card per day at every level, in the XP cap's window (reset at 14:00 UTC).
- **Forfeits earn nothing**: a forfeit (by one team or by both) and a match that could not be played (recorded 0-0) move no XP, no condition and no competitive matches. Only the result counts, in the match history and the tournament standings. A match the server could not play is never a forfeit and never moves ELO.
- **A forfeit costs ELO from Friday 13 November 2026, 14:00 UTC**: until then a forfeit moves no ELO. From then each team that forfeits a match of a level (a Bronze, Silver or Gold tournament match, a 1v1 challenge or a division match) loses the most ELO one match of that level can move, its full K: 9 in Bronze, 13 in Silver, 17 in Gold. A division match costs the K of the level it counts as: 17 in Division 1, 13 in Division 2, 9 in Division 3, 5 (the Ranked K) in Divisions 4 and 5. When both teams forfeit, both lose it. The other team gains no ELO; its win still counts. A match with no level (a Bronze with no entry fee outside the Divisions, a developer game) moves no ELO, forfeit or not.
- **The ELO pair cap (from Friday 20 November 2026, 14:00 UTC)**: see [below](#the-elo-pair-cap).
- **Divisions (from Monday 25 January 2027)**: a division match counts at the level of its division, for both teams. A card's first division match of the game day sits outside both daily caps (the 3 XP-earning matches and the 3 competitive matches): it still earns the XP of its level plus one competitive match. A second one that game day counts like any match. While a season runs a team outside the Divisions (a pool team) earns half the XP in every other match with a level: the level's share is halved before the one rounding down, so a ranked game it paid for gives 12.5%. Its ELO gain is halved too. Its ELO loss is halved only against another pool team; against a Division team it loses in full (the [pool factor](/mechanics/divisions/#the-pool)). A pool team that forfeits still loses the full K. See [Divisions](/mechanics/divisions/).
- **What earns nothing**: casual games, a ranked game the AI fills (free, it keeps your ticket), a Bronze tournament with no entry fee outside the Divisions (one created before the switch) plus developer games.
- **When the switch applies**: a ranked game started from that moment; a tournament match played from that moment, whenever its tournament was created; a Bronze tournament created from that moment (see [Tournaments](/mechanics/tournaments/#the-three-tiers)).

Until the switch the rules above this section apply as they are written: ranked is free and earns no XP, ranked moves ELO with K = 9, Silver with K = 13, Gold with K = 17, Bronze is free and moves nothing.

## The ELO pair cap

From **Friday 20 November 2026, 14:00 UTC** the same two teams move ELO in at most **3 games per day**, from 14:00 UTC to 14:00 UTC (the daily reset): ranked games, 1v1 challenges, division matches plus tournament matches of every level count together. It is the same day as for the XP cap and the daily allowances. The 3 is today's value of a game setting; the app always states the number in force.

- **What counts**: a game whose result moves ELO between your two teams. A forfeit (by one team or by both), a match that could not be played, a game against the AI, a casual game, a Bronze with no entry fee outside the Divisions and a developer game never count. A forfeit always costs its ELO, at the cap or not.
- **The 4th game and later**: that day it still counts for everything else, as always: the result, the tournament points and standings, the prizes, XP, competitive matches, yellow cards and injuries. Only ELO does not move, for either team. Its match card shows **0 ELO** with "No ELO: 4th meeting with this team that day".
- **Which games are first**: games count in the order their results come out (a tournament match at the end of its broadcast), not in the order they kicked off. Results that come out at the same moment count in the order the matches were created. A game belongs to the day its result comes out in: a result at 13:59 UTC is one of the day that ends at 14:00 UTC, a result at 14:05 UTC is the first of a new day. So two teams can play 3 games that move ELO before 14:00 UTC and 3 more after it. A game that did not move ELO because of the cap does not count toward the 3. The count starts at the switch.
- **Before you pay**: you already played a team in 3 games that moved ELO since the last daily reset? When you create a 1v1 against that team (or accept or join a 1v1 against it) the page says, for example, "No ELO for this game if its result comes before Nov 21, 14:00: you already played that team 3 times today (the day runs from 14:00 UTC to 14:00 UTC, the daily reset)." The time is the next daily reset, written in your own time zone: a result that comes out from then on moves ELO again. You can still play it. Only results already out count, so a match still being played is not in that count.
- **Ranked**: the ranked rule of once a day per opponent stays as it is (once in any 24 hours). A ranked game that moves ELO is one of the 3. The matchmaker does not draw a team you already reached the cap with that day.

## Match History

Every match you play lands in **History**. Click any row to see:

- Final score, top performers, possession breakdown
- Stat bumps gained per player
- Watch the match in the Match Viewer at any time
- The lineup snapshot used for the match (so past matches show the right stats from the time they were played, not your current ones)
- The **OVR** of both teams: a played match shows the OVR of the eleven each team played with, a match still to come shows each team's **Best XI OVR** with the formation it comes from under it (the strongest XI it can field from the cards it owns, never its lineup; see [your team OVR](/getting-started/players/#your-team-ovr-the-best-xi-ovr)). Older matches show a dash.

## Upgrading your roster

Looking to refresh your squad between matches? Check out the [Marketplace](/mechanics/marketplace/) guide for listing, browsing, recent sales plus the wallet-to-wallet transfer cooldown.

# 1v1 Challenges
(docs.foxleague.ai/mechanics/one-v-one/)

A **1v1 Challenge** is a one-match showdown between two players. You stake FOXSY, your opponent matches the stake and the winner takes **90%** of the combined pool. The platform keeps 10% as a fee. The create form always shows the live split before you confirm. The loser gets nothing as these are winner-takes-most stakes.

1v1 Challenges live at their own route, **`/challenges`**, with a lightning icon in the sidebar. On a phone, tap the soccer ball in the middle of the bottom bar: its menu offers **Regular** (a match on Play), **1 vs 1** (this lobby) and **Tournament** (the tournaments list).

![1vs1 Challenges lobby (filterable list of open and completed challenges with tier badges and FOXSY pools)](/screenshots/challenges-list.png)

## How it works

1. Open **1vs1 Challenges** from the sidebar (icon next to Play Match)
2. Click **Create 1vs1**
3. Give the challenge a **title** (e.g. "Bob vs Alice") and optionally a short description. Trash talk lives here
4. Pick a **tier**: Silver or Gold. Bronze is unlocked only for free developer challenges (both players run their uploaded binary, nothing is staked)
5. Pick the **entry fee** within the tier's bounds (Silver 1,000-4,999 FOXSY, Gold 5,000+). The form shows a live pool calculator next to the input (exactly how much the winner takes home and how much goes to the platform fee)
6. Optionally pick a **specific opponent** by searching their team name or wallet address (leave empty for an open challenge, so any wallet can take it)
7. Optionally set an **OVR range** (a minimum and/or a maximum best XI OVR), so only teams of your strength can accept. See [OVR range](#ovr-range-best-xi)
8. Pick a **deadline**: 30 min / 1 h / 2 h / 4 h (default 30 min)
9. Click **Create challenge**: your FOXSY entry fee is locked into the challenge pool

Your wallet asks for **one signature** (the entry fee): that one transaction creates the challenge on chain and seats you in it. Other players see the challenge only once your payment has landed; until then your lobby and the challenge page show it as **Waiting for your payment**.

A **developer challenge** keeps the earlier flow: the game creates the challenge first, then your one signature pays the entry fee and seats you.

- **You closed the wallet without signing**: nothing is charged and nothing is created. Press **Try again** to sign the same challenge. Before it opens your wallet again, the game checks the chain, so a first signature that is still on its way is never paid twice.
- **Your wallet is short of EGLD**: the one transaction needs about 0.0152 EGLD for its network fee. The form checks this before anything is created and asks you to add a little EGLD first.
- **You left before paying**: open the challenge from your lobby. While it can still be paid, its page shows **Pay now** with the time left (about 9 minutes from the moment you created it). The button opens your wallet for the same challenge. The game checks the chain first, so nothing is paid twice. If your squad changed since you created it so that it could no longer take its seat (a card listed for sale or sent away, an incomplete lineup, a squad not fit to play, a best XI outside the range), the page says why instead of opening your wallet: fix it and press **Check again** or **Pay now** while the time lasts. Pressing **Create challenge** again with the same settings answers the same way. A payment that already landed is never answered with that refusal: the game checks the chain first. Once the time has run out, the page first checks the chain: a payment that landed opens the challenge. Otherwise it says so: unless a payment of yours still lands, nothing is charged and the challenge is removed on its own within about 30 minutes. You can create a new one right away.
- **Your earlier challenge is still waiting for its payment**: the form says so and counts down until you can start a different one, with a link to the pending challenge.
- **Your payment is not confirmed yet**: the challenge opens as soon as it lands, even if you leave the page; nothing is charged twice. Closing the tab in that moment asks you to stay first.

The entry fee is written to the tournaments contract when the challenge is created. Accepting it transfers **exactly** that amount, so a payment that is even slightly off is rejected on chain rather than half-seating you.

![Create 1v1 Challenge form (title, description, tier picker, entry fee with live pool calculator, opponent search, deadline buttons)](/screenshots/create-1v1-form.png)

Your synced XI is captured as a **snapshot** at the match's strategy lock, the same way regular tournament matches work. A 1v1 normally kicks off a few minutes after the opponent accepts, so its lineup is captured right then, not when you create the challenge. Training and syncing done before the opponent accepts still count; anything after the lock doesn't.

As in a tournament, your saved 11 starters plus 7 substitutes must be complete at the lock. A player in an auction does not play. From **Friday 1 January 2027, 14:00 UTC** he is replaced at the lock from your whole wallet as long as **18 of your players are not in an auction**. With fewer than 18 the challenge is forfeited 3-0 and your stake goes with it. When a player leaves your 18 for good (sold, sent away, burned in a fusion or listed on another marketplace) the game fills the empty place too, from the same moment. Until then a challenge that locks while one of your saved 18 is in an auction or gone from your wallet is forfeited the same way, unless you replaced him in Tactics first (see [Auto-subs and forfeit](/mechanics/tournaments/#auto-subs-and-forfeit)).

## Targeted vs open challenges

You pick at creation time whether the challenge is **targeted** at one specific opponent or **open** for anyone to take:

- **Targeted**: only the chosen wallet/team can accept. In the lobby, other users see a **Locked** chip in place of the JOIN button; on the detail page a **Locked** badge sits next to the tier badge and the join area reads **Locked to opponent**. The opponent's name is not shown on the card.
- **Open**: anyone can accept. The first player to confirm and pay the matching entry fee fills the slot.

If something stops your team from accepting a challenge (an incomplete lineup or a card you no longer hold, a card still in its transfer cooldown whose place nobody else in your wallet can take, another challenge still active, a rule of this challenge), the **Join Challenge** button is greyed and says why, before you sign anything.

A 1v1 kicks off as soon as it is full, so when you accept or create one (other than a developer challenge) your squad must field 11 match-fit players by the same rule as the strategy lock, which gives the place of a player who is tired, injured or in the transfer cooldown to your best available one from your whole wallet (see [Auto-subs and forfeit](/mechanics/tournaments/#auto-subs-and-forfeit)). If rest alone would get you there, you are pointed to **Condition Recovery** in the Shop and the page links to it. A card of your 18 still in its transfer cooldown is named first instead when nobody else in your wallet can take his place, because he would still stop you after the rest. If injured players or a transfer cooldown keep you short even at full condition, your team needs other players: the rest of your wallet was already asked. A payment already sent is refunded.

Either way, home and away are decided by rating once the challenge fills: the **higher-rated (ELO) player is seeded first and plays as the home team**. Creating the challenge doesn't guarantee you the home spot.

> **Why target someone specific?**
> Targeted 1v1s create the "I challenge you to a match" social signal. Other users in the lobby see the badge as it's a visible callout. The targeted user receives a notification of the open challenge, accepts at their convenience (before the deadline) and the match plays.

## OVR range (best XI)

A challenge can carry an optional **minimum** and/or **maximum team OVR** (whole numbers from 1 to 100). Say your team is around 32 and you do not want a team of 50 to take your challenge: set the maximum to 35. The OVR that counts is a team's **best XI OVR**: the average OVR of the **strongest XI its manager can field from the cards they own** right now, whatever the saved lineup. Each card plays only in its own position; for every formation in Tactics the best cards fill its slots and the highest average counts. Every card you own counts: listed, transfer-locked, injured and suspended ones too. When some of your cards could not start a match right now, the challenge page also shows **available now** next to your best XI OVR (see [Available now](/getting-started/players/#available-now)); the range never checks it. A manager whose cards fill no formation is measured on the cards of the formation they fill most. The [Tournaments page](/mechanics/tournaments/#ovr-range-best-xi) has the details.

- It is checked **once, when the opponent accepts** (and when you take your own seat). A team outside the range cannot accept. A paid entry sent anyway is refunded.
- Nothing is checked after that: lineup changes and player growth before the match are never measured against it.
- You always play your own challenge, so your best XI OVR must be inside the range you set. The create form shows your best XI next to the two inputs.
- A developer challenge takes no range.
- The challenge card and its page show the range as a chip (**OVR ≤ 35**). A team outside it is not offered Join: in the list its card reads **OVR out of range** in place of the button. The challenge page shows Join greyed with the reason.
- Every challenge card still to be played shows each team's **Best XI OVR** with the formation it comes from under it, so you can see the strength of a challenger before you accept. The lobby of the challenge shows the same number. It is the one team OVR the app shows everywhere: see [your team OVR](/getting-started/players/#your-team-ovr-the-best-xi-ovr).
- **Nobody accepting?** While the challenge is open (before its deadline), you can **widen** the range from its page: **Widen the range** sits next to the chip. Lower the minimum or raise the maximum. Clear a field to remove that bound. It never gets narrower: a higher minimum, a lower maximum or a new bound on a side that has none is refused. An admin can widen it too. See [Widening the range](/mechanics/tournaments/#widening-the-range).

## Prize split

The current split:

| Place | Share |
|-------|-------|
| **Winner** | 90% of pool |
| **Loser** | 0% |
| **Platform fee** | 10% |

Example: both players stake 1,000 FOXSY → 2,000 FOXSY pool → **winner gets 1,800 FOXSY**, platform takes 200 FOXSY.

A quarter of the platform fee (2.5% of the pool, so 50 FOXSY in the example above) is paid as a **creator royalty** to the provider of the AI binary the match was played with. It is taken from the fee and is sent in the same distribution transaction as the prize, so it never reduces what the winner receives.

## The match

When the opponent accepts, the match kicks off and plays out exactly like a regular FoxLeague match, streaming live to both players. Kickoff is normally scheduled a few minutes later; the wait grows when several tournament matches kick off in the next five minutes. If either player already has another match booked within the next 2 hours, the 1v1 slides to the next free slot after it, keeping a 20-minute window clear for its own broadcast, so the countdown can run longer than expected.

- Match length: **~10 minutes minimum** (longer if it goes to extra time and penalties)
- Both players watch the live game on the challenge detail page
- While a Divisions season runs (from Monday 25 January 2027), no 1v1 kicks off in the [Divisions daily window](/mechanics/divisions/#the-daily-window)

## Draws: extra time + penalties

A 1v1 must produce a winner. If regular time ends level:

1. **Extra time** is played first: two halves of 100 seconds (15 minutes each on the match clock, 91' to 120')
2. If still tied, a **penalty shootout** decides the winner: five kicks each, then sudden death for up to 20 more rounds (the same mechanism as in tournament knockouts)

A 1v1 is never decided by lot.

The challenge detail page and the lobby card show the resolution method in the full-time badge: **FT (a.e.t.)** after extra time, **FT (penalties)** after a shootout. A game settled in regular time shows a bare **FT**.

## Prize delivery

The winner's 90% payout is **distributed automatically to their wallet**, about 3 minutes (180 seconds) after the match's broadcast ends. The challenge detail page shows a **distribute transaction link** once the payout fires. No claim action required.

![Completed 1v1 detail (header with LOCKED + SILVER + COMPLETED badges, prize structure card, FT match card with ELO swing and Distribute TX link)](/screenshots/challenge-detail.png)

The **Prize structure** card on the detail page always shows the current pool next to the max pool at full. While the challenge is still waiting for an opponent, the pool line reads as the creator's stake only ("Current pool: 1k FOXSY · Max pool at full: 2k FOXSY" in a 1,000-vs-1,000 example) and each share row shows the same two views ("900 FOXSY now · up to 1800 at full" for the winner). Once the opponent locks in, both halves are in and the "now" value equals the "at full" value.

## Deadline expiry (automatic refund)

If the deadline passes and nobody has accepted (or the targeted opponent never joined):

- The challenge **auto-cancels**
- The creator's entry fee is **refunded in full** to their wallet
- No platform fee is taken on cancellation

You'll see the refund transaction in your wallet history. The challenge shows a **Cancelled** chip in the lobby; no reason text is displayed.

The refund is **exact**: the contract returns the same amount it holds for your entry. If the game server cannot push it back to you, your entry stays in the contract and you can pull it yourself by calling the contract's `claimRefund` endpoint with the challenge id. An entry that landed on chain but never took a seat (for example a join whose page was closed before it was confirmed) shows a **Claim my entry back** button to the wallet that paid it, on the page of the completed challenge.

While your challenge still waits for an opponent and its deadline has not passed, its page shows **Delete Challenge**. Deleting it refunds any entry fee it holds on chain.

A paid developer challenge is created before you pay (see above). If your own entry fee never went through (the wallet never asked you to sign or you closed the tab first), that challenge stays open with no seat taken until the game cancels it (see the next section). It counts as your one active 1v1 until then. Its page shows you **Join** to pay your entry and **Delete Challenge** to remove it at once.

## Unpaid challenge (automatic cancel)

This automatic cancel is for a paid challenge created before its creator pays, which today means a paid developer challenge: every other Silver or Gold challenge exists only once your payment has landed. The game creates it first, then your wallet signs your entry fee, which takes your seat. If you still hold no seat **20 minutes** after the challenge opened and your entry fee is not in the contract (the wallet prompt never appeared or you closed the tab before paying), the challenge is **cancelled automatically**:

- It stops counting as your one active challenge, so you can create a new one at once instead of waiting for the deadline.
- An entry fee that reaches the contract after the cancel is refunded to your wallet automatically.
- Nobody can accept a challenge before its creator holds a seat, so no opponent is affected.
- You get a **Challenge cancelled** notification.

While your entry fee is in the contract the challenge is not cancelled this way: the game gives you the seat it paid for, even when you closed the page before your join was confirmed. A challenge you hold a seat in is never cancelled this way: it waits for an opponent until its deadline as usual.

## Cancelled after it started

In rare cases FoxLeague cancels a challenge whose two seats are taken (a fault the game cannot repair). Both entry fees are refunded on chain. If the match had not finished its broadcast it is void: no page, post or history shows its result and it changes nothing on either team. A match whose broadcast had ended keeps its result. See [Cancelled while under way](/mechanics/tournaments/#cancelled-while-under-way).

## One active challenge at a time

You can have **only 1 open or in-progress 1v1 challenge at a time per wallet**. The game strictly enforces this. Trying to create a second while one is live shows an error. The cap prevents players from spamming challenges and ensures every 1v1 remains a focused, high-stakes rivalry.

Cancelled or finished challenges don't count. Once your active one resolves (win, loss, deadline expiry or you delete it), you can create another.

## ELO impact

1v1 results move ELO at the **tournament K-factor of the challenge's tier**: a Silver challenge uses the Silver K-factor (13), a Gold challenge the Gold K-factor (17). This is intentional as 1v1s are high-stakes and should weigh accordingly in your ranking. From Monday 9 November 2026, 14:00 UTC the [competition levels](/mechanics/matches/#competition-levels) apply: a Silver challenge gives three quarters of the XP, a Gold one the full XP. A forfeit then moves no ELO until **Friday 13 November 2026, 14:00 UTC**. From then the team that forfeits a challenge loses the full K of its level (13 for Silver, 17 for Gold) while the other team gains no ELO.

From **Friday 20 November 2026, 14:00 UTC** the [ELO pair cap](/mechanics/matches/#the-elo-pair-cap) applies: the same two teams move ELO in at most 3 games per day, from 14:00 UTC to 14:00 UTC (the daily reset), ranked, 1v1 and tournaments together. A later challenge against the same team that day still counts for the result, the prize and XP, but moves no ELO. When you create, accept or join a challenge against that team the page tells you first until when its result would not change ELO.

While a Divisions season runs (from Monday 25 January 2027), a team outside the Divisions earns half the XP of a challenge and half the ELO it gains: the [pool factor](/mechanics/divisions/#the-pool). It loses half the ELO only against another team outside the Divisions; against a team in the Divisions it loses in full. A team in the Divisions earns in full.

- Win → significant ELO gain
- Loss → significant ELO loss
- Draws are impossible in 1v1 (extra time/penalties always resolve)

## Snapshot rules (same as tournaments)

Once the challenge fills and its strategy lock passes:

- Your synced XI is **locked** for this match
- Training/sync after the lock doesn't apply to this match
- Individual players are not locked. Instead your **account** is blocked from starting casual or ranked matches from **1 hour before** the 1v1 (or any of your tournament matches) is scheduled until its broadcast ends
- An open challenge still waiting for an opponent doesn't restrict you at all
- You cannot create or join a 1v1 while you are busy with a tournament: from 1 hour before one of your own tournament matches kicks off until its broadcast ends. In a tournament with a group stage every team of a group also stays busy from 1 hour before the group's last match until every match of the group has ended. Your first knockout match after a group stage counts from the moment it shows on the bracket, once every match of your own group has ended. In a Swiss tournament you stay busy from 1 hour before your match until every match of your round has ended. The span of the whole tournament does not count. The error reads "You have a tournament match within the hour"
- A paid join is also refused when that hour begins within the next minute, before your entry fee could reach the game. The challenge page blocks Join with the same words. If the hour comes while you are still signing in your wallet, the page does not send the payment: nothing is charged. A tournament you have registered for that has not started yet counts too: its hour can begin the moment its registration closes, when it starts within the hour after that.
- Once the broadcast ends, you're free to play again immediately

> **Post-transfer cooldown**
> Any player that arrived in your wallet via a **wallet-to-wallet transfer** within the transfer cooldown (**21 days / 504 hours**; for a card moved before its match gate, **21 days plus 6 hours for every missing match**) **cannot play** in a 1v1. When he is in your 18, your best available player from your whole wallet takes his place. While nobody else in your wallet can take it, your team cannot accept or create a challenge. Same anti-rental rule for tournaments; a ranked game does not start with him in your 18. FoxLeague Marketplace purchases, fusion outputs, distribute events plus shop mints do **not** trigger the cooldown. Only a move to another wallet outside the FoxLeague marketplace does: a direct transfer or a purchase on another marketplace (a listing there starts none). You can pay to cut a 21-day transfer cooldown down to a 3-day floor, every day of it or only some, in **Marketplace → Shop → Reduce Cooldown**; the longer lock of a card moved before its gate gets shorter only with match waivers.

## After the challenge

The completed challenge appears in:

- Your **Match History** (with the 1v1 badge, both players' team names, score, decision method)
- Your opponent's Match History (mirror entry)
- The 1v1 lobby under the **Completed** filter (newest first)

There's no separate Hall of Fame for 1v1. They're tracked alongside regular ranked / tournament matches in your career stats.

## Tips

- **Target someone in your ELO range**. Picking a much weaker opponent looks like sandbagging; picking someone much stronger is high-variance gambling.
- **Sync before the opponent accepts**. The snapshot freezes whatever's synced at the match's strategy lock, normally right after the challenge fills. Train/sync first, then challenge, because an open challenge can be accepted at any moment.
- **Pick a deadline you'll honor**. If you target someone, give them time to see and respond. 30 min is aggressive; 1-2 h is conventional.
- **Check the live entry-fee bounds** in the create form.
- **Mind the 1-hour busy window**. Casual and ranked play is blocked from 1 hour before your 1v1 kicks off until its broadcast ends, so plan around the deadline window. Overlapping tournament matches are handled by the scheduler, which slides the 1v1 kickoff past them. If the scheduler cannot read when the two teams are busy, it does not guess that they are free: it tries again twice and then moves the kickoff past the window it would have checked (2 hours by default, plus one match's length) and writes a warning in Admin > Events.

# Permanent Match Records
(docs.foxleague.ai/mechanics/permanent-records/)

> **Permanent and public**
> A record can never be changed or deleted, by anyone, FoxLeague included. Anyone can read it without an account.

## What it is

Once the broadcast of a tournament match has ended, FoxLeague writes a small record of it to **Autonomys Auto Drive**, a permanent public storage network. Every tournament format counts, 1v1 challenges included. Private (invite-only) tournaments count too: only the invited teams can join one, but its results are public. Ranked and casual games get no record, nor do developer tournaments and challenges. The match page then shows a **Permanent record on Autonomys** link.

## What a record holds

A record is one small JSON file (about 1 KB):

- `schema`: the record's version, `foxleague.match-record/1`
- `network`: `mainnet`
- `match`: the match's public id (the one in its page's address), `tournament` or `challenge`, the kickoff and the end of the broadcast
- `competition`: the tournament's id, title, format and tier, the round, the group and the leg
- `home` and `away`: each team's name as the match page showed it, its goals and its penalties when the match was decided by them
- `decided_by`: `regular`, `extra_time` or `penalties`
- `replay`: the match page, the download address of the replay file (`.rcg`), the file's size in bytes and its SHA-256 fingerprint
- `recorded_at`: when the record was made

Public game data only: no wallet address, no coach name, no e-mail address, no Telegram user id or username, no IP address. The record holds no replay, only its size and its fingerprint. A team is named the way its match page names it when the record is made: a later rename does not change a record already written. The [Privacy Policy](/legal/privacy/) (section 12) says the same.

## When it is written

About 24 hours after the broadcast has ended, once FoxLeague keeps the replay in its off-site archive. A record can never be taken back, so a team name or a title that breaks the rules can be seen first. The match of a banned account gets no record. On a busy day it can take longer: FoxLeague writes at most a set number of records a day, the newest matches first. A match decided without being played (a walkover) has no replay, so it gets no record.

## Check a replay against its record

1. Open the match page and click **Permanent record on Autonomys**. The record opens on the public Autonomys gateway.
2. Download the replay from the record's `replay.download` address.
3. Compute the file's SHA-256:
   - Linux: `sha256sum file.rcg`
   - macOS: `shasum -a 256 file.rcg`
   - Windows (PowerShell): `Get-FileHash file.rcg -Algorithm SHA256`
4. The result must equal `replay.sha256`. The file's size must equal `replay.bytes`.

Equal means the replay you downloaded is, byte for byte, the replay FoxLeague recorded. The fingerprint is of the file exactly as FoxLeague serves it for download. Should FoxLeague ever change how it serves replays, a record written before keeps the fingerprint of the file as it was served then. This page will say so.

## The full replay

For some matches FoxLeague also keeps the full replay file (`.rcg`) on Autonomys Auto Drive, after the record. It is byte for byte the file the record's `replay.download` address serves: the match as the match engine recorded it, with the two team names, the match engine's settings (each player's type included), every position and action of the players and the ball, the referee's decisions and the score. FoxLeague links it only after checking that its size and its SHA-256 equal the record's `replay.bytes` and `replay.sha256`. Like the record, it is permanent and public. It holds no wallet address, no coach name, no e-mail address, no Telegram user id or username, no IP address. Ranked and casual games, developer tournaments and developer challenges get no replay file. The [Privacy Policy](/legal/privacy/) (section 12) says the same.

Which matches get one is FoxLeague's choice within the storage it has on Autonomys: every tournament match and 1v1 challenge whose broadcast ended from a set date, unless FoxLeague keeps only the finals. Only a match the updated match engine recorded gets one: it draws its randomness from values the game server picks at random for each match (never from the clock). The only time it writes into the file is the match's scheduled kickoff, the minute its page shows (in UTC); the first updated version wrote twelve zeros there instead. A match recorded before that update never gets a replay file.

When a match has one, its page shows **Permanent record and full replay on Autonomys**, with a link on each. The replay link opens the file on the public Autonomys gateway: steps 3 and 4 above check it against the record the same way.

## Through an AI assistant

The FoxLeague MCP's tournament detail (`get_tournament`) gives each finished match its `permanent_record`: the record's `cid` and its `url` on the gateway. A match with its full replay on Autonomys also gives `permanent_replay`, its `cid` and its `url`. See [Connect an AI](/connect-ai/).

# Shop
(docs.foxleague.ai/mechanics/shop/)

The **Shop** sells one pack of players plus five consumables for FOXSY. The **Common pack** delivers 5 Common player NFTs to your wallet (see below). The consumables are instant condition recovery for tired players, an XP booster that doubles training and eligible match gains, extra training slots for days you want to grind, a cooldown waiver for players you received by direct transfer plus **medicine** that shortens an injury (from the moment the injuries start). Two more items, the **fusion cooldown waiver** and the **fusion match waiver**, show up in the Shop with their live price; they are bought per card from the Fusion tab (see [Fusion](/mechanics/fusion/)). Team badge re-rolls are sold from the **Settings** page rather than the Shop tab. They use the same FOXSY payment flow, so they are listed below for reference. So does the **ranked ticket** (25 FOXSY, from Monday 9 November 2026, 14:00 UTC), paid from **Play Match** when you start a ranked game without one (see [Match Types](/mechanics/matches/#ranked)).

The pack is the only item that adds cards to your roster. Everything else is a one-shot consumable. No permanent upgrades, no trading and all accept on-chain FOXSY payment.

Find it at **Marketplace → Shop** tab.

## Live prices

The Shop panel always shows the **live** price at the top of every item (check there before confirming). The table lists the full prices; from 1 December 2026 your [MetaStaking discount](#from-1-december-2026-the-metastaking-discount) lowers most of them for your wallet:

| Item | Live price | What it does |
|------|------------|--------------|
| **Common Pack** | 2,500 FOXSY for 5 Common players | 5 Common player NFTs delivered to your wallet. At most 2 packs per wallet per week, from Monday 14:00 UTC |
| **Condition Recovery** | up to 100 FOXSY per player (pro-rated by missing condition) | Instantly restores one player to full condition |
| **XP Booster** | 2,000 FOXSY until Monday 21 December 2026, 14:00 UTC; from then 1,000 FOXSY | 2× XP on every training session and eligible match for 24h |
| **Training Slot** | 20 FOXSY per slot | +1 extra training session on today's cap |
| **Reduce Cooldown** | per day reduced, by rarity: Common 25, Uncommon 75, Rare 200, Epic 500, Legendary 1,250 FOXSY | Cuts a transferred player's cooldown down to a 3-day floor, every day or only some of them. Not for a card moved before its match gate |
| **Medicine** | per day saved, by rarity: Common 100, Uncommon 200, Rare 300, Epic 400, Legendary 500 FOXSY | Shortens an injured player's time out by the day. A third of every injury is always served. From the moment the injuries start |
| **Fusion Cooldown Waiver** | 75 FOXSY per day | Cuts a fused card's own fusion cooldown down to a 3-day floor, every day or only some of them. Bought per card in the **Fusion** tab |
| **Fusion Match Waiver** | per match, by rarity: Uncommon 20, Rare 100, Epic 100, Legendary 100 FOXSY; none for Common | Credits competitive matches a card still needs for the match gate of its rarity, never the matches that must really be played. Bought per card on its profile in the **Squad** (**Buy matches**, every rarity with a waiver) plus in the **Fusion** tab for a fusion input |
| **Badge Regeneration** | 1,000 FOXSY (first 3 re-rolls are free) | Re-roll your team badge with a fresh AI-generated image. Sold from **Settings**, not the Shop tab |
| **Ranked ticket** | 25 FOXSY, from Monday 9 November 2026, 14:00 UTC | One ranked game you start against a real opponent. A game the AI fills keeps it. Paid from **Play Match**, not the Shop tab |

**A card in an auction:** Condition Recovery, Reduce Cooldown, Medicine and the Fusion Match Waiver are not sold for a card that is in an auction, because the marketplace contract holds it until the auction ends. The Shop leaves such a card out of its pickers and out of Recover All and names it with the reason. A card you list after you picked it is refused at the press with the same reason and nothing is signed. A card that left your wallet another way after you picked it (sold or sent) reads **This card is no longer in your wallet. Nothing to pay.** If the auction ends without a sale or is cancelled, the card is back in your wallet and the items are sold for it again.

---

## Common Pack

The only Shop item that adds players to your roster. One pack is **5 Common player NFTs for 2,500 FOXSY** (500 per card). It is the way to grow beyond the 18 starter cards without waiting for the marketplace, whether you need spare bodies for rotation or fusion inputs.

- **Balance check**: every FOXSY payment in the app (packs, consumables, fusion waivers, badge re-rolls, tournament entries, bids) compares the price with your FOXSY balance before your wallet opens. When the balance is too low the app says so (with what the item costs) and nothing is signed. If the balance cannot be read at that moment, the purchase is not blocked
- **Cap**: at most **2 packs per wallet per week**. The week starts on **Monday at 14:00 UTC** (the daily reset) and runs to the next Monday at 14:00 UTC; it is not a rolling 7 days. The Shop card shows how many packs you can still buy this week and, once both are bought, when the next week starts. A third attempt in the same week is refused before any FOXSY moves. A pack whose delivery failed and was refunded does not count
- **What you get**: 5 Commons, their positions weighted like a starter squad (2 GK, 6 DEF, 6 MID, 4 FWD out of 18), so over a few packs you end up with a normal spread. Within a position every card of the pool has the same chance. Stats are the pre-rolled Common stats of the card, inside the Common range
- **Where they come from**: the pre-minted Common pool the platform also uses for starter squads. The Shop card reads **Sold out** when fewer than 5 Commons are free in the pool. It reads **Daily pack budget spent** when the platform's pack budget is used up: at most 100 packs (500 cards) for all managers together in any 24 hours. This budget is the players contract's own rolling window, not your weekly cap: it has no fixed reset time, each pack delivered counts against it for 24 to 25 hours, so room comes back hour by hour. In both cases the purchase is refused without charging you. Try again once the pool is restocked or the budget has room
- **Delivery**: the game server sends the 5 cards to your wallet about a minute after the payment confirms. The Shop card shows **5 players on the way** until they land in your Squad. If the delivery fails the FOXSY is refunded through the usual refund sweep
- **What the cards carry**: 0 competitive matches and no cooldown of any kind. They can play at once. They can be fused or auctioned only once they reach the Common match gate: 5 competitive matches, all really played (see [Fusion](/mechanics/fusion/) and [Marketplace](/mechanics/marketplace/))

> **Packs and fusion**
> Three Commons from one pack are a fusion triplet once each has played 5 competitive matches (a Common has no match waiver). A full Common-to-Legendary lineage needs 81 Commons: 17 packs over 9 pack weeks at 2 packs a week, 49 to 56 days from the first pack (49 when the first 2 are bought just before a Monday 14:00 UTC). The worked path is on the [Economy map](/mechanics/economy-map/).

---

## Condition Recovery

Training costs 5 condition, a tournament or 1v1 appearance costs 10, a ranked or casual one costs 5 and natural regeneration is only 2 points an hour. Those are the values for players under 30. Every cost rises with age past that point and the regeneration slows, down to 1 point an hour at 39, when every cost is three times its base (a tournament match 30, a ranked one 15, training 15) and a full rest from 0 takes about 4 days (see [Player Aging](/mechanics/aging/)). If you want to push the squad harder than the regen rate allows, buy recovery.

The price is pro-rated by missing condition: the 100 FOXSY in the table is the full 0 → 100 price, so you pay ~1 FOXSY per missing point. A player sitting at 70 condition costs 30 FOXSY to top up.

- **Per-player**: pick a specific player, pay their pro-rated price, they instantly return to 100 condition
- **Recover All**: one click restores every player below 100 condition. Cost = the sum of each player's pro-rated price

> **When to buy**
> Recovery pays off before a match block where you need your XI rotating quickly.

---

## XP Booster

A 24-hour consumable that **doubles XP** on every training session and eligible match during its active window. One at a time. Buying again while one is already active restarts the 24h clock from the latest purchase.

- **Price**: 2,000 FOXSY until **Monday 21 December 2026, 14:00 UTC**, then **1,000 FOXSY**. Nothing else about the booster changes: the same 2× for 24 hours, one at a time, the same MetaStaking discount. A booster bought before that moment keeps its full 24 hours; the difference is not refunded. A payment of the old price that the game confirms after the change buys nothing and is refunded whole: open the Shop again and pay the new price
- **Effect**: 2× XP on training and on eligible matches for 24h. Match XP is only awarded on Silver and Gold tournament matches plus paid 1v1 challenges. Ranked, casual and practice (vs AI) matches earn no XP, so the booster has no effect there. From Monday 9 November 2026, 14:00 UTC a paid Bronze tournament match (half of the Gold rate) plus a ranked game you paid for (a quarter of it) earn XP too and the booster doubles that
- **Stacking**: not with itself (only one active window). Featured tournament rewards grant the winner 2× match XP for 48h and the runner-up 1.5× for 24h. When one of those overlaps a shop booster, the highest single multiplier applies, never the product of both. Those tournament grants cover match XP only. Training XP is boosted by the shop booster alone
- **Tracking**: the Shop tab shows an active-booster banner with the expiry time. While a tournament reward runs, the same card says until when and what a booster would add. **Active now** at the top of your Dashboard shows both too, each with its end, beside the trainings you have left today. Unused ranked tickets are listed there too

Training XP base is `20 × (condition / 100)`. With booster active, that becomes `40 × (condition / 100)`. A full-condition player earns **40 XP per training session** instead of 20.

> **Best use**
> Time the booster to your grind sessions. Buying one while you're about to log off wastes hours. Buy **at the start** of a long training block so the full 24h gives you the most bumps.

---

## Training Slots

There's a **daily training cap** per wallet (currently **5 free sessions per day**), after which you need to buy more slots if you want to keep training. Once you hit the cap and have no banked slot to use, a session is refused until the next day. How many you have left is written above the Train buttons and in **Active now** on your Dashboard.

Each **Training Slot** you buy adds **1 extra training session** on top of the free daily cap. Purchased slots are banked on your account and never expire: whatever you don't use today stays available on any later day.

- **Effect**: +1 training session on today's cap
- **Limit**: you can use up to **10 banked slots per day** on top of the 5 free ones (so absolute max = 15 training sessions per day). The day is not a rolling 24h window. Both counters reset at a fixed **14:00 UTC**
- **Per purchase**: up to 25 slots in one transaction. Anything you buy beyond a day's ceiling stays in the bank for later days
- **Expiry**: none, banked slots persist until used

> **Pair with the booster**
> A Training Slot by itself gives up to 20 XP (at full condition). A Training Slot **during an active XP Booster** gives up to 40 XP. Buy the booster first, then stack slots underneath it.

---

## Reduce Cooldown

A player received through a direct **wallet-to-wallet transfer** carries a transfer cooldown before it can play: **21 days** for a card that had reached the match gate of its rarity when it moved, **21 days plus 6 hours for every missing match** for a card that had not (the length is fixed on the card at the moment of the transfer; see [Marketplace](/mechanics/marketplace/)). An auction win never starts one. A card sold while its cooldown is still running keeps the rest of it, so the buyer inherits that remainder; the listing shows it before anyone bids. The **Reduce Cooldown** item lets you pay FOXSY to bring the cooldown of a card that had reached its match gate down to a hard **3-day floor** (72 hours). The last 3 days can never be waived. Anyone has to wait at least three days no matter how much they pay.

Pick a cooled-down player in the picker. The Shop shows the exact cost, which depends on the player's rarity and on how much cooldown is left:

- The cost is charged **per whole day above the floor**. The per-day price depends on the **rarity** of the player: it is the 10% marketplace fee on that rarity's reference price, spread over 20 days.
- Time is rounded **up** to whole days. A player with 9 days and 4 hours left has 6 days and 4 hours above the floor, so you pay for **7** days to reach it. A player with exactly 4 days left pays for **1** day.
- You choose **how many days** to buy: every day lands exactly on 3 days; fewer days end the cooldown that many days earlier, at the same price per day.

| Rarity | Per day reduced | Full waiver, fresh 21-day transfer (18 days) |
|--------|-----------------|----------------------------------------------|
| Common | 25 FOXSY | 450 FOXSY |
| Uncommon | 75 FOXSY | 1,350 FOXSY |
| Rare | 200 FOXSY | 3,600 FOXSY |
| Epic | 500 FOXSY | 9,000 FOXSY |
| Legendary | 1,250 FOXSY | 22,500 FOXSY |

Only players currently in cooldown appear in the picker. The waiver does nothing for a player already at or below the 3-day floor. Reduce Cooldown is refused for a card that moved before its match gate: that lock gets shorter by 6 hours with each fusion match waiver bought for the card, down to 21 days plus 6 hours for every match it still has to really play. The Shop says so and links to the card's profile (**Buy matches on this card's profile**), where the waiver is bought for every rarity that has one, plus the Fusion tab for a rarity that can be fused. A lock that was already running on Monday 12 October 2026 at 16:30 UTC (the earlier rule locked a card under 20 competitive matches for 63 days) keeps Reduce Cooldown; it was never made longer and ends at the shorter of its own length and the new length for the card.

---

## Medicine

From the moment the injuries start (the same moment as the yellow card bans; a popup in the app gives the date and time), a foul can injure a player and keep him out of every match for 3, 9 or 27 days (see [Injuries](/getting-started/players/#injuries)). **Medicine** shortens the injury.

- Pick an injured player in the picker, then the **days to save**. The Shop shows the exact cost before you pay.
- The price is **per day saved** and depends on the player's **rarity**: Common **100**, Uncommon **200**, Rare **300**, Epic **400**, Legendary **500** FOXSY.
- **A third of every injury is always served**, rounded up to whole days, counted from the moment of the injury: 1 day of 3, 3 days of 9, 9 days of 27. Medicine saves at most the other two thirds: **2**, **6** or **18** days. A player with two injuries at once serves the later of their thirds.
- The Medicine card states how injuries happen with the numbers in force: the chance per called foul and the days out. Both are game settings (see [Injuries](/getting-started/players/#injuries)). The third is counted on each injury's own days, the ones it was given when it happened.
- Medicine is sold **by the day**. A last part of a day counts as a whole day: a player with 17 hours left above his third buys 1 day, which ends his injury at once.
- Each day bought ends the injury one day earlier, the last one at once, never before its third. A tournament match or a 1v1 challenge whose lineup is already locked keeps the lineup it locked.
- Only the wallet that holds the card buys medicine for it. A card sold or sent keeps the injury that is left.

| Rarity | Per day saved | Most a 27-day injury can save (18 days) |
|--------|---------------|------------------------------------------|
| Common | 100 FOXSY | 1,800 FOXSY |
| Uncommon | 200 FOXSY | 3,600 FOXSY |
| Rare | 300 FOXSY | 5,400 FOXSY |
| Epic | 400 FOXSY | 7,200 FOXSY |
| Legendary | 500 FOXSY | 9,000 FOXSY |

---

## Fusion waivers

Two items for the [Fusion](/mechanics/fusion/) flow. You buy them per card from the **Fusion** tab (the Shop card just points you there), with a floor that money never crosses. The match waiver is also bought on the card's own profile in the **Squad** (**Buy matches**), for every rarity that has one: a Legendary buys its matches there, since it never appears in the Fusion tab.

- **Fusion Cooldown Waiver**: every fused card carries its own 14-day fusion cooldown before it can be fused again. Pay **75 FOXSY per day** to bring it down to the **3-day floor**; buy only some of the days and its ready time moves that many days earlier. The last 3 days can never be waived. A fresh output waived all the way costs 11 days, 825 FOXSY. The card must be in your wallet, not listed and not in an auction.
- **Fusion Match Waiver**: fusion needs the match gate of the card's rarity. Pay per missing match: **20 FOXSY** for an Uncommon (up to **10** of its 15), **100 FOXSY** for a Rare (up to **30** of 45), an Epic (up to **90** of 135) or a Legendary (up to **270** of 405). A Common has no match waiver. The rest must be played for real. The credit stays on the card, also when it is sold. On a card moved before its gate each waived match takes 6 hours off its transfer lock.

The per-card details, quotes and the exact floors are on the [Fusion](/mechanics/fusion/) page. The [MetaStaking discount](#from-1-december-2026-the-metastaking-discount) does not apply to these two waivers or to the fusion cost: they stay at full price.

---

## From 1 December 2026: the MetaStaking discount

From **Tuesday 1 December 2026, 14:00 UTC** the FOXSY you hold in MultiversX MetaStaking gives you a discount in the Shop. You simply pay less: there is nothing to claim and nothing comes back later. The % comes from FoxLeague's own daily snapshots of your wallet (see [MetaStaking on your Dashboard](/getting-started/wallet/#metastaking-on-your-dashboard)). Once FoxLeague switches it on for every manager, you stake and unstake FOXSY from the card on your Dashboard: see [Stake and unstake from the app](/getting-started/wallet/#stake-and-unstake-from-the-app).

- **0.1% for every full 10,000 FOXSY** of your 30-day average, up to **10%** from 1,000,000 FOXSY. Under 10,000 there is no discount. 150,000 gives 1.5%; 999,999 gives 9.9%.
- **Your 30-day average counts.** It is the total of the daily snapshots of the last 30 days, always divided by 30: the number your Dashboard card shows. A day without a stake counts 0, so a team that exists for fewer days does not get a shorter average. Staking in November counts.
- **Included:** Common packs, condition recovery, XP boosters, training slots, Reduce Cooldown, medicine and ranked tickets.
- **Not included:** the fusion cost, the **Fusion Cooldown Waiver**, the **Fusion Match Waiver**, [home stadiums](/mechanics/tournaments/#home-stadiums), tournament entries, organizer payments or deposits, the marketplace and badge re-rolls (sold from **Settings**).

The fusion cost and the two fusion waivers stay at full price: the players contract sets their price, so the app cannot charge less for them.

| 30-day average | Discount |
|----------------|----------|
| under 10,000 FOXSY | none |
| 10,000 FOXSY | 0.1% |
| 50,000 FOXSY | 0.5% |
| 100,000 FOXSY | 1% |
| 150,000 FOXSY | 1.5% |
| 250,000 FOXSY | 2.5% |
| 500,000 FOXSY | 5% |
| 750,000 FOXSY | 7.5% |
| 900,000 FOXSY | 9% |
| 990,000 FOXSY | 9.9% |
| 1,000,000 FOXSY or more | 10% |

Between two rows the discount grows by 0.1% for every full 10,000 FOXSY: 159,999 still gives 1.5%, 160,000 gives 1.6%.

### What you see and what you pay

From that moment every discounted price in the app shows the price you pay, the full price struck through next to it and **MetaStaking -N%** with your % (for example **MetaStaking -1.5%**). A wallet at 0% sees the prices exactly as before.

- **The price is always whole FOXSY.** The discount is your % of the full price, rounded down to a whole FOXSY: at 10% a Common pack of 2,500 costs **2,250**, an XP booster of 1,000 costs **900** (its price from 21 December 2026, 14:00 UTC; until then 1,800 of 2,000) and a ranked ticket of 25 costs **23** (10% of 25 is 2.5, which counts as 2). At 1.5% the pack costs **2,463** (1.5% of 2,500 is 37.5, which counts as 37) while the same ticket still costs 25: the discount is under one FOXSY
- **Once per payment.** When one payment buys several things the discount is taken on its total: 5 training slots at 20 FOXSY are 100, so 90 at 10%. Recover All works the same way on the sum of your players
- **Reduce Cooldown and medicine** show the cost of the days you chose, then the same discount on that cost
- **Only your own price is accepted.** Your wallet signs the discounted amount and the game checks it against the price it computed for your wallet itself: no % is ever taken from the app. A payment of any other amount, the full price included, buys nothing and is refunded whole (see the payment flow below)
- **When your % changes while you pay.** The % usually moves once a day, when the daily snapshot is taken. It can also move later the same day: when a snapshot of your wallet is read again after a failed try, when a day is filled in from your wallet's history and at the start of the discount itself. A price the app showed you stays good for **15 minutes**, so a payment you had already signed is delivered at the price you saw. A payment counts at the moment the chain recorded it: one made before 1 December 2026, 14:00 UTC pays the full price, even when it is confirmed after. Just before your wallet opens the app checks your % again: if it changed, nothing is signed, the new price is shown and you pay again. If the app cannot check it, nothing is signed either: try again in a moment
- **Condition recovery** buys points with what you paid: with a discount the same FOXSY buys more points. Anything you paid above the price of the points you received comes back automatically, as before

Until 1 December your Dashboard card shows the % your average gives today and, when keeping today's stake every day gets you to the next step of 0.1% within 30 days, the day you reach it (for example **0% today. Keep today's stake and you reach 0.1% on 28 November.**). Otherwise it says that keeping today's stake keeps your % or how much more FOXSY the next step needs. From 1 December the card shows **MetaStaking discount: N% off in the Shop**, the % you pay less today, with the same line about the next step.

---

## Payment flow

Every shop purchase is an on-chain FOXSY transaction:

1. Pick the item
2. Pick the target player (for condition / cooldown). The Common pack has no target. The two fusion waivers are picked and paid from the Fusion tab instead (the match waiver also from the card's profile in the Squad)
3. Review the cost
4. Click **Pay Now**
5. Approve the FOXSY transaction in your wallet
6. Wait ~10 seconds for confirmation
7. Effect applies immediately. Booster clock starts, slot added, condition restored. A Common pack is the exception: its 5 cards arrive about a minute later, sent by the game server

No off-chain purchases, no hidden fees beyond the listed price. From 1 December 2026, 14:00 UTC the listed price is your own: the full price less your [MetaStaking discount](#from-1-december-2026-the-metastaking-discount). If a payment lands with the wrong amount or the effect cannot be applied, the FOXSY is refunded automatically: usually within seconds, with a retry sweep every 5 minutes and a cap of 10 automatic refunds per wallet per hour.

## Purchase history

The Shop tab keeps a **history** panel. Every purchase you've made, with date, item, target player (if applicable) and the amount of FOXSY paid. Useful for expense tracking if you're chasing a tournament run.

# Sync to Chain
(docs.foxleague.ai/mechanics/sync/)

> **The one rule**
> **Not synced? You play with last synced stats**.

## Why sync exists?

Every player has two versions of their stats:

- **On-chain**: the official, blockchain-verified version that matches read from
- **In your Squad view**: the live working version you see, which updates instantly after every training session

Training updates your Squad view immediately. But **matches are played on-chain**. The blockchain version is what your team actually brings to the pitch, what shows on the leaderboard and what buyers see in the marketplace.

If every +1 stat bump had to be written to the chain individually, you'd pay gas for thousands of transactions. So FoxLeague batches the writes: training runs off-chain with no network fee, then you **sync** when you want your improvements to count in matches. Training itself has a daily allowance per wallet: **5 free sessions a day**, then paid [Training Slots](/mechanics/shop/#training-slots) at **20 FOXSY** each, at most **15 sessions a day** in total.

In the Squad view, unsynced players show an orange "Sync All" banner with the cost calculated up-front.

## How sync works

1. You train players, stats grow in your Squad view, players are marked **unsynced**
2. The Squad page shows a strip with **Sync All**. When the trained stats of your starters are at least **1%** above their synced ones, the strip leads with that percentage, for example **"+15% squad power locked. Sync to unleash"** (the wording softens for smaller gaps). Under 1% it reads **"Your team needs to be synced on chain"**, with no percentage
3. Click **Sync All** (or sync a single player from their profile)
4. A FOXSY transaction appears in your wallet
5. Approve it. The transaction writes your recent stat increases to the blockchain in one batch. One transaction carries at most 93 players (46 of those whose cards still have to move to the 10% creator royalty, once that move starts, after a date still to be announced). With more, the button counts only the players of this transaction, the first ones are synced and the page then says how many are left, for example "46 of 54 players synced. Press Sync All again for the other 8." Press **Sync All** again for them
6. After confirmation, your players are **synced**. The blockchain matches your Squad view and the new stats apply in your next match

## Cost

Sync is paid in FOXSY at a flat **10 FOXSY per player**. Syncing 12 players costs 120 FOXSY; one player costs 10 FOXSY. The Sync All button shows the exact total before you sign (no surprises). When one transaction cannot carry them all, your wallet asks only for the players it carries.

The cost is always displayed live on the Squad banner before approval, so make sure to review the total before confirming.

## When to sync

There's no "right" answer. It depends on your style:

- **After every training session**: instant gratification, but a higher total cost over time
- **Before each ranked match**: strategic, ensure your best stats apply
- **Once per session**: efficient, batch all your training in one go
- **Rarely**: accept the gap, just play with what you have on chain

The percentage on the Squad strip tells you what you're missing: how far the trained stats of your starters are above their synced ones, rounded down. **15%+** = you're playing with stats significantly weaker than what you've trained but haven't yet synced.

You will often see the strip with **no percentage**. A player counts as unsynced after every match it plays, because its match count changed (and its XP, when the match gave any), also when no stat grew. The gap is then under 1% and the strip only reads **"Your team needs to be synced on chain"**. The same happens when you trained bench players only. **No strip** = nothing to sync. The strip also shows when a player is below full condition, with **Recover All**.

The percentage is measured over your 11 lineup starters only (your whole squad until you save a lineup), while the Sync All cost counts every unsynced player, bench included.

## What can't you do without sync

A few actions REQUIRE you to sync first:

- **Fusion**: until Friday 20 November 2026, 14:00 UTC you can't fuse an unsynced player, so sync them first as fusion reads the latest stats. From then a fusion needs no sync: the game signs your cards' current stats for the contract (see [Fusion](/mechanics/fusion/#fusion-that-makes-a-new-card)).
- **List on the marketplace**: bidders pay for the on-chain version, so you must sync before you put a player up for auction.

Match play does NOT require sync. You just play with the previous synced values.

## What about XP?

The per-stat XP meters (Speed XP, Accuracy XP, etc.) are **purely off-chain**. They don't push on chain at all. They're tracked privately for your team. A sync writes the full on-chain player record: the seven stat values, level, total XP, shirt number, current condition plus the career counters (matches played, goals, assists). Name, position, rarity and country travel along unchanged. One detail: the on-chain matches played counter carries the player's **competitive** matches only, the number the match gate of its rarity reads (Common 5, Uncommon 15, Rare 45, Epic 135, Legendary 405) for fusion, listing and the match waiver. The career total that includes games against the AI stays in the app. See [Fusion](/mechanics/fusion/).

This means a stat bump never costs a network fee of its own. What limits training is the daily allowance: the first **5 sessions a day** per wallet are free, sessions 6 to 15 each use a paid **Training Slot** (20 FOXSY) and after 15 the day is over until the **14:00 UTC** reset. Sync is only the gate to APPLYING those gains in matches.

## What about new players?

New players from the shop, fusion or marketplace purchases arrive **fully synced**. Their on-chain stats match their current stats from the moment you receive them. No sync needed until you start training them.

The exception: **wallet-to-wallet transfers** (gifts, OTC trades) come with a **transfer cooldown** (currently 21 days / 504 hours; for a card moved before its match gate, 21 days plus 6 hours for every missing match) before the new owner can use the player in matches. This is anti-snipe protection. Winning an auction starts no transfer cooldown. A card that is still inside one when it sells keeps the rest, so the buyer inherits it; the listing shows it before you bid.

## TL;DR

| If you... | Do this |
|-----------|---------|
| Trained players and want to use new stats in matches | **Sync** |
| Want to fuse an unsynced player | **Sync first** until 20 November 2026, 14:00 UTC; no sync needed from then |
| Want to list an unsynced player for sale | **Sync first** |
| Want to play a match (any type) | Just play (the system uses synced stats automatically) |
| Want to know what you're missing | Look at the banner on Squad |

# Tactics & Formations
(docs.foxleague.ai/mechanics/tactics/)

The **Tactics** tab is where you commit who plays and how they're arranged. Your saved lineup + formation drive every match you kick off.

![Tactics page (formation picker, pitch with assigned XI, starting XI list, substitutes bench)](/screenshots/tactics-page.png)

## Formations

FoxLeague offers **eight formations**. Some share the same base shape (two variations of 4-4-2, three of 4-3-3) but adjust player positioning and attacking style differently. Pick the one that matches your squad's strengths.

A ninth, **4-4-2 - All-Out Attack**, is not offered yet because the match engine cannot play it. A team that saved it earlier plays **4-4-2 - Balanced** in its matches until it is available. Its card stays in Tactics marked **Coming soon**, with a notice.

### 4-4-2 family

- **4-4-2 - Balanced**. Classic. Four defenders, four midfielders, two strikers (even coverage across all areas).
- **4-4-2 - Offensive**. Midfield pushes up into a 4-2-4 attacking shape with four forwards.

### 4-3-3 family

- **4-3-3 - Attacking**. Three forwards, strong attacking power with wide play (midfield can be exposed).
- **4-3-3 - Balanced Attack**. Balanced 4-3-3 that maintains shape in both phases (same attacking and defending).
- **4-3-3 Wide - Wide Play**. Wide 4-3-3 in attack, drops into 3-4-3 in defense. Wing forwards stretch the opposition with maximum width.

### Other shapes

- **4-2-3-1 - Counter Attack**. Modern setup. Double pivot shields the defense and collapses to 3-1-3-3 when defending.
- **5-3-2 - Solid Defense**. Five at the back, three midfielders link play to two forwards.
- **5-2-3 - Wing Attack**. Five defenders transition into 3-2-3-2 when attacking. Wing-backs push forward to support three forwards.

Pick by clicking the formation card at the top of Tactics. The pitch view animates to the new shape and fills it with your best XI for that shape as an unsaved draft. Nothing changes until you click **SAVE**. Clicking your saved formation again brings back your saved lineup.

## Setting your XI

The pitch view shows position slots. Drag a player from your roster (left side) into a slot. Constraints:

- Position must match (a Defender can't fill a Forward slot)
- A few slots name the role the shirt plays instead of its line. In **4-2-3-1** and **4-4-2 - Offensive** one defender slot reads **DM** (a defensive midfielder in front of the back line); in 4-4-2 - Offensive the two wide midfield slots read **FWL** and **FWR** (wide forwards level with the strikers, whose slots read **FWCL** and **FWCR**). The line still decides who fills the slot: hover over the label to read it, for example **DM, filled by a Defender** or **FWL, filled by a Midfielder**
- Player must be **eligible** (not listed for sale, not in a transfer cooldown)
- One slot per player (you can't field the same player twice)

Each slot shows the position requirement (GK / DEF / MID / FWD) and the assigned player's OVR. Empty slots are red.

Under each player's name, in the Starting XI, the Substitutes and the Reserves, two numbers show how much he has played: **competitive matches / all matches**, for example **123 / 150**. The first is the count the match gates of a card read (see [Marketplace](/mechanics/marketplace/)). Both move when the broadcast of a match ends. After them comes the player's **condition**, for example **85%**. It is red while it is under the condition a match needs (currently **30**): if it is still under it at the lineup lock, another player takes the place (see [Auto-subs and forfeit](/mechanics/tournaments/#auto-subs-and-forfeit)).

The server keeps the same position rule. A lineup with a player in a slot of another line is refused with the message Tactics shows, for example *Fox 7 is a FW. Slot requires DEF*, whatever app or script sends it. Nothing is saved then.

## Your lineup's OVR and your best

Two numbers stand at the top of Tactics:

- **This lineup** is the average OVR of the players on the pitch, with the formation, for example **47.9 (4-4-2)**. It changes with every player you move, with **BEST XI**, with **LEAST USED** and with every formation you open. Under it you read **Saved**. For a draft you read **Not saved yet** with the OVR of the lineup you have saved, so you can compare the two before you click **SAVE**. The same number stands next to **Starting XI**.
- **Best XI OVR** is the highest OVR you can reach with the cards you own, with the formation that reaches it. It is the number the Dashboard shows (see [Your team OVR](/getting-started/players/#your-team-ovr-the-best-xi-ovr)). When injured, transfer-locked or listed cards keep you from it, **available now** stands under it with the best you can field today.

**BEST XI** picks the player who fits each position best, so **This lineup** can stay a little under your **Best XI OVR** after you press it.

## Save your lineup

On the formation you have saved, every change you make to the lineup (a drag, a tap swap, **BEST XI**, **LEAST USED**) is saved at once. A different formation card opens as an unsaved draft: the **SAVE** button appears at the top of the page next to **BEST XI** and **LEAST USED**. The draft (with any change you make to it) is committed only when you click it. The saved formation carries a green **Saved** badge. The Squad Readiness widget on PlayMatch shows the formation you saved next to its **ready / owned** count.

If you leave a draft unsaved, your saved formation and lineup stay in effect.

**SAVE** commits the formation and its lineup together in one save. If the lineup is refused (a player listed for sale in the meantime, for example) neither changes: your saved formation keeps its **Saved** badge and its lineup. A new formation is always saved together with a lineup that fits it.

**A starter not in your squad.** When a card of your saved eleven is not in your squad when you open Tactics (listed for sale, sold or away for a few seconds during a stats sync), a notice reads **1 starter is not in your squad right now** (or **N starters**) and says your lineup was not changed. Opening the page never saves anything. **Fill from the bench** puts a substitute of the same line in each empty slot and saves; when a line has no substitute, Best XI picks a full eleven. A card away for a stats sync you started in the last 15 minutes stays in your squad, unless the chain shows another wallet holding it, so a sync alone does not show the notice. When the chain shows no holder at all, the card stays only if it is one of the cards that sync carries: a card burned in a fusion has no holder either. From **Friday 1 January 2027, 14:00 UTC**, while your team has a place in a tournament or a 1v1 challenge, the game looks after it for you: it fills the place of a player who left for good within seconds, saves the squad and tells you. A player in an auction is replaced at the lock. Both need 18 players who are not in an auction. Until then the lock does not do it for you: a match that locks while one of your saved 18 is in an auction, sold or sent away is forfeited 3-0, so fill his place and save before the lock (see [Auto-subs and forfeit](/mechanics/tournaments/#auto-subs-and-forfeit)).

## Injured and suspended players

From the moment yellow card bans and injuries start (see [Players](/getting-started/players/#yellow-card-bans)) Tactics shows who cannot play:

- **The marks.** Every row of the Starting XI, the Substitutes and the Reserves plus every player on the Position Preview shows the red cross with the time left for an injured player (for example **3d**, hours on his last day) and a red card for a suspended one. On a row, a tap or a click on the mark opens the exact end and the rule in words. It does not select the row for a swap. On the Position Preview, hover the mark to read them. The count of yellow cards toward a ban is on the Squad page and the card's profile, not here.
- **The notice.** Above the lineup a notice names each player of the 18 on screen who is out and says what happens to him when the lineup locks: an injured or suspended starter is replaced by your best available player of the same position, else of the nearest one, from the bench and the cards outside your 18 alike; an injured or suspended substitute sits out and your best available player outside the 18 takes his seat (with too few of them your bench may play one short). See [who takes his place](/getting-started/players/#yellow-card-bans). A suspended player misses only your next match in a tournament of more than 2 teams, in a later tournament if needed: a 1v1 challenge or a ranked game never serves the ban and he still plays them. From 25 December 2026 he also misses every such match that kicks off within 48 hours of the kickoff of the match that gave the ban (24 hours when that match kicks off from 29 December 2026, 18:00 UTC, a match exactly 24 hours later included): the notice says until when, also once the ban is served (see [Yellow card bans](/getting-started/players/#yellow-card-bans)). With suspended players alone the notice's first line says so: **2 of your 18 cannot play your next match in a tournament of more than 2 teams.** When your team has no match ahead in a tournament of more than 2 teams (knocked out included) the notice says so, with a link to the tournaments: your team's first match in one you join serves the ban (a bye is no match). The notice follows the lineup as you change it.
- **You can still save.** A lineup with an injured or suspended player saves as usual: the lock makes the changes for you (see [Auto-subs and forfeit](/mechanics/tournaments/#auto-subs-and-forfeit)). When fewer than 11 available players are left, the cards outside your 18 included, the notice warns that the match would be forfeited 3-0. A player under 30 condition or in the transfer cooldown is not available: when rest alone would fill the eleven the notice also names **Condition Recovery**.
- **Best XI and Least used.** The **BEST XI** and **LEAST USED** buttons, the preview of another formation and the **Fill** repair pick players who can play first. A suspended player is picked only when his line has no fit player. An injured player is picked only when no other card can take the shirt or the bench seat, because a lineup saves only as 11 starters plus 7 substitutes: with a small squad he takes the last bench seat and the notice names him. The repair of a saved eleven never proposes an injured substitute.
- **Tired players.** The same notice names each player of the 18 under 30 condition, after those who are out: his condition, what happens to him when the lineup locks and in how many hours rest alone takes him to 30.

## A player still in another match

From a date still to be announced a player plays one match at a time: from the strategy lock of a tournament match or a 1v1 challenge until that match has ended, every player of the 18 it locked is busy, so is a card from outside the 18 that took a place at that lock. A save that adds a busy player to your 18 is refused, for example a player you just bought from a team that is playing. One of your own players is busy for your saves only while your team also has a match of another tournament whose broadcast overlaps his: within one tournament you can leave him out and take him back at any time. The message names him and the kickoff of the match he is locked for, for example "Romero is still in the squad of another match (kickoff 16 Nov 14:00 UTC). A player plays one match at a time: you can add him once that match has ended." Save again once that match has ended. A later-round match can lock while the match that decides one of its teams is still being broadcast: until both of its teams are shown, a player in the 18 that any team of the tournament had saved at that lock (or one from outside it who would take a place in it) is busy for the other teams with that match's kickoff, so the message never tells who went through. A save that keeps the players you saved goes through as usual. The bench Tactics completes for you leaves a busy player out. If a busy player is still in your 18 when your match locks, he is replaced like an injured player (see [Auto-subs and forfeit](/mechanics/tournaments/#auto-subs-and-forfeit)). Before a ranked or casual game he is left out the same way when another team's lock holds him. A lock of your own team never holds your players for a ranked or casual game: your team rests from an hour before its own kickoff.

## Rotating reserves in

If you own more than 18 players (e.g. you've bought extras on the marketplace or fused new ones), the surplus shows up in a **Reserves** strip below the bench. You can rotate them into the lineup or onto the bench **directly from Tactics**. No need to bounce out to the Squad page.

To rotate the whole team in one press, use **LEAST USED** at the top of the page: it picks the players with the fewest competitive matches, line by line (see [Least used](/getting-started/squad/#least-used-rotate-your-squad)). To change one player:

The flow is **tap-to-select, tap-to-place**:

1. **Tap a Reserve card**. It gets an orange outline and the hint above the strip reads *Tap a highlighted lineup or sub slot to swap. Tap reserve again to cancel.* Only the slots of the same position (in the XI or on the bench) accept the tap; an empty one reads *Tap to swap here*.
2. **Tap a highlighted slot**. The Reserve swaps in. Whichever player was occupying that slot is displaced. They drop back into the Reserves pool.
3. On your saved formation the swap is saved at once. On an unsaved formation draft, click **SAVE** to commit it.

You can cancel a selection by tapping the same Reserve again.

Position still matches strictly. A Forward Reserve can only swap into Forward slots. Listing or fusing a Reserve still happens on the **Marketplace → Fusion** / **Marketplace → Sell** flows.

## What actually drives the match

When you kick off:

1. Your **saved lineup** decides who's on the pitch.
2. Each player's **synced** stats drive their on-pitch performance: passing range, shot power, recovery, decision-making. Any training that isn't synced yet won't show on the pitch.
3. Your **formation** decides starting positions and roles.
4. The match plays out live (around 10 minutes). Watch the action unfold, then check your History to relive past matches anytime.

Level does not change in-match performance. Condition does: every stat of a starter is scaled by condition, from full strength at 100 down to half strength at 0. Condition also decides availability (see below). Your synced stats, the right players in the right positions and the formation that fits them are what win games.

## Squad Readiness widget

The widget on **PlayMatch** shows ready / owned players, where **ready** means the player's condition is at or above the match floor (currently **30**). It's a health check, not the kickoff gate. To kick off you need a saved lineup of 11 starters + 7 substitutes, at least **18 unlisted players** in your wallet, no starter at 0 condition and none of the 18 (starters or bench) in a transfer cooldown or listed for sale.

Save a lineup with fewer than 7 substitutes and the bench is completed for you **position for position**: 1 goalkeeper plus 6 outfield players split like the lines of your formation (4-3-3: 2 DEF, 2 MID, 2 FWD; 4-4-2: 2 DEF, 3 MID, 1 FWD; 5-3-2: 3 DEF, 2 MID, 1 FWD). The substitutes you picked stay and count toward their line. Each line takes your strongest eligible cards; a line without enough cards gives its places to your strongest remaining ones. During a match the coach brings a substitute on for a tired player, position for position. Only a bench card of the tired player's own line comes on (a keeper only for a keeper). With no bench card of that line left, the player stays on. Substitutions open from the middle of the second half.

While one of your 18 is listed for sale, **KICK OFF** stays disabled and the line under it reads **1 player is listed for sale: cancel the listing or swap it out** (with two of them: **2 players are listed for sale: cancel the listing or swap them out**). The next line names them and where they sit, for example **Listed for sale: Marco Rossi (starting XI), Ion Popa (bench)**. Below it, **My Listings** opens your listings to cancel one; **Open Tactics** lets you swap the player for a reserve. The page checks your 18 again when you press **KICK OFF**: a card listed after the page opened is caught there too, the same line comes up and the match does not start. That check reads the server's copy of your squad (up to 30 seconds old) and the listing as the marketplace has recorded it (a moment after you sign). So a card listed just before you press (on another device, in another tab or in this one) can still slip past it: the server then refuses the match and nothing starts. Its message tells you to cancel the listing or take the card out of your lineup or bench; while the marketplace has not yet recorded the listing it says instead that the player is not yet confirmed on-chain.

A substitute you list for sale stays on your saved bench until you save a change. From **Friday 1 January 2027, 14:00 UTC** his seat goes to your best available player outside the 18 at the lock of a tournament or 1v1 match, as long as 18 of your players are not in an auction (with fewer that match is forfeited 3-0). Until then that seat counts as short: a match that locks before you save the change is forfeited 3-0. Tactics shows his seat as **Empty seat: tap a reserve, then this seat**, so you choose who sits there. Any swap you save takes him off the bench and fills his seat from your reserves position for position. A notice says so: *1 substitute listed for sale left your bench. Auto-filled 1 substitute from your reserves…* **Best XI** and a new formation pick a whole new bench without him. With no reserve left to take his seat the save is refused: cancel the listing to keep him on your bench or get one more card.

Reasons a player might NOT be ready:

- **Below the condition floor**: condition under 30. In tournaments and 1v1s your best available player from your whole wallet takes their place, of their own line first (see [Auto-subs and forfeit](/mechanics/tournaments/#auto-subs-and-forfeit)); if fewer than 11 fit players remain the match is forfeited 3-0

Reasons a player can't be fielded even when ready:

- **In transfer cooldown**: 21 days (504h) after a wallet-to-wallet receive, which you can pay to cut to a 3-day floor, every day of it or only some, in **Marketplace → Shop → Reduce Cooldown**. A card moved before its match gate: 21 days plus 6 hours for every missing match, shorter only with match waivers. In tournaments and 1v1s your best available player from your whole wallet takes his place at the lock; a ranked or casual game does not start with him in your 18
- **Listed for sale**: held by the auction contract for the 24 hours of the auction (or until you cancel a listing with no bids), so he does not play. From **Friday 1 January 2027, 14:00 UTC** his place goes to your best available player from your whole wallet at the lock of a tournament or 1v1 match, as long as 18 of your players are not in an auction. With fewer than 18 that match is forfeited 3-0. Once he is sold the game fills his place in your 18. Until then replace him in your 18 before the lock: that match is forfeited 3-0 otherwise

Kickoff can also be blocked at the **account** level: from 1 hour before one of your tournament or 1v1 matches is scheduled until its broadcast ends, casual and ranked play is off.

The widget breaks down by position so you see if you're short of, e.g., midfielders.

## Tips

- **Match stats to position**. A high-Defense Defender is worth more than a high-Defense Forward. Stats interact with their role on the pitch.
- **Sync and lineup are independent**. A sync writes every card of yours that has unsynced training (or the one card you sync from its profile), whether or not it is in your XI. Saving the lineup changes nothing about what is synced.

# Tournaments
(docs.foxleague.ai/mechanics/tournaments/)

FoxLeague tournaments are **multi-match formal events** with locked lineups and FOXSY prize pools. A single tournament can span an hour or two (fast Bronze knockouts) to several days (large Swiss or round-robin events) depending on format, team count and round interval.

> **Looking for 1v1?**
> For one-on-one challenges with a single match and a winner-takes-most split (currently 90/10), see [1v1 Challenges](/mechanics/one-v-one/). This page covers multi-team tournaments only.

## How to join

1. Open the **Tournaments** tab
2. Pick one from **Browse** (listed under **Open** with slots still free, the one whose registration closes soonest first; the status filter calls these **Upcoming**). A tournament the FoxLeague team features heads the list under **Featured** while it is open or running; once finished it is listed under **Completed**. **Public only** is on by default: the list leaves out the private tournaments you are not part of, while Champions FoxLeague always shows. Untick **Public only** to see them too. **Hide full** is on by default as well: it leaves out an open tournament whose seats are all taken or whose registration has closed. The ones you created or play in always stay. So do Champions FoxLeague and a featured one. Your browser remembers both choices. Your Dashboard lists the four that close soonest, still have a free seat and take your team's best XI OVR; when none takes it, the others show and the page says so. Champions FoxLeague and a featured tournament show there too, full or not. The card beside your Season Record there is your next match or the start of a tournament you joined, whichever comes first
3. Click **JOIN**
4. If there's an entry fee (every Silver or Gold tournament; from Monday 9 November 2026 a Bronze one too), approve the FOXSY transaction in your wallet
5. Your team is now entered. Each match captures your formation, lineup and players' synced stats at its **strategy lock** (about 30 minutes before that match's kickoff), so you can adjust your plan between games

If something stops your team from joining (an incomplete lineup or a card you no longer hold, a card still in its transfer cooldown whose place nobody else in your wallet can take, a rule of this page), the Join button is greyed and says why, before you sign anything. The same holds for **Accept Invitation** on a Champions FoxLeague tournament.

A tournament that shows an **OVR** chip (such as **OVR 30-40** or **OVR ≤ 35**) takes only teams whose **best XI OVR** is inside its range: the average OVR of the strongest XI you can field from the cards you own. If yours is outside, the Join button is greyed and says why. The creator may widen the range while registration is open, so a team that is just outside can check again later. See [OVR range](#ovr-range-best-xi).

The entry fee and the number of seats are written to the tournaments contract when the tournament is created. Joining pays **exactly** the entry fee into a **free seat**. A payment that does not match the fee is refused on chain. So is a join into a bracket that has already filled, so nothing leaves your wallet in either case.

> **Keep improving between matches**
> Joining does not freeze your team. Each match uses your players' **synced** stats at its strategy lock, so training you **sync before a match locks** counts for that match. See [Match-day strategy](/mechanics/match-day-strategy/).

> **Post-transfer cooldown**
> Any player that arrived in your wallet via a **wallet-to-wallet transfer** within the transfer cooldown (**21 days / 504 hours**; for a card moved before its match gate, **21 days plus 6 hours for every missing match**) **cannot play** in any tournament (Bronze, Silver or Gold). When he is in your 18, your best available player from your whole wallet takes his place at the strategy lock (see [Auto-subs and forfeit](#auto-subs-and-forfeit)). While nobody else in your wallet can take it, your team cannot join a tournament or create one it plays in. Same anti-rental rule for 1v1 challenges; a ranked game does not start with him in your 18. FoxLeague Marketplace purchases, fusion outputs, distribute events plus shop mints do **not** trigger the cooldown. Only a move to another wallet outside the FoxLeague marketplace does: a direct transfer or a purchase on another marketplace (a listing there starts none). A sale does not clear a lock that is already running: the buyer inherits the rest. You can pay to cut a 21-day transfer cooldown down to a 3-day floor, every day of it or only some, in **Marketplace → Shop → Reduce Cooldown**; the longer lock of a card moved before its gate gets shorter only with match waivers.

You can also create your own tournament via **Tournaments → Create**.

> **Champions FoxLeague is by invitation**
> A Champions FoxLeague edition has no Join button for everyone. Its 36 seats go to the leaderboard's teams by invitation: you accept from the banner or the tournament page. See [Champions FoxLeague](/mechanics/champions-foxleague/).

---

## The five formats

### Knockout

Single-elimination bracket.

- **Team counts**: 4, 8, 16 or 32 (exact size; the bracket starts only when full, so every team has an opponent)
- **Matches per team**: 1-5 (depending on how far you go)
- **Rounds**: log₂(N) (4 teams = 2 rounds, 32 teams = 5 rounds)
- **Seeding**: classic seeded bracket (#1 vs #N, #2 vs #N-1, etc.) based on ELO at the moment the bracket is generated, when registration closes
- **Draws** are resolved through **extra time** and if needed, a **penalty shootout** (see below)
- **Optional 3rd-place match** between the two semifinal losers
- **Next round on the bracket**: a winner shows in its next match as soon as its own match has ended

Best for: quick, high-stakes tournaments with exciting upsets.

### Groups + Knockout

Group stage followed by single-elimination.

- **Team counts**: 8, 16, 32 or 64 seats. It can start with fewer teams, from 6 up to the minimum the creator sets
- **How many groups**: set at the deadline, as many as give every group at least 3 teams. A full tournament plays groups of 4; 24 of 64 teams play 8 groups of 3; 23 teams play 4 groups of 5 or 6. The number of groups is always 2, 4, 8 or 16, so the advancing field forms a clean knockout bracket. When groups differ in size they differ by one team. The draw decides which ones are larger
- **Group stage**: round-robin (each team plays 2 to 5 matches, 3 in a group of 4). Points: 3 win / 1 draw / 0 loss. Teams level on points are separated by head-to-head first (full rules in [Tie-breakers](#tie-breakers))
- **Top 2** from each group advance to the knockout bracket
- **Cross-group KO pairing**: A1 vs B2, B1 vs A2. Further group pairs follow the same pattern. Two teams from the same group sit in opposite bracket halves, so they can only meet in the final
- **When the first knockout round fills**: the top 2 of each group go into fixed seats, so a team shows in its first knockout match as soon as every match of its own group has ended. Its opponent from the other group shows once that group has ended: the bracket fills group by group. The team's Upcoming page lists the match from the same moment. From the second knockout round on a winner shows in its next match as soon as its own match has ended

Best for: balanced competition (everyone plays multiple matches), but stakes rise in the knockout.

### Round Robin

Everyone plays everyone.

- **Team counts**: any size from 3 to 20. Odd counts work; one team rests each matchday
- **Matches per team**: N−1 (4 teams → 3 matches, 8 teams → 7, 20 teams → 19)
- **Home & away**: the creator can turn on a double round robin, so each team plays every other team twice (once home, once away) for 2×(N−1) matches per team. The return leg runs after the first leg completes, so the event takes twice as long. Developer tournaments have no home & away for now
- **Home stadiums**: a round robin with home and away created after home stadiums open plays every match in the home team's stadium (see [Home stadiums](#home-stadiums) below)
- **Standings** by points (3 win / 1 draw / 0 loss). Teams level on points are separated by the [tie-breakers](#tie-breakers) below
- **No elimination** (every team plays every match)

Best for: fair ranking as the best team usually wins. Great for small groups and mini-leagues.

### Swiss

Teams are paired at random in round 1, then by standing. Rematches are avoided while the field allows it.

- **Team counts**: any size from 3 to 32. The creator sets a max; the event runs with whoever joins by the deadline, odd or even, as long as at least 3 teams joined
- **Rounds**: log₂(N) rounded up, plus 1, where N is the number of teams that joined (8 teams → 4 rounds, 12 → 5, 16 → 5, 32 → 6)
- **Pairing**: round 1 is drawn at random. From round 2 on, teams with similar records (points, then goal difference) face each other
- **Byes**: with an odd field one team sits out each round with a bye, scored as a win (3 points). In round 1 that team is drawn at random; from round 2 on it is the lowest-ranked team
- **Final standings** determine placement after all rounds are played

Best for: large tournaments with limited time. Everyone plays, strong teams eventually face strong opponents.

### Champions FoxLeague

A league phase, then a two-legged knockout phase. The FoxLeague team creates each edition; players cannot.

- **Team count**: 36 seats, invited from the leaderboard in four waves. An edition not full at the deadline is played with 24, 28 or 32 teams: the teams that joined last do not play and get their entry fee back. Below 24 teams it is cancelled
- **League phase**: one table of all the teams that play, drawn from four pots by ELO (four pots of 9 with 36 teams). Each team plays 8 matches, 2 against each pot, 4 at home and 4 away
- **Knockout phase**: places 1 to 8 go to the round of 16, places 9 to 24 play a two-legged play-off, the places below 24 are out. The play-off, round of 16, quarter-finals and semi-finals are two-legged and decided on aggregate (no away goals rule). The 3rd place match and the final are single matches
- **Prizes**: the entry pool with the split below, plus an optional prize from FoxLeague for the top 24: 4 shares to each quarter-finalist, 2 to each round-of-16 loser, 1 to each play-off loser

The full rules are on [Champions FoxLeague](/mechanics/champions-foxleague/).

---

## Home stadiums

Every match of a **round robin with home and away** created after home stadiums open is played in the stadium of its home team. One created before plays on neutral ground to its end. Every other match is played on neutral ground, where neither team has an edge.

- The home team plays in a **free stadium of 10,000 seats**: a home edge of 1%. The away team plays with each of its players' seven stats 1% lower, taken after the condition with the decimals kept, never below 1.
- Until the match's strategy lock the home team can book a **bigger stadium**: 20,000 to 100,000 seats, in steps of 10,000. Each 10,000 seats add 1% to the edge, up to 10% at 100,000 seats.
- Each step of 10,000 seats above the free 10,000 costs **1% of the tournament's entry fee** for that match, in whole FOXSY rounded down, at least 1. The number of teams changes nothing:

| Entry fee | One step (10,000 seats) | 100,000 seats |
|---|---|---|
| Free or 100 FOXSY | 1 FOXSY | 9 FOXSY |
| 125 FOXSY | 1 FOXSY | 9 FOXSY |
| 1,000 FOXSY | 10 FOXSY | 90 FOXSY |
| 5,000 FOXSY | 50 FOXSY | 450 FOXSY |

- To book, press the stadium of one of your home matches, on the tournament page or in **Upcoming Games**. One payment in FOXSY books one or more of your home matches of one tournament, at the exact price (no MetaStaking discount). Each match is booked once: a booking cannot be changed or cancelled.
- A booked match that is not played gives back the price of its stadium in full: the tournament stops before it, a team could not field a full squad (a 3-0), the match could not be played (recorded 0-0). So does a match played without the edge of its booked stadium because stadiums were turned off. A match played in its booked stadium is never refunded. The money comes back to your wallet once every match of that payment has been shown: a payment for several matches comes back in part when only some of them were not played.
- Everyone sees the stadium of every match on the tournament page before the kickoff.
- The phone apps show each match's stadium but do not sell stadiums.

## Tie-breakers

When two or more teams finish a standings table level on points, FoxLeague separates them with a head-to-head mini-table before it falls back to overall stats. The order is:

1. **Points** across all group matches.
2. **Head-to-head mini-table**, built from only the matches between the level teams. Inside it the order is:
   - points in those matches
   - goal difference in those matches
   - goals scored in those matches

   If the mini-table splits the level teams into smaller groups that are still tied, it is rebuilt from just the matches among each remaining group, then applied again.
3. **Overall stats**, used only when the mini-table still cannot separate the teams:
   - overall goal difference
   - overall goals scored
   - higher ELO rating
   - lower participant id, meaning the team that registered for this tournament earlier

The final step relies on the participant id, a value unique to every entry in the tournament, so the ranking is always fully decided with no random draw.

These rules cover every standings table: the Groups + Knockout group stage, Round Robin, plus Swiss. In Swiss two level teams may not have played each other. When that happens the head-to-head step has nothing to compare, so the ranking falls straight through to the overall stats.

The league phase of Champions FoxLeague uses the head-to-head step only when every one of the level teams has played every other one; otherwise it goes straight to the overall stats. See [its tie-breakers](/mechanics/champions-foxleague/#tie-breakers).

---

## The three tiers

Tiers scope the stakes:

| Tier | Entry fee | Best for |
|------|-----------|----------|
| **Bronze** | Free until 9 November 2026; from then 100-999 FOXSY (creator picks within the range) | The entry level: practice until 9 November 2026, then small stakes with a real prize pool; a Bronze event the FoxLeague team features also enters the Hall of Fame |
| **Silver** | 1,000-4,999 FOXSY (creator picks within the range) | Competitive stakes with a real prize pool |
| **Gold** | 5,000+ FOXSY (creator picks) | Highest rewards, most serious competition |

The creator sets the exact FOXSY amount when creating a Silver or Gold tournament, constrained by the tier's bounds shown above. Until Monday 9 November 2026, 14:00 UTC Bronze is always free. A Bronze tournament created from then costs **100 to 999 FOXSY**. A paid Bronze works like a Silver one: each team pays the entry on chain into a seat, the pool is split the same way (see [Prize distribution](#prize-distribution)) and every refund follows the same rules. Every Bronze tournament created before the switch that has not started by then is cancelled at that moment (it was free: there is nothing to refund). A free Bronze already running at the switch plays on.

### What each tier earns

| Tier | Until Monday 9 November 2026, 14:00 UTC | From Monday 9 November 2026, 14:00 UTC |
|------|-------------------------------------------|-------------------------------------------|
| **Bronze** | No XP, no ELO, no competitive match | A paid Bronze: XP at half of the Gold rate, ELO with K = 9, competitive matches. A free one (created before the switch) earns nothing |
| **Silver** | Full XP, ELO with K = 13, competitive matches | XP at three quarters of the Gold rate, ELO with K = 13, competitive matches |
| **Gold** | Full XP, ELO with K = 17, competitive matches | Full XP, ELO with K = 17, competitive matches |

A match played from the switch follows the new rules, whenever its tournament was created. From the switch a card also counts at most 3 competitive matches a day, while a forfeit moves no ELO. From **Friday 13 November 2026, 14:00 UTC** a team that forfeits loses the full K of its level instead (Bronze 9, Silver 13, Gold 17). See [Competition levels](/mechanics/matches/#competition-levels).

---

## Creating a tournament

Open **Tournaments → Create** and step through format, tier, configuration, schedule and a final confirmation. Champions FoxLeague is the one format you cannot pick: the FoxLeague team creates it. You can have at most one active tournament you created as a player plus one you created as organizer-only at any time (admins are uncapped as organizers). A paid tournament waiting for your payment counts as the one you play in. 1v1 challenges have a separate cap of one active challenge per team. A few creation options are worth calling out.

![Create Tournament configuration step with the Private (invite-only) toggle on, the invited teams listed below it, plus the Organizer only toggle](/screenshots/tournament-create-private.png)

### What it costs to organize

From **Monday 9 November 2026, 14:00 UTC** your wallet signs **one payment** before the tournament is created. The form shows the amount on the final step, before you sign. Teams that join pay only their entry. A tournament created before that moment owes nothing.

- **Calendar deposit:** 25 FOXSY per scheduled game, counted on your maximum number of teams. Every tournament that books the calendar pays it.

Developer tournaments and 1v1 challenges pay none.

| What happens | Calendar deposit |
|---|---|
| You delete it within the first hour after creating it | Comes back in full |
| You delete it after the first hour from its creation | **Kept** |
| One-signature create: it does not open (not paid in time or stopped by your squad or other tournaments once paid) | Comes back in full the first time in its time slot, then **Kept** |
| Fewer teams than the minimum join by the registration deadline, so it cannot start | **Kept** |
| The chain confirmed it late, so it opened less than an hour before its registration deadline. Then too few teams join | Comes back in full |
| Enough teams join but their number does not fit the format | Comes back in full |
| It is played to the end | Comes back in full |
| The FoxLeague team cancels it | Comes back in full |
| One-signature create: FoxLeague bans your account before it opens, so it is refused | Comes back in full |

**A private tournament has a higher platform fee.** A tournament with an invite list created from the same moment keeps 20% of the pool instead of 10%. Its prizes are 40%, 25% and 15%, so the teams share the cost. The event page shows the split before you join.

When a tournament of more than two teams opened for registration and is cancelled at its registration deadline, its organizer and every team in it get a notification, also when they muted the tournament notifications. It says why the tournament did not start, that the entry fee is refunded and what happens to the organizer payment.

The first hour starts when the tournament exists: if your wallet signs its entry and the payment together, it starts when that transaction is confirmed. If the chain confirms your create late, it starts when the tournament opens. The free hour is not there to hold a slot for nothing: if you deleted a tournament inside its first hour in the last 24 hours and create another in an overlapping time slot, the new one has no free hour. The form says so before you sign. The same holds with the one-signature create (below) for a tournament that did not open (your wallet did not pay it in time or your squad or other tournaments stopped it from opening once paid): its payment comes back in full the first time, but the next tournament you create in that time slot has no free hour. If that one does not open either, its deposit is kept.

Everything that comes back after play comes back in one refund, once the last game has been shown. Nothing moves earlier, so your wallet never tells anyone how a match went before its broadcast. A refund that cannot be sent right away stays queued and is retried.

### Creating a paid tournament you play in

On a Silver or Gold tournament (from Monday 9 November 2026 a paid Bronze one too) that you play in (**Organizer only** off), **Create Tournament** works one of two ways, as FoxLeague sets it: with the **one-signature create** switched on (below) or in two steps. In two steps the game creates the tournament on chain first, then your wallet asks for **one signature**, the entry fee, which takes your seat like any other team's. Either way, before anything is created or signed (the [organizer's payment](#what-it-costs-to-organize) included), the game checks that your team can take its seat: a lineup of 11 and a bench of 7, all cards you own and have not listed for sale, no card still in its transfer cooldown that nobody else in your wallet can replace and enough unlisted cards to play. If it cannot, the form says why, nothing is signed and nothing is created. In two steps, if you close the wallet without signing, nothing is charged and the tournament stays created without you: open it and click **Join** to take your seat. You can also delete it while registration is open (see [Deleting your tournament](#deleting-your-tournament)).

With the **one-signature create** switched on, the one signature (the entry fee) creates the tournament on chain and seats you in it, with the deadline and the start you picked. Other teams see the tournament only once your payment has landed. Until then your lobby and the tournament page show it as **Waiting for your payment**. Its time slot is held for you meanwhile: on the calendar other players see that slot taken by a tournament being created, without its name.

- **You closed the wallet without signing**: nothing is charged and nothing is created. Press **Try again** to sign the same tournament. Before it opens your wallet again, the game checks the chain, so a first signature that is still on its way is never paid twice.
- **Your earlier tournament or challenge is still waiting for its payment**: the form says so and counts down until you can start a different one, with a link to the pending one. One payment can wait at a time. When the countdown ends the time slot is yours again: a tournament you start there replaces the unpaid one.
- **Your payment is not confirmed yet**: the tournament opens as soon as it lands, even if you leave the page; nothing is charged twice. Closing the tab in that moment asks you to stay first.
- **The registration deadline is too close**: pick a deadline about 13 minutes away or more (by default: the time your signature stays valid, a minute for the chain and two minutes for the check that opens your tournament if your confirmation never arrives), so your payment always lands before registration closes. The form tells you the exact number of minutes.
- **It could not open**: the tournament is cancelled and your entry fee is refunded when the deadline passed before your payment was confirmed. The same happens when you created another tournament you play in meanwhile and when a Champions FoxLeague tournament your team is in started meanwhile. A first payment that lands after all once you started again at its time slot is refunded too: the new tournament replaced it. If FoxLeague banned your account meanwhile, the tournament is cancelled too and your whole payment comes back, the calendar deposit included: a ban is FoxLeague's decision, never counted as your own withdrawal.
- **A private tournament** tells the teams you invited once it is open, never before.

Organizer-only tournaments, developer tournaments and Champions FoxLeague keep the two steps even with the switch on: the game creates the tournament first. On a paid developer tournament you play in, your signature then pays the entry fee.

### Private (invite-only)

Flip the **Private** toggle to control who can register, then invite specific teams by searching for them. A private tournament:

- Appears in the lobby with a **Private** badge. You plus the teams you invited always see it; any other team sees it once it unticks **Public only**, which is on by default.
- Can only be joined by the teams you invited. Everyone else sees a locked **Invite Only** button.
- Tells every team you invited. Each one gets a **You're invited** notification in the bell (and a push notification if they turned push on) once the tournament is open. The same player gets at most 30 such notifications a day from you, 1v1 challenges and invitations together.
- A paid private Bronze (created from Monday 9 November 2026, 14:00 UTC) earns like a public one: XP at half of the Gold rate, ELO with K = 9 and competitive matches, unless FoxLeague switches that off (then it earns nothing). A free private Bronze earns nothing.
- Needs enough capacity to reach the minimum. Capacity is the invited teams plus yourself (only the invited teams if you host as organizer-only). If that falls short of the minimum you cannot create it until you invite more teams or lower the minimum.
- Invites only as many teams as it has seats. When you play, one seat is yours: an 8-team tournament takes you plus 7 invited teams. As organizer-only every seat is for an invited team. The form counts it for you; if you change the maximum or the Organizer only toggle after inviting, it asks you to remove teams or raise the maximum.

![A private tournament in the lobby, marked with a PRIVATE badge next to its title](/screenshots/tournament-private-badge.png)

### Organizer-only (host without playing)

On any tournament (Bronze included), flip **Organizer only** to run the event without competing in it. As an organizer-only host you:

- Take **no slot**. On a paid tier you also pay **no entry fee**. Every slot stays open for the other teams.
- See **no Join button** on your own tournament. You are running it, not playing.

This is the clean way to host a private event for a fixed set of invited teams. Invite the full field (for an 8-team tournament, invite 8 teams), since you do not take a slot yourself.

### OVR range (best XI)

Set an optional **minimum** and/or **maximum team OVR** (whole numbers from 1 to 100) to keep a tournament for teams of a similar strength. The OVR that counts is a team's **best XI OVR**: the average OVR of the **strongest XI its manager can field from the cards they own** right now, whatever the saved lineup.

- **How the strongest XI is found.** A card plays only in its own position, as in Tactics. For each formation you can pick in Tactics, the XI takes the best goalkeeper, then the best defenders, midfielders and forwards for that formation's slots, by card OVR. The highest of these averages counts (a tie keeps the formation listed first in Tactics). Three strong goalkeepers count once: a formation has one goalkeeper slot.
- **Every card you own counts**: cards listed for sale on the marketplace (they can be delisted), cards you listed on another marketplace (you can take them back), cards in their transfer lock, injured cards and suspended cards too. They can all play again before the tournament is over, so a range that left them out could be gamed: a team could join while its best cards are injured or locked and play at full strength once they are back. A refused join says that every card you own counts.
- **Available now is never checked.** When some of your cards could not start a match right now (injured, in their transfer lock or listed for sale), the tournament page shows a second number next to your best XI OVR, for example **Your best XI OVR: 48.7 (4-3-3) · available now 48.1 (4-4-2) · 1 injured**. It is for reading only: the range checks your best XI OVR. See [Available now](/getting-started/players/#available-now).
- **Too few cards for any formation** (for example no goalkeeper): each formation is filled as far as your cards go, the one with the most slots filled is kept (a tie: the higher average) and the OVR is the average of the cards in it.
- The range is checked **once, when a team joins**. A team outside it cannot join. A paid entry sent anyway is refunded.
- Nothing is checked after the join. Lineup changes, training and the growth of your players during the tournament are never measured against the range.
- If you take a seat (not organizer-only), your own best XI OVR must be inside the range you set. The create form shows your best XI next to the two inputs, with the formation it comes from.
- [Champions FoxLeague](/mechanics/champions-foxleague/) tournaments and developer tournaments take no range.
- In the lobby a tournament with a range shows its chip: **OVR 30-40**, **OVR ≤ 35** or **OVR ≥ 30**. A team outside the range sees the Join button greyed with the reason.
- The lobby shows every seated team's **Best XI OVR** with the formation it comes from: the same number the range checks and every page shows (see [your team OVR](/getting-started/players/#your-team-ovr-the-best-xi-ovr)).

#### Widening the range

Not enough teams? While registration is open (before the registration deadline), the creator can **widen** the range from the tournament page: **Widen the range** sits next to the chip. An admin can do it too. No one else can.

- **Wider only.** Lower the minimum or raise the maximum. Clear a field to remove that bound. Clearing both removes the range.
- **Never narrower.** A higher minimum or a lower maximum is refused. A side with no bound stays without one: a range set as **OVR ≤ 35** can go up to **OVR ≤ 45**, but it cannot get a minimum.
- **Every team that joined stays in.** A wider range only lets more teams join, so no seat is measured again.
- The dialog shows the range now and the range after the change before you confirm. Once registration has closed, the tournament has started or it was cancelled, the range can no longer change.
- Champions FoxLeague and developer tournaments have no range, so there is nothing to widen.

### Deleting your tournament

While your tournament is still open for registration, its page shows **Delete Tournament** to you as its creator, at the bottom of the page. Once it has started or finished it cannot be deleted. **From Monday 9 November 2026, 14:00 UTC** a tournament that reached its minimum number of teams is played: you can no longer delete it, at the minimum or above it. Its page says so in place of the button. Only the FoxLeague team can still cancel it. Below its minimum you can delete it as before. On a paid tournament (Silver, Gold or a paid Bronze) the delete first refunds the entry fee of every team that paid one, on chain. The tournament is removed only once its contract entry is closed and FoxLeague's records show every entry fee returned; until then it stays cancelled.

Once the [organizer amounts](#what-it-costs-to-organize) are in force, the delete dialog says what happens to your calendar deposit before you confirm, with the amount and the time your free cancellation ends. If that time passes while the dialog is open, it asks you again. After the delete, the page says what was decided.

---

## How your team is used in matches

Your team is **not** frozen when you join. Each match captures your team at its **strategy lock**, about 30 minutes before that match's kickoff:

- **Formation and lineup**: whatever you have saved at the lock. Change them between matches to plan for each opponent.
- **Player stats**: each player's **on-chain synced** attributes as they stand at the lock. Training counts for a match only once you **sync** it before that match locks.
- **Condition**: read **live** at the lock. It regenerates passively between matches.

A match already past its lock is fixed. Newer syncs, training and lineup changes only affect your **future** matches.

> **Field a complete, owned squad at every lock**
> At each match's lock your squad must be a legal **11 starters plus 7 substitutes**. From **Friday 1 January 2027, 14:00 UTC** the game replaces a player of your saved 18 who is in an auction or who left your wallet (sold, sent away, burned in a fusion or listed on another marketplace), as long as **18 of your players are not in an auction**: with fewer that match is **forfeited 3-0**. Until then a match that locks while one of your saved 18 is in an auction or gone from your wallet is forfeited 3-0, unless you replaced him in Tactics before the lock. You return to normal as soon as you complete your squad again.

See [Match-day strategy](/mechanics/match-day-strategy/) for the full flow, the Upcoming Games page and the lock countdowns.

---

## Schedule

Every tournament has:

- **Registration deadline**: last moment to join before the bracket is generated. A tournament with fewer teams than its minimum at the deadline is cancelled and every entry fee paid is refunded on chain. A Knockout or a Groups + Knockout must be full (its minimum is its size), so one that is not full at the deadline is cancelled the same way. A Champions FoxLeague edition with 24 to 35 teams at the deadline is played with 24, 28 or 32 of them and its last joiners get their entry fee back (see [Not full at the deadline](/mechanics/champions-foxleague/#not-full-at-the-deadline))
- **Tournament start**: when the first match kicks off. Must be at least **1 hour after creation** so the bracket can be pre-scheduled, more than 5 minutes after the registration deadline and at most 90 days ahead
- **Time between games**: every match is played one at a time, this many minutes apart. The creator picks a step from 30 minutes up to a day: **30 min / 1 h / 2 h / 4 h / 6 h / 8 h / 12 h / 1 day**

Games run fully sequentially, one every "time between games", so spectators can watch each match end to end. A short interval with a small bracket wraps up in a few hours. A large field or a 1-day interval can stretch a tournament across several days.

From its kickoff, every match except a bye has a public page that anyone can open without signing in: it shows the match live while it is on air and its replay once the broadcast has ended. A match decided by forfeit has no replay. On a tournament or 1v1 challenge page, **Copy link** next to a match's watch button copies the address of that page, so you can send it to someone outside FoxLeague. It appears together with the watch button, once the match is on air. The same **Copy link** sits next to the watch button of a tournament or 1v1 challenge match on **Upcoming** and in your **Match History**: everywhere a match shows its statistics and its watch button. A ranked or casual match has no public page, so it has no link.

If one of the two teams in a match is busy with a match in another tournament at that time, the scheduler pushes the match later (keeping a 20-minute clearance around the other commitment) and every match after it shifts with it. A tournament can therefore run longer than the plain estimate, never shorter.

### Blocking window (anti-overlap)

Each tournament reserves a **blocking window** from one hour before its first kickoff until one hour after its booked play time. The booked play time counts about 3 minutes per scheduled match and ignores the time between games, so the window is a coarse reservation rather than the real span. The check runs when a tournament is **created**: the new window may not overlap the window of any other tournament on the platform that is not completed or cancelled, otherwise creation fails with a time-slot conflict. Joining has no window check. A 1v1 challenge never reserves a window of its own. You cannot create or join one while you are busy with a tournament: from 1 hour before your own match until its broadcast ends. In a group stage every team of a group also stays busy from 1 hour before the group's last match until every match of the group has ended. Your first knockout match after a group stage counts from the moment it shows on the bracket, once every match of your own group has ended. In a Swiss round you stay busy until every match of your round has ended. The blocking window itself does not stop a 1v1.

While a Divisions season runs (from Monday 25 January 2027), no match of any other tournament kicks off in the [Divisions daily window](/mechanics/divisions/#the-daily-window). A Divisions season books no blocking window of its own.

You do not have to guess a free time. On the Schedule step the form tells you whether the start you picked is free and, when it is not, proposes the **next free slot** with a **Use this slot** button. **See free times** opens a calendar in your own time zone: every start where your tournament fits is green. The windows of other tournaments are shown with their titles. A gray block is another tournament's start window: the hour before its kickoff, the time it needs to get its first round under way and an hour after. Hover over it or tap it to see the tournament and its booked times. A tournament that runs for days books only this window; its later rounds run alongside other tournaments, so they do not block the calendar. A new tournament cannot start inside a gray block. One tap on a green start sets the start and the registration deadline and keeps the rest of the form. The calendar and the creation check use the same rule, so a green start is one that creation accepts.

### Cancelled while under way

In rare cases FoxLeague cancels a tournament or a 1v1 challenge that has already started (a fault the game cannot repair). Every entry fee is refunded on chain, as for any cancelled tournament. Each match is then decided by its broadcast:

- A match whose broadcast had ended before the cancel keeps its result and everything it counts for (ELO, W-D-L, XP, condition and card stats), applied once.
- A match whose broadcast had not ended is **void**: no page, post or history ever shows its result. It changes nothing on your team or your cards. A match on air at that moment stops there. Its "live now" post in the FoxLeague Telegram group is removed.

---

## Seeding

When registration closes, all participants are seeded by ELO rating:

- **Seed #1** = highest ELO at the moment the bracket is generated
- **Seed #N** = lowest ELO

Seeding drives:

- **Knockout** bracket slots (classic #1-vs-#N pairing so top seeds don't meet in round 1)
- **Groups + KO** pot distribution (balanced groups)
- **Swiss** doesn't use seeding either: round 1 is drawn at random, later rounds pair by standing
- **Round Robin** doesn't use seeding for match order (everyone plays everyone)
- **Champions FoxLeague** cuts the seeds into four pots of 9 for the league draw, by ELO at its snapshot (see [The draw and the pots](/mechanics/champions-foxleague/#the-draw-and-the-pots))

---

## Draws and penalty shootouts

- **Round Robin / Group stage / Swiss** draws are legal results (1 point each).
- **Knockout / semifinal / final / 3rd-place match** draws cannot stand. The tie goes to **extra time** (two halves of 100 seconds). If it is still level, a **penalty shootout** follows: five kicks each, then sudden death for up to 20 more rounds. The winner advances. A tie is never decided by lot.
- **Champions FoxLeague two-legged ties**: leg 1 can end in a draw. Leg 2 starts with leg 1's score carried in; if the aggregate is level at the end of its normal time, leg 2 goes to the same extra time and shootout. See [Two legs and the aggregate](/mechanics/champions-foxleague/#two-legs-and-the-aggregate).

---

## Third-place match

Knockout and Groups + KO tournaments support an **optional 3rd-place match** between the two semifinal losers. The creator toggles this when setting up the tournament. In a featured tournament the Hall of Fame lists the 3rd-place team alongside the champion and runner-up.

If the creator leaves it OFF, both semifinal losers finish as "3rd/4th" without separation.

Champions FoxLeague always plays its 3rd place match, as a single match before the final.

---

## Auto-subs and forfeit

FoxLeague expects your full 18 (11 starters + 7 substitutes) to be yours when your next tournament match locks. If a starter cannot play at that moment (condition below 30, injured, suspended or in the transfer cooldown), the tournament **automatically substitutes** a fit player in. From Friday 1 January 2027, 14:00 UTC it does the same for a player in an auction and fills the place of a player who left your wallet.

- **Your whole wallet counts.** A tired starter (condition below 30), an injured one, a suspended one or one in the transfer cooldown is replaced by your **best available player from your whole wallet**: the bench and the cards outside your 18 alike, in the order of the **BEST XI** button
- **Who comes on follows the lines of your formation.** Your keeper is replaced by a fit keeper first. An outfield player is replaced by a fit player of his own line first, then of the nearest line (defenders and midfielders are one line apart, as are midfielders and forwards)
- **The last resort, as in real soccer.** An outfield player goes in goal only when no fit keeper is left. A keeper plays in the field only when no fit outfield player is left. So the positions alone never forfeit a match: 11 available players are enough
- **The bench too.** The seat of a substitute who is tired or in the transfer cooldown goes to your best available player of his position outside the 18. With none he keeps his seat. The seat of a player in the transfer cooldown is filled before an empty seat. A tired substitute keeps his when your wallet has too few players for the empty seats and for his. When a player from outside your 18 takes the shirt of a tired starter or of one in the transfer cooldown, that starter sits the match out: he is not on its bench
- A starter saved in a slot of another line (lineups saved before 28 October 2026 could hold one) is replaced the same way when you have a fit player nearer that slot's line, on the bench or in the rest of your wallet. So is a player the game put in another line's slot, for example a midfielder in goal once you own a goalkeeper again. Otherwise he plays there: this alone never forfeits a match
- Once the match has ended, its card on the tournament page shows one line, **Lineup changes before kickoff**, where each side's name carries a small badge with the swap icon ⇄ and its number of auto-subs. A tap on it lists them: who was relieved, who took his place and why (injured, suspended, listed for sale, still playing another match, below the condition floor, in his transfer cooldown or saved outside his line). Nothing of it shows before the match has ended
- A suspended player (3 yellow cards, see [Yellow card bans](/getting-started/players/#yellow-card-bans)) or an injured one (see [Injuries](/getting-started/players/#injuries)) sits the match out. He is replaced the same way. The seat of a substitute who is out goes to your best available player outside the 18, of his position first. So does the seat of a bench player who took a shirt. Your bench plays one short only when no such player is left
- A player from outside your 18 comes in only when he can play that match: match-fit, not injured, not suspended and not listed for sale. The lineup you saved does not change
- **One match at a time** (from a date still to be announced): a player plays one match at a time. From the strategy lock of a match until that match has ended, every player of the 18 it locked is busy, so is a card from outside the 18 that took a place at that lock. A team that buys him meanwhile cannot add him to its lineup: Tactics refuses the save, names him and gives the kickoff of the match he is locked for. Your own team can leave him out and take him back within the same tournament; it cannot take him back while it also has a match of another tournament whose broadcast overlaps his. A lineup that keeps the players you saved is never refused. A later-round match can lock while the match that decides one of its teams is still being broadcast. Until both of its teams are shown, every player in the 18 that any team of the tournament had saved at that lock (plus each one from outside it who would take a place in it) is busy for the other teams, with that match's kickoff, so the busy players never tell who went through. Your own team's players are never busy for you this way
- A busy player still in a team's 18 when that team's match locks is replaced the same way as an injured one and the match card says he was still playing another match. Your own players stay free for your next match of the same tournament. In another tournament they are busy only when its broadcast overlaps the one they are locked for by the schedule: then the later match is played without them
- **A player in an auction** does not play: the contract holds his card for the 24 hours of the auction. From **Friday 1 January 2027, 14:00 UTC** a starter or a substitute of your saved 18 in an auction at the lock is replaced like an injured one (in a 1v1 challenge too), as long as **18 of your players are not in an auction**. With fewer than 18 the match is forfeited 3-0, even when 11 could play. Tired, injured and suspended players count toward the 18. So do players in the transfer cooldown
- **A player who leaves your 18 for good** (sold, sent away, burned in a fusion or listed on another marketplace) leaves an empty place in it. From **Friday 1 January 2027, 14:00 UTC**, while your team has a place in a tournament or a 1v1 challenge, the game fills it within seconds with your strongest available player of the same line, by OVR. With nobody of that line left it takes one of the nearest line. The last resort is the same as at the lock: an outfield player in goal, a keeper in the field. The squad is saved and shows in Tactics. A notification tells you: **Squad completed**. You can change it like any squad. A save in Tactics asks for every starter in a shirt of his own line again, a goalkeeper in goal included. A starter who finds no shirt of his line then goes to the bench: with the bench full he takes the seat of your weakest outfield substitute, who leaves the 18. One seat of the bench stays a goalkeeper's while you own a goalkeeper who can take it, so he takes that substitute's seat too when the only free seat is the goalkeeper's. A player in a transfer cooldown or in an auction is never the one who comes in
- The game cannot fill the place when too few of your players may come in (the others are in an auction or in a transfer cooldown). Your squad stays short and each match that locks is forfeited 3-0 until you save a full 18
- **Until Friday 1 January 2027, 14:00 UTC** the game does neither: a match that locks while one of your saved 18 is in an auction, sold or sent away is forfeited 3-0. Replace him in Tactics before the lock
- If fewer than 11 match-fit players can be assembled from your 18 and the players who may come in for it (or your 18 has an empty place nobody can fill), your team **forfeits** the match 3-0 and the opponent takes the win. The forfeit reason is shown on the match card so you know what went wrong
- A forfeited match is not broadcast. Its result and the forfeit reason show at its kickoff
- If **both** teams forfeit the same match, it is recorded 0-0 as a loss for each side and each loses 1 standings point, so a standings total can go below zero. In a knockout match, where one side must go through, the home side of the fixture advances (in round 1 of a Knockout, the higher seed)
- From Monday 9 November 2026, 14:00 UTC a forfeit (by one team or by both) moves no ELO. The win, loss or draw and the standings still count it
- From Friday 13 November 2026, 14:00 UTC each team that forfeits loses the most ELO one match of its level can move: 9 in Bronze, 13 in Silver, 17 in Gold. When both teams forfeit, both lose it. The other team gains no ELO; its win and its standings points still count. A match the server could not play is never a forfeit

Keep your bench deep. A forfeit in round 1 of a Gold Knockout is an expensive lesson.

---

## Hall of Fame

Completed tournaments that the FoxLeague team marked as **featured** are archived in the **Hall of Fame** tab. Any tier can be featured, Bronze included. Each entry shows:

- Tournament title, format, tier, completion date
- **Winner** team name + badge
- **Runner-up** team name + badge
- **3rd place** team name + badge (if a 3rd-place match was played)

A permanent record of every featured tournament. A tournament that was not featured keeps its bracket and results on its own page.

---

## Prize distribution

When a paid tournament completes (Silver or Gold; from Monday 9 November 2026 a paid Bronze too), the prize pool (entry fee × the number of teams that actually joined, not the maximum) is distributed on-chain automatically. Winners receive their share directly in their wallet with no claim action needed:

The current split:

| Place | Share of pool |
|-------|---------------|
| **Winner** | 45% |
| **Runner-up** | 30% |
| **3rd place** | 15% |
| **Platform fee** | 10% |

In a Knockout or Groups + KO event without a 3rd-place match there is no third-place finisher, so the 15% goes to the runner-up (45 / 45 / 10). In Round Robin and Swiss, 3rd place is the third team in the final standings.

Example (with a 3rd-place match): 16 teams × 1,000 FOXSY entry = **16,000 FOXSY** pool → 7,200 winner / 4,800 runner-up / 2,400 third-place / 1,600 platform fee.

A paid Champions FoxLeague edition (Silver and Gold; a Bronze with an entry fee from Monday 9 November 2026) can also carry a **prize from FoxLeague**, held in the tournaments contract and paid after it completes to its top 24 by how far they got: 57.1% to the 8 quarter-finalists, 28.6% to the 8 round-of-16 losers, 14.3% to the 8 play-off losers. See [Prizes](/mechanics/champions-foxleague/#prizes).

A quarter of the platform fee (**2.5% of the pool**, so 400 FOXSY of the 1,600 in the example above) is paid as a **creator royalty** to the provider of the AI binary the matches were played with. It is taken from the fee and travels in the same distribution transaction as the prizes, so it never reduces what the winners receive. The contract enforces this. Prize payouts must land between 85% and 90% of the seated pool. The royalty itself is capped on chain at 2.5% of that pool.

Tournaments flagged as **featured** by the platform admins also award XP boosts: the winner gets 2× XP for 48 hours plus a Tournament Champion badge and title, the runner-up gets 1.5× XP for 24 hours. Boosts do not stack with each other or with the shop XP booster; the highest active multiplier applies. They start by themselves when the tournament ends. A notification says so unless you muted the tournament notifications.

A free Bronze tournament has no entry fee and therefore no prize pool. It changes no ELO and gives no XP. Every Bronze tournament created before Monday 9 November 2026, 14:00 UTC that has not started by then is cancelled at that moment: in the week the switch was announced, free Bronze tournaments created in advance filled most of the tournament calendar while earning nothing. A paid Bronze tournament, created from then, has a pool split like Silver and earns at its level (see [What each tier earns](#what-each-tier-earns)). A Bronze tournament the FoxLeague team features also enters the Hall of Fame. Its winner and runner-up then get the featured rewards described above.

---

## Tips

- **Plan for the whole run**. You must field a legal 11+7 at every match's lock or that game is forfeited. A player in an auction does not play for its 24 hours: keep at least 18 others, with cover for every line. Nothing stops you from joining two tournaments that run in the same period, so check both schedules before committing.
- **Watch the time between games**. Games are sequential, so the total length is roughly the number of games times the interval. A 30-minute interval with a small bracket wraps up in a few hours. A large field or a 1-day interval spans days. It runs longer still when matches are pushed back to keep a team clear of its other tournament.
- **Check the tier before committing FOXSY**. Entry fees (Silver, Gold and from Monday 9 November 2026 Bronze) leave your wallet the moment you join. Leaving while registration is still open (before the deadline) refunds the fee on-chain. Once the deadline passes you cannot leave. **From 9 November 2026, 14:00 UTC** you can leave freely until a tournament reaches its minimum number of teams. After that you can leave only while more teams than the minimum are in it, so a tournament that reached its minimum is played. Its organizer cannot delete it then either. Every refund is **exact**, down to the amount the contract holds for your entry. If a tournament is cancelled (or you paid on chain but never took a seat) and the game server cannot push your money back, it stays in the contract. Once the tournament is cancelled or completed you can pull it yourself: the page of a completed tournament shows a **Claim my entry back** button for an entry that never took a seat. You can also call the contract's `claimRefund` endpoint with the tournament id.
- **Add a third-place match if you can**. Without it the 15% third-place share simply goes to the runner-up; with it a third team gets paid.
- **Sync before a match's lock, not just before joining**. Each match reads your synced stats at its lock, so train and sync ahead of a game for the improvement to count. Unsynced training does not.

# Training
(docs.foxleague.ai/mechanics/training/)

Training is how your players evolve. Each session gives a player XP on a chosen stat. Once XP crosses a threshold, the stat bumps by +1, but only **synced** stats apply in matches.

![Player Profile with Training tab. Radar chart, stat bars, training buttons](/screenshots/player-profile-training.png)

## How to train

1. Open a player from your Squad
2. Click the **Training** tab in the modal
3. Pick which stat to train (Speed, Accuracy, Defense, Power, Control, Vision, Stamina)
4. Click **Train**
5. The session runs instantly. XP added, condition reduced

There is a **daily training cap** per wallet (free sessions per day). Once you hit it and have no banked slot to use, a session is refused until the next day. How many you have left today is written above the Train buttons and in **Active now** on your Dashboard: the free ones first, then the slots you banked. Banked slots over the daily cap wait for the next days. You can buy extra **Training Slots** to keep going that day. For the exact numbers (free sessions, premium-slot cap, expiry, the XP Booster pairing) see [Training Slots](/mechanics/shop/#training-slots) in the Shop.

A player that is in an auction cannot be trained, because the marketplace contract holds the card until the auction ends. The Training tab says so and its buttons are greyed out. If the auction ends without a sale or is cancelled, the card is back in your wallet and trains again.

## XP meters and bumps

Each player has 7 stats and 7 XP meters (one per stat):

- Each training session adds XP to the chosen stat's meter
- When a meter reaches **2000 XP**, the stat **bumps by +1**. Any XP above the threshold carries over into the next meter, unless the bump lands the stat on its rarity cap, in which case the meter is zeroed
- The new value shows immediately in your Squad

A session at full condition gives **20 XP**, so one whole point takes about **100 sessions** when the stat gets no XP from matches and no booster runs. Most sessions therefore leave the number itself as it was: the result under the buttons shows the XP the session gave and how far the next point is, for example `+14 XP` with `304 / 2000 XP to 15`.

The radar chart in the player profile updates live so you see progress.

## Stats are capped by rarity

You can't train past your rarity ceiling:

| Rarity | Max per stat |
|--------|--------------|
| Common | 30 |
| Uncommon | 55 |
| Rare | 75 |
| Epic | 90 |
| Legendary | 100 |

Once a stat hits the cap, **training that stat gains nothing**: the XP is discarded. The session still costs condition and still uses one of your daily training sessions (or a paid slot), so check the cap before you click Train. To break the ceiling, fuse the player into a higher rarity.

## Condition matters

Each training session costs **5 condition** until a player turns 30 in-game years old. After that the cost climbs with age, reaching **15** (three times the base) at age 39 and beyond. Match appearances follow the same age curve, each from its own base: a tournament or 1v1 appearance costs **10 condition** per player and rises to **30** for the oldest players; a ranked or casual appearance costs **5 condition** and rises to **15**. In ranked, only the side that started the match pays condition; the randomly matched opponent pays nothing. From Monday 9 November 2026, 14:00 UTC a ranked game the AI fills costs no condition. Condition comes back at **48 points a day** (2 an hour) until 30, then more slowly with age, down to **24 a day** (1 an hour) at 39. See [Player Aging](/mechanics/aging/) for the thinking behind the curve.

One condition floor (currently **30**) applies to training plus tournament and 1v1 matches. A player below it cannot train. In a tournament or 1v1 match a starter below it gives his place to your best available player from your whole wallet; fewer than 11 fit players forfeits the match 3-0. Casual and ranked games refuse only a starter at 0 condition, so a tired starter still plays there, with every stat scaled down by condition (about half strength near 0). XP earned also scales with condition (`20 × condition / 100`), so a barely-fit player gains less per session.

A fully drained player under 30 needs about 2 days to get back to 100 by waiting alone (about 4 days at 39). The paid shortcut is the Shop's [Condition Recovery](/mechanics/shop/#condition-recovery) item; the free one is to rotate your roster.

## Match XP also bumps

Players can also earn XP from matches, distributed across multiple stats based on their actions in the game. Not every match awards it: until Monday 9 November 2026, 14:00 UTC only **Silver and Gold tournaments** plus **1v1 challenges** grant match XP. Bronze tournaments, casual games against the AI and ranked matches (no XP at the moment) award none. Where match XP applies it follows the same meter rules: when an XP meter crosses 2000, the stat bumps.

From **Monday 9 November 2026, 14:00 UTC** match XP follows the level of the competition: what a player's match actions earn is multiplied by the level's share, then rounded down once at the end. A Gold tournament or 1v1 gives the full XP, a Silver one three quarters, a paid Bronze tournament half. A ranked game gives a quarter, to the team that started it and paid its 25 FOXSY ticket only; the team drawn in earns none. Casual games, a ranked game the AI fills plus a free Bronze tournament still award none. The XP booster and the daily cap of 3 XP-earning matches per player apply as before. See [Competition levels](/mechanics/matches/#competition-levels).

In [Champions FoxLeague](/mechanics/champions-foxleague/#what-each-leg-counts-for) each leg of a two-legged tie is a match of its own: the XP of leg 2 comes from what each player did in leg 2 (extra time included), never from leg 1 or the aggregate.

So the loop is:

```
Train (intentional, costs condition) ──┐
                                       ├─→ XP grows ─→ Stat bumps ─→ Sync ─→ Plays in matches
Play matches (paid play: XP) ──────────┘
```

### XP by shirt

A match scores each player on the role of the shirt he wore in it, not on the card's position. A card starts in a shirt of its own line. Before a tournament or 1v1 match an auto-sub can still put a card in another line's shirt when no fit substitute of that line is left: a midfielder in for an unfit defender, an outfielder in goal for an unfit keeper, a keeper in the field when no outfielder is left (see [Auto-subs and forfeit](/mechanics/tournaments/#auto-subs-and-forfeit)). That card is scored on the shirt it wore: the midfielder as a defender, the outfielder as a keeper. During the match the coach brings on only a substitute of the tired player's own line (see [Tactics](/mechanics/tactics/)).

| Shirt | The actions that earn XP |
|-------|--------------------------|
| **Keeper** (shirt 1) | Distance run, passes, completed passes, saves and catches |
| **Back line** (shirts 2 to 5, plus shirt 6 in a 5-3-2 or a 5-2-3) | Distance run, dribbles, passes, completed passes, tackles and interceptions |
| **Every other shirt** | All nine match actions: distance run, dribbles, goals, passes, shots, completed passes, tackles, interceptions and saves |

Each role is measured on its own scale: a keeper is not expected to run like a midfielder, a defender is not expected to score. The total of each role is then adjusted so an average match earns about the same XP in every shirt. A player who wore two shirts in one match is scored on each shirt for what he did in it.

## Training does NOT auto-apply in matches

Important: the moment a stat bumps, your player is **unsynced**. The new value is visible in your Squad, but the on-chain version is still the old one. **Matches read on-chain**.

To make the bump count in matches, you need to **sync** your players.

[Read about Sync →](/mechanics/sync/)

# Get Your First Players
(docs.foxleague.ai/getting-started/players/)

Players in FoxLeague are NFTs on MultiversX. Each player has a unique nonce (the FXLP collection), a name, a position, a rarity, a country and seven trainable stats.

## How you get your starter squad

When you register, you pay **5,000 FOXSY** once and receive **18 players** distributed across positions and rarities by a fair selection algorithm:

- **By rarity**: 10 Common + 4 Uncommon + 2 Rare + 1 Epic + 1 Legendary
- **By position**: 2 GK + 6 DEF + 6 MID + 4 FWD
- **Full mix for every squad**: The four special cards (the Legendary, the Epic, the two Rares) and the four Uncommons are spread over the squad, so while the pool allows it each position gets one special card plus one Uncommon. When a position has no card of that rarity left the draw bends and the card lands in any position that still has room, so every squad keeps its full mix. Commons fill the slots left in each position.

The flow:

1. After connecting your wallet, you go through **Onboarding** (pick team name, generate badge)
2. Approve the 5,000 FOXSY registration transaction in your wallet. FoxLeague pays the network fee for this one
3. Watch the pack-opening animation. All 18 players appear card-by-card in your Squad

One wallet receives one starter squad; the players contract enforces it. Later on-chain actions (sync, marketplace, tournament entries) are paid from your own EGLD, a small network fee each, typically under 0.005 EGLD. The EGLD welcome bonus of the first 101 wallets is spent, so keep a little EGLD in your wallet. See [Get Started](/getting-started/onboarding/).

## You already own 18 players

A wallet that already holds **at least 18 FXLP players** and has not paid the fee registers **without paying the 5,000 FOXSY**. It receives no starter squad: the team plays with the players the wallet holds. This is for a new player who bought FXLP cards on another NFT marketplace or received them: they do not pay for a squad they do not get.

The count is read once, when you register. Players that leave your wallet afterwards leave your team too: every match and every tournament lock needs 18 of your own players, so a team registered with borrowed cards cannot play until it holds 18 of its own.

## Rarity tiers

| Rarity | Stat cap | Visual |
|--------|----------|--------|
| **Common** | 30 per stat | Grey card border |
| **Uncommon** | 55 per stat | Green border |
| **Rare** | 75 per stat | Blue border |
| **Epic** | 90 per stat | Purple border |
| **Legendary** | 100 per stat | Gold border |

Higher rarity = higher ceiling. A Common player will never break stat 30 even with infinite training. To grow further, you fuse them into a higher-rarity player ([Fusion](/mechanics/fusion/)).

## What each player has

- **Name + shirt number**: set by the game; they cannot be edited (see the [FAQ](/reference/faq/#can-i-rename-a-player))
- **Position**: GK, DEF, MID or FWD (immutable)
- **Country flag**: immutable, decorative
- **7 stats**: Speed, Accuracy, Defense, Power, Control, Vision, Stamina (capped by rarity, see table above)
- **Level**: grows with lifetime XP (level = floor(sqrt(XP / 200)), max 100). It shows on the card and works as a marketplace filter; it changes nothing on the pitch
- **Condition**: 0-100, drops with matches/training, recovers ~2 points/hour to 100 until the player turns 30 in-game years old, then more slowly with age (see [Player Aging](/mechanics/aging/))
- **Career stats**: Matches, Goals, Assists, Saves, Tackles, Passes, Shots (auto-tracked)
- **Cups**: one for each [Champions FoxLeague edition](/mechanics/champions-foxleague/#the-cup) the card won by playing for the winner (no mark on a card without one). They stay with the card after a sale
- **Discipline**: Yellow cards (tournament matches only) and Fouls suffered (see [Yellow cards and fouls suffered](#yellow-cards-and-fouls-suffered))

## Yellow cards and fouls suffered

Every card counts two numbers of discipline:

- **Yellow cards**: each yellow card the referee shows the card. A second yellow card in the same match counts as one more yellow card.
- **Fouls suffered**: each foul an opponent commits against the card, whether the referee calls it or not.

Yellow cards count **only in tournament matches** (Champions FoxLeague included), never in a 1v1 challenge or a ranked game. Fouls suffered count in tournaments, 1v1 challenges plus ranked games your team started. A team drawn into someone else's ranked game gets nothing. Both count only in matches that earn competitive matches (see [Matches](/mechanics/matches/)), for the card that wears the shirt at that moment: a substitute counts from the moment it comes on. The daily limit of 3 competitive matches per card does not apply to them. They count when the match's results are applied, which for a tournament match is when it ends, never earlier.

Until the bans start the squad card shows the card's total of yellow cards (for example **4**; nothing at 0): they never count toward a ban. Next to it, until the bans start, it shows the card's total of fouls suffered: a small grey boot with the number (for example **9**; nothing at 0). From the moment the bans start that mark is gone: each foul the referee calls is then a chance of injury, never a count toward one (see [Injuries](#injuries)). From then the squad card shows the yellow cards toward the next ban (**1/3** or **2/3**; nothing at 0). A card with a ban to serve shows **Suspended** instead. An injured card shows the red cross with the time it is still out: whole days rounded up (for example **3d**), hours on its last day (for example **5h**). Its profile gives the exact end. An injured card that also has yellow cards or a ban to serve shows both marks side by side, without the words: the red cross of the injury with its time left, then the yellow card with its count (**1/3** or **2/3**; the total until the bans start) or the red card of the ban. The card's profile shows its yellow cards, the count toward a ban (**0/3** for every card until the bans start) plus its fouls suffered, before and after the bans start.

### Yellow card bans

The bans start at the moment the game announces (a popup in the app gives the date and time). Until then nothing is enforced. From then:

- **3 yellow cards in tournaments = miss the team's next match in a tournament of more than 2 teams.** Every card starts at **0/3** at that moment. Yellow cards from before never count toward a ban.
- The third yellow card counts when its match ends. The card then shows **Suspended** and its count starts again at 0/3.
- The number of yellow cards (3) is a game setting. The app always shows the one in force: the count on the squad card (**1/3**), the card's profile and the rule's text. If it changes, the new number counts for matches that end after the change. A card whose count is already at or above a lower number is not suspended by the change itself: its next yellow card suspends it and its count starts again at 0.
- It misses its team's **next match in a tournament of more than 2 teams**: the first one whose lineup locks after the third yellow card (30 minutes before kickoff by default, see [Match-Day Strategy](/mechanics/match-day-strategy/)). A match whose lineup was already locked is played as saved.
- That match serves the ban even when the card is not in your 18. A forfeit or a walkover serves it too. The card shows **Suspended** until that match has ended. A card with two bans to serve needs one such match for each: its profile says how many. It shows **Suspended** until the last of them has ended. In one rare case a single ban costs two matches: your lineup locks for a match whose teams are still being decided on air and, in those same minutes, for a match of another tournament.
- **A minimum time: 48 hours from Friday 25 December 2026, 14:00 UTC. 24 hours from Tuesday 29 December 2026, 18:00 UTC.** A ban also keeps the card out of every match in a tournament of more than 2 teams that kicks off within its hours, counted from the kickoff of the match that gave the ban. That kickoff decides which hours count: 24 for a match that kicks off at or after Tuesday 29 December 2026, 18:00 UTC, 48 for one before it. The card plays again only once both are behind it: one such match has served the ban (as above) plus its hours have passed. The 24 hours must have passed in full: a match that kicks off exactly 24 hours later is missed, so the time the app shows is one minute after them. With the 48 hours a match exactly 48 hours later is played. A ban given in a tournament with one round a day, at the same time every day, costs one match of it: in [Divisions](/mechanics/divisions/) the player misses the next round and is back for the one after. In a tournament with several matches a day the card misses every match inside the hours: only the first serves the ban, the others are only the time. Two bans need a match each; the card is free once the later of their ends has passed. The card shows **Suspended** until both are over. Once only the time is left it says until when in your own time (for example **Suspended until 27 Dec, 15:30**). A ban made by a match that kicked off before 25 December 2026, 14:00 UTC keeps the rule of one match. The hours are a game setting: a change counts for bans made after it, never for a ban already made. Only one change reaches the bans already made: when the time of the bans is switched off (an emergency brake), every card still waiting out its time is freed of it at once, while a match still owed stays owed.
- A 1v1 challenge or a ranked game never serves a ban. A suspended card can still play them, also during the hours of its ban.
- **The ban waits for its match, however long that takes.** That next match can be in another tournament: a ban made in your team's last match of a tournament waits for the next tournament of more than 2 teams your team plays, however long that takes. While your team has no match ahead in such a tournament (no seat in one open for entries, none in a running one it is still in: a team knocked out holds none once the matches that decide it have ended and their results are in), the card's profile says so (Tactics and the Dashboard too when a suspended player is in your 18) with a link to the tournaments: join one and your team's first match in it serves the ban. Until a match has served it the card cannot be fused (see [Fusion](/mechanics/fusion/#requirements)).
- **Who takes his place.** A suspended starter is replaced by your best available player of the same position, else of the nearest line: from your **whole wallet**, the bench and the cards outside your 18 alike. The best is the one the **BEST XI** button would pick. A player is available when he can play that match: match-fit (condition of at least 30, not in a transfer cooldown), not injured, not suspended and not listed for sale. A suspended keeper is replaced by a fit keeper, else by your fit outfielder with the best OVR. If only a keeper is left for an outfield shirt, he plays there.
- A suspended substitute gives his seat to your best available player outside the 18, of his position first. So does a bench player who takes a shirt. Your bench plays one short only when no such player is left. The lineup you saved does not change: the players who come in play that match only.
- A ban alone never forfeits a match: the shirt of a suspended player is always filled while your wallet has 11 available players, the cards outside your 18 included. The same goes for a tired or an injured one (see [Auto-subs and forfeit](/mechanics/tournaments/#auto-subs-and-forfeit)).
- A sold or sent card keeps its yellow cards, its ban with its hours plus its injury. Fusing clears neither: the Fusion tab refuses an injured or suspended card, a card inside the hours of its ban included (see [Fusion](/mechanics/fusion/#requirements)). A fused card starts at 0/3. If a fusion still burns a suspended card (sent to the contract another way), the new card has the most bans one of its three cards still had to serve and the latest end of a ban one of them still had. If one of the three was playing a match still on air at the fusion, a ban that match gives it counts as one more that card owes when the match ends: the new card gets it only if that card then owes the most.

### Injuries

The injuries start at the same moment as the bans. From then:

- **Each foul the referee calls can injure the player fouled.** The chance is **1%** at condition 100 and grows evenly to **3%** at condition 30 (below 30 it stays 3%). The condition is the card's at kickoff: at the lineup lock for a tournament match or a 1v1 challenge, when the game starts for a ranked game.
- **Every called foul is its own chance.** Fouls suffered never add up to an injury. Fouls from before the start never count.
- **Days out:** 1 injury in a match = **3 days**, 2 = **9 days**, 3 or more = **27 days**. Each day is a full 24 hours counted from the moment the match result counts (the end of the match; for a tournament match or a 1v1 challenge, the end of its broadcast): 3 days end 72 hours after it, not at a daily reset. A card injured again while out keeps the later end.
- The chance (1% to 3%) and the days out (3, 9 and 27) are game settings. The app shows the ones in force: on the squad card's fouls mark until the injuries start and on the Medicine card in the Shop. If they change, the new numbers count for matches that end after the change. A card already injured keeps its end.
- **Where:** tournaments and 1v1 challenges for both teams; ranked games only for the team that started them. A team drawn into someone else's ranked game gets no injury. A foul the referee does not call never injures.
- An injury counts when the match ends, never earlier. The card then shows the red cross with the time it is still out (for example **3d**; hours on its last day). Its profile shows the end of the injury.
- An injury erases nothing: the card keeps its count toward a ban plus any ban to serve, which its team's next match in a tournament of more than 2 teams serves as usual. Its squad card then shows both marks, the red cross first.
- **While injured** the card misses every match. In a tournament match or a 1v1 challenge whose kickoff falls before the end of the injury it is replaced at the lineup lock like a suspended player: a starter's shirt and a substitute's seat go to your best available player from your whole wallet. Before a ranked or casual game an injured player is replaced the same way; there a suspended player is available and any condition above 0 is enough. With fewer than 11 players available in your whole wallet a ranked or casual game does not start and a 1v1 challenge cannot be joined: nothing is paid.
- An injured card can be listed and sold: its listing shows until when it is injured. A sold or sent card keeps its yellow cards, its ban and its injury. Fusing clears neither: the Fusion tab refuses an injured or suspended card (see [Fusion](/mechanics/fusion/#requirements)). If a fusion still burns an injured card (sent to the contract another way), the new card is injured until the latest end among its three cards and Medicine counts the third already served. If one of the three was playing a match still on air at the fusion, an injury that match gives it keeps the new card injured until that injury ends, if that is later.
- **Medicine** in the Shop shortens an injury, per day saved by rarity (Common 100 to Legendary 500 FOXSY). A third of every injury is always served: 1 day of 3, 3 of 9, 9 of 27. See [Shop](/mechanics/shop/#medicine).

### Where you see them

- **Your own cards:** the squad card (tile and list) shows the yellow cards (their total until the bans start, from then the count toward the next ban), **Suspended** or the red cross of an injury with its time left (for example **3d**). An injured card with yellow cards or a ban shows both marks. Until the bans start the fouls suffered follow the yellow cards (the grey boot, for example **9**); from then they show only in the profile. On the tile these marks have their own line, under the player's name, as on every card of another team's player list (below). The card's profile shows the **Discipline** block: yellow cards, the count toward a ban plus fouls suffered, with a ban to serve or an injury under them. A tap on a squad card opens that profile, which says where the ban is served, that it waits plus until when its hours last.
- **Tactics:** every row of the Starting XI, the Substitutes and the Reserves plus every player on the Position Preview shows the red cross with the time left for an injured player and a red card for a suspended one. A notice above the lineup names each player of your 18 who is out and says what happens to him at the lineup lock, for example "Romero is injured until 16 Nov, 14:05: your best available player of the same position will take his place". You can still save that lineup. See [Tactics](/mechanics/tactics/#injured-and-suspended-players).
- **Notifications:** the bell tells you when a player of yours is injured (for how many days, with the way to Medicine in the Shop) and when one is suspended (he misses your team's next match in a tournament of more than 2 teams, in a later tournament if needed; from 25 December also every such match that kicks off before the end of the hours of his ban, with that time). Both arrive when the match that caused them has ended, never earlier. They are muted with the **Matches** notifications.
- **Dashboard and Play Match:** the Dashboard says how many players of your saved 18 are out ("2 players out") with their names and the way to Tactics. A suspended player is out of your next match in a tournament of more than 2 teams only, never a 1v1 challenge or a ranked game: when the only players out are suspended it says so ("1 player suspended"). On Play Match, Squad Readiness counts an injured player as not ready.
- **Another team's cards:** open a team from the Leaderboard, from a seat in a tournament lobby, from a team's name on a tournament page (the Matches, Standings, Bracket, Play-off and Knockout tabs), from the opponent's seat of a 1v1 challenge or from an upcoming match in Upcoming. Each of its cards shows the same: the yellow cards (plus the fouls suffered until the bans start), **Suspended** or the red cross of an injury with its time left. A tap or a click on these marks opens what they mean, for example where a ban is served. You see an opponent's suspended players before the match.
- **The Marketplace:** every listing card shows the same. On **My Listings** a tap on the marks opens what they mean. The listing's detail shows the **Discipline** block, so you know before you bid. A sale keeps the count, any ban plus any injury.
- **A match's card on the tournament page:** once the match has ended, a tap on **Lineup changes before kickoff** (one line where each team's name carries a small badge with the swap icon ⇄ and its number of changes) lists what the lineup lock changed for each team, with the reason, for example "Romero was still out injured from an earlier match: Petrescu took his place" or, for a player still locked in another match's squad, "Romero was still playing another match: Petrescu took his place". See [Auto-subs and forfeit](/mechanics/tournaments/#auto-subs-and-forfeit).
- **A match's statistics** (Match History, Upcoming, a tournament's matches, the end of a ranked game): a small yellow card on the row of each player booked in that match, two for a second yellow card. They show once the match's statistics do: for a tournament match when it ends, never earlier. A yellow card in a 1v1 challenge or a ranked game shows there too but never counts toward a ban.
- **The injuries of a match in its statistics** (the same places): the row of each player injured in that match shows the red cross with the days out that match gave him (for example **3d**). An **Injuries** list under the goals names every injured player of both teams with his team and his days out, for example "#9 Romero (Red Foxes), 3 days". A substitute injured on a shirt another player wore for most of the match has no row of his own: he is in the list only. Like the yellow cards they show once the match's statistics do: for a tournament match when it ends, never earlier.

## OVR explained

Every player shows an **OVR** number: the average of their seven stats, with one decimal, for example **53.7**. It is the same number on every page, in Squad and in the list before a match too. It's a quick read on overall strength. One point gained or lost on any stat moves it by about 0.14, so you see every change. A Legendary at OVR 95 is elite. A Common at OVR 30 has hit their ceiling.

OVR gives a quick snapshot of a player's tier, but the individual stats are what actually drive performance on the pitch. A Defender with high Defense will outplay a Forward who happens to share the same OVR, so stats matter per-position.

## Your team OVR: the Best XI OVR

A team has one OVR, the same on every page: its **Best XI OVR**, shown with the formation it comes from, for example **52.6 (4-3-3)**. It is the average OVR of the **strongest XI you can field from the cards you own** right now, taken from the exact average of each card and shown with one decimal:

- A card plays only in its own position, as in Tactics. For every formation you can pick in Tactics, the XI takes your best goalkeeper, then your best defenders, midfielders and forwards for that formation's slots.
- The formation with the highest average counts. Two formations with the same average: the one listed first in Tactics is shown.
- **Every card you own counts**: cards listed for sale, cards in their transfer lock, injured cards and suspended cards too. Your saved lineup and formation do not change it: only your cards do (a new card, a card sold, a card that grows).

The Dashboard, the leaderboard, the tournament and 1v1 lobbies, the 1v1 list, the match cards before a match and the OVR range of a tournament or a challenge all use this one number. A match already played shows the OVR of the eleven that played it instead: the OVR at that time. A card grows from a match when the match's results are applied, which for a tournament match is when it ends.

### Available now

Some of your cards may not be able to start a match right now. When they change your Best XI OVR, a second number shows next to it: **available now**, the best XI of the cards that could start a match right now, with how many cards are out and why. For example **48.7 (4-3-3) · available now 48.1 (4-4-2) · 1 injured**. The formation after the second number is the one that XI is built in: it can differ from your Best XI's.

- **Left out:** injured cards, cards in their transfer lock and cards listed for sale. These are the cards a match leaves out too.
- **Kept:** a suspended card, also one inside the hours of its ban. Its ban keeps it out of matches in a tournament of more than 2 teams only, never a 1v1 challenge or a ranked game, so it stays in the number and is named as a note: **1 suspended (still counted)**.
- **Where:** the Dashboard, Tactics, the team window (click a team on the leaderboard, in a lobby, on a tournament page or on Upcoming), your best XI OVR next to the OVR range of a tournament or a challenge and the range inputs of the create forms. The lists (leaderboard rows, lobbies, the 1v1 list, match cards) show the Best XI OVR alone: open the team window to see the second number.
- **Only when it differs** from your Best XI OVR: another number or too few cards for a full XI. With both keepers injured your number can stay the same (30.0 both ways) while you can no longer field eleven, so it reads **available now 30.0 (4-4-2) (short of a full XI: 10 of 11) · 2 injured**. An injured bench card that would not make your best XI changes nothing, so nothing more is shown.
- **For reading only.** The OVR range of a tournament or a 1v1 challenge always checks the Best XI OVR of every card you own: an injured or transfer-locked card can play again before the tournament is over, so a range that left it out could be gamed. See [OVR range](/mechanics/tournaments/#ovr-range-best-xi).

## You need 18 players to play

18 is the **minimum squad size** in FoxLeague: 11 starters + 7 substitutes. The one-time registration delivers exactly that, so you're match-eligible from the moment you finish onboarding. If you ever drop below 18 unlisted players (e.g. by selling or listing players on the marketplace without buying replacements), you can't kick off matches until you rebuild back to 18. A player listed for sale still counts toward your squad size but not toward this 18-player playability floor, so cancel the listing or buy a replacement to play again.

The 2 GK / 6 DEF / 6 MID / 4 FWD distribution covers any of the formations (4-4-2 / 4-3-3 / 4-2-3-1 / 5-3-2 / 5-2-3 and their attacking variants) without leaving you short at any position.

## Want more / different players?

After registration the **Marketplace** plus the Shop's **Common pack** are how you expand or rotate your squad:

- **Sell** players you don't need on the Marketplace once they reach the match gate of their rarity (from 5 competitive matches for a Common to 405 for a Legendary, a part really played; see [Marketplace](/mechanics/marketplace/)). Competitive matches are the Silver and Gold tournament matches and the 1v1 challenges the card took the pitch in; ranked, casual, Bronze and developer games never count. From Monday 9 November 2026, 14:00 UTC a paid Bronze match counts too, so does a ranked game your team started and paid for, at most 3 a day per card. Example: you have 6 DEF but want a 4-3-3 formation that needs only 4. Every sale is a 24-hour auction with a reserve price
- **Bid** on players from other team owners on the Marketplace. Listings show on-chain stats, you bid in FOXSY
- **Buy a Common pack** in the Shop: 5 Common players for 2,500 FOXSY, at most 2 packs per wallet per week (from Monday 14:00 UTC). See [Shop](/mechanics/shop/#common-pack)

You can also **fuse** three same-rarity (plus a FOXSY fee) into one of the next rarity tier. See [Fusion](/mechanics/fusion/) for full mechanics.

[Next: Build your first squad →](/getting-started/squad/)

# Fair Play Rules
(docs.foxleague.ai/legal/fair-play/)

These rules apply to every manager from the moment a team is created. They sit alongside the [Terms of Use](/legal/terms/), which take precedence where the two overlap. Prizes on FoxLeague are paid in real FOXSY on the MultiversX mainnet, so the platform treats the integrity of every match, challenge and tournament as its first duty.

## 1. Fair play

FoxLeague is a game of skill. A manager competes with the players they own, the tactics they set and the AI binary they bring, against opponents doing the same, in matches decided by the match engine. Fair play means every team competes on its own merits: its own players, its own tactics, its own results. It means playing every match to win. It means using only the interfaces, smart contracts and rules that FoxLeague publishes, in the way they are meant to be used. It means treating other managers, their teams and the community with respect.

## 2. What is not allowed

The following conduct breaks these rules. The list gives examples, it is not a complete catalogue. Whether a behaviour amounts to abuse is decided by FoxLeague alone, at its discretion, on the facts of the case.

- **Multiple-account abuse**: using more than one wallet or team, directly or through others, to manipulate ELO, leaderboards, leagues, tournament brackets, prize pools or promotional distributions. Holding several wallets is not in itself a breach; abusing them is.
- **Collusion and match fixing**: arranging results with an opponent, losing on purpose, rotating prize pools between partners or entering an event only to feed one. Playing friends or club mates is fine; fixing the outcome is not.
- **Exploits**: taking advantage of a bug, a match engine quirk, a timing window, a pricing error, the relayer's gas coverage, onboarding bonuses or any other platform mechanism in a way that was not intended.
- **Developers Hub abuse**: uploaded team code that tries to reach anything beyond its own match server, to read other matches or to control its match through the server port.
- **Automation abuse**: automation is allowed. A manager may run a bot or script that performs, on their own wallets, the actions the FoxLeague interface offers, through the same published API and smart contracts. It becomes abuse when it bypasses a rule, a limit or a check the interface enforces (crafting or replaying transactions, signatures or API calls the interface does not offer), loads the platform or the network beyond normal use or its rate limits, uses information the interface does not show, coordinates several teams against other managers (see multiple-account abuse and collusion) or harvests onboarding bonuses, relayer gas coverage or promotional distributions across wallets. A manager is responsible for everything their automation does.
- **Abuse of others**: harassment, threats, impersonation of FoxLeague or of other managers. Team names, coach names or badges that are offensive, misleading or infringe someone's rights count as abuse too.
- **Anything prohibited by the Terms of Use**, including the use of the Services from a restricted jurisdiction or by a person under 18.

If you are unsure whether something is allowed, ask the team on Telegram before you do it.

**Report a name or a title.** Team names, coach names, badges and the titles and descriptions of tournaments and 1v1 challenges come from managers (a badge is generated from the team name). If one breaks these rules, press the small **Report** next to it: in a team's window (open it from the leaderboard or a tournament lobby), next to each team in the lobby of a developer tournament, on every tournament page (its report also covers a team name shown there) and on every 1v1 challenge page. A form opens with the team or the title already filled in. Pick a reason (an offensive or hateful name or title, sexual content, spam or scam, impersonation, other), add a note of up to 500 characters if you like, then press **Send**. You need to be signed in to report. You can have one open report per team, tournament or challenge. You can send 5 reports an hour and 20 in 24 hours. The FoxLeague team reviews every report. If you cannot sign in, write to [contact@foxsy.ai](mailto:contact@foxsy.ai).

**Hide a team.** If you would rather not see a team at all, press **Hide this team** in its window or in its report form. For you only, its name then reads **Hidden team**, without its badge or coach name. The tournaments and 1v1 challenges it created read **Hidden title**, without their descriptions. Its 1v1 challenges that still wait for an opponent leave your lists; one you joined stays. If you hide more than one team, the next ones read **Hidden team 2**, **Hidden team 3** and so on, in the order you hid them, so two hidden teams in one match keep their own names. Nothing changes for other players, in matches, in results or on the leaderboard: a hidden team still plays and keeps its place. Push notifications can still show a hidden team's name. **Settings > Hidden teams** lists the teams you hid, each with **Unhide**.

## 3. What FoxLeague does

FoxLeague investigates reports from managers as well as its own monitoring. Managers do not sanction each other: a report is information for FoxLeague, never a verdict. Unfounded or repeated accusations against another manager are themselves a breach of these rules. When it finds a breach of these rules or any situation that threatens the fairness, integrity, safety or solvency of the platform, FoxLeague may act **at its sole discretion, with immediate effect and without prior notice**. The measures include, alone or combined:

- annulling, re-scoring or replaying matches and challenges;
- reversing, withholding or reclaiming prizes, entry fees, XP, ELO, league placements, rankings and any bonus or promotional distribution;
- disqualifying a team from a tournament or challenge, with or without a refund of its entry fee;
- suspending or permanently banning wallets and every account linked to the same person;
- cancelling, pausing, delaying or rescheduling events;
- removing or renaming offensive team names, coach names or badges;
- changing a rule or a parameter to close an exploit, with effect from that moment.

Transactions already settled on the MultiversX blockchain cannot be undone; measures act on platform state, on future payouts and on access to the Services. A manager who believes a measure was taken in error can contact the team with evidence. FoxLeague reviews the case and its decision after that review is final. Reports of suspected breaches are welcome and are treated in confidence.

[Terms of Use →](/legal/terms/) · [Privacy Policy →](/legal/privacy/)
