import { HttpError } from '../../server/platform/http-error.ts'
import { seal, unseal } from '../../server/platform/secrets.ts'
import { Rejected, type AppFile, type cloudflareApi } from './cloudflare.ts'

export const SERVER_FILE = '_server.js'
export type ServerCode = { running?: boolean; keys: string[]; token?: { id: string; client: string; secret: string } }
export type AppCall = { method: string; path: string; body?: unknown }
type Script = { api: ReturnType<typeof cloudflareApi>; root: string; app: string; state: ServerCode; save: () => Promise<void> }

const OBJECT = 'App'
const DAMAGED = 10021
const MAX_ANSWER = 50_000
const ENTRY = `export { ${OBJECT} } from './${SERVER_FILE}'\nexport default { fetch: () => new Response('Offline', { status: 403 }) }`
const STOPPED = `import { DurableObject } from 'cloudflare:workers'
export class ${OBJECT} extends DurableObject {
  fetch() { return new Response('Offline', { status: 503 }) }
  alarm() {}
}`
const EXPORTS = new RegExp(`export\\s*(?:class\\s+${OBJECT}\\b|\\{[^}]*\\b${OBJECT}\\b)`)

export function serverIn(files: AppFile[]): string | undefined {
  const source = files.find((file) => file.path === SERVER_FILE)?.body.toString()
  if (source === undefined) return
  if (!EXPORTS.test(source)) throw new HttpError(400, `${SERVER_FILE} must export a class called ${OBJECT} that extends DurableObject.`)
  return source
}

export function serverCode({ api, root, app, state, save }: Script) {
  const name = app + '-server'
  const path = root + '/workers/scripts/' + name

  async function upload(source: string) {
    const form = new FormData()
    form.set('metadata', JSON.stringify({
      main_module: 'index.js',
      compatibility_date: '2026-06-01',
      exports: { [OBJECT]: { type: 'durable-object', storage: 'sqlite' } },
      keep_bindings: ['secret_text'],
    }))
    for (const [file, code] of [['index.js', ENTRY], [SERVER_FILE, source]] as const) form.set(file, new Blob([code], { type: 'application/javascript+module' }), file)
    await api(path, 'PUT', form).catch((error) => {
      if (!(error instanceof Rejected) || error.code !== DAMAGED) throw error
      throw new HttpError(400, `Cloudflare couldn’t start ${SERVER_FILE}. It must be one file that imports only from cloudflare: and exports a class called ${OBJECT}.`)
    })
    const address = await api<{ enabled: boolean; previews_enabled: boolean }>(path + '/subdomain', 'POST', { enabled: false, previews_enabled: false })
    if (address.enabled !== false || address.previews_enabled !== false) throw new HttpError(424, 'This app’s server code still has a public address in Cloudflare. Try again.')
  }

  async function botToken() {
    if (state.token) return state.token
    const made = await api<{ id: string; client_id: string; client_secret: string }>(root + '/access/service_tokens', 'POST', { name: app + '-bot', duration: 'forever' }).catch((error) => {
      if (error instanceof Rejected && [401, 403].includes(error.upstream)) return undefined
      throw error
    })
    if (!made) return
    state.token = { id: made.id, client: made.client_id, secret: seal(made.client_secret) }
    await save()
    return state.token
  }

  return {
    async deploy(source: string) {
      await upload(source)
      state.running = true
      await save()
      const token = await botToken()
      return {
        binding: { type: 'durable_object_namespace', name: 'APP', class_name: OBJECT, script_name: name },
        bot: token?.client,
        policies: token ? [{ name: app + '-bot', decision: 'non_identity', precedence: 2, include: [{ service_token: { token_id: token.id } }] }] : [],
      }
    },

    async setKey({ key, value }: { key: string; value: string }) {
      if (!state.running) await upload(STOPPED)
      await api(path + '/secrets', 'PUT', { name: key, text: value, type: 'secret_text' })
      state.keys = [...new Set([...state.keys, key])].sort()
      await save()
    },

    async stop() {
      await upload(STOPPED)
      for (const { name: key } of await api<{ name: string }[]>(path + '/secrets')) await api(path + '/secrets/' + key, 'DELETE')
      state.running = false
      state.keys = []
      await save()
    },
  }
}

export async function callApp({ host, token, method, path, body }: AppCall & { host: string; token: ServerCode['token'] }): Promise<{ status: number; text: string }> {
  if (!token) throw new HttpError(409, 'Bots can’t use this app yet. An admin reconnects Cloudflare under Apps, then publishes the app again.')
  const response = await fetch('https://' + host + '/api/app' + path, {
    method,
    redirect: 'manual',
    signal: AbortSignal.timeout(30_000),
    headers: { 'CF-Access-Client-Id': token.client, 'CF-Access-Client-Secret': unseal(token.secret), ...(body !== undefined && { 'Content-Type': 'application/json' }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  }).catch(() => {
    throw new HttpError(424, 'The app didn’t answer. Read it again before you repeat a change.')
  })
  if (!response.headers.has('x-openhut-app')) throw new HttpError(409, 'The app turned the bot away. An admin publishes the app again to fix it.')
  const text = await response.text()
  return { status: response.status, text: text.length > MAX_ANSWER ? text.slice(0, MAX_ANSWER) + '\n[Cut. Ask the app for less.]' : text }
}
