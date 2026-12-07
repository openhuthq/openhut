import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import env from 'env-var'
import * as z from 'zod/mini'

const PackageJson = z.object({ version: z.string() })
const BUILD = fileOr(new URL('../../../../../BUILD', import.meta.url), 'dev')
const RUNTIME_IMAGE = fileOr(new URL('../../../../../RUNTIME_IMAGE', import.meta.url), '')
const [CLAUDE_URL, CLAUDE_SHA256] = fileOr(new URL('../../../../../CLAUDE_HOST', import.meta.url), '').split(' ')
const RUNTIME_HASH = fileOr(new URL('../../../../../RUNTIME_HASH', import.meta.url), '')

// Every environment variable the server reads lives here (the agent host has its own, agentd/config.ts).
const DATA = env.get('OPENHUT_DATA').default('/data/app').asString() // where the database and files live
const SOCKET = env.get('OPENHUT_SOCKET').asString() // the desktop app's socket; set only by the desktop app
const TEST_MODEL = env.get('OPENHUT_MODEL').asString() === 'test' // 'test' answers with the built-in fake model
const HOST_NET = env.get('OPENHUT_AGENT_HOST_NET').default('false').asBool() // agents share the host's network (desktop)
const GATEWAY_PORT = env.get('OPENHUT_GATEWAY_PORT').default('8081').asPortNumber() // the agents' gateway
const FAKE_SANDBOX = env.get('OPENHUT_FAKE_SANDBOX').default('false').asBool() // tests: agentd's in-memory sandbox runs in this process unless AGENTD_SOCK is set
const FAKE_AGENTS = env.get('OPENHUT_FAKE_AGENTS').default('false').asBool() // dev off Linux: a running agent counts as answering, since nothing listens in the in-memory sandbox
const AGENTD_SOCK = env.get('AGENTD_SOCK').asString() // the agent host's socket, when it runs as its own process
const INSTALL_DIR = env.get('OPENHUT_INSTALL_DIR').default('/data').asString() // the update request, log and lock the updater shares
export const HOSTING_FILE = env.get('OPENHUT_HOSTING_FILE').default(join(INSTALL_DIR, 'hosting.env')).asString() // per-install hosting settings (Cloud writes them), read over the environment and again when they change
export const HOSTING = ['PUBLIC_URL', 'AUTH_ISSUER', 'CLOUD_URL', 'OWNER_EMAIL', 'CLOUD_PROXY_SECRET_SHA256', 'OPENHUT_PROXY_SECRET', 'CLOUD_BOOTSTRAP_SHA256', 'UPDATES', 'OPENROUTER_LABEL', 'OPENHUT_BIND'] as const
let hosted: Record<string, string> = {}

export function readHosting(): boolean {
  const text = existsSync(HOSTING_FILE) ? readFileSync(HOSTING_FILE, 'utf8') : ''
  const next = Object.fromEntries(text.split('\n').map((line) => /^([A-Z0-9_]+)=(.*)$/.exec(line.trim())).flatMap((match) => match && (HOSTING as readonly string[]).includes(match[1]!) && match[2] ? [[match[1]!, match[2]]] : []))
  const changed = JSON.stringify(next) !== JSON.stringify(hosted)
  hosted = next
  return changed
}
readHosting()

const hosting = (name: typeof HOSTING[number]): string | undefined => hosted[name] || process.env[name] || undefined
const unslashed = (url: string | undefined): string | undefined => url?.replace(/\/$/, '')

export const config = {
  dataDir: DATA,
  cloud: unslashed(env.get('OPENHUT_CLOUD').asString()), // Cloud: the base address (https://cloud.openhut.dev); every org lives under /<slug> and the database holds many orgs
  openrouterProvisioningKey: env.get('OPENROUTER_PROVISIONING_KEY').asString(), // Cloud: the OpenRouter management key that mints each org's credits key
  port: env.get('PORT').default('8787').asPortNumber(), // the server's HTTP port
  host: env.get('OPENHUT_HOST').default('127.0.0.1').asString(), // the address it listens on
  gatewayPort: GATEWAY_PORT,
  get behindProxy(): boolean { return !!process.env.OPENHUT_PROXY || !!hosting('CLOUD_PROXY_SECRET_SHA256') }, // install.sh proxy <port> or Cloud: an upstream proxy serves HTTPS, Caddy doesn't run
  get cloudProxySha256(): string | undefined { return hosting('CLOUD_PROXY_SECRET_SHA256') }, // Cloud: sha256 of the secret every proxied request carries in X-OpenHut-Proxy
  get publicUrl(): string | undefined { return hosting('PUBLIC_URL') }, // Cloud: the organization's address
  get exposed(): boolean { const bind = hosting('OPENHUT_BIND'); return !!bind && bind !== '127.0.0.1' }, // install.sh publishes the port beyond this computer
  releaseUrl: env.get('OPENHUT_URL').default('https://openhut.dev').asString(), // where releases are downloaded from
  socket: SOCKET ?? join(DATA, 'openhut.sock'),
  installKind: installKindOf(SOCKET ? 'desktop' : 'server'),
  devKeySha256: env.get('OPENHUT_DEV_KEY_SHA256').asString(), // npm run dev and the tests only: sha256 of a key that acts as the owner
  appDir: fileURLToPath(new URL('../../../../app/dist', import.meta.url)), // the built web app, served on the same origin
  modelMode: TEST_MODEL ? 'test' as const : 'claude' as const,
  fakeAgents: FAKE_AGENTS,
  agentApi: env.get('OPENHUT_AGENT_API').asString(), // overrides the agents' API address (tests)
  agentGateway: HOST_NET ? `http://127.0.0.1:${GATEWAY_PORT}` : undefined,
  agentHostNet: HOST_NET,
  slackApi: 'https://slack.com/api',
  telegramApi: 'https://api.telegram.org',
  get proxySecret(): string | undefined { return hosting('OPENHUT_PROXY_SECRET') }, // Cloud: the key the proxy signs a held Slack event's X-OpenHut-Received-At with
  discordApi: 'https://discord.com/api/v10',
  anthropicApi: TEST_MODEL ? `http://127.0.0.1:${GATEWAY_PORT}/test-anthropic` : 'https://api.anthropic.com',
  openrouterApi: process.env.OPENHUT_OPENROUTER_API || 'https://openrouter.ai/api', // a local fake in tests
  openaiApi: 'https://api.openai.com',
  githubApi: env.get('OPENHUT_GITHUB_API').default('https://api.github.com').asString(), // a local fake in tests
  githubMcp: env.get('OPENHUT_GITHUB_MCP').default('https://api.githubcopilot.com/mcp/').asString(), // a local fake in tests
  facesUrl: env.get('OPENHUT_FACES_URL').default('https://openhut.dev/api/faces').asString(), // where agents' faces for GitHub footers are uploaded
  codexApi: 'https://chatgpt.com/backend-api/codex',
  codexAuthApi: 'https://auth.openai.com',
  agentdSocket: AGENTD_SOCK ?? '/run/agentd/agentd.sock',
  agentdInProcess: FAKE_SANDBOX && !AGENTD_SOCK,
  secret: env.get('OPENHUT_SECRET').asString(), // the install's auth secret from the OS keychain (desktop); removed from the env below
  version: PackageJson.parse(JSON.parse(readFileSync(new URL('../../../package.json', import.meta.url), 'utf8'))).version,
  build: BUILD,
  runtimeHash: RUNTIME_HASH, // the hash of what that runtime runs; a computer whose runtime has it keeps running
  runtimeImage: env.get('OPENHUT_RUNTIME_IMAGE').default(RUNTIME_IMAGE).asString(), // the openhut-runtime image this build pairs with; every computer follows it
  hereTokenSha256: env.get('OPENHUT_HERE_TOKEN_SHA256').asString(), // sha256 of the token this install's own runtime links with (main-start.sh)
  installDir: INSTALL_DIR,
  claudeBin: fileURLToPath(new URL('../../../../../bin/claude', import.meta.url)),
  claudeHostBin: env.get('OPENHUT_CLAUDE').default('claude').asString(), // the Claude CLI the server runs itself for the seat sign-in
  claudeHostDownload: CLAUDE_URL && CLAUDE_SHA256 ? { url: CLAUDE_URL, sha256: CLAUDE_SHA256 } : undefined, // the image: the Claude CLI isn't in it, so the seat sign-in downloads this build once, checked by its sha256
  path: env.get('PATH').default('/usr/bin:/bin').asString(), // the PATH Claude sign-in runs with
  started: Math.floor(Date.now() / 1000),
  demoFailDelayMs: env.get('OPENHUT_DEMO_FAIL_DELAY_MS').default('0').asInt(), // the demo only: how long a known-down agent's turn waits before it fails, so the app's pending state shows
  startWaitMs: 180_000, // how long a chat message waits for its agent to start or restart before it fails; tests shorten it
  durableInline: env.get('OPENHUT_DURABLE_INLINE').default('false').asBool(), // tests only: a durable task runs inside send(), once
  quietMs: 10_000, // how long an agent's gateway stays quiet before a restart for new access; tests shorten it
  get authIssuer(): string | undefined { return unslashed(hosting('AUTH_ISSUER')) }, // an OpenID Connect issuer people may sign in through; its tokens' audience is this install's address
  get cloudUrl(): string | undefined { return unslashed(hosting('CLOUD_URL')) }, // a control plane this install reports its members to, and the app links to
  get updatesManaged(): boolean { return hosting('UPDATES') === 'managed' }, // someone else updates this install, so the app hides Settings › Updates
  get openrouterLabel(): string | undefined { return hosting('OPENROUTER_LABEL') }, // set when the OpenRouter key is OpenHut credits rather than the team's own key; shown as its name
  get ownerEmail(): string | undefined { return hosting('OWNER_EMAIL')?.toLowerCase() }, // Cloud: the only account that may become the owner
  get cloudBootstrapSha256(): string | undefined { return hosting('CLOUD_BOOTSTRAP_SHA256') }, // Cloud: sha256 of the one-time secret POST /api/cloud/bootstrap accepts once
  adminToken: env.get('OPENHUT_ADMIN_TOKEN').asString(), // the first admin token, until one is rotated in; machine-to-machine calls like /api/idle use it
  maxTurns: env.get('OPENHUT_MAX_TURNS').default('3').asIntPositive(), // how many agent turns run at once on this install; the rest wait
}
delete process.env.OPENHUT_ADMIN_TOKEN
delete process.env.OPENHUT_SECRET

function installKindOf(kind: 'desktop' | 'server'): 'mac' | 'linux' | 'server' {
  if (kind === 'server') return 'server'
  return process.platform === 'darwin' ? 'mac' : 'linux'
}

function fileOr(url: URL, fallback: string): string {
  try { return readFileSync(url, 'utf8').trim() || fallback } catch { return fallback }
}
