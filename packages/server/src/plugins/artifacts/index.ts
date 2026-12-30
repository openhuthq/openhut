import { readFileSync } from 'node:fs'
import * as z from 'zod'
import { ArtifactAccess } from '@openhut/common/artifacts.ts'
import { APP_PLATFORM, definePlugin, defineTool } from '../../core/plugin.ts'
import { Origin } from '../inbox/routines.ts'
import { publicAddress, stableAddress } from '../../server/platform/address.ts'
import { log } from '../../server/platform/events.ts'
import { HttpError, messageOf } from '../../server/platform/http-error.ts'
import { orgScope } from '../../server/platform/org-scope.ts'
import { createTables } from './tables.ts'
import { filesFrom, filesTo, isHidden } from './computer.ts'
import { artifactController, fileController, shareController } from './routes.ts'
import { artifactService, MAX_FILES } from './service.ts'
import { runs } from '../coders/run.ts'

const ID = z.string().max(60).describe('The artifact\'s id, like art_k3m9x2.')
const EMAILS = z.array(z.email().max(200)).max(50)
const ACCESS = z.enum(ArtifactAccess.options)

export const IMAGES_PROMPT = 'To show an image in chat, put MEDIA:<path> on its own line.'

const DESIGN_GUIDE = 'openhut-artifacts/DESIGN.md'
const MAX_SHOWN = 20_000

export const ARTIFACTS_PROMPT = `Before creating or revising an HTML page with publish_artifact, call read_skill with name "${DESIGN_GUIDE}". Use it for visual guidance only. The user’s brief and the project’s existing style take priority. People open pages in light and in dark mode, so give every page colors for both with prefers-color-scheme, and check that text, logos and charts read well in each.

Write the files in a folder on your computer, like ~/sales-report, and publish that folder with from. Its files go straight from your computer, so you never write them out again. To change an artifact, get the current version first, because someone may have changed it since: call read_artifact with its ID and to, a new folder. Change the files there, then call publish_artifact with artifact, from and the ver you got. Send files as text only for a small page.

A new artifact needs an index.html (plus any assets it loads by relative path), or exactly one file, which is what opens. When you update one, a folder replaces everything in it. files replaces only those paths, and remove deletes paths. At most ${MAX_FILES} files and 10 MB. Only people who can use you can open it until someone asks you to share it: then send artifact with access or share_with. In the app chat it shows as a card when you publish it, and any link to it shows as its card too: to point at one later, write its link, never a card of your own, and don\'t paste its contents. Use publish_artifact for standalone pages, charts, PDFs, documents and reports that need more room than a short reply. Summarize the result in chat. read_artifact with no arguments lists yours. When a page or report changes, update the artifact you already made instead of publishing a new one: each publish keeps the earlier versions, which people open from its Versions menu, so say what changed in note.`

async function shared({ botId, artifact, access, add, remove }: { botId: string; artifact: string; access?: z.infer<typeof ACCESS>; add?: string[]; remove?: string[] }): Promise<string> {
  const row = await artifactService.shareAsBot({ botId, artifact, access, add, remove })
  const people = row.people.length ? ` Also shared with ${row.people.join(', ')}.` : ''
  if (row.access === 'link' && row.share_token) return `Anyone with this link can open it: ${stableAddress()}/share/${row.share_token}.${people}`
  return `${row.access === 'team' ? 'Anyone on the team' : 'Only people who can use you'} can open it.${people}`
}

function threadOf(origin: unknown): string | undefined {
  const place = Origin.safeParse(origin).data
  return place?.platform === APP_PLATFORM ? place.chat_id.split('.')[0] : undefined
}

async function changesIn({ botId, threadId, from, files, artifact, remove = [], ver }: { botId: string; threadId?: string; from: string; files?: unknown[]; artifact?: string; remove?: string[]; ver?: number }) {
  if (files?.length) throw new HttpError(400, 'Send from or files, not both.', { param: 'files' })
  if (artifact && ver === undefined) throw new HttpError(400, 'Send the ver you last read too, so nobody’s change is lost.', { param: 'ver' })
  const found = await filesFrom({ botId, threadId, path: from })
  if (!artifact || !found.folder) return { files: found.files, remove }
  const { files: now } = await artifactService.files({ botId, artifact })
  const before = new Map(now.map((file) => [file.path, file.body]))
  const kept = new Set(found.files.map((file) => file.path))
  return { files: found.files.filter((file) => !before.get(file.path)?.equals(file.body)), remove: [...remove, ...now.map((file) => file.path).filter((path) => !kept.has(path) && !isHidden(path))] }
}

const pageOf = ({ botId, id }: { botId: string; id: string }): string => `${publicAddress()}/bots/${botId}/a/${id}`

export const artifacts = definePlugin({
  name: 'artifacts',
  migrate: createTables,
  routes: () => ({ '/api/artifacts': artifactController, '/api/shared-artifacts': shareController, '/a': fileController }),
  bot: () => ({ instructions: IMAGES_PROMPT }),
  skill: {
    description: 'Publish web pages, reports, PDFs and files people open beside the chat, and share them by link.',
    guide: ARTIFACTS_PROMPT,
    files: { 'DESIGN.md': readFileSync(new URL('./DESIGN.md', import.meta.url), 'utf8') },
  },
  afterTurn: async (input) => artifactService.cards(input),
  start: () => void orgScope.each(() => artifactService.moveBodies()).catch((err: unknown) => log.warn({ event: 'artifact.files_not_moved', error: messageOf(err) })),
  tools: {
    publish_artifact: defineTool({
      description: `Publish or update a page, PDF, image or other file beside the chat and set who can see it (access, share_with). Publish from a folder on your computer, and make changes there. Before creating or revising HTML, call read_skill with name "${DESIGN_GUIDE}" for visual guidance. Follow the user’s brief and existing project style first.`,
      input: {
        artifact: ID.optional().describe('Leave out to create a new artifact.'),
        title: z.string().trim().min(1).max(80).optional().describe('Plain words, like "Order sync failures". Defaults to the page\'s <title>.'),
        from: z.string().min(1).max(1000).optional().describe('A file or folder in your home, like ~/sales-report, read straight from your computer. A folder replaces everything in the artifact, but hidden files and node_modules are never sent or removed. A single file goes in at the top under its own name. For a file inside a folder, publish the whole folder.'),
        files: z.array(z.object({
          path: z.string().min(1).max(200).describe('Like index.html or assets/chart.js.'),
          text: z.string().optional().describe('The file as text, for HTML, CSS, JavaScript, Markdown, SVG or CSV.'),
          base64: z.string().optional().describe('The file as base64, for a PDF, image or other binary file.'),
        })).max(MAX_FILES).optional().describe('Only for a small page. Otherwise use from.'),
        remove: z.array(z.string().max(200)).max(MAX_FILES).optional().describe('Paths to delete from an existing artifact.'),
        ver: z.number().int().optional().describe('The ver you last read. If it changed since, nothing is saved. Needed to update an artifact with from.'),
        note: z.string().trim().max(120).optional().describe('What changed in this version, in a few words, like "Added the project timeline". Shown in its Versions menu.'),
        run: z.string().optional().describe('The thread id of the Claude Code or Codex run that made this page: it shows in that thread instead of under your reply.'),
        access: ACCESS.optional().describe('Only when someone in the chat asks to share it: private (people who can use you), team (anyone on the team) or link (anyone with the link, no sign-in).'),
        share_with: EMAILS.optional().describe('Only when asked: people to share it with, by email.'),
        unshare: EMAILS.optional().describe('People to stop sharing it with, by email.'),
      },
      run: async ({ run, access, share_with, unshare, from, ...input }, { bot, origin }) => {
        const sharing = access !== undefined || !!share_with?.length || !!unshare?.length
        const threadId = threadOf(origin)
        const { files, remove } = from ? await changesIn({ botId: bot.id, threadId, from, ...input }) : { files: input.files ?? [], remove: input.remove ?? [] }
        if (input.artifact && !files.length && !remove.length) {
          if (sharing) return shared({ botId: bot.id, artifact: input.artifact, access, add: share_with, remove: unshare })
          if (!input.title) throw new HttpError(400, from ? `Nothing in ${from} is different from ver ${input.ver}.` : 'Send from, files, paths to remove or a new title.', { param: 'files' })
        }
        const published = await artifactService.publish({ botId: bot.id, threadId: run ? undefined : threadId, createdBy: bot.owner_id, ...input, files, remove })
        if (run) await runs.made({ botId: bot.id, threadId: run, card: { id: published.id, title: published.title, kind: published.kind, access: published.access, size: published.size } })
        if (sharing) return `Published "${published.title}" (${published.id}, ver ${published.ver}). ${await shared({ botId: bot.id, artifact: published.id, access, add: share_with, remove: unshare })}`
        return `Published "${published.title}" (${published.id}, ver ${published.ver}, ${published.access}). It opens at ${pageOf({ botId: bot.id, id: published.id })}.`
      },
    }),
    read_artifact: defineTool({
      description: 'List your artifacts (no arguments), or pass one\'s id to read its title, ver, access, files and kept versions. With to, its files go to a new folder on your computer, where you change them. With path, you read one small file here. Pass ver for an earlier version.',
      input: { artifact: ID.optional(), to: z.string().min(1).max(1000).optional().describe('A new folder in your home, like ~/sales-report.'), path: z.string().max(200).optional(), ver: z.number().int().min(1).optional().describe('An earlier version to read, from versions. Leave out for the latest.') },
      run: async ({ artifact, to, path, ver }, { bot, origin }) => {
        if (artifact && to) {
          const current = await artifactService.files({ botId: bot.id, artifact, ver })
          await filesTo({ botId: bot.id, threadId: threadOf(origin), path: to, files: current.files })
          const hidden = current.files.some((file) => isHidden(file.path)) ? ' Hidden files and node_modules stay as they are. To change one, send it with files.' : ''
          return `Ver ${current.ver} of ${artifact} is in ${to} (files: ${current.files.length}). Change it there, then call publish_artifact with artifact, from and ver ${current.latest}.${hidden}`
        }
        if (artifact) {
          const text = await artifactService.read({ botId: bot.id, artifact, path, ver })
          if (path && text.length > MAX_SHOWN) throw new HttpError(400, `${path} is too long to read here. Call read_artifact with to, and open it on your computer.`, { param: 'path' })
          return text
        }
        const list = await artifactService.listForBot({ botId: bot.id })
        return list.length ? list.map((item) => `${item.id} · ${item.title} · ver ${item.ver} · ${item.access} · changed ${item.updatedAt}`).join('\n') : 'You have no artifacts yet.'
      },
    }),
  },
})
