// The agent edition of the cached system block, for the teams FoxLeague hosts (Tier 5, plan A-1 of 2026-12-12).
//
// Claude Haiku 5.5 has two price cards: a prompt of 100,000 tokens or fewer costs a fifth of a longer one. The full
// block (the system prompt and the whole player manual) is about 111,000 tokens on its own, so every plan of the live
// agents paid the dear card (measured 12 Dec 2026). The agent edition is the same block with what decides nothing in a
// plan left out: pages and sections about the app's screens, repeats of the economy map's table, the worked paths, the
// rules of things a hosted team never does (registering, swapping, sending cards between wallets). It is made from
// manual.md and prompt.ts by the lists below, so a new manual (sync-manual) flows into it at once, and a section the
// lists do not name is kept. Self-hosted installs keep the full block (strategist.ts, systemText).

/** Bytes a token, measured on the cached system block of 29 Nov 2026: 328,698 bytes were 110,803 tokens. */
export const BYTES_PER_TOKEN = 2.97
/** The most tokens the hosted system block and the tools may take: the part every plan and chat shares. */
export const SYSTEM_TOKENS_MAX = 60_000
/** The most tokens one hosted plan request may take: its strategy, budget, history and snapshot. */
export const REQUEST_TOKENS_MAX = 30_000

/** The tokens a text is taken to hold, from its UTF-8 bytes (rounded up). */
export const tokensOf = (text: string): number => Math.ceil(Buffer.byteLength(text, 'utf8') / BYTES_PER_TOKEN)

/** The key of a page's text before its first section. */
export const INTRO = '(intro)'

/** Pages of manual.md left out whole, by their title, each with the reason. */
export const PAGES_OUT: Record<string, string> = {
  'Permanent Match Records': 'how a match is recorded on Autonomys and checked against its replay; nothing a plan decides',
}

/**
 * Per page: the sections left out, by heading (a heading of any level from ##, with everything under it), each with
 * the reason. INTRO is the page's text before its first section.
 */
export const SECTIONS_OUT: Record<string, Record<string, string>> = {
  'Economy map': {
    'How long and how much from A to B': 'worked paths, each computed from the table above it',
    'Which manager are you?': 'advice for four kinds of human manager, from the same table',
  },
  'Player Aging': {
    'Why aging keeps the league alive': 'the reason behind aging; the rule is in the section above it',
    'Keep a veteran going with recovery': 'advice; recovery is in the economy map',
    'Retirement (planned)': 'not in the game yet',
    'What is tuned over time': 'which numbers may change; the live values come with the snapshot',
  },
  'Champions FoxLeague': {
    'Who organizes it': 'the app card and what the FoxLeague team sets',
    'The current 36': 'a list in the app that decides nothing',
    'The four waves': 'when invitations go out; the snapshot lists every invitation the team holds',
    'Not full at the deadline': 'the sizes it is played with; the snapshot line says them in short',
    'The draw and the pots': 'how the seeds are drawn',
    'The table and its zones': 'the zones of the table; the glance table above gives them',
    'Tie-breakers': 'the order of a level table',
    'The knockout phase': 'the knockout bracket',
    'Two legs and the aggregate': 'the screens of a two-legged tie; what each leg counts for stays',
    'Prizes': 'the pool split is the economy map\'s; the prize from FoxLeague needs no decision',
    'When a match ends': 'what the app updates',
    'Reading it through the API or an AI assistant': 'API fields, read by code',
  },
  Fusion: {
    'The fusion flow': 'the steps in the app',
    'Fusion that makes a new card': 'the new card\'s stats, said in full in the system prompt',
    'Stat caps after fusion': 'the caps, also in the economy map',
    'Fusion history': 'a panel in the app',
    Tips: 'advice from the rules above',
  },
  Marketplace: {
    'Listing a player': 'the steps in the app; the listing rules and gates are in the economy map and the system prompt',
    'Bidding on a player': 'the steps in the app; the bidding rules are in the economy map and the system prompt',
    "Showing interest in another team's player": 'the agent has no action for it',
    'Wallet-to-wallet transfers (transfer cooldown)': 'a hosted team sends no card between wallets; the cooldown is in the economy map',
    'Recent Sales feed': 'a panel in the app; the snapshot gives the market prices',
    Tips: 'advice from the rules above',
  },
  'Match-Day Strategy': {
    'Upcoming Games': 'a page of the app; the snapshot lists the upcoming matches',
    'The Tactics reminder': 'a banner in the app',
    'Your team name': 'a hosted team is never renamed by the agent',
  },
  'Match Types': {
    [INTRO]: 'a summary of the sections below and of the economy map',
    '1v1 Challenge': 'a summary of the 1v1 page',
    Tournament: 'a summary of the tournaments page and of Champions FoxLeague',
    'Match History': 'a page of the app',
    'Upgrading your roster': 'a link to the marketplace',
  },
  '1v1 Challenges': {
    'How it works': 'the steps and payment screens in the app; the rules are in the sections below and the system prompt',
    'Prize delivery': 'when the payout reaches the wallet',
    'Unpaid challenge (automatic cancel)': 'a developer challenge only',
    'Cancelled after it started': 'what FoxLeague does after a fault',
    'After the challenge': 'where the result shows in the app',
    Tips: 'advice from the rules above',
  },
  Shop: {
    'Live prices': 'the prices of the economy map; the snapshot gives the live ones',
    'Common Pack': 'the economy map\'s row in more words',
    'Condition Recovery': 'the economy map\'s row in more words',
    'XP Booster': 'the economy map\'s row in more words',
    'Training Slots': 'the economy map\'s row in more words',
    'Reduce Cooldown': 'a hosted team receives no card by transfer; the prices are in the economy map',
    'Fusion waivers': 'the fusion page and the economy map give them',
    'From 1 December 2026: the MetaStaking discount': 'the executor pays the price FoxLeague quotes the wallet',
    'Payment flow': 'the steps in the app',
    'Purchase history': 'a panel in the app',
  },
  'Sync to Chain': {
    'Why sync exists?': 'the reason behind sync; the rule is in the sections below',
    'How sync works': 'the steps in the app',
    'TL;DR': 'a summary of the page',
  },
  'Tactics & Formations': {
    'Save your lineup': 'how the app saves; the executor saves formation and eleven together',
    'Injured and suspended players': 'the marks in the app; the rules are on the players page and in the system prompt',
    'Rotating reserves in': 'the steps in the app',
    'Squad Readiness widget': 'a widget of the app; the snapshot says what is ready',
    Tips: 'advice',
  },
  Tournaments: {
    'How to join': 'the steps in the app; the rules are in the economy map and the sections below',
    'Tie-breakers': 'the order of a level table',
    'Creating a paid tournament you play in': 'the payment screens of the app; the executor makes the create',
    'Organizer-only (host without playing)': 'the agent creates no tournament it does not play in',
    'Deleting your tournament': 'the agent has no delete action',
    'Cancelled while under way': 'what FoxLeague does after a fault',
    'Hall of Fame': 'an archive in the app',
    'Prize distribution': 'the split is in the economy map',
    Tips: 'advice from the rules above',
  },
  Training: {
    'How to train': 'the steps in the app',
  },
  'Get Your First Players': {
    'How you get your starter squad': 'a hosted team is registered already',
    'You already own 18 players': 'registration',
    'Where you see them': 'the screens that show cards and injuries; the snapshot gives them',
    'Want more / different players?': 'a summary of the marketplace, the shop and fusion',
  },
  'Fair Play Rules': {
    '3. What FoxLeague does': 'what FoxLeague may do after a breach; the rules above stay',
  },
}

/** Per page: rows of a table left out, by their first cell (bold markers removed), each with the reason. */
export const ROWS_OUT: Record<string, Record<string, string>> = {
  'Economy map': {
    'Registration fee': 'a hosted team is registered already',
    'Starter squad': 'a hosted team holds its squad already',
    'MetaStaking Shop discount': 'the executor pays the price FoxLeague quotes the wallet',
    'Creator royalty': 'paid out of the platform fee; it never changes a prize',
    'Prize from FoxLeague': 'a Champions FoxLeague prize that needs no decision',
    'Badge re-roll': 'the agent has no action for it',
    'Onboarding EGLD bonus': 'spent; registration',
    'Registration relayer': 'registration',
    'Shop purchase confirmations': 'a rate limit the executor never reaches',
  },
}

/** Per page: paragraphs left out, by their opening words, each with the reason. */
export const PARAGRAPHS_OUT: Record<string, Record<string, string>> = {
  'Fair Play Rules': {
    '**Report a name or a title.**': 'how a player reports a name in the app',
    '**Hide a team.**': 'how a player hides a team in the app',
  },
}

/** The words the edition's header adds under the manual's own. */
export const EDITION_NOTE =
  'This is the agent edition for teams FoxLeague hosts: the pages and sections about the app\'s screens, the worked paths and the repeats of the economy map\'s table are left out; every rule and number stays.'

const under = <T>(table: Record<string, Record<string, T>>, page: string): Record<string, T> => (Object.hasOwn(table, page) ? table[page]! : {})
const has = (table: Record<string, unknown>, key: string): boolean => Object.hasOwn(table, key)

/** A table row's first cell, bold markers removed; null for a line that is no table row. */
const firstCell = (line: string): string | null => (/^\|/.test(line) ? (line.split('|')[1] ?? '').replace(/\*\*/g, '').trim() : null)

/**
 * The entries of the lists above that name nothing in this manual: a page, section, row or paragraph renamed or gone.
 * The edition then keeps what the entry meant to leave out, so a stale entry costs room, never a rule.
 */
export function staleEntries(manual: string): string[] {
  const pages = new Set<string>()
  const headings = new Map<string, Set<string>>()
  const rows = new Map<string, Set<string>>()
  const paragraphs = new Map<string, string[]>()
  let page = ''
  let blank = true
  for (const line of manual.split('\n')) {
    const h = /^(#{1,6}) (.+)$/.exec(line)
    if (h && h[1]!.length === 1) {
      page = h[2]!.trim()
      pages.add(page)
    } else if (h) (headings.get(page) ?? headings.set(page, new Set()).get(page)!).add(h[2]!.trim())
    const cell = firstCell(line)
    if (cell !== null) (rows.get(page) ?? rows.set(page, new Set()).get(page)!).add(cell)
    if (blank && line.trim()) (paragraphs.get(page) ?? paragraphs.set(page, []).get(page)!).push(line)
    blank = !line.trim()
  }
  const stale: string[] = []
  for (const p of Object.keys(PAGES_OUT)) if (!pages.has(p)) stale.push(`page "${p}"`)
  for (const [p, sections] of Object.entries(SECTIONS_OUT)) {
    if (!pages.has(p)) stale.push(`page "${p}" (sections)`)
    for (const s of Object.keys(sections)) if (s !== INTRO && !headings.get(p)?.has(s)) stale.push(`section "${s}" of "${p}"`)
  }
  for (const [p, r] of Object.entries(ROWS_OUT)) for (const cell of Object.keys(r)) if (!rows.get(p)?.has(cell)) stale.push(`row "${cell}" of "${p}"`)
  for (const [p, r] of Object.entries(PARAGRAPHS_OUT)) for (const start of Object.keys(r)) if (!(paragraphs.get(p) ?? []).some(l => l.startsWith(start))) stale.push(`paragraph "${start}" of "${p}"`)
  return stale
}

/**
 * The agent edition of the player manual (manual.md as `sync-manual` writes it): the lists above applied, then the
 * markup a model needs no help from taken out (pictures, link targets, bold, rules, the pages' web addresses and their
 * "see also" lines). Plain code over the text: the same manual always gives the same bytes, so the edition is served
 * from the prompt cache like the full block.
 */
export function agentEdition(manual: string): string {
  const kept: string[] = []
  let page = ''
  /** The level of the heading whose section is being left out: 1 for a whole page, 0 for a page's intro. */
  let skipping: number | null = null
  let inParagraph = false
  let skipParagraph = false
  let fenced = false
  for (const line of manual.replace(/\r\n/g, '\n').split('\n')) {
    if (/^```/.test(line)) fenced = !fenced
    const h = fenced || /^```/.test(line) ? null : /^(#{1,6}) (.+)$/.exec(line)
    if (h) {
      const level = h[1]!.length
      const title = h[2]!.trim()
      inParagraph = false
      skipParagraph = false
      if (level === 1) {
        page = title
        if (has(PAGES_OUT, page)) {
          skipping = 1
          continue
        }
        kept.push(line)
        skipping = has(under(SECTIONS_OUT, page), INTRO) ? 0 : null
        continue
      }
      if (skipping !== null && skipping !== 0 && level > skipping) continue
      skipping = has(under(SECTIONS_OUT, page), title) ? level : null
      if (skipping === null) kept.push(line)
      continue
    }
    if (skipping !== null) continue
    if (!line.trim()) {
      inParagraph = false
      skipParagraph = false
      kept.push(line)
      continue
    }
    if (!inParagraph) {
      inParagraph = true
      skipParagraph = Object.keys(under(PARAGRAPHS_OUT, page)).some(start => line.startsWith(start))
    }
    if (skipParagraph) continue
    const cell = firstCell(line)
    if (cell !== null && has(under(ROWS_OUT, page), cell)) continue
    kept.push(line)
  }
  const text = kept
    .join('\n')
    // The manual's own header, with a line that says which edition this is.
    .replace(/^(# FoxLeague player manual\n)/, `$1${EDITION_NOTE}\n`)
    // Pictures, the web address under each page title, rules, link-only lines and "see also" lines.
    .replace(/^!\[.*$\n?/gm, '')
    .replace(/^\(docs\.foxleague\.ai\/[^)\n]*\)$\n?/gm, '')
    .replace(/^---$\n?/gm, '')
    .replace(/^(?:\[[^\]\n]*\]\([^)\n]*\)[\s·]*)+$\n?/gm, '')
    .replace(/^See also .*$\n?/gm, '')
    // A link keeps its words; bold keeps its words; a table's rule row keeps one dash a column.
    .replace(/(?<!!)\[([^\]\n]+)\]\([^)\n]*\)/g, '$1')
    .replace(/\*\*([^*\n]+)\*\*/g, '$1')
    .replace(/^\|[ :|-]+\|$/gm, row => `|${Array.from({ length: row.split('|').length - 2 }, () => '-').join('|')}|`)
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  return text
}

/**
 * Lines of the system prompt (each of its paragraphs is one line) that a hosted team does not use, by their opening
 * words, each with what takes its place ('' for nothing) and why. The system prompt itself stays byte-stable for the
 * self-hosted installs; only the hosted block is made from it.
 */
export const PROMPT_LINES_HOSTED: { starts: string; put: string; why: string }[] = [
  {
    starts: '- The executor may run in dry run',
    put: "- FoxLeague runs this team's manager for its owner, who signs every payment. A free action runs when the owner taps it. Where the owner allowed it, a free action runs by itself. An action that pays FOXSY becomes a proposal the owner signs in the app before it expires; one that is not signed in time never runs. Plan exactly as if each will run.",
    why: 'a hosted team has no dry run: its owner approves free actions and signs every payment',
  },
  {
    starts: 'Setup (only before the team exists):',
    put: '',
    why: 'a hosted team is registered already',
  },
  {
    starts: 'Team name: ',
    put: '',
    why: 'a hosted team is named already',
  },
  {
    starts: 'Money: ',
    put: "Money: the owner's wallet holds the FOXSY for everything in the game. FoxLeague's relayer pays the network fees. There are no swaps: never plan one. When an action that pays needs more FOXSY than the wallet holds, leave it out and say in the summary what waits for FOXSY.",
    why: 'a hosted team swaps nothing (no FOXSY trading advice) and pays no gas',
  },
  {
    starts: '- {"type":"swap_egld_for_foxsy"',
    put: '',
    why: 'no swaps for a hosted team',
  },
  {
    starts: '- {"type":"register"',
    put: '',
    why: 'a hosted team is registered already',
  },
]

/** The words of the system prompt a hosted team reads otherwise: the worked paths are not in its edition. */
export const PROMPT_WORDS_HOSTED: { find: string; put: string }[] = [
  { find: "above all the manual's economy map (every cost, rate and worked path)", put: "above all the manual's economy map (every cost and rate)" },
]

/** The entries of PROMPT_LINES_HOSTED and PROMPT_WORDS_HOSTED that match no line or words of the prompt, or more than one line. */
export function stalePromptEntries(prompt: string): string[] {
  const lines = prompt.split('\n')
  const stale = PROMPT_LINES_HOSTED.filter(e => lines.filter(l => l.startsWith(e.starts)).length !== 1).map(e => `line "${e.starts}"`)
  return [...stale, ...PROMPT_WORDS_HOSTED.filter(w => prompt.split(w.find).length !== 2).map(w => `words "${w.find}"`)]
}

/** The system prompt of a hosted team: the lists above applied to the system prompt. */
export function hostedSystemPrompt(prompt: string): string {
  const lines: string[] = []
  for (const line of prompt.split('\n')) {
    const entry = PROMPT_LINES_HOSTED.find(e => line.startsWith(e.starts))
    if (!entry) lines.push(line)
    else if (entry.put) lines.push(entry.put)
  }
  let text = lines.join('\n')
  for (const w of PROMPT_WORDS_HOSTED) text = text.split(w.find).join(w.put)
  return text
}
