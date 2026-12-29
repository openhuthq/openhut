import { randomUUID } from 'node:crypto'
import * as z from 'zod/mini'
import { telemetryHostname } from '@openhut/common/telemetry.ts'
import { SeatWindow } from '@openhut/common/admin/admin.ts'
import { ProviderModel } from '@openhut/common/models/provider.ts'
import { db } from './db.ts'
import { orgScope } from './org-scope.ts'
import { emit } from './events.ts'
import { seal, unseal } from './secrets.ts'
import { config } from './config.ts'

export const GoogleClient = z.object({ id: z.string(), secret: z.string() })
const SignIn = z.object({ google: z.boolean(), password: z.boolean(), domains: z.array(z.string()) })
const Smtp = z.object({ host: z.string(), port: z.number(), user: z.string(), password: z.string(), from: z.string() })
const CodexTokens = z.object({ accessToken: z.string(), refreshToken: z.string() })
const AntigravityTokens = z.object({
  accessToken: z.string(),
  refreshToken: z.string(),
  expiry: z.string(),
  rawToken: z.string(),
  projectId: z.optional(z.string()),
  email: z.optional(z.string()),
})
export const GithubApp = z.object({
  id: z.number(), slug: z.string(), name: z.string(), owner: z.string(), ownerType: z.enum(['User', 'Organization']), ownerAvatar: z.string(),
  pem: z.string(), botId: z.number(), clientId: z.optional(z.string()), clientSecret: z.optional(z.string()),
})
const StoredCatalog = z.object({ at: z.string(), models: z.array(ProviderModel) })
const SeatLimits = z.object({ seatAt: z.nullable(z.string()), windows: z.array(SeatWindow) })
export type SeatLimits = z.infer<typeof SeatLimits>
const byOrg = new Map<string, Map<string, string>>()
async function load(): Promise<void> {
  byOrg.clear()
  for (const row of await orgScope.everywhere(() => db.selectFrom('setting').select(['org_id', 'name', 'value']).execute())) {
    if (!byOrg.has(row.org_id)) byOrg.set(row.org_id, new Map())
    byOrg.get(row.org_id)!.set(row.name, row.value)
  }
}
await load()
const mine = (): Map<string, string> => {
  const org = orgScope.current()
  if (!byOrg.has(org)) byOrg.set(org, new Map())
  return byOrg.get(org)!
}
const rows = {
  get: (name: string): string | undefined => mine().get(name),
  set: (name: string, value: string): void => { mine().set(name, value) },
  delete: (name: string): void => { mine().delete(name) },
}

export const settings = {
  reload: load,
  seatToken: (): string => {
    const sealed = rows.get('seat_token')
    return sealed ? unseal(sealed) : ''
  },
  setSeatToken: async (token: string) => {
    await write('seat_token', seal(token))
    await write('seat_at', new Date().toISOString())
  },
  seatAt: (): string | null => rows.get('seat_at') ?? null,
  formerDevices: (): string[] => z.safeParse(z.array(z.string()), JSON.parse(rows.get('former_devices') ?? '[]')).data ?? [],
  setFormerDevices: (devices: string[]) => write('former_devices', JSON.stringify(devices.slice(-20))),
  setSeatAt: (at: string) => write('seat_at', at),
  seatLimits: (): SeatLimits | undefined => z.safeParse(SeatLimits, JSON.parse(rows.get('seat_limits') ?? 'null')).data,
  setSeatLimits: (limits: SeatLimits) => write('seat_limits', JSON.stringify(limits)),
  codexTokens: (): CodexTokens | undefined => {
    const sealed = rows.get('codex_tokens')
    return sealed ? z.parse(CodexTokens, JSON.parse(unseal(sealed))) : undefined
  },
  setCodexTokens: async (tokens: CodexTokens) => {
    await write('codex_tokens', seal(JSON.stringify(tokens)))
    await write('codex_at', new Date().toISOString())
  },
  codexAt: (): string | null => rows.get('codex_at') ?? null,
  setCodexAt: (at: string) => write('codex_at', at),
  antigravityTokens: (): AntigravityTokens | undefined => {
    const sealed = rows.get('antigravity_tokens')
    return sealed ? z.parse(AntigravityTokens, JSON.parse(unseal(sealed))) : undefined
  },
  setAntigravityTokens: async (tokens: AntigravityTokens) => {
    await write('antigravity_tokens', seal(JSON.stringify(tokens)))
    await write('antigravity_at', new Date().toISOString())
  },
  antigravityAt: (): string | null => rows.get('antigravity_at') ?? null,
  setAntigravityAt: (at: string) => write('antigravity_at', at),
  providerKey: (provider: string): string => {
    const sealed = rows.get(`provider_key_${provider}`)
    return sealed ? unseal(sealed) : ''
  },
  setProviderKey: (provider: string, key: string) => write(`provider_key_${provider}`, seal(key)),
  providerBaseUrl: (provider: string): string => rows.get(`provider_base_${provider}`) ?? '',
  setProviderBaseUrl: (provider: string, url: string) => write(`provider_base_${provider}`, url),
  catalog: (provider: string): StoredCatalog | undefined => {
    const stored = rows.get(`provider_models_${provider}`)
    const parsed = z.safeParse(StoredCatalog, stored ? JSON.parse(stored) : undefined)
    return parsed.success ? parsed.data : undefined
  },
  setCatalog: (provider: string, catalog: StoredCatalog) => write(`provider_models_${provider}`, JSON.stringify(catalog)),
  forgetProvider: async (provider: string) => {
    const secret: Record<string, string[]> = { claude: ['seat_token', 'seat_at'], codex: ['codex_tokens', 'codex_at'], antigravity: ['antigravity_tokens', 'antigravity_at'] }
    for (const name of [...secret[provider] ?? [`provider_key_${provider}`], `provider_models_${provider}`]) await forget(name)
  },
  update: (): string | undefined => rows.get('update') || undefined,
  setUpdate: (record: string) => write('update', record),
  timeZone: (): string => rows.get('time_zone') || Intl.DateTimeFormat().resolvedOptions().timeZone,
  timeZoneSet: (): boolean => !!rows.get('time_zone'),
  setTimeZone: (zone: string) => write('time_zone', zone),
  access: (): string | undefined => rows.get('access'),
  signIns: (): Record<string, number> => z.safeParse(z.record(z.string(), z.number()), JSON.parse(rows.get('sign_ins') ?? '{}')).data ?? {},
  setSignIns: (pending: Record<string, number>) => write('sign_ins', JSON.stringify(pending)),
  googleClient: (): GoogleClient | undefined => {
    const sealed = rows.get('google_client')
    return sealed ? z.parse(GoogleClient, JSON.parse(unseal(sealed))) : undefined
  },
  setGoogleClient: (client: GoogleClient) => write('google_client', seal(JSON.stringify(client))),
  signIn: (): z.infer<typeof SignIn> => {
    const saved = rows.get('sign_in')
    if (saved) return z.parse(SignIn, JSON.parse(saved))
    return { google: rows.get('google_sign_in') === 'on' && !!rows.get('google_client'), password: true, domains: [] }
  },
  setSignIn: (value: z.infer<typeof SignIn>) => write('sign_in', JSON.stringify(value)),
  githubApp: (): GithubApp | undefined => {
    const sealed = rows.get('github_app')
    const shared = sealed ?? (config.githubOrg ? byOrg.get(config.githubOrg)?.get('github_app') : undefined)
    return shared ? z.parse(GithubApp, JSON.parse(unseal(shared))) : undefined
  },
  githubShared: (): boolean => !rows.get('github_app') && !!settings.githubApp(),
  githubInstalls: (): number[] => z.safeParse(z.array(z.number()), JSON.parse(rows.get('github_installs') ?? '[]')).data ?? [],
  addGithubInstall: (id: number) => write('github_installs', JSON.stringify([...new Set([...settings.githubInstalls(), id])])),
  setGithubApp: (app: GithubApp | null) => app ? write('github_app', seal(JSON.stringify(app))) : forget('github_app'),
  githubAsks: (): string[] => z.safeParse(z.array(z.string()), JSON.parse(rows.get('github_asks') ?? '[]')).data ?? [],
  setGithubAsks: (ids: string[]) => write('github_asks', JSON.stringify(ids.slice(-50))),
  smtp: (): Smtp | undefined => {
    const sealed = rows.get('smtp')
    return sealed ? z.parse(Smtp, JSON.parse(unseal(sealed))) : undefined
  },
  setSmtp: (smtp: Smtp) => write('smtp', seal(JSON.stringify(smtp))),
  address: (): string | undefined => rows.get('address') || undefined,
  setAddress: async (origin: string) => {
    if (rows.get('shared_hostname') && rows.get('shared_hostname') !== telemetryHostname(origin)) await forget('shared_hostname')
    await write('address', origin)
  },
  defaultModel: (): string | undefined => rows.get('default_model') || undefined,
  setDefaultModel: (model: string | null) => model ? write('default_model', model) : forget('default_model'),
  website: (): string | undefined => rows.get('website') || undefined,
  setWebsite: (url: string | null) => url ? write('website', url) : forget('website'),
  teamName: (): string | undefined => rows.get('team_name') || undefined,
  setTeamName: (name: string) => name ? write('team_name', name) : forget('team_name'),
  sharing: (): boolean => rows.get('share_events') === 'on',
  setSharing: async (on: boolean) => {
    if (!on && rows.get('shared_hostname')) await forget('shared_hostname')
    await write('share_events', on ? 'on' : 'off')
  },
  sharedHostname: (): string | undefined => {
    const host = rows.get('shared_hostname')
    return settings.sharing() && host && host === telemetryHostname(settings.address()) ? host : undefined
  },
  setSharedHostname: (host?: string) => host ? write('shared_hostname', host) : forget('shared_hostname'),
  modelSeen: (): boolean => rows.get('model_seen') === 'yes',
  setModelSeen: () => write('model_seen', 'yes'),
  messageSeen: (): boolean => rows.get('message_seen') === 'yes',
  setMessageSeen: () => write('message_seen', 'yes'),
  country: (): string | undefined => rows.get('country') || undefined,
  setCountry: (country: string) => write('country', country),
  githubFooter: (): boolean => rows.get('github_footer') !== 'off',
  setGithubFooter: (on: boolean) => write('github_footer', on ? 'on' : 'off'),
  adminToken: (): string | undefined => {
    const sealed = rows.get('admin_token')
    return sealed ? unseal(sealed) : undefined
  },
  setAdminToken: (token: string) => write('admin_token', seal(token)),
  cloudBootstrapped: (): boolean => rows.get('cloud_bootstrapped') === 'yes',
  setCloudBootstrapped: () => write('cloud_bootstrapped', 'yes'),
  voiceProvider: (): string | undefined => rows.get('voice_provider') || undefined,
  setVoiceProvider: (value: string) => write('voice_provider', value),
  async installId(): Promise<string> {
    if (!rows.get('install_id')) await write('install_id', randomUUID())
    return rows.get('install_id') ?? ''
  },
}

async function forget(name: string): Promise<void> {
  await db.deleteFrom('setting').where('name', '=', name).execute()
  rows.delete(name)
  emit({ name: 'setting.updated', target: { type: 'setting', id: name } })
}

async function write(name: string, value: string): Promise<void> {
  await db.insertInto('setting').values({ name, value })
    .onConflict((oc) => oc.column('name').doUpdateSet({ value })).execute()
  rows.set(name, value)
  emit({ name: 'setting.updated', target: { type: 'setting', id: name } })
}

export type GoogleClient = z.infer<typeof GoogleClient>
export type Smtp = z.infer<typeof Smtp>
export type CodexTokens = z.infer<typeof CodexTokens>
export type AntigravityTokens = z.infer<typeof AntigravityTokens>
export type StoredCatalog = z.infer<typeof StoredCatalog>

export type GithubApp = z.infer<typeof GithubApp>
