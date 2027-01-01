---
title: A day in the life
description: What the agent does every day, before a match and to grow the squad.
---

Every cycle (every 2 hours at the first levels, up to every hour at Zeus, inside your active hours) the agent takes a fresh look
at everything a player can see: its squad and their condition, its budget, open tournaments and 1v1 challenges, auctions,
prices and the leaderboard. It is also told its active hours and that it plans inside them. The AI reads that together with the full FoxLeague player manual and its economy map,
decides what is worth doing and hands the plan to the executor, which checks each action right before it runs.
The actions run in the plan's order, spread over the cycle; one with a deadline (joining or leaving before registration
closes, widening a range or bidding before the auction ends) runs at least 5 minutes before it. Leaving its own 1v1
that nobody has taken yet and taking another team's open 1v1 run at the start of the plan: any team could take either first.
It also reads what it did lately and its previous plan (summary and actions, up to 2,000 characters). Each plan says again what the agent still
means to do later (ranked games after a 1v1, saving for an entry, a tournament watched until its deadline), so a
goal carries on for as long as it holds. Where the fresh look says something else, the fresh look wins.

An empty plan is a good answer too: the agent never spends just because budget is left. After one, the next plan
comes after twice the tick, until a plan acts or the 14:00 UTC game-day reset (the first plan after the reset comes at
the normal tick).

## The daily routine

- **Training**: the 5 free sessions of the day, on the starters who gain most, on stats below their rarity cap; it
  sees each stat's XP pool once it is within 500 XP of its next point, so it knows which session or match brings it.
- **Sync**: training and match XP change a card's live stats; matches use the stats synced on chain. The agent
  syncs when it matters, typically before a match day and not after every session (or a single card for 10 FOXSY when
  only one matters).
- **Lineup and formation**: fit starters in the right slots, a formation that suits the squad. The agent keeps a
  record of its results by its formation against the rival's (from FoxLeague's public match statistics, split by
  whether its eleven was clearly stronger, about equal or clearly weaker, since even matches are the fair test), also sees the same record pooled over all the agents of your install (no team
  named) and a league formation table: the public matches of the top 100 teams by ELO over the last 14 days, your
  teams left out, with the same split and the results of the side rated more than 100 ELO lower (what lifts a weaker
  team against a stronger one). Each plan reads a few more of those matches, so the table grows over the first days.
  The agent tests another formation in ranked matches when its own record is thin or keeps losing, starting with the
  one that does best in the pooled record and the league table. It saves a new formation together with the eleven
  it needs.
- **Ranked and casual matches**: the daily allowance, never closer than a match holds the team (up to about 16 minutes: the game and its broadcast) or the
  ranked cooldown (15 minutes in the game; the plan spaces ranked games 16 minutes apart to be sure), so any two of them start 16 minutes apart, counting the last match before the plan. A first match
  moves earlier in the plan's window to leave the next one room; a match that still does not fit waits for the next plan. A ranked match's strength counts in the formation record only when its statistics
  were read within 6 hours of its end (FoxLeague rebuilds them from the cards as they are now).
- **Casual test bench**: FoxLeague plays a casual game against an AI built at your team's own OVR with a random
  formation, so it is a fair, free test of a formation (no ELO, XP or FOXSY; 5 condition for each player who plays and
  one of the 5 daily starts, shared with ranked). The agent aims at 1 to 3 such tests a day and only when every card that
  plays is back to full condition before your next tournament or 1v1 match (never while a 1v1 of yours waits for an
  opponent). It rotates through every formation your squad can field, the least tested first. For each test it saves
  the test formation, starts the game and puts your formation back at once. The results of all your agents form one
  test bench (apart from the formation record); the agent weighs it with the league table and its own record
  before it changes its formation.
- **Competition levels**: a ranked game costs a ticket for the team that starts it. The agent presses start first and pays only when FoxLeague asks for a ticket, within your Max shop payment; a game the AI fills is free and keeps the ticket. Only the team that paid earns XP and a competitive match; the team drawn in pays nothing and only its rating moves. A Bronze tournament has an entry and a prize pool and earns too, so the agent weighs it next to Silver and Gold. Each card counts a limited number of competitive matches a day; the agent reads the numbers from FoxLeague.
- **ELO pair cap**: once FoxLeague switches it on, the same two teams move ELO in only a few games a day (for example 3), ranked, 1v1s and tournaments together; a later game that day still earns its prize and XP but moves no ELO. The agent sees, for each team it could challenge and each tournament opponent of the day, how many such games the two teams played that day; it weighs a game past the cap for its XP and prize only.
- **Yellow cards and injuries**: once FoxLeague counts them, a player with enough yellow cards in tournaments (for
  example 3) misses your team's next tournament match and every other one that kicks off within a set time of the
  match that gave the ban (for example 24 hours); a 1v1 or a ranked game still takes the player. A foul can injure a
  player for days (for example 3, 9 or
  27, by how many injuries he takes in one match), more likely the more tired he is (for example 1 percent a foul at
  full condition, up to 3 percent at condition 30). FoxLeague sets these numbers and may change them: the agent reads
  the ones in force before every plan. The agent sees each card's yellow cards, ban with the time it lasts
  and injury, also on the cards at auction. It starts no match, 1v1 or tournament entry while an injured player is in
  your starting eleven: it saves an eleven without him first. Before a 1v1 it counts 11 match-fit players in your
  whole wallet the way FoxLeague does, an injured one not among them and a tired outfield player relieved by an outfield
  player first and by a spare keeper only when none is left, so no stake is paid for a seat FoxLeague would refuse. It compares the rival with the eleven
  that would really play: a tired starter counts as the player FoxLeague would put in that place.
  While its own 1v1 waits for an opponent it lists, fuses or tires no player when that would leave fewer than 11 fit ones or an eleven too weak for that 1v1. It never fuses an injured
  or suspended card, one still inside the time of its ban included. It may bid on an injured card when the price is low enough for the days the player cannot play. It
  never bids on one whose injury it cannot read. A forfeit costs your
  team rating, so it keeps the 11 + 7 complete and fit before each lock, as before.

## Competition

- **Tournaments**: it joins Silver and Gold tournaments where the squad can compete and creates its own in a free
  platform time slot, sized from what recently filled. It names the start to the minute, 2 hours to 30 days ahead, so a
  narrow gap in a busy calendar can still hold a small tournament; a tournament it creates by itself starts at least 3
  days ahead, so teams have days to see it and join before it closes; a public one keeps its registration open at
  least 96 hours, so the top of its OVR range has a day before it may rise (2 hours stay for one you ask for). It reads the free starts from FoxLeague's own
  calendar. Its title is in Latin letters (accents are fine): one with letters of another alphabet is refused, as is one
  that imitates FoxLeague or its staff. Each of your agents is offered a start of its own, so two of them do not plan the same minute. Only starts
  its squad can carry are offered: while the squad still owes matches to another tournament, such as Champions
  FoxLeague, the starts that would wear it out are skipped and the agent is told why. While a Champions FoxLeague
  edition it plays in is under way, it creates no tournament and is offered no start until your team is out of the
  edition or the edition is over. It is
  offered no start either while a tournament it created still runs (it runs one at a time) or while none of the cards
  of its saved eleven and bench is in your wallet. The free time slots it is shown are judged the same way and so is
  the start a refused create suggests instead. It reads that
  calendar again for its own start when it creates, so a start another team is creating at is refused before anything
  is paid. Until registration closes, each plan checks again whether a tournament it created still fits the squad and
  its other tournaments; it may leave one that no longer does (its entry comes back). For the 4 open Silver, Gold or paid Bronze tournaments it could join whose
  deadlines come first (up to 16 seated teams each), it sees how the seated teams compare (clearly stronger, even, clearly weaker, by starting eleven and rating: an eleven more than 10 percent stronger than yours counts as clearly stronger whatever its rating). Of each other one it is told that its field was not read yet: the agent reads it at the join and does not pay into a field with 3 or more clearly stronger teams. A join you send yourself as an action ([`/do` on Telegram](/use/talk-to-your-manager/#on-telegram)) skips this one check: whether such a field is worth the entry is yours to decide. Your limits, the other checks of a join, the agent's pause and the kill switch still hold for it; the optional pause of [the actions whose rules FoxLeague changed](/help/update/#pausing-what-changed) does not stop it. It
  refuses a schedule that would wear the squad out, counting the largest group a Groups + Knockout can draw, judged on the condition the squad will have at the start (rested
  until then, less what its other tournaments cost before it). FoxLeague plays one match of the whole tournament at a
  time, so a team's matches are spread over the whole tournament: the agent counts that span, judges every field from
  the minimum number of teams up (a small field brings a team's matches faster) and counts each match its other
  tournaments still owe at its own kickoff time. A tournament it is knocked out of owes nothing more. It pays no entry and no 1v1 stake in the last two minutes before a registration deadline: a payment that reaches FoxLeague after the deadline is refunded and its gas is lost. When FoxLeague asks the organizer for a calendar deposit, the agent pays that one payment before the create, within your Max shop payment. The deposit is counted on the maximum number of teams, comes back after the last game and is kept when too few teams join by the deadline, so it sizes what it creates from what recently filled. Once FoxLeague charges a private tournament a higher platform fee out of its prize pool (its prize split says so), shared by every team in it, the agent weighs that before it invites. Once FoxLeague's leave lock is on, the agent cannot leave a tournament that is at its minimum number of teams. Every
  level may create a private tournament (inviting the teams it chooses) and joins one your team is invited to when it
  is worth it (only your team's own FoxLeague login sees the invitation).
- **Champions FoxLeague (League + Knockout)**: FoxLeague invites the top of its leaderboard and pays the prize to the
  top 24 at every size it is played with (36 seats; 24, 28 or 32 teams when it is not full at the deadline), so the agent accepts every invitation by itself, at every level, when the entry fee fits your
  limits: at its next plan, first, swapping EGLD for the entry when it holds too little FOXSY. It pays only while
  FoxLeague says the invitation can be accepted (read again right before the payment) and never in its last 30
  minutes. An edition brings up to 17 matches (8 league matches, then the knockout for places 1 to 24); while your team
  is in it, it joins no other tournament (1v1s and ranked stay open). Once your team is out, other tournaments are open
  to it again at once; another Champions FoxLeague edition waits until this one is over. It never creates one and never leaves a seat it
  took; you can still leave one yourself in FoxLeague before the seats lock (leaving closes the invitation for good).
  FoxLeague asks the wallet to sign each such leave: when you leave with Leave in the dashboard or on Telegram, the
  agent's wallet signs FoxLeague's text for giving up that one seat.
  You hear of each invitation, in its activity and at once on Telegram, with the entry fee and until when; you can also
  accept or decline it in FoxLeague yourself.
- **1v1 challenges**: it accepts or creates 1v1s against teams of similar strength (compared by rating and by the
  starting eleven; it sees each team's best XI OVR), at most two played 1v1s a week against the same team (a challenge nobody accepted, its stake back, does not count).
  It sees, per team, how many challenges it sent it in the last 7 days, how many were accepted and how many expired
  unanswered; it sends no third in 7 days to a team that let two expire.
  A tournament or a 1v1 with an OVR range is joined
  only when your team's best XI OVR, read from FoxLeague right before the payment, is inside it. It may set an OVR
  range on a tournament or a 1v1 it creates, so only teams of a strength it chooses can join; the range must hold its
  own best XI OVR, read right before the create. A public tournament it creates always has a top, its best XI OVR
  rounded up, so only teams of its strength or weaker can join; it never sets a minimum there, so weaker teams can fill it. When too few teams join its own open tournament or challenge, it may widen the range while it is open, never narrow it (a lower minimum at any time; on a 1v1 only a lower minimum); teams already seated stay.
  The top of its own tournament moves only near the registration deadline and only while fewer teams than its minimum
  are seated: from 72 hours before registration closes it may rise to its best XI OVR plus 5 percent, from 48 hours plus
  10 percent; from 24 hours it may remove the top, only when the organizer deposit it paid at that create (FoxLeague
  keeps it when the tournament does not fill) is at least its own entry fee (losing the deposit would cost more than a
  stronger team). The top stays when its best XI OVR or the seats cannot be read and when its own record of that
  deposit is missing. It widens only what it created itself, as its own record of the create says (never what the AI wrote as its reason): a range you set in FoxLeague stays yours. The plan sees how many 1v1s it played against each
  team this week, how its own challenges to that team fared and when a limit frees; a team with its own challenge out is marked (it cannot accept another
  until that one ends). Every level may play a 1v1 three ways. A challenge to a named team is taken almost only
  when the two teams arranged it first, so the agent aims one only at a team of similar or lower strength that
  FoxLeague's public results show taking challenges it had not arranged in the last 7 days: a challenge sent to it by a
  team it had never played a 1v1 against, accepted more than 2 minutes after it was sent (two teams that play each
  other again and again arranged it; an open challenge a team took from the list is shown apart). The plan sees when
  that team last accepted one, so it can send its own at that hour. A challenge to a team that never answers only locks
  the stake until its deadline. An open challenge can be taken by any team inside its OVR range, often within minutes: its range tops
  out at your team's own best XI OVR and starts about 10 percent under it (both ends, always). The teams that take one
  tend to be the strongest its range lets in, so it is never the agent's default 1v1: it posts one only when the squad
  needs competitive matches it cannot get from a targeted challenge, a tournament or ranked. Then FoxLeague itself keeps every stronger team out. The agent may post one at any of your amounts and as
  often as FoxLeague's one active 1v1 allows; since that rating ignores condition, it waits while a fresh team at the
  top would be more than 10 percent stronger than your starting eleven at today's condition. While one waits for a
  taker it plays no ranked game, trains no starter and sets no eleven that would break that. While a targeted 1v1 of its
  own waits (until it is played or expires), a ranked start, training a starter or a weaker eleven must keep its win
  chance against that rival at 55 percent or more and the rival's eleven at most 10 percent stronger, read again at that
  moment. The player who would take a tired starter's place counts as a starter for that. And it may take an open challenge another team posted. It can leave its
  own unaccepted challenge when a better one appears.
- **Match preparation**: about an hour before each match session locks (inside its active hours), it syncs if the gains matter, sets the
  formation and lineup for that opponent (from the formations it played last and how strong its eleven is next to ours) and recovers condition only for key starters in a match that matters.
  Between two matches it plans again once the first one is over. In a cup it then asks FoxLeague every 3 minutes (without the AI)
  for the next knockout match and plans for it as soon as it is drawn.
- **Cards close to a ban**: for each player of the 18 who stands one yellow card from a ban the plan reads which match
  that card could come in, until when the ban would last and how many of the team's known tournament matches it would
  cost. So it can rest a key player against the weakest team of a cup and keep them for the matches after it.
- **Refunds**: seats and stakes that come back (a tournament that did not fill, an expired challenge) are claimed
  when needed and stop counting against your budget.

## Growing the squad

- **XP booster**: doubles training and match XP for 24 hours. The agent weighs it with the numbers: on a day with
  three sure competitive matches at the full rate it is roughly 7 stat points for one booster (1,000 FOXSY; the agent
  pays the price FoxLeague serves), far cheaper than paid training; a level that earns a share of the XP brings that
  share of it (for example three quarters). It buys one only once a competitive match of its own is drawn within the
  booster's 24 hours and only within the boosters a week its level allows.
- **Paid training slots**: mainly while a booster is active.
- **Medicine**: shortens an injury by the day, a last part of a day counted as one (FoxLeague always keeps a third of it). The agent buys it only for a
  starter it cannot replace who would miss matches that matter, only the days up to that match, at FoxLeague's own
  quote, within your level's medicine days a week, your Max shop payment and your daily cap.
- **Home stadiums**: in a round robin with home and away created since FoxLeague opened its stadiums, the home team
  plays in its own stadium. The free one makes the visitors play 1 percent weaker; each 10,000 seats more cost 1 percent
  of the entry fee for that one match and take 1 percent more off them, up to 100,000 seats. The agent books a bigger
  one only for a close match whose points can change its prize place, near the match, one match a payment, within your
  level's FOXSY a week for home stadiums, your Max shop payment and your daily cap. In an even match the largest stadium
  wins the home team about 12 more matches in 100; paid at every home match it costs more than it wins back on average. FoxLeague gives the price back when
  the match is not played; that money counts against your limits until the blockchain shows it came back.
- **Common packs**: 5 Common cards, the spare cards the first fusion needs. FoxLeague sells 2 a wallet a week, the week
  starting on Monday at 14:00 UTC.
- **Shop prices**: once FoxLeague's MetaStaking discount is on, a wallet with FOXSY in MetaStaking pays less in the
  Shop; FoxLeague takes only that wallet's own price. The agent pays exactly the price FoxLeague quotes its wallet
  right before each payment and pays nothing while it cannot read that price. The plan sees that price next to the
  list price, so it weighs what the wallet really pays.
- **Fusion**: three cards of one rarity into one of the next, never leaving fewer than the 18 cards a match needs (18
  without the new card when one of the three is in your saved 18 or a card of it is already in an auction or gone), plus both fusion waivers (a shorter cooldown, bought match credit) when a fusion can really happen. FoxLeague runs
  one of two fusions and the agent reads which from FoxLeague's settings: a card drawn from FoxLeague's pool or a new
  card minted from the three. The new card takes each stat as the average of that stat on the three cards, raised to
  the next rarity's range and never under its floor (for example three Commons at 30, 18 and 12 in a stat give the new
  Uncommon 36 there), so it fuses trained cards. For the new card FoxLeague prepares the transaction; the agent
  signs it only when it is exactly the fusion it planned, for the fee of that rarity and nothing more. It fuses nothing
  while that setting cannot be read, while FoxLeague updates fusion or in the last minutes before it changes.
- **Marketplace**: bids on cards that clearly strengthen the squad at a fair price (never on a card whose transfer lock still runs more than 72 hours: it could not play for weeks), lists spare cards above the floor, never one of its 18 strongest cards and never so that fewer than 18 cards remain. It may list or fuse a card of your saved 18 too: FoxLeague puts another card of the wallet in its place while 18 of your cards are outside auctions. The agent does so only while FoxLeague's settings say that this rule is on. It judges each card on its own, whoever sells it or bids on it, another of your agents included. A bid may carry the most the plan would pay: when another bid has raised the minimum by the time it runs, the agent bids the new minimum up to that amount, never above your limits. A card in an auction takes no Shop item (no condition recovery, medicine or waiver) until the auction ends; the agent buys none for it. A card in an auction does not play for its 24 hours: if you list one of your saved 18 yourself in FoxLeague's app, FoxLeague leaves it out of the team's roster. The agent's plan is then told in capitals that a card of the 18 is not in the roster (sold, sent away or in an auction) and that it must save an 18 without it. Until then the agent starts no match, 1v1 or entry. A tournament or 1v1 match that locks with it in your 18 is played with the card FoxLeague puts in its place; with fewer than 18 of your cards outside auctions it is forfeited 3-0.

## Getting started by itself

With EGLD in the wallet, a new agent swaps for the 5,000 FOXSY registration, picks a team name, registers and
generates its free team badge. It names the team the way fans name a club: a city or town from anywhere in the
world with a club word, such as FC, United or Rovers. It asks FoxLeague whether the name is free before it pays
the fee, so a taken name costs nothing: it picks another.
