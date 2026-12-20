import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import env from 'env-var'

// Every environment variable the bot host (agentd) reads lives here. It runs as its own process (and bundle), so it
// doesn't share the server's platform/config.ts, which reads files relative to the server's own bundle.
const ROOT = dirname(fileURLToPath(new URL('../../../../package.json', import.meta.url))) // the release tree

export const installed = (name: string): string => join(ROOT, 'install', name)

export const config = {
  socket: env.get('AGENTD_SOCK').default('/run/agentd/agentd.sock').asString(), // where agentd listens
  image: env.get('AGENT_IMAGE').asString() || readFileSync(installed('agent-image'), 'utf8').trim(), // the bots' container image
  data: resolve(env.get('AGENTD_DATA').default('/data').asString()), // agentd's state: agent homes, update logs
  agentBrowser: join(ROOT, 'bin', 'agent-browser'), // the bots' browser, mounted into Docker containers
  fakeComputers: env.get('OPENHUT_FAKE_SANDBOX').default('false').asBool(), // tests only: bots in memory instead of Docker
  boatUrl: env.get('AGENTD_BOAT_URL').asString(), // Cloud: Boat's API; set, each bot runs in its own Boat computer instead of Docker
  boatToken: env.get('AGENTD_BOAT_TOKEN').default('').asString(), // Cloud: the Boat API key
  boatEnv: env.get('AGENTD_BOAT_ENV').default('cloud').asString(), // Cloud: the openhut-env label on this server's bot computers, so a local copy never touches Cloud's
  boatSize: env.get('AGENTD_BOAT_SIZE').default('default').asString(), // Cloud: each bot computer's Boat size
  boatFrozenMs: env.get('AGENTD_BOAT_FROZEN_MS').default('25000').asIntPositive(), // Cloud: a command with no answer from Boat this long means the computer froze, so it is restarted (tests shorten it)
  gatewayPort: env.get('OPENHUT_GATEWAY_PORT').default('8081').asPortNumber(), // the bots' gateway, for the fence check
}
