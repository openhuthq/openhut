import fs from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import git from 'isomorphic-git'
import web, { type GitHttpRequest } from 'isomorphic-git/http/web'
import { HttpError } from '../../server/platform/http-error.ts'
import { MAX_BYTES, MAX_FILES } from '../artifacts/service.ts'
import { APP_MB, cloudflareApi, Rejected, type AppFile, type Hosting } from './cloudflare.ts'
import { SERVER_FILE } from './server-code.ts'

export type Code = {
  remote?: string
  head?: string
  page?: string
  ver?: number
  next?: { head: string; page: string; ver: number }[]
  tried?: number
  draft?: number
  without?: number
  pushed?: string
  refused?: string
  deploys?: boolean
  folder?: boolean
}
type Entry = { path: string; type: string; hash: string; size?: number }
type Commit = {
  name: string
  title: string
  bot: string
  message: string
  html: string
  files?: AppFile[]
  head?: string
  before: (next: { remote: string; head: string; page: string }) => Promise<void>
}

const MAIN = 'refs/heads/main'
const PAGE = 'index.html'
const SITE = 'dist'
const AT_ONCE = 10
const KEY_SECONDS = 60 * 60
const ABSOLUTE = /\s(?:src|href)=["']?\/(?!\/)/i
const NOTHING = '0'.repeat(40)
const http = {
  request: (request: GitHttpRequest) => web.request({ ...request, fetchOptions: { redirect: 'error' }, signal: AbortSignal.timeout(20_000) }),
}
const missing = (error: unknown) => {
  if (error instanceof Rejected && error.upstream === 404) return undefined
  throw error
}
const readme = ({ title, bot }: { title: string; bot: string }) => `# ${title}

A team app made in OpenHut. ${bot} looks after it.

To change it, edit \`index.html\` and push to \`main\`. An admin then approves it in OpenHut. Or just ask ${bot}.

The whole app is \`index.html\`, up to ${APP_MB} MB, with its styles, scripts and images inside.
`

export function repos({ account, token }: Pick<Hosting, 'account' | 'token'>) {
  const api = cloudflareApi(token)
  const root = '/accounts/' + account + '/artifacts/namespaces/openhut'
  const at = (name: string) => root + '/repos/' + name
  const find = (name: string) => api<{ remote: string }>(at(name)).catch(missing)
  const open = async ({ name, title }: { name: string; title: string }) => (await find(name)) ?? (await api<{ remote: string }>(root + '/repos', 'POST', { name, description: title, default_branch: 'main' }))
  const writeKey = async (name: string, ttl: number) => (await api<{ plaintext: string }>(root + '/tokens', 'POST', { repo: name, scope: 'write', ttl })).plaintext

  const main = async (name: string) => {
    const found = await api<{ refs: { name: string; hash: string }[] }>(at(name) + '/refs?prefix=' + MAIN).catch(missing)
    return found?.refs.find((ref) => ref.name === MAIN)?.hash
  }

  async function filesIn({ name, commit }: { name: string; commit: string }): Promise<AppFile[] | string> {
    const { entries, truncated } = await api<{ entries: Entry[]; truncated?: boolean }>(at(name) + '/tree?recursive=true&limit=1000&path=' + SITE + '&ref=' + commit)
    const files = entries.filter((entry) => entry.type !== 'tree')
    const odd = files.find((file) => file.type !== 'blob' && file.type !== 'exec')
    if (odd) return `${SITE}/${odd.path} is a link, not a file. Put the file itself there.`
    if (truncated || files.length > MAX_FILES) return `${SITE} has more than ${MAX_FILES} files. An app holds at most ${MAX_FILES}.`
    if (files.reduce((sum, file) => sum + (file.size ?? 0), 0) > MAX_BYTES) return `${SITE} is over ${MAX_BYTES / 1024 / 1024} MB. Make it smaller.`
    const read: AppFile[] = []
    for (let at = 0; at < files.length; at += AT_ONCE) {
      read.push(...await Promise.all(files.slice(at, at + AT_ONCE).map(async ({ path }) => ({ path, body: await fileAt({ name, path: SITE + '/' + path, ref: commit }) }))))
    }
    const page = read.find((file) => file.path === PAGE)
    if (!page) return `${SITE} has no ${PAGE}. The app opens from it.`
    if (ABSOLUTE.test(page.body.toString())) return `${SITE}/${PAGE} loads files from “/”. Build with relative paths, like ./assets/app.js, so the draft opens in OpenHut too. In Vite, set base to './'.`
    return read
  }

  const fileAt = ({ name, path, ref }: { name: string; path: string; ref: string }) => api<Buffer>(at(name) + '/file?path=' + encodeURIComponent(path) + '&ref=' + ref)

  return {
    find,
    open,
    head: main,

    async key({ name, title }: { name: string; title: string }) {
      const { remote } = await open({ name, title })
      return { address: remote, key: await writeKey(name, KEY_SECONDS), expiresAt: new Date(Date.now() + KEY_SECONDS * 1000).toISOString() }
    },

    async built({ name, commit }: { name: string; commit: string }): Promise<{ files: AppFile[]; folder: boolean } | { refused: string }> {
      if (!(await api(at(name) + '/commit/' + commit).catch(missing))) return { refused: 'That commit isn’t in the app’s Git repo. Push it to main first, then deploy its full hash.' }
      const listing = await api<{ entries: Entry[] }>(at(name) + '/tree?ref=' + commit)
      const has = (path: string) => listing.entries.find((entry) => entry.path === path)
      if (has(SITE)?.type === 'tree') {
        const files = await filesIn({ name, commit })
        return typeof files === 'string' ? { refused: files } : { files, folder: true }
      }
      if (has('package.json')) return { refused: `That commit has no ${SITE} folder. Build the app and commit ${SITE} too: take it out of .gitignore.` }
      if (has(SERVER_FILE)) return { refused: `Put ${SERVER_FILE} in ${SITE}, beside ${PAGE}.` }
      const page = await this.read({ name, head: commit, alone: false })
      return 'refused' in page ? page : { files: [{ path: PAGE, body: Buffer.from(page.html) }], folder: false }
    },

    async pushes() {
      const list = await api<{ name: string; last_push_at: string | null }[]>(root + '/repos?limit=200&sort=last_push_at&direction=desc').catch(missing)
      return new Map((list ?? []).map((repo) => [repo.name, repo.last_push_at ?? undefined]))
    },

    async read({ name, head, alone = true }: { name: string; head: string; alone?: boolean }): Promise<{ html: string; page: string } | { refused: string }> {
      const { entries } = await api<{ entries: Entry[] }>(at(name) + '/tree?ref=' + head)
      const page = entries.find((file) => file.path === PAGE && (file.type === 'blob' || file.type === 'exec'))
      if (!page) return { refused: 'Git has no index.html. Put it back and push again.' }
      const extra = entries.find((file) => file.path !== PAGE && file.path !== 'README.md')
      if (alone && extra) return { refused: 'An app is one index.html. Remove ' + extra.path.slice(0, 60) + ' from Git and push again.' }
      const bytes = await fileAt({ name, path: PAGE, ref: head })
      const html = bytes.toString()
      if (bytes.length > APP_MB * 1024 * 1024) return { refused: `index.html in Git is over ${APP_MB} MB. Make it smaller and push again.` }
      if (!html.trim()) return { refused: 'index.html in Git is empty. Put the app back and push again.' }
      if (html.includes('\0') || !Buffer.from(html).equals(bytes)) return { refused: 'index.html in Git isn’t plain text. Save it as UTF-8 and push again.' }
      return { html, page: page.hash }
    },

    async commit({ name, title, bot, message, html, files: site, head: last, before }: Commit) {
      const { remote } = await open({ name, title })
      const head = (await main(name)) && last
      const gitdir = await fs.promises.mkdtemp(join(tmpdir(), 'openhut-git-'))
      const local = { fs, gitdir }
      const origin = { ...local, http, url: remote, headers: { Authorization: 'Bearer ' + await writeKey(name, 600) } }
      const file = async (path: string, body: Buffer) => ({ path, mode: '100644', type: 'blob' as const, oid: await git.writeBlob({ ...local, blob: body }) })
      const folder = async (path: string, inside: AppFile[]): Promise<{ path: string; mode: string; type: 'tree'; oid: string }> => {
        const names = [...new Set(inside.map((each) => each.path.split('/')[0]!))]
        const tree = await Promise.all(names.map((each) => {
          const alone = inside.find((one) => one.path === each)
          if (alone) return file(each, alone.body)
          return folder(each, inside.filter((one) => one.path.startsWith(each + '/')).map((one) => ({ ...one, path: one.path.slice(each.length + 1) })))
        }))
        return { path, mode: '040000', type: 'tree', oid: await git.writeTree({ ...local, tree }) }
      }
      try {
        await git.init({ ...local, bare: true, defaultBranch: 'main' })
        if (head) await git.fetch({ ...origin, ref: 'main', singleBranch: true, depth: 1 })
        const files = head ? (await git.readTree({ ...local, oid: head })).tree : [await file('README.md', Buffer.from(readme({ title, bot })))]
        const page = site ? await folder(SITE, site) : await file(PAGE, Buffer.from(html))
        if (files.some((entry) => entry.path === page.path && entry.oid === page.oid)) return { remote, head, page: page.oid }
        const commit = await git.commit({
          ...local,
          ref: MAIN,
          message,
          author: { name: bot.replace(/[<>\n]/g, ' ').trim() || 'OpenHut', email: 'no-reply@openhut.dev' },
          tree: await git.writeTree({ ...local, tree: [...files.filter((entry) => entry.path !== page.path), page] }),
          parent: head ? [head] : [],
        })
        const next = { remote, head: commit, page: page.oid }
        await git.push({
          ...origin,
          ref: 'main',
          remoteRef: MAIN,
          onPrePush: async ({ remoteRef }) => {
            if (remoteRef.oid !== (head ?? NOTHING)) return false
            await before(next)
            return true
          },
        })
        return next
      } catch (error) {
        throw error instanceof HttpError ? error : new HttpError(424, 'Git did not take the code (' + (error as Error).name + ').')
      } finally {
        await fs.promises.rm(gitdir, { recursive: true, force: true })
      }
    },
  }
}
