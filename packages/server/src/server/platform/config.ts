import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import env from 'env-var'
import * as z from 'zod/mini'

const PackageJson = z.object({ version: z.string() })
const BUILD = fileOr(new URL('../../../../../BUILD', import.meta.url), 'dev')
const [CLAUDE_URL, CLAUDE_SHA256] = fileOr(new URL('../../../../../CLAUDE_HOST', import.meta.url), '').split(' ')

// Every environment variable the server reads lives here (the runtime has its own).
const DATA = env.get('OPENHUT_DATA').default('/data/app').asString() // where the database and files live
const SOCKET = env.get('OPENHUT_SOCKET').asString() // the desktop app's socket; set only by the desktop app
const TEST_MODEL = env.get('OPENHUT_MODEL').asString() === 'test' // 'test' answers with the built-in fake model
const GATEWAY_PORT = env.get('OPENHUT_GATEWAY_PORT').default('8081').asPortNumber() // the bots' gateway
const FAKE_SANDBOX = env.get('OPENHUT_FAKE_SANDBOX').default('false').asBool() // tests: agentd's in-memory sandbox runs in this process unless AGENTD_SOCK is set
const FAKE_BOTS = env.get('OPENHUT_FAKE_AGENTS').default('false').asBool() // dev off Linux: a running bot counts as answering, since nothing listens in the in-memory sandbox
const SCENARIO = env.get('OPENHUT_SCENARIO').asString() // dev only: a fake team from packages/scenario to load at boot, like acme
const AGENTD_SOCK = env.get('AGENTD_SOCK').asString() // the bot host's socket, when it runs as its own process
const BOAT = !!env.get('AGENTD_BOAT_URL').asString() // Cloud: agents run in Boat boxes, so agentd needs no root and runs in this process
const INSTALL_DIR = env.get('OPENHUT_INSTALL_DIR').default('/data').asString() // the update request, log and lock the updater shares
export const HOSTING_FILE = env.get('OPENHUT_HOSTING_FILE').default(join(INSTALL_DIR, 'hosting.env')).asString() // per-install hosting settings (Cloud writes them), read over the environment and again when they change
export const HOSTING = ['OPENHUT_BIND'] as const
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
function s3Of(value: string | undefined): { endpoint: string; bucket: string; accessKeyId: string; secretAccessKey: string; region: string } | undefined {
  if (!value) return undefined
  const url = new URL(value)
  return { endpoint: `${url.protocol}//${url.host}`, bucket: url.pathname.split('/')[1] ?? '', accessKeyId: decodeURIComponent(url.username), secretAccessKey: decodeURIComponent(url.password), region: url.searchParams.get('region') ?? 'auto' }
}
function apnsOf(value: string | undefined): { host: string; team: string; keyId: string; key: string } | undefined {
  if (!value) return undefined
  const url = new URL(value)
  return { host: `${url.protocol}//${url.host}`, team: decodeURIComponent(url.username), keyId: decodeURIComponent(url.password), key: Buffer.from(url.searchParams.get('key') ?? '', 'base64url').toString() }
}
function smtpOf(value: string | undefined): { host: string; port: number; user: string; password: string; from: string } | undefined {
  if (!value) return undefined
  const url = new URL(value)
  // Existing Cloud deployments still have the old sender in OPENHUT_SMTP.
  const from = url.searchParams.get('from') ?? ''
  return { host: url.hostname, port: Number(url.port) || 465, user: decodeURIComponent(url.username), password: decodeURIComponent(url.password), from: from === 'sign-in@openhut.dev' ? 'no-reply@openhut.dev' : from }
}

const unslashed = (url: string | undefined): string | undefined => url?.replace(/\/$/, '')

function googleClient(prefix: 'GOOGLE' | 'GOOGLE_AGENT'): { id: string; secret: string } | undefined {
  const id = env.get(`${prefix}_CLIENT_ID`).asString()
  const secret = env.get(`${prefix}_CLIENT_SECRET`).asString()
  return id && secret ? { id, secret } : undefined
}

export const config = {
  dataDir: DATA,
  caddyfile: env.get('OPENHUT_CADDYFILE').default(join(DATA, 'Caddyfile')).asString(), // read by the openhut-proxy container, which outlives updates
  cloud: undefined as string | undefined,
  databaseUrl: env.get('DATABASE_URL').asString(), // Cloud: postgres://user:password@host/database, used instead of the PGlite folder in dataDir
  get cloudflareClientId() { return env.get('OPENHUT_CLOUDFLARE_CLIENT_ID').asString() },
  googleSignInClient: googleClient('GOOGLE'), // Cloud login at /auth/google/callback
  googleAgentClient: googleClient('GOOGLE_AGENT'), // Workspace MCP connections at /oauth/callback
  smtp: smtpOf(env.get('OPENHUT_SMTP').asString()), // Cloud: smtps://user:password@host:465?from=no-reply@openhut.dev, for sign-in links and invites
  filesS3: s3Of(env.get('OPENHUT_FILES_S3').asString()), // https://<key id>:<secret>@<account>.r2.cloudflarestorage.com/<bucket>: chat files' bytes go to this bucket (R2 or any S3) instead of the database
  apns: apnsOf(env.get('OPENHUT_APNS').asString()), // Cloud: https://<team id>:<key id>@api.push.apple.com?key=<the .p8 file, base64url>, to push bot replies to the iPhone app (api.sandbox.push.apple.com for Xcode builds)
  newTeams: env.get('OPENHUT_NEW_TEAMS').default('false').asBool(), // hosted sign-up: false shows new people the waiting screen, true lets them make a team
  port: env.get('PORT').default('8787').asPortNumber(), // the server's HTTP port
  host: env.get('OPENHUT_HOST').default('127.0.0.1').asString(), // the address it listens on
  gatewayPort: GATEWAY_PORT,
  get behindProxy(): boolean { return !!process.env.OPENHUT_PROXY }, // install.sh proxy <port> or Cloud: an upstream proxy serves HTTPS, Caddy doesn't run
  get exposed(): boolean { const bind = hosting('OPENHUT_BIND'); return !!bind && bind !== '127.0.0.1' }, // install.sh publishes the port beyond this computer
  cloudUpdates: undefined as string | undefined,
  releaseUrl: env.get('OPENHUT_URL').default('https://openhut.dev').asString(), // where releases are downloaded from
  eventsUrl: env.get('OPENHUT_EVENTS_URL').default(BUILD === 'dev' ? '' : 'https://openhut.dev/api/events').asString(), // where raw events go; a dev build sends none
  runtimeImage: env.get('OPENHUT_RUNTIME_IMAGE').asString() || fileOr(new URL('../../../../runtime/install/runtime-image', import.meta.url), ''), // what a connected computer runs, by digest; the release writes the file
  socket: SOCKET ?? join(DATA, 'openhut.sock'),
  installKind: installKindOf(SOCKET ? 'desktop' : 'server'),
  devKeySha256: env.get('OPENHUT_DEV_KEY_SHA256').asString(), // npm run dev and the tests only: sha256 of a key that acts as the owner
  appDir: fileURLToPath(new URL('../../../../app/dist', import.meta.url)), // the built web app, served on the same origin
  modelMode: TEST_MODEL ? 'test' as const : 'claude' as const,
  fakeAgents: FAKE_BOTS,
  scenario: SCENARIO,
  agentApi: env.get('OPENHUT_AGENT_API').asString(), // overrides the bots' API address (tests)
  slackApi: 'https://slack.com/api',
  telegramApi: 'https://api.telegram.org',
  discordApi: 'https://discord.com/api/v10',
  anthropicApi: TEST_MODEL ? `http://127.0.0.1:${GATEWAY_PORT}/test-anthropic` : 'https://api.anthropic.com',
  openrouterApi: process.env.OPENHUT_OPENROUTER_API || 'https://openrouter.ai/api', // a local fake in tests
  openaiApi: 'https://api.openai.com',
  githubApi: env.get('OPENHUT_GITHUB_API').default('https://api.github.com').asString(), // a local fake in tests
  githubOrg: env.get('OPENHUT_GITHUB_ORG').asString(), // on Cloud, the org whose GitHub App every org uses
  githubMcp: env.get('OPENHUT_GITHUB_MCP').default('https://api.githubcopilot.com/mcp/').asString(), // a local fake in tests
  facesUrl: env.get('OPENHUT_FACES_URL').default('https://openhut.dev/api/faces').asString(), // where bots' faces for GitHub footers are uploaded
  codexApi: 'https://chatgpt.com/backend-api/codex',
  chatgptTranscribe: 'https://chatgpt.com/backend-api/transcribe',
  codexAuthApi: 'https://auth.openai.com',
  antigravityApi: env.get('OPENHUT_ANTIGRAVITY_API').default('https://daily-cloudcode-pa.googleapis.com').asString(),
  antigravityHostBin: env.get('OPENHUT_ANTIGRAVITY').asString(),
  agentdSocket: AGENTD_SOCK ?? '/run/agentd/agentd.sock',
  agentdInProcess: (FAKE_SANDBOX || BOAT) && !AGENTD_SOCK,
  fakeSandbox: FAKE_SANDBOX,
  browserUseApiKey: env.get('OPENHUT_BROWSER_USE_API_KEY').asString(), // Cloud: Browser Use v4 API key for per-bot cloud browsers
  steelUrl: unslashed(env.get('OPENHUT_STEEL_URL').asString()), // Self-hosted: Steel Browser container URL (http://openhut-browser:3000)
  agentBrowser: env.get('OPENHUT_AGENT_BROWSER').default(join(fileURLToPath(new URL('../../../../..', import.meta.url)), 'bin', 'agent-browser')).asString(),
  secret: env.get('OPENHUT_SECRET').asString(), // the install's auth secret from the OS keychain (desktop); removed from the env below
  version: PackageJson.parse(JSON.parse(readFileSync(new URL('../../../package.json', import.meta.url), 'utf8'))).version,
  build: BUILD,
  installDir: INSTALL_DIR,
  claudeHostBin: env.get('OPENHUT_CLAUDE').default('claude').asString(), // the Claude CLI the server runs itself for the seat sign-in
  claudeHostDownload: CLAUDE_URL && CLAUDE_SHA256 ? { url: CLAUDE_URL, sha256: CLAUDE_SHA256 } : undefined, // the image: the Claude CLI isn't in it, so the seat sign-in downloads this build once, checked by its sha256
  path: env.get('PATH').default('/usr/local/bin:/usr/bin:/bin').asString(), // the PATH host CLIs run with
  started: Math.floor(Date.now() / 1000),
  demoFailDelayMs: env.get('OPENHUT_DEMO_FAIL_DELAY_MS').default('0').asInt(), // the demo only: how long a known-down bot's turn waits before it fails, so the app's pending state shows
  durableInline: env.get('OPENHUT_DURABLE_INLINE').default('false').asBool(), // tests only: a durable task runs inside send(), once
  quietMs: 10_000, // how long a bot's gateway stays quiet before a restart for new access; tests shorten it
  adminToken: env.get('OPENHUT_ADMIN_TOKEN').asString(), // the first admin token, until one is rotated in; machine-to-machine calls like /api/idle use it
  maxTurns: env.get('OPENHUT_MAX_TURNS').default('3').asIntPositive(), // how many bot turns run at once on this install; the rest wait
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
