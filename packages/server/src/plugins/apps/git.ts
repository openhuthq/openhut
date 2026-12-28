import fs from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import git from 'isomorphic-git'
import web, { type GitHttpRequest } from 'isomorphic-git/http/web'
import { HttpError } from '../../server/platform/http-error.ts'
import { APP_MB, cloudflareApi, Rejected, type Hosting } from './cloudflare.ts'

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
}
type Commit = {
  name: string
  title: string
  bot: string
  message: string
  html: string
  head?: string
  before: (next: { remote: string; head: string; page: string }) => Promise<void>
}

const MAIN = 'refs/heads/main'
const PAGE = 'index.html'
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

  const main = async (name: string) => {
    const found = await api<{ refs: { name: string; hash: string }[] }>(at(name) + '/refs?prefix=' + MAIN).catch(missing)
    return found?.refs.find((ref) => ref.name === MAIN)?.hash
  }

  return {
    find,
    head: main,

    async pushes() {
      const list = await api<{ name: string; last_push_at: string | null }[]>(root + '/repos?limit=200&sort=last_push_at&direction=desc').catch(missing)
      return new Map((list ?? []).map((repo) => [repo.name, repo.last_push_at ?? undefined]))
    },

    async read({ name, head }: { name: string; head: string }): Promise<{ html: string; page: string } | { refused: string }> {
      const { entries } = await api<{ entries: { path: string; type: string; hash: string }[] }>(at(name) + '/tree?ref=' + head)
      const page = entries.find((file) => file.path === PAGE && (file.type === 'blob' || file.type === 'exec'))
      if (!page) return { refused: 'Git has no index.html. Put it back and push again.' }
      const extra = entries.find((file) => file.path !== PAGE && file.path !== 'README.md')
      if (extra) return { refused: 'An app is one index.html. Remove ' + extra.path.slice(0, 60) + ' from Git and push again.' }
      const bytes = await api<Buffer>(at(name) + '/file?path=' + PAGE + '&ref=' + head)
      const html = bytes.toString()
      if (bytes.length > APP_MB * 1024 * 1024) return { refused: `index.html in Git is over ${APP_MB} MB. Make it smaller and push again.` }
      if (!html.trim()) return { refused: 'index.html in Git is empty. Put the app back and push again.' }
      if (html.includes('\0') || !Buffer.from(html).equals(bytes)) return { refused: 'index.html in Git isn’t plain text. Save it as UTF-8 and push again.' }
      return { html, page: page.hash }
    },

    async commit({ name, title, bot, message, html, head: last, before }: Commit) {
      const { remote } = (await find(name)) ?? (await api<{ remote: string }>(root + '/repos', 'POST', { name, description: title, default_branch: 'main' }))
      const head = (await main(name)) && last
      const { plaintext } = await api<{ plaintext: string }>(root + '/tokens', 'POST', { repo: name, scope: 'write', ttl: 600 })
      const gitdir = await fs.promises.mkdtemp(join(tmpdir(), 'openhut-git-'))
      const local = { fs, gitdir }
      const origin = { ...local, http, url: remote, headers: { Authorization: 'Bearer ' + plaintext } }
      const file = async (path: string, text: string) => ({ path, mode: '100644', type: 'blob' as const, oid: await git.writeBlob({ ...local, blob: Buffer.from(text) }) })
      try {
        await git.init({ ...local, bare: true, defaultBranch: 'main' })
        if (head) await git.fetch({ ...origin, ref: 'main', singleBranch: true, depth: 1 })
        const files = head ? (await git.readTree({ ...local, oid: head })).tree : [await file('README.md', readme({ title, bot }))]
        const page = await file(PAGE, html)
        if (files.some((entry) => entry.path === PAGE && entry.oid === page.oid)) return { remote, head, page: page.oid }
        const commit = await git.commit({
          ...local,
          ref: MAIN,
          message,
          author: { name: bot.replace(/[<>\n]/g, ' ').trim() || 'OpenHut', email: 'no-reply@openhut.dev' },
          tree: await git.writeTree({ ...local, tree: [...files.filter((entry) => entry.path !== PAGE), page] }),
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
