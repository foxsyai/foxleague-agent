// The entry point of the agent host FoxLeague runs for its Tier 5 teams (plan of 2026-12-12, section 5.12):
// `node src/hosted/main.ts` in its own container, with its own env file. Its environment is checked before anything is
// built: a variable missing or of the wrong shape stops it with exit code 1 and a message that names the variable,
// never a value. The Anthropic key and the service token are read from the environment only and taken out of it once
// read, so no child process or later read of the environment sees them. No wallet, key file or signing module is
// loaded (test/hosted/A2-module-graph.test.ts walks every module under src/hosted).

import { readHostEnv, HostEnvError, loadMemory, runHost } from './process.ts'
import { HostBackendClient } from './backend.ts'
import { HostedPlanner } from './planner.ts'
import { Chain } from '../chain/gateway.ts'
import { Store } from '../store/db.ts'

let env
try {
  env = readHostEnv(process.env)
} catch (err) {
  if (!(err instanceof HostEnvError)) throw err
  console.error(err.message)
  process.exit(1)
}
delete process.env.ANTHROPIC_API_KEY
delete process.env.AGENT_SERVICE_TOKEN

const store = new Store(env.dataDir, 'host.db')
const stop = new AbortController()
for (const signal of ['SIGTERM', 'SIGINT'] as const) process.once(signal, () => stop.abort())
const log = (line: string) => console.log(`${new Date().toISOString()} ${line}`)
log('agent host started')
await runHost(
  {
    backend: new HostBackendClient({ baseUrl: env.backendUrl, serviceToken: env.serviceToken }),
    foxleagueUrl: env.backendUrl,
    chain: new Chain({ gatewayUrl: env.gatewayUrl, apiUrl: env.apiUrl, gatewayRps: 20, apiRps: 1.8 }),
    planner: new HostedPlanner(env.anthropicKey),
    store,
    memory: loadMemory(store),
    now: () => new Date(),
    log,
  },
  { signal: stop.signal },
)
log('agent host stopped')
