// Operator CLI. On an installed agent: `./cli.sh <command>` (on a server: deploy/agentctl.sh). In a checkout with
// your own Node.js, `npm run cli -- <command>` runs the same file.

import { readFileSync, existsSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { aiKeys, envFilePath, loadConfig } from './config.ts'
import { Chain } from './chain/gateway.ts'
import { FoxLeague } from './foxleague/api.ts'
import { takeSnapshot, type MatchFactsCache } from './snapshot/snapshot.ts'
import type { MatchFormations } from './foxleague/types.ts'
import type { MarketSale, MarketSalesCache } from './snapshot/market.ts'
import { renderDigest, snapshotToJson } from './snapshot/digest.ts'
import { assertSameWords, deriveWallet, exportPem, generateMnemonicInto, shardOf, type AgentWallet } from './wallet/wallet.ts'
import { Store, readShadowPlans, type AgentRow } from './store/db.ts'
import { validateSettingsPatch, type AgentSettings } from './store/settings.ts'
import { keyFormatError, secretsFile, writeSecrets } from './store/secrets.ts'
import { Executor, formatResult, liveSigningAllowed } from './executor/executor.ts'
import { parseAction, type PlannedAction } from './executor/actions.ts'
import { budgetView } from './executor/budget.ts'
import { EFFORTS, MODELS, Strategist, agentChoice, inheritedEffort, isKnownModel, keyRefusal, modelKeyGap, modelToSave, ownAi, renderPlanRequest, strategistChoice } from './strategist/strategist.ts'
import { MANUAL_BRANCH, buildManual, manualStatus } from './strategist/manual.ts'
import { MANUAL_FILE, RECORD_FILE, checkManual, manualLine, manualRecord } from './strategist/manual-watch.ts'
import { API_RECORD_FILE, apiRecord } from './foxleague/api-routes.ts'
import { entryText, hasOwnShadowList, shadowModelsSet, shadowReport } from './strategist/shadow.ts'
import { checkKeys, findOwnerChat, promptHidden, setEnvValues, telegramMe } from './setup/keys.ts'
import { Address } from '@multiversx/sdk-core'
import { randomBytes, randomInt } from 'node:crypto'
import { createInterface } from 'node:readline/promises'
import { hashPassword } from './web/auth.ts'
import { numberToIndex, agentName } from './names.ts'
import { loadImportedWallet } from './wallet/imported.ts'
import { neverUsedOrWhy, removePemFile } from './delete-agent.ts'
import { TopUps } from './topup.ts'

const REPO_ROOT = resolve(import.meta.dirname, '..')
/** Set by the guided installer for its own calls: lines that are for a server set up by hand are left out there. */
const GUIDED = process.env.FOXAGENT_GUIDED === '1'

function usage(): never {
  console.log(`foxleague-agent CLI (agents are numbered from 1)

  setup                         create the install's recovery words in the env file (once) and print agent 1's address
  backup-words                  print the recovery words for an offline backup (only in an interactive terminal)
  check-words                   check that the recovery words still give every agent its saved address (the
                                installer runs it before it starts the agent)
  address <N>                   print agent N's address and shard
  agents                        list this install's agents: number and address, one per line
  delete-agent <N> [N...]       delete agents whose wallet was never used (checked on chain and on FoxLeague
                                first); + Add agent makes the same wallet again
  deleted-agents                list the deleted agents (number and address), read by deploy/sync-pems.sh
  export-pem <N> <path>         write agent N's PEM under pem/ or outside the repo (local only; never on the server)
  sync-manual [foxleague-repo]  rebuild src/strategist/manual.md from the FoxLeague repo's mainnet branch
                                (default ../next-foxleague); commit and deploy it afterwards
  manual-status [foxleague-repo]  say whether the strategist's game knowledge still matches FoxLeague's manual
  manual-check                  the same question without a checkout: compare the agents' manual with the pages
                                FoxLeague serves today (the check the service makes once a day)
  snapshot <N> [--json]         read-only snapshot of agent N (public API, chain, the agent's own authed routes)
  watch <erd1...> [--json]      public-only snapshot of any team (no login)
  dry-run <N> '<actions json>'  run a hand-written plan for agent N in dry run (always simulated, never signed)
  simulate-as <erd1...> '<actions json>'
                                simulate a plan as if that public wallet sent it (no key, no signature,
                                nothing broadcast): checks the transaction encodings against mainnet
  plan <N | erd1...>            ask the strategist for a plan (agent N or any public team, read-only) and dry-run
                                it; without the key of its model, print the request the model would receive
  tick <N>                      one full service tick for agent N (snapshot, plan, execute per the platform mode)
  kill on|off                   kill switch: every agent refuses every action while on
  pause <N> | resume <N>        pause or resume one agent
  mode [dry|live]               one mode for all agents (live also needs AGENT_LIVE_ENABLED=1 in the env)
  log [N]                       recent activity
  shadow-report [N]             what each shadow model would have planned next to the real plans (shadow plans, off
                                unless shadow_model is set: docs/SERVER.md); it only reads, also while the service runs
  model [N] [<model>|same <effort>|same]  each agent's AI model and effort and its shadow plans; with a model and an
                                effort, agent N's own from its next plan (same: the all-agents one). Set here, on the
                                machine, it asks for no password
  configure, configure-deepseek enter the API keys (the second: the DeepSeek one) with hidden input, into the env file
  check-keys                    verify the Anthropic, DeepSeek, Telegram and Binance keys (Binance: withdraw-only, IP-locked)
  set-web-password              web UI username and password (stored as a scrypt hash) and the session key
  update-check                  say whether a newer signed release of foxleague-agent is out
  update                        put the newest signed release in place (./install.sh --update runs it, then
                                restarts the agent); exit code 3 when this version is the newest
`)
  process.exit(1)
}

function mnemonicOrExit(): string {
  const cfg = loadConfig()
  const m = cfg.mnemonic
  if (!m) {
    console.error(`No AGENT_MNEMONIC in ${envFilePath()}: run \`${cfg.isServer ? 'agentctl.sh' : './cli.sh'} setup\` first.`)
    process.exit(1)
  }
  return m
}

/** The agent number people type (1 or more) as the internal index. */
function agentIndex(arg: string | undefined): number {
  return numberToIndex(arg) ?? usage()
}

/**
 * The CLI never adds an agent to the real database: a row written here would be scheduled by the running service at
 * its next start and shown in the dashboard, unpaused and past AGENT_MAX_AGENTS. Agents are added in the dashboard.
 */
function existingAgent(store: Store, index: number): void {
  if (!store.agent(index)) throw new Error(`no ${agentName(index)}: add it in the dashboard (simulate-as runs a throwaway wallet)`)
}

/**
 * An imported team's number that is no longer an agent: it has no wallet here, never the install's own account at that
 * number (LIFE-5, audit 2026-11-22; the service's wallet() does the same since R89A-12).
 */
function refuseRemovedImported(store: Store | null, index: number): void {
  if (store && !store.agent(index) && store.importedAt(index)) throw new Error(`${agentName(index)} was an imported team and has been removed: it has no wallet here`)
}

/** An agent's wallet: an imported team's own key, else account N-1 of the recovery words. */
function walletOf(store: Store, index: number): AgentWallet {
  refuseRemovedImported(store, index)
  const row = store.agent(index)
  return row?.source === 'imported' ? loadImportedWallet(loadConfig().dataDir, row.address, index) : deriveWallet(mnemonicOrExit(), index)
}

async function main(): Promise<void> {
  const [cmd, ...args] = process.argv.slice(2)
  const cfg = loadConfig()
  switch (cmd) {
    case 'setup': {
      const envFile = envFilePath()
      const { created } = generateMnemonicInto(envFile)
      delete process.env.AGENT_MNEMONIC
      process.loadEnvFile(envFile)
      const mnemonic = process.env.AGENT_MNEMONIC!
      console.log(created ? `New recovery words written to ${envFile} (mode 600).` : `Recovery words already exist in ${envFile}; left unchanged.`)
      console.log(`Agent 1 address: ${deriveWallet(mnemonic, 0).address}`)
      // A server refuses backup-words (below): there the words are read once from the env file, as the server guide says.
      if (created) {
        console.log(
          cfg.isServer
            ? `Write the words down offline now: read them once in your own SSH session (sudo grep AGENT_MNEMONIC ${envFile}), write them on paper and never paste them anywhere. They are not printed on a server.`
            : 'Write the words down offline now: run `./cli.sh backup-words` in your own terminal.',
        )
      }
      return
    }
    case 'backup-words': {
      if (cfg.isServer) {
        console.error('Refused on the server: the words would land in terminal scrollback and logs there. Keep the offline backup made at setup.')
        process.exit(1)
      }
      const m = mnemonicOrExit()
      if (!process.stdout.isTTY) {
        console.error('Refused: the words are printed only to an interactive terminal (not to a pipe, log or agent).')
        process.exit(1)
      }
      console.log(m.split(/\s+/).map((w, i) => `${String(i + 1).padStart(2)}. ${w}`).join('\n'))
      return
    }
    case 'update-check':
    case 'update': {
      const { RELEASE_KEYS } = await import('./update/keys.ts')
      const { detectLayout, installedVersion } = await import('./update/install.ts')
      const { UpdateError, isNewer, DEFAULT_SOURCE } = await import('./update/release.ts')
      const { newestRelease, terminalUpdate } = await import('./update/updater.ts')
      const installed = installedVersion()
      try {
        if (cmd === 'update-check') {
          const rel = await newestRelease(cfg.updateUrl ?? DEFAULT_SOURCE, RELEASE_KEYS, cfg.dataDir, { installed })
          console.log(isNewer(rel.manifest.version, installed) ? `Version ${rel.manifest.version} is out (you run ${installed}).\n${rel.manifest.notes.trim()}` : `You run ${installed}, the newest version.`)
          return
        }
        const to = await terminalUpdate({ layout: detectLayout(), installed, keys: RELEASE_KEYS, source: cfg.updateUrl, dataDir: cfg.dataDir, isServer: cfg.isServer, say: line => console.log(`  ${line}`) })
        if (to === null) {
          console.log(`  You run ${installed}, the newest version.`)
          process.exitCode = 3
        } else console.log(`  Version ${to} is in place. It runs from the next start of the agent.`)
      } catch (err) {
        if (!(err instanceof UpdateError)) throw err
        console.error(`No update: ${err.message}.`)
        process.exitCode = 1
      }
      return
    }
    case 'check-words': {
      // A new install has no database yet: nothing to compare.
      if (!existsSync(join(cfg.dataDir, 'agent.db'))) return
      const store = new Store(cfg.dataDir)
      assertSameWords([...store.agents(), ...store.retiredAgents()], mnemonicOrExit(), envFilePath(), cfg.dataDir)
      return
    }
    case 'address': {
      // An imported team's number is its own address, from the database (LIFE-5); a new install has none yet.
      const index = agentIndex(args[0])
      const store = existsSync(join(cfg.dataDir, 'agent.db')) ? new Store(cfg.dataDir) : null
      refuseRemovedImported(store, index)
      const row = store?.agent(index)
      const address = row?.source === 'imported' ? row.address : deriveWallet(mnemonicOrExit(), index).address
      console.log(`${agentName(index)}: ${address} (shard ${shardOf(address)})`)
      return
    }
    case 'agents': {
      // Read by deploy/sync-pems.sh from a server: public data only (agent numbers and addresses). Retired agents
      // are listed too, so their PEM files exist when the owner wants to play such a team by hand.
      const store = new Store(cfg.dataDir)
      for (const b of [...store.agents(), ...store.retiredAgents()].sort((x, y) => x.index - y.index)) console.log(`${b.index + 1} ${b.address}${b.source === 'imported' ? ' imported' : ''}`)
      return
    }
    case 'delete-agent': {
      // The same check as the dashboard's Delete. A running service stops scheduling an agent once it is gone.
      if (!args.length) usage()
      const store = new Store(cfg.dataDir)
      const deps = {
        store,
        chain: new Chain(cfg),
        fox: new FoxLeague(cfg.foxleagueUrl, cfg.foxleagueRps),
        // Only read here: whether a Binance top-up still waits for the agent.
        topups: new TopUps({ store, key: () => null, accountType: () => undefined, live: () => false } as never),
        agentCount: Math.min(cfg.maxAgents, Math.max(1, Number(process.env.AGENT_COUNT ?? 1))),
      }
      let failed = false
      for (const n of args) {
        const index = agentIndex(n)
        try {
          const agent = await neverUsedOrWhy(deps, index)
          store.deleteAgent(index, 'the CLI')
          store.log({ agentIndex: null, kind: 'control', status: 'info', summary: `${agentName(index)} (${agent.address}) deleted from the CLI: its wallet was never used` })
          const pem = cfg.isServer ? 'none' : removePemFile(process.env.AGENT_PEM_DIR?.trim() || join(REPO_ROOT, 'pem'), index, agent.address)
          console.log(`${agentName(index)} (${agent.address}) deleted.${pem === 'deleted' ? ' Its PEM file is deleted too.' : pem === 'kept' ? ' Its PEM file was kept: it is not this wallet\'s file.' : ''}`)
        } catch (err) {
          failed = true
          console.error(`${agentName(index)} kept: ${err instanceof Error ? err.message : String(err)}`)
        }
      }
      if (cfg.isServer) console.log('On your computer, ./deploy/sync-pems.sh removes the PEM files of the deleted agents.')
      if (failed) process.exit(1)
      return
    }
    case 'deleted-agents': {
      // For deploy/sync-pems.sh: the agents deleted for good, unless the same number is an agent with that wallet again.
      const store = new Store(cfg.dataDir)
      const now = new Map([...store.agents(), ...store.retiredAgents()].map(b => [b.index, b.address]))
      const seen = new Set<number>()
      for (const d of [...store.deletedAgents()].reverse()) {
        if (seen.has(d.index)) continue
        seen.add(d.index)
        if (now.get(d.index) !== d.address) console.log(`${d.index + 1} ${d.address}`)
      }
      return
    }
    case 'export-pem': {
      const [n, path] = args
      if (!path) usage()
      const store = new Store(cfg.dataDir)
      if (store.agent(agentIndex(n))?.source === 'imported') throw new Error(`${agentName(agentIndex(n))} is an imported team: its PEM file is the one you imported`)
      refuseRemovedImported(store, agentIndex(n))
      const out = exportPem(mnemonicOrExit(), agentIndex(n), path, { isServer: cfg.isServer, repoRoot: REPO_ROOT })
      console.log(`Wrote ${out} (mode 600). ${GUIDED ? 'Keep it on this computer and never send it to anyone.' : 'Keep it on this machine; never copy it to the server or into git.'}`)
      return
    }
    case 'manual-status': {
      const repo = resolve(args[0] ?? join(REPO_ROOT, '..', 'next-foxleague'))
      if (!existsSync(join(repo, '.git'))) throw new Error(`${repo} is not a FoxLeague checkout; pass its path`)
      const st = manualStatus(repo, readFileSync(join(REPO_ROOT, 'src', 'strategist', 'manual.md'), 'utf8'))
      if (st.synced !== st.latest) console.log(`GAME KNOWLEDGE IS BEHIND: it was synced at ${st.synced}, FoxLeague's manual is at ${st.latest}. Run: npm run cli -- sync-manual, then commit and deploy.`)
      if (st.undecided.length) console.log(undecidedText(st.undecided))
      if (st.current) console.log(`Game knowledge is up to date with FoxLeague's manual (${st.latest}).`)
      if (!st.current) process.exitCode = 2
      return
    }
    case 'manual-check': {
      // Read-only calls to FoxLeague's public MCP server; nothing is written (the service keeps its own day's check).
      let record: unknown = null
      try {
        record = JSON.parse(readFileSync(RECORD_FILE, 'utf8'))
      } catch {
        // No record or not JSON: the check says so.
      }
      const c = await checkManual({ base: cfg.foxleagueUrl, manual: readFileSync(MANUAL_FILE, 'utf8'), record })
      console.log(manualLine(c) ?? `Game knowledge matches the manual FoxLeague serves today (synced at ${c.synced}).`)
      process.exitCode = c.state === 'current' ? 0 : c.state === 'behind' ? 2 : 1
      return
    }
    case 'sync-manual': {
      const repo = resolve(args[0] ?? join(REPO_ROOT, '..', 'next-foxleague'))
      if (!existsSync(join(repo, '.git'))) throw new Error(`${repo} is not a FoxLeague checkout; pass its path`)
      const { text, pages, commit, undecided } = buildManual(repo)
      // A page nobody has decided on stops the sync: it might be a new rule the agent would not know.
      if (undecided.length) {
        console.error(undecidedText(undecided))
        process.exit(2)
      }
      // The keys of FoxLeague's live game settings go into the record (P-W8): read before anything is written, so a
      // failed read leaves the copy and its record as they were.
      const settings = await new FoxLeague(cfg.foxleagueUrl, cfg.foxleagueRps).config()
      // The shapes of the routes the agent calls, from FoxLeague's API description at the same commit (P-W4): read
      // before anything is written too.
      const shapes = apiRecord(repo, MANUAL_BRANCH, commit)
      const out = join(REPO_ROOT, 'src', 'strategist', 'manual.md')
      writeFileSync(out, text)
      writeFileSync(RECORD_FILE, `${JSON.stringify(manualRecord(repo, MANUAL_BRANCH, text, settings), null, 2)}\n`)
      writeFileSync(API_RECORD_FILE, `${JSON.stringify(shapes, null, 2)}\n`)
      console.log(`Wrote ${out}: ${pages} pages, ${Math.round(text.length / 1024)} KB (about ${Math.round(text.length / 2.7 / 1000)}k tokens; tables run about 2.7 characters a token), manual at ${commit}.`)
      console.log(`Wrote ${RECORD_FILE}: the keys of FoxLeague's game settings and the page record the check compares its manual with.`)
      console.log(`Wrote ${API_RECORD_FILE}: the shapes of the ${Object.keys(shapes.routes).length} routes the agent calls, from FoxLeague's API description.`)
      console.log('Commit the three and deploy them; the strategist reads the manual at start.')
      return
    }
    case 'snapshot':
    case 'watch': {
      const chain = new Chain(cfg)
      const fox = new FoxLeague(cfg.foxleagueUrl, cfg.foxleagueRps)
      let target: { wallet: ReturnType<typeof deriveWallet> } | { watch: string }
      if (cmd === 'snapshot') {
        target = { wallet: walletOf(new Store(cfg.dataDir), agentIndex(args[0])) }
      } else {
        const addr = args[0] ?? ''
        if (!/^erd1[0-9a-z]{58}$/.test(addr)) usage()
        target = { watch: addr }
      }
      const snap = await takeSnapshot({ chain, fox }, target, new Date(), { matchFacts: memoryFacts(), marketSales: memorySales() })
      print(args.includes('--json') ? snapshotToJson(snap) : renderDigest(snap))
      return
    }
    case 'dry-run':
    case 'simulate-as': {
      const chain = new Chain(cfg)
      const fox = new FoxLeague(cfg.foxleagueUrl, cfg.foxleagueRps)
      const plan = parsePlan(args[1])
      let wallet: AgentWallet
      let store: Store
      let index: number
      if (cmd === 'dry-run') {
        index = agentIndex(args[0])
        store = new Store(cfg.dataDir)
        existingAgent(store, index)
        wallet = walletOf(store, index)
      } else {
        const addr = args[0] ?? ''
        if (!/^erd1[0-9a-z]{58}$/.test(addr)) usage()
        wallet = watchWallet(addr)
        index = 900
        store = new Store(cfg.dataDir, ':memory:')
        store.addAgent(index, addr)
      }
      const agent = { ...store.agent(index)!, dryRun: true }
      const snap = await takeSnapshot({ chain, fox }, cmd === 'dry-run' ? { wallet } : { watch: wallet.address })
      const exec = new Executor({ cfg, chain, fox, store })
      for (const r of await exec.run(agent, wallet, snap, plan)) printResult(index, r)
      return
    }
    case 'plan': {
      const chain = new Chain(cfg)
      const fox = new FoxLeague(cfg.foxleagueUrl, cfg.foxleagueRps)
      const target = args[0] ?? usage()
      const isWatch = target.startsWith('erd1')
      const index = isWatch ? 900 : agentIndex(target)
      const store = isWatch ? new Store(cfg.dataDir, ':memory:') : new Store(cfg.dataDir)
      if (!isWatch) existingAgent(store, index)
      const wallet = isWatch ? watchWallet(target) : walletOf(store, index)
      if (isWatch) store.addAgent(index, wallet.address) // the throwaway in-memory store
      const agent = { ...store.agent(index)!, dryRun: true }
      const snap = await takeSnapshot({ chain, fox }, isWatch ? { watch: wallet.address } : { wallet }, new Date(), { matchFacts: { get: k => store.matchFacts(k), put: (k, f) => store.putMatchFacts(k, f) }, marketSales: { has: id => store.hasSale(id), put: rows => store.putSales(rows), since: iso => store.salesSince(iso), complete: () => store.salesComplete, markComplete: () => store.markSalesComplete(), markIncomplete: () => store.markSalesIncomplete() } })
      const input = { snapshot: snap, settings: agent.settings, budget: budgetView(store, index, agent.settings, true, new Date(), snap.gameDay.resetHourUtc, snap.registration.registered), recent: store.planHistory(index, 20), dryRun: true }
      // The agent's own model and effort where it has them, as the service plans it (inheritedEffort: R82A-1).
      const choice = agentChoice(agent.settings, { ...strategistChoice(store, cfg), ownModelEffort: inheritedEffort(store) })
      if (modelKeyGap(choice.model, aiKeys(cfg))) {
        console.log(`(${modelKeyGap(choice.model, aiKeys(cfg))}: this is the request the strategist would receive)\n`)
        print(renderPlanRequest(input))
        return
      }
      for (const why of choice.ignored) console.log(`${agentName(index)}: ${why}`)
      const plan = await new Strategist(aiKeys(cfg), choice.model, choice.effort).plan(input)
      print(`PLAN: ${plan.summary}\nmodel $${plan.usage.usd.toFixed(4)}, in ${plan.usage.inputTokens} (+${plan.usage.cacheReadTokens} cached, ${plan.usage.cacheWriteTokens} written), out ${plan.usage.outputTokens}, stop ${plan.stopReason}`)
      for (const r of plan.rejected) print(`rejected proposal: ${r.error} ${JSON.stringify(r.raw)}`)
      const exec = new Executor({ cfg, chain, fox, store })
      for (const r of await exec.run(agent, wallet, snap, plan.actions)) printResult(index, r)
      return
    }
    case 'tick': {
      const { Service, serviceRunning } = await import('./service.ts')
      const pid = serviceRunning(cfg.dataDir)
      if (pid !== null) {
        // Two processes would each pass the caps for their own action (the per-agent lock lives in one process).
        console.error(`the service is running (pid ${pid}): ask it instead, with Telegram /tick N or Plan now in the dashboard`)
        process.exit(1)
      }
      const service = new Service(cfg)
      service.ensureAgents()
      print(await service.tick(agentIndex(args[0]), undefined))
      return
    }
    case 'kill':
    case 'pause':
    case 'resume':
    case 'mode':
    case 'log': {
      const store = new Store(cfg.dataDir)
      if (cmd === 'kill') {
        if (args[0] !== 'on' && args[0] !== 'off') usage()
        store.setKillSwitch(args[0] === 'on')
        console.log(`kill switch ${args[0]} (a running service reads it before every action)`)
      } else if (cmd === 'pause' || cmd === 'resume') {
        const n = agentIndex(args[0])
        if (!store.agent(n)) throw new Error(`no ${agentName(n)}`)
        store.setPaused(n, cmd === 'pause')
        console.log(`${agentName(n)} ${cmd}d`)
      } else if (cmd === 'mode') {
        if (args[0] !== undefined && args[0] !== 'dry' && args[0] !== 'live') usage()
        if (args[0] === 'live' && !liveSigningAllowed()) throw new Error('live signing is not allowed on this server: set AGENT_LIVE_ENABLED=1 in its env file and restart')
        if (args[0]) {
          store.setLiveMode(args[0] === 'live')
          store.log({ agentIndex: null, kind: 'control', status: 'info', summary: `mode ${args[0] === 'live' ? 'LIVE' : 'dry run'} (CLI)` })
        }
        console.log(`mode ${store.liveMode ? 'LIVE' : 'dry run'} for all agents (a running service reads it before every action)`)
      } else {
        for (const r of store.activity(args[0] ? agentIndex(args[0]) : null, 30).reverse()) print(`${r.at.slice(0, 19)} ${r.agentIndex === null ? '-' : `a${r.agentIndex + 1}`} ${r.kind} [${r.status}] ${r.kind === 'plan' ? r.summary : onOneLine(r.summary)}`)
      }
      return
    }
    case 'model': {
      // An agent's own AI model and effort (the owner, 2026-11-13). Set on the machine, like every server-side setting,
      // it asks for no dashboard password. A running service reads it at the agent's next plan.
      const store = new Store(cfg.dataDir)
      const all = { ...strategistChoice(store, cfg, () => undefined), ownModelEffort: inheritedEffort(store) }
      const pair = (ai: { model: string; effort: string }) => `${MODELS[ai.model]?.label ?? ai.model} at ${ai.effort} effort`
      const whose = (s: AgentSettings) => {
        const own = ownAi(s)
        return own.model && own.effort ? 'its own model and its own effort' : own.model ? 'its own model' : own.effort ? 'its own effort' : 'same as all agents'
      }
      const line = (b: AgentRow) => {
        const ai = agentChoice(b.settings, all)
        const shadows = shadowModelsSet(store, b.index)
        return `${agentName(b.index)}: ${pair(ai)} (${[whose(b.settings), ...ai.ignored].join('; ')})${shadows.length ? `; shadow plans by ${shadows.map(entryText).join(', ')}${hasOwnShadowList(store, b.index) ? ' (its own list)' : ''}` : ''}`
      }
      if (!args.length) {
        console.log(`all agents: ${pair(all)} (the Strategist box)`)
        for (const b of store.agents()) console.log(line(b))
        return
      }
      const index = agentIndex(args[0])
      const agent = store.agent(index)
      if (!agent) throw new Error(`no ${agentName(index)}`)
      if (args.length === 1) return console.log(line(agent))
      if (args.length !== 3) throw new Error('usage: model <N> <model|same> <effort|same>')
      const [, model, effort] = args as [string, string, string]
      const refusal = model === 'same' ? null : isKnownModel(model) ? keyRefusal(model, aiKeys(cfg)) : `unknown model ${model}: one of ${Object.keys(MODELS).join(', ')} or same`
      if (refusal) throw new Error(refusal)
      if (effort !== 'same' && !(EFFORTS as readonly string[]).includes(effort)) throw new Error(`unknown effort ${effort}: one of ${EFFORTS.join(', ')} or same`)
      const next = store.updateSettings(index, validateSettingsPatch({ aiModel: model === 'same' ? '' : modelToSave(agent.settings.aiModel, model), aiEffort: effort === 'same' ? '' : effort }))
      const ai = agentChoice(next, all)
      store.log({ agentIndex: index, kind: 'control', status: 'info', summary: `AI model and effort ${pair(ai)} (CLI)` })
      console.log(`${agentName(index)} plays ${pair(ai)} from its next plan (${whose(next)})`)
      return
    }
    case 'shadow-report': {
      // Through a connection that cannot write: next to the running service, and nothing is created or changed.
      const index = args[0] === undefined ? null : agentIndex(args[0])
      print(shadowReport(readShadowPlans(cfg.dataDir, index), { agentIndex: index }))
      return
    }
    case 'configure': {
      const envFile = envFilePath()
      if (!process.stdin.isTTY) throw new Error('configure needs an interactive terminal (run it yourself over SSH)')
      console.log(`Writing to ${envFile}. Press Enter to keep a value unchanged. Nothing you type is shown.`)
      const values: Record<string, string> = {}
      const ask = async (key: string, label: string) => {
        const v = await promptHidden(`${label}: `)
        if (v) values[key] = v
      }
      await ask('ANTHROPIC_API_KEY', 'Anthropic API key (sk-ant-...)')
      await ask('TELEGRAM_BOT_TOKEN', 'Telegram token from BotFather')
      const token = values.TELEGRAM_BOT_TOKEN ?? cfg.telegramToken
      // A token that Telegram does not take, or a network that does not answer now, must not lose the keys typed
      // so far: the token is left out, the owner is told where to add it, and the other keys are asked and saved.
      let name: string | null = null
      if (token && !cfg.telegramChatId) {
        try {
          name = await telegramMe(token)
        } catch (err) {
          const why = err instanceof Error ? err.message : String(err)
          if (values.TELEGRAM_BOT_TOKEN !== undefined) {
            delete values.TELEGRAM_BOT_TOKEN
            console.log(`The Telegram token was not saved: it could not be checked (${why}). Add it later in the dashboard: Keys.`)
          } else console.log(`Telegram could not be reached with the saved Telegram token (${why}): your chat is not linked now. Link it later in the dashboard (Keys).`)
        }
      }
      if (token && !cfg.telegramChatId && name !== null) {
        const code = String(randomInt(100_000, 1_000_000))
        const since = Date.now() // only a message sent after this moment can carry the code
        console.log(`Your agent's Telegram account is @${name}. From your own Telegram account, send it this code: ${code}   then press Enter here.`)
        await promptHidden('')
        // The same for the look at the chats: a network that fails here keeps the token and the other keys.
        const id = await findOwnerChat(token, since, code).catch(() => null)
        if (id) {
          values.TELEGRAM_CHAT_ID = id
          console.log('Your chat was found and saved: your agent\'s Telegram account answers only you.')
        } else {
          console.log(`The code was not found. ${GUIDED ? 'Link your chat later in the dashboard: Keys, Link my Telegram.' : 'Send exactly those digits to your agent\'s Telegram account, then run configure again.'}`)
        }
      }
      await ask('BINANCE_API_KEY', 'Binance API key (withdraw-only, IP-restricted)')
      await ask('BINANCE_API_SECRET', 'Binance API secret')
      if (Object.keys(values).length) {
        setEnvValues(envFile, values, cfg.dataDir)
        // The env file is now the source for these keys: drop the web UI's overrides of them.
        writeSecrets(secretsFile(cfg.dataDir), Object.fromEntries(Object.keys(values).map(k => [k, ''])))
      }
      console.log(`Saved: ${Object.keys(values).join(', ') || 'nothing'}.${GUIDED ? '' : ' Now run check-keys, then restart the service.'}`)
      return
    }
    case 'set-web-password': {
      // Status 2, not 1: the installer asks again after a password that was not accepted, never after this.
      if (!process.stdin.isTTY) {
        console.error('set-web-password needs an interactive terminal')
        process.exit(2)
      }
      // No name is offered, not even an earlier one: the owner makes up their own (the owner's decision of 12 Nov 2026,
      // LOGIN-1). An empty answer saves nothing, and the installer asks again.
      const rl = createInterface({ input: process.stdin, output: process.stdout })
      const username = (await rl.question('Dashboard username, your own choice (3 to 32 letters or digits): ')).trim()
      rl.close()
      if (!username) throw new Error('a username is needed: type one of your own (3 to 32 letters or digits; dot, dash and underscore work too)')
      if (!/^[A-Za-z0-9._-]{3,32}$/.test(username)) throw new Error('username: 3-32 letters, digits, dot, dash or underscore')
      const pw = await promptHidden('Password (at least 12 characters): ')
      if (pw.length < 12) throw new Error('password too short: use at least 12 characters')
      if ((await promptHidden('Repeat the password: ')) !== pw) throw new Error('the passwords differ; nothing saved')
      const values: Record<string, string> = { WEB_UI_USER: username, WEB_UI_PASSWORD_HASH: hashPassword(pw) }
      if (!process.env.WEB_UI_SECRET || process.env.WEB_UI_SECRET.length < 32) values.WEB_UI_SECRET = randomBytes(32).toString('hex')
      setEnvValues(envFilePath(), values, cfg.dataDir)
      console.log(`Saved the web UI login for "${username}" in ${envFilePath()}.${GUIDED ? '' : ' Restart the service to apply it.'}`)
      return
    }
    case 'configure-deepseek': {
      // Apart from configure, which asks only for what every agent can use: this key is for the DeepSeek models alone.
      if (!process.stdin.isTTY) throw new Error('configure-deepseek needs an interactive terminal (run it yourself over SSH)')
      const key = await promptHidden('DeepSeek API key (sk-..., nothing you type is shown; Enter changes nothing): ')
      const bad = key ? keyFormatError('DEEPSEEK_API_KEY', key) : null
      if (bad) throw new Error(`DeepSeek API key: ${bad}. Nothing was saved.`)
      if (key) {
        setEnvValues(envFilePath(), { DEEPSEEK_API_KEY: key }, cfg.dataDir)
        writeSecrets(secretsFile(cfg.dataDir), { DEEPSEEK_API_KEY: '' }) // the env file is now its source
      }
      console.log(key ? 'Saved: DEEPSEEK_API_KEY. Now run check-keys, then restart the service.' : 'Saved: nothing.')
      return
    }
    case 'check-keys': {
      const store = new Store(cfg.dataDir)
      const all = strategistChoice(store, cfg)
      const checks = await checkKeys({
        ...cfg,
        ...all,
        alsoPlays: store.agents().map(b => agentChoice(b.settings, all).model),
        binanceKey: process.env.BINANCE_API_KEY?.trim(),
        binanceSecret: process.env.BINANCE_API_SECRET?.trim(),
      })
      for (const c of checks) console.log(`${c.ok ? 'OK  ' : 'FAIL'}  ${c.text}`)
      if (cfg.mnemonic) console.log(`OK    agent 1 address: ${deriveWallet(cfg.mnemonic, 0).address} (whitelist this in Binance, network MultiversX/EGLD)`)
      return
    }
    default:
      usage()
  }
}

function parsePlan(json: string | undefined): PlannedAction[] {
  if (!json) usage()
  const raw = JSON.parse(json) as unknown
  return (Array.isArray(raw) ? raw : [raw]).map(a => ({ action: parseAction(a), reason: 'operator (CLI)' }))
}

/** The manual pages no list covers yet, and what to do about them. */
function undecidedText(pages: string[]): string {
  return [
    `NEW MANUAL PAGES, NOT DECIDED YET (${pages.length}):`,
    ...pages.map(p => `  ${p}`),
    'Read each one. A page with game rules goes into FOLDERS in src/strategist/manual.ts (and the condensed rules in',
    'prompt.ts and the checks in rules.ts if it changes play); any other page goes into LEFT_OUT there, with the reason.',
    'Then run sync-manual again.',
  ].join('\n')
}

/** An address-only wallet for simulations: it cannot sign anything. */
/** Match facts for one CLI run (snapshot, watch): nothing is written to the database. */
function memoryFacts(): MatchFactsCache {
  const kept = new Map<string, MatchFormations>()
  return { get: k => kept.get(k), put: (k, f) => void kept.set(k, f) }
}

/** Sales for one CLI run (snapshot, watch): nothing is written to the database. */
function memorySales(): MarketSalesCache {
  const kept = new Map<number, MarketSale>()
  let complete = false
  return { has: id => kept.has(id), put: rows => rows.forEach(r => kept.set(r.id, r)), since: iso => [...kept.values()].filter(r => r.sold_at >= iso), complete: () => complete, markComplete: () => { complete = true }, markIncomplete: () => { complete = false } }
}

function watchWallet(address: string): AgentWallet {
  const cannot = () => {
    throw new Error('watch wallet: no key (simulation only)')
  }
  return { index: 900, address, pubkeyHex: Address.newFromBech32(address).toHex(), shard: shardOf(address), signTransaction: cannot, signMessage: cannot }
}

// Down here with what uses it: the install videos quote lines of this file by number (test/install-videos.test.ts).
import { onOneLine, printable } from './util/text.ts'

/** Text that can quote a title another player wrote goes to the terminal without control characters (SEC-36). */
function print(text: string): void {
  console.log(printable(text))
}

/** An action's result: what FoxLeague answered stays on its line. */
function printResult(index: number, r: Parameters<typeof formatResult>[1]): void {
  print(`${formatResult(index, { ...r, summary: onOneLine(r.summary), reason: onOneLine(r.reason) })} \n`)
}

main().catch(err => {
  console.error(err instanceof Error ? printable(err.message) : err)
  process.exit(1)
})
