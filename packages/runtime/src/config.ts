import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import env from 'env-var'

// Every environment variable the runtime reads lives here. This package is installed on its own on a computer, so it reads nothing outside its folder.
const ROOT = fileURLToPath(new URL('..', import.meta.url))

const SERVER = env.get('OPENHUT_SERVER').asString() // a connected computer: the OpenHut it works for, like https://cloud.openhut.dev
const DATA = resolve(env.get('AGENTD_DATA').default('/data').asString()) // agentd's state: agent homes, update logs

// Podman mounts files by their path on the computer, so there the runtime copies its own into the data folder first.
export const installed = (name: string): string => join(SERVER ? DATA : ROOT, 'install', name)

export const config = {
  socket: env.get('AGENTD_SOCK').default('/run/agentd/agentd.sock').asString(), // where agentd listens
  image: env.get('AGENT_IMAGE').asString() || readFileSync(join(ROOT, 'install', 'agent-image'), 'utf8').trim(), // the bots' container image
  data: DATA,
  server: SERVER,
  key: join(DATA, 'key'), // a connected computer: the key its connect command got
  fence: env.get('OPENHUT_FENCE').default('/run/openhut/fence').asString(), // a connected computer: root touches it each minute the network fence is up
  readyFile: env.get('OPENHUT_READY').default('/tmp/ready').asString(), // a connected computer: written once the server says hello, so a release that can't connect is rolled back
  setup: env.get('OPENHUT_SETUP').default('0').asIntPositive(), // a connected computer: which version of connect.sh set it up
  build: fileOr(join(ROOT, 'BUILD'), 'dev'), // the release this runtime came with
  steelUrl: env.get('OPENHUT_STEEL_URL').asString()?.replace(/\/$/, ''), // connected computer: local Steel browser container URL
  agentBrowser: env.get('OPENHUT_AGENT_BROWSER').default(join(ROOT, 'bin', 'agent-browser')).asString(), // connected computer: agent-browser CLI binary
  fakeComputers: env.get('OPENHUT_FAKE_SANDBOX').default('false').asBool(), // tests only: bots in memory instead of Docker
  boatUrl: env.get('AGENTD_BOAT_URL').asString(), // Cloud: Boat's API; set, each bot runs in its own Boat computer instead of Docker
  boatToken: env.get('AGENTD_BOAT_TOKEN').default('').asString(), // Cloud: the Boat API key
  boatEnv: env.get('AGENTD_BOAT_ENV').default('cloud').asString(), // Cloud: the openhut-env label on this server's bot computers, so a local copy never touches Cloud's
  boatSize: env.get('AGENTD_BOAT_SIZE').default('small').asString(), // Cloud: each bot computer's Boat size
  boatFrozenMs: env.get('AGENTD_BOAT_FROZEN_MS').default('25000').asIntPositive(), // Cloud: a command with no answer from Boat this long means the computer froze, so it is restarted (tests shorten it)
  gatewayPort: env.get('OPENHUT_GATEWAY_PORT').default('8081').asPortNumber(), // the bots' gateway, for the fence check
}

function fileOr(path: string, fallback: string): string {
  try { return readFileSync(path, 'utf8').trim() || fallback } catch { return fallback }
}
