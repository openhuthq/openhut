import { execFile, spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { constants, mkdtempSync } from 'node:fs'
import { access, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import * as z from 'zod/mini'
import type { AntigravitySignIn } from '@openhut/common/admin/admin.ts'
import { config } from '../../platform/config.ts'
import { log } from '../../platform/events.ts'
import { HttpError, messageOf } from '../../platform/http-error.ts'
import { orgScope } from '../../platform/org-scope.ts'
import { newToken } from '../../platform/secrets.ts'
import { settings } from '../../platform/settings.ts'
import { connectionRecords } from '../../../plugins/connections/connection-records.ts'
import { listed, type ListedModel } from '../../../plugins/models/providers/shared.ts'

const execFileAsync = promisify(execFile)

const OPEN_MS = 10 * 60_000
const PROMPT_MS = 30_000
const COMPLETE_MS = 60_000
const REFRESH_CLI_MS = 30_000
const TIMEOUT_MS = 20_000
const REFRESH_EARLY_MS = 2 * 60_000
const REFRESH_BG_MS = 10 * 60_000
const FALLBACK_API = 'https://cloudcode-pa.googleapis.com'
const MAX_OPEN = 10
const MAX_URL_LEN = 4096
const REDIRECT_URI = 'https://antigravity.google/oauth-callback'
const URL_IN_TEXT = /https:\/\/accounts\.google\.com\/o\/oauth2\/auth\?[^\s"'<>]+/
const CODE_ONLY = /^[\w./~-]{1,2048}$/
const NON_CHAT = /\b(embed|embedding|imagen|veo|tts|whisper|audio-only|image-gen|flash-image)\b/i

const TokenFields = z.looseObject({
  access_token: z.string(),
  refresh_token: z.string(),
  expiry: z.optional(z.union([z.string(), z.number()])),
  id_token_email: z.optional(z.string()),
})

const WrappedTokenFile = z.looseObject({
  token: TokenFields,
  id_token_email: z.optional(z.string()),
})

const Stored = z.object({
  accessToken: z.string(),
  refreshToken: z.string(),
  expiry: z.string(),
  rawToken: z.string(),
  projectId: z.optional(z.string()),
  email: z.optional(z.string()),
})

const CodeAssist = z.looseObject({
  cloudaicompanionProject: z.optional(z.union([z.string(), z.object({ id: z.string() })])),
})

const AvailableModel = z.looseObject({
  displayName: z.optional(z.string()),
  maxTokens: z.optional(z.number()),
  inputTokenLimit: z.optional(z.number()),
  isInternal: z.optional(z.boolean()),
  recommended: z.optional(z.boolean()),
})

const AvailableModels = z.looseObject({
  models: z.optional(z.record(z.string(), AvailableModel)),
})

export const ANTIGRAVITY_FALLBACK_MODELS: ListedModel[] = [
  listed('gemini-3.1-pro', { name: 'Gemini 3.1 Pro', note: 'Most capable', contextLength: 1_000_000 }),
  listed('gemini-3-flash-preview', { name: 'Gemini 3 Flash', note: 'Fast and capable', contextLength: 1_000_000 }),
  listed('gemini-2.5-pro', { name: 'Gemini 2.5 Pro', contextLength: 1_000_000 }),
  listed('gemini-2.5-flash', { name: 'Gemini 2.5 Flash', contextLength: 1_000_000 }),
  listed('claude-opus-4-6', { name: 'Claude Opus 4.6', contextLength: 200_000 }),
  listed('claude-sonnet-4-6', { name: 'Claude Sonnet 4.6', contextLength: 200_000 }),
]

type PendingAuth = { authorizationUrl: string; redirectUri: string; state: string }
type OpenSignIn = { id: string; org: string | undefined; proc: ChildProcessWithoutNullStreams; dir: string; out: string; pending: PendingAuth; completing: boolean }
export type AntigravitySecret = {
  accessToken: string
  refreshToken: string
  expiry: string
  rawToken: string
  projectId?: string
  email?: string
  at: string
}

const open = new Map<string, OpenSignIn>()
const refreshing = new Map<string, Promise<string>>()

export function parseAntigravityAuthUrl(raw: string): PendingAuth | undefined {
  if (raw.length > MAX_URL_LEN || /\s/.test(raw)) return undefined
  let parsed: URL
  try { parsed = new URL(raw) } catch { return undefined }
  if (parsed.origin !== 'https://accounts.google.com' || parsed.pathname !== '/o/oauth2/auth') return undefined
  if (parsed.username || parsed.password || parsed.hash) return undefined
  const states = parsed.searchParams.getAll('state')
  const redirects = parsed.searchParams.getAll('redirect_uri')
  const types = parsed.searchParams.getAll('response_type')
  if (states.length !== 1 || redirects.length !== 1 || types.length !== 1) return undefined
  const state = states[0] ?? ''
  const redirectUri = redirects[0] ?? ''
  if (types[0] !== 'code' || !state || state.length > 512 || /\s/.test(state)) return undefined
  if (redirectUri !== REDIRECT_URI) return undefined
  return { authorizationUrl: raw, redirectUri, state }
}

export function parseAntigravityLoginResponse({ pending, input }: { pending: PendingAuth; input: string }): string | undefined {
  const trimmed = input.trim()
  if (CODE_ONLY.test(trimmed)) return trimmed
  if (trimmed.length > MAX_URL_LEN || /\s/.test(trimmed)) return undefined
  let parsed: URL
  try { parsed = new URL(trimmed) } catch { return undefined }
  if (`${parsed.origin}${parsed.pathname}` !== pending.redirectUri) return undefined
  if (parsed.username || parsed.password) return undefined
  const states = parsed.searchParams.getAll('state')
  const codes = parsed.searchParams.getAll('code')
  if (states.length !== 1 || states[0] !== pending.state || codes.length !== 1 || !codes[0]) return undefined
  return trimmed
}

export function extractAuthUrl(output: string): PendingAuth | undefined {
  const match = URL_IN_TEXT.exec(plain(output))
  return match ? parseAntigravityAuthUrl(match[0]) : undefined
}

export function parseAntigravityTokenFile(raw: string): Omit<AntigravitySecret, 'projectId' | 'at'> | undefined {
  let json: unknown
  try { json = JSON.parse(raw) } catch { return undefined }
  const wrapped = z.safeParse(WrappedTokenFile, json)
  if (wrapped.success) {
    const { token, id_token_email } = wrapped.data
    if (!token.access_token || !token.refresh_token) return undefined
    const email = id_token_email ?? token.id_token_email
    return { accessToken: token.access_token, refreshToken: token.refresh_token, expiry: normalizeExpiry(token.expiry), rawToken: raw, ...(email && { email }) }
  }
  const flat = z.safeParse(TokenFields, json)
  if (!flat.success || !flat.data.access_token || !flat.data.refresh_token) return undefined
  const { access_token, refresh_token, expiry, id_token_email } = flat.data
  return { accessToken: access_token, refreshToken: refresh_token, expiry: normalizeExpiry(expiry), rawToken: raw, ...(id_token_email && { email: id_token_email }) }
}

export async function antigravityHost(): Promise<string> {
  if (config.antigravityHostBin) return config.antigravityHostBin
  const onPath = await findOnPath('antigravity')
  if (onPath) return onPath
  throw new HttpError(503, 'Antigravity isn\'t installed on this computer.')
}

export const antigravitySignIn = {
  async start(): Promise<AntigravitySignIn> {
    const bin = await antigravityHost()
    const dir = mkdtempSync(join(tmpdir(), 'openhut-antigravity-'))
    const env = cliEnv({ home: dir, geminiHome: join(dir, '.gemini') })
    const proc = spawn(bin, ['acp', '--login'], { cwd: dir, env })
    for (const id of [...open.keys()].slice(0, Math.max(0, open.size - MAX_OPEN + 1))) closeSignIn(id)
    const signIn: OpenSignIn = { id: newToken('agi'), org: orgScope.maybe(), proc, dir, out: '', pending: { authorizationUrl: '', redirectUri: REDIRECT_URI, state: '' }, completing: false }
    proc.stdout.on('data', (chunk: Buffer) => { signIn.out += chunk.toString('utf8') })
    proc.stderr.on('data', (chunk: Buffer) => { signIn.out += chunk.toString('utf8') })
    proc.on('exit', () => { if (!signIn.completing) closeSignIn(signIn.id) })
    proc.on('error', (error) => {
      signIn.out += `\n${error.message}`
      if (!signIn.completing) closeSignIn(signIn.id)
    })
    open.set(signIn.id, signIn)
    setTimeout(() => { if (!signIn.completing) closeSignIn(signIn.id) }, OPEN_MS).unref()
    const pending = await waitFor({ signIn, ms: PROMPT_MS, find: (out) => extractAuthUrl(out) })
    if (!pending) {
      log.warn({ event: 'antigravity.sign_in_failed', step: 'link', output: plain(signIn.out).slice(-500) })
      closeSignIn(signIn.id)
      throw new HttpError(503, 'Couldn\'t start the Antigravity sign-in. Try again in a minute.')
    }
    signIn.pending = pending
    return { id: signIn.id, object: 'antigravity_sign_in', status: 'open', url: pending.authorizationUrl }
  },

  async complete({ id, code }: { id: string; code: string }): Promise<AntigravitySecret> {
    const signIn = open.get(id)
    if (!signIn || signIn.org !== orgScope.maybe() || signIn.completing) throw new HttpError(404, 'That sign-in timed out. Close this window and press Sign in again.')
    const accepted = parseAntigravityLoginResponse({ pending: signIn.pending, input: code })
    if (!accepted) throw new HttpError(400, 'Paste the code from the Antigravity page, or that page\'s full URL.', { param: 'code' })
    signIn.completing = true
    let exitCode: number | null
    let raw: string | undefined
    let tail: string
    try {
      const exited = waitExit({ proc: signIn.proc, ms: COMPLETE_MS })
      signIn.proc.stdin.write(`${accepted}\n`)
      signIn.proc.stdin.end()
      exitCode = await exited
      raw = await readTokenFromDir(signIn.dir)
      tail = plain(signIn.out).slice(-1000)
    } finally {
      closeSignIn(signIn.id)
    }
    if (exitCode !== 0 || !raw) {
      log.warn({ event: 'antigravity.sign_in_failed', step: 'code', exitCode, output: tail })
      throw new HttpError(400, 'Google didn\'t accept that code. Start the sign-in again.', { param: 'code' })
    }
    const parsed = parseAntigravityTokenFile(raw)
    if (!parsed) {
      log.warn({ event: 'antigravity.sign_in_failed', step: 'token_parse' })
      throw new HttpError(502, 'Antigravity returned credentials OpenHut can\'t read. Try again.')
    }
    const projectId = await antigravity.loadProject(parsed.accessToken).catch(() => undefined)
    log.info({ event: 'antigravity.signed_in' })
    return { ...parsed, ...(projectId && { projectId }), at: new Date().toISOString() }
  },
}

export const antigravity = {
  async accessToken(): Promise<string> {
    const stored = settings.antigravityTokens()
    if (!stored) throw new HttpError(409, 'Antigravity isn\'t signed in on this computer. Sign in under Settings › Models.')
    const key = orgScope.maybe() ?? 'local'
    const existing = refreshing.get(key)
    const remaining = Date.parse(stored.expiry) - Date.now()
    if (Number.isFinite(remaining) && remaining > REFRESH_EARLY_MS) {
      if (remaining < REFRESH_BG_MS && !existing) {
        const task = refreshToken().catch((err: unknown) => {
          log.warn({ event: 'antigravity.background_refresh_failed', error: messageOf(err) })
          return stored.accessToken
        }).finally(() => { refreshing.delete(key) })
        refreshing.set(key, task)
      }
      return stored.accessToken
    }
    if (existing) return existing
    const task = refreshToken().finally(() => { refreshing.delete(key) })
    refreshing.set(key, task)
    return task
  },

  projectId(): string | undefined {
    return settings.antigravityTokens()?.projectId
  },

  async loadProject(accessToken: string): Promise<string | undefined> {
    const res = await postApi({
      path: '/v1internal:loadCodeAssist',
      accessToken,
      body: { metadata: { ideType: 'IDE_UNSPECIFIED', platform: 'PLATFORM_UNSPECIFIED', pluginType: 'GEMINI' } },
      event: 'antigravity.load_project_failed',
    })
    if (!res?.ok) return undefined
    const body = await res.json().catch(() => undefined)
    const parsed = z.safeParse(CodeAssist, body)
    if (!parsed.success || !parsed.data.cloudaicompanionProject) return undefined
    const project = parsed.data.cloudaicompanionProject
    return typeof project === 'string' ? project : project.id
  },

  async listModels(): Promise<ListedModel[]> {
    const accessToken = await antigravity.accessToken()
    const projectId = antigravity.projectId() ?? await antigravity.loadProject(accessToken).catch(() => undefined)
    const res = await postApi({
      path: '/v1internal:fetchAvailableModels',
      accessToken,
      body: projectId ? { project: projectId } : {},
      event: 'antigravity.models_unreachable',
    })
    if (!res) return ANTIGRAVITY_FALLBACK_MODELS
    if (res.status === 401 || res.status === 403) throw new HttpError(409, 'Google signed you out of Antigravity. Sign in again under Settings › Models.')
    if (!res.ok) return ANTIGRAVITY_FALLBACK_MODELS
    const body = await res.json().catch(() => undefined)
    const parsed = z.safeParse(AvailableModels, body)
    if (!parsed.success || !parsed.data.models) return ANTIGRAVITY_FALLBACK_MODELS
    const models = Object.entries(parsed.data.models)
      .filter(([id, info]) => !info.isInternal && !NON_CHAT.test(id))
      .sort((a, b) => Number(Boolean(b[1].recommended)) - Number(Boolean(a[1].recommended)))
      .map(([id, info]) => listed(id, {
        name: info.displayName?.trim() || formatModelName(id),
        contextLength: info.inputTokenLimit ?? info.maxTokens ?? null,
      }))
    return models.length ? models : ANTIGRAVITY_FALLBACK_MODELS
  },
}

async function postApi({ path, accessToken, body, event }: { path: string; accessToken: string; body: object; event: string }): Promise<Response | undefined> {
  const endpoints = config.antigravityApi === FALLBACK_API || !config.antigravityApi.startsWith('https://')
    ? [config.antigravityApi]
    : [config.antigravityApi, FALLBACK_API]
  const json = JSON.stringify(body)
  let last: Response | undefined
  for (const base of endpoints) {
    const res = await fetch(`${base.replace(/\/$/, '')}${path}`, {
      method: 'POST',
      headers: apiHeaders(accessToken),
      body: json,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    }).catch((err: unknown) => {
      log.warn({ event, error: messageOf(err) })
      return undefined
    })
    if (!res) continue
    last = res
    if (res.ok || res.status < 500) return res
  }
  return last
}

async function refreshToken(): Promise<string> {
  const secret = await connectionRecords.refresh({
    id: connectionRecords.providerId('antigravity'),
    renew: async (latest) => {
      const stored = z.parse(Stored, latest)
      const renewed = await refreshViaCli(stored.rawToken)
      const projectId = stored.projectId ?? await antigravity.loadProject(renewed.accessToken).catch(() => undefined)
      return { ...renewed, ...(projectId && { projectId }), at: new Date().toISOString() }
    },
  })
  return z.parse(Stored, secret).accessToken
}

async function refreshViaCli(rawToken: string): Promise<Omit<AntigravitySecret, 'projectId' | 'at'>> {
  const bin = await antigravityHost()
  const dir = mkdtempSync(join(tmpdir(), 'openhut-ag-refresh-'))
  try {
    const cliDir = join(dir, '.gemini', 'antigravity-cli')
    const tokenPath = join(cliDir, 'antigravity-oauth-token')
    await mkdir(cliDir, { recursive: true, mode: 0o700 })
    await writeFile(tokenPath, rawToken, { mode: 0o600 })
    const env = cliEnv({ home: dir, geminiHome: join(dir, '.gemini') })
    const result = await execFileAsync(bin, ['usage', '--json'], { cwd: dir, env, timeout: REFRESH_CLI_MS })
      .then(() => ({ ok: true as const, stderr: '' }))
      .catch((err: { stderr?: string; message?: string }) => ({ ok: false as const, stderr: String(err.stderr ?? err.message ?? '') }))
    const updated = await readFile(tokenPath, 'utf8').catch(() => '')
    const parsed = parseAntigravityTokenFile(updated)
    if (parsed && Date.parse(parsed.expiry) > Date.now() + 60_000) return parsed
    if (/please sign in|unauthenticated|invalid_grant/i.test(result.stderr)) {
      throw new HttpError(409, 'Google signed you out of Antigravity. Sign in again under Settings › Models.')
    }
    throw new HttpError(502, 'Antigravity couldn\'t refresh your Google session. Try again in a minute.')
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
}

async function findOnPath(name: string): Promise<string | undefined> {
  const dirs = new Set([...config.path.split(':').filter(Boolean), '/usr/local/bin'])
  for (const part of dirs) {
    const full = join(part, name)
    if (await isExecutable(full)) return full
  }
  return undefined
}

async function findFileNamed({ dir, name }: { dir: string; name: string }): Promise<string | undefined> {
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => [])
  for (const entry of entries) {
    const full = join(dir, entry.name)
    if (entry.isFile() && entry.name === name) return full
    if (entry.isDirectory()) {
      const nested = await findFileNamed({ dir: full, name })
      if (nested) return nested
    }
  }
  return undefined
}

async function isExecutable(path: string): Promise<boolean> {
  return access(path, constants.X_OK).then(() => true, () => false)
}

function cliEnv({ home, geminiHome }: { home: string; geminiHome: string }): Record<string, string> {
  return {
    PATH: config.path,
    HOME: home,
    GEMINI_HOME: geminiHome,
    AGY_ACP_FORCE_FILE_STORAGE: '1',
    AGY_CLI_DISABLE_AUTO_UPDATE: 'true',
    SSH_CONNECTION: '127.0.0.1 0 127.0.0.1 0',
  }
}

function apiHeaders(accessToken: string): Record<string, string> {
  return {
    authorization: `Bearer ${accessToken}`,
    'content-type': 'application/json',
    'user-agent': 'antigravity/1.6.1',
    'x-goog-api-client': 'google-cloud-sdk vscode_cloudshelleditor/0.1',
    'x-request-id': `openhut-${randomUUID()}`,
  }
}

function normalizeExpiry(value: string | number | undefined): string {
  if (typeof value === 'number' && Number.isFinite(value)) {
    const ms = value < 1e12 ? value * 1000 : value
    return new Date(ms).toISOString()
  }
  if (typeof value === 'string' && Number.isFinite(Date.parse(value))) return new Date(value).toISOString()
  return new Date(Date.now() + 55 * 60_000).toISOString()
}

function formatModelName(id: string): string {
  return id.split('-').map((part) => part ? `${part[0]!.toUpperCase()}${part.slice(1)}` : '').join(' ')
}

async function readTokenFromDir(dir: string): Promise<string | undefined> {
  const path = await findFileNamed({ dir, name: 'antigravity-oauth-token' })
  if (!path) return undefined
  const text = await readFile(path, 'utf8').catch(() => undefined)
  return text?.trim() ? text : undefined
}

const plain = (out: string): string => out.replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, '').replace(/\x1b\[[0-9;?<>=]*[ -/]*[@-~]/g, '').replace(/\r/g, '')

function waitFor<T>({ signIn, ms, find }: { signIn: OpenSignIn; ms: number; find: (out: string) => T | undefined }): Promise<T | undefined> {
  return new Promise((resolve) => {
    const check = () => {
      const found = find(signIn.out)
      if (found) done(found)
    }
    const done = (value: T | undefined) => {
      clearTimeout(timer)
      signIn.proc.stdout.off('data', check)
      signIn.proc.stderr.off('data', check)
      signIn.proc.off('exit', exited)
      signIn.proc.off('error', exited)
      resolve(value)
    }
    const exited = () => done(find(signIn.out))
    const timer = setTimeout(() => done(undefined), ms)
    signIn.proc.stdout.on('data', check)
    signIn.proc.stderr.on('data', check)
    signIn.proc.on('exit', exited)
    signIn.proc.on('error', exited)
    check()
  })
}

function waitExit({ proc, ms }: { proc: ChildProcessWithoutNullStreams; ms: number }): Promise<number | null> {
  if (proc.exitCode !== null) return Promise.resolve(proc.exitCode)
  return new Promise((resolve) => {
    const done = (code: number | null) => {
      clearTimeout(timer)
      proc.off('exit', done)
      proc.off('error', onError)
      resolve(code)
    }
    const onError = () => done(null)
    const timer = setTimeout(() => done(null), ms)
    proc.on('exit', done)
    proc.on('error', onError)
  })
}

function closeSignIn(id: string): void {
  const signIn = open.get(id)
  if (!signIn) return
  open.delete(id)
  signIn.proc.kill()
  rm(signIn.dir, { recursive: true, force: true, maxRetries: 20 }).catch((error: Error) => log.warn({ event: 'antigravity.cleanup_failed', error: error.message }))
}
