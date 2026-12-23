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
import { artifactController, fileController, shareController } from './routes.ts'
import { artifactService, MAX_FILES } from './service.ts'
import { runs } from '../coders/run.ts'

const ID = z.string().max(60).describe('The artifact\'s id, like art_k3m9x2.')
const EMAILS = z.array(z.email().max(200)).max(50)
const ACCESS = z.enum(ArtifactAccess.options)

export const IMAGES_PROMPT = 'To show an image in chat, put MEDIA:<path> on its own line.'

const DESIGN_GUIDE = 'openhut-artifacts/DESIGN.md'

export const ARTIFACTS_PROMPT = `Before creating or revising an HTML page with publish_artifact, call read_skill with name "${DESIGN_GUIDE}". Use it for visual guidance only. The user’s brief and the project’s existing style take priority.

A new artifact needs an index.html (plus any assets it loads by relative path), or exactly one file, which is what opens. To update one, send artifact: the files you send replace those paths and remove deletes paths. At most ${MAX_FILES} files and 10 MB. Only people who can use you can open it until someone asks you to share it: then send artifact with access or share_with. In the app chat it shows as a card when you publish it, and any link to it shows as its card too: to point at one later, write its link, never a card of your own, and don\'t paste its contents. Use publish_artifact for standalone pages, charts, PDFs, documents and reports that need more room than a short reply. Summarize the result in chat. To revise one, read it with read_artifact (no arguments lists yours) and pass its ID as artifact and its version as ver to publish_artifact. When a page or report changes, update the artifact you already made instead of publishing a new one: each publish keeps the earlier versions, which people open from its Versions menu, so say what changed in note. Published files cost nothing to keep, so publish files by default. Only when someone wants to work on a site with you live, publish it as files first, then call publish_artifact with artifact and port and start your dev server as it tells you: they watch it reload as you save, while your computer stays awake. When the work is done, build the site and publish the files: that ends the live preview.`

async function shared({ botId, artifact, access, add, remove }: { botId: string; artifact: string; access?: z.infer<typeof ACCESS>; add?: string[]; remove?: string[] }): Promise<string> {
  const row = await artifactService.shareAsBot({ botId, artifact, access, add, remove })
  const people = row.people.length ? ` Also shared with ${row.people.join(', ')}.` : ''
  if (row.access === 'link' && row.share_token) return `Anyone with this link can open it: ${stableAddress()}/share/${row.share_token}.${people}`
  return `${row.access === 'team' ? 'Anyone on the team' : 'Only people who can use you'} can open it.${people}`
}

const pageOf = ({ botId, id }: { botId: string; id: string }): string => `${publicAddress()}/bots/${botId}/a/${id}`

export const artifacts = definePlugin({
  name: 'artifacts',
  migrate: createTables,
  routes: () => ({ '/api/artifacts': artifactController, '/api/shared-artifacts': shareController, '/a': fileController }),
  bot: () => ({ instructions: IMAGES_PROMPT }),
  skill: {
    description: 'Publish web pages, site builds and previews, reports, PDFs and files people open beside the chat, and share them by link.',
    guide: ARTIFACTS_PROMPT,
    files: { 'DESIGN.md': readFileSync(new URL('./DESIGN.md', import.meta.url), 'utf8') },
  },
  afterTurn: async (input) => artifactService.card(input),
  start: () => void orgScope.each(() => artifactService.moveBodies()).catch((err: unknown) => log.warn({ event: 'artifact.files_not_moved', error: messageOf(err) })),
  tools: {
    publish_artifact: defineTool({
      description: `Publish or update a page, PDF, image or other file beside the chat and set who can see it (access, share_with). Before creating or revising HTML, call read_skill with name "${DESIGN_GUIDE}" for visual guidance. Follow the user’s brief and existing project style first.`,
      input: {
        artifact: ID.optional().describe('Leave out to create a new artifact.'),
        title: z.string().trim().min(1).max(80).optional().describe('Plain words, like "Order sync failures". Defaults to the page\'s <title>.'),
        files: z.array(z.object({
          path: z.string().min(1).max(200).describe('Like index.html or assets/chart.js.'),
          text: z.string().optional().describe('The file as text, for HTML, CSS, JavaScript, Markdown, SVG or CSV.'),
          base64: z.string().optional().describe('The file as base64, for a PDF, image or other binary file.'),
        })).max(MAX_FILES).optional().describe('Leave out when you send port.'),
        port: z.number().int().min(1024).max(65535).optional().describe('Show the dev server you run on this port live instead of files, in the artifact you send. Publishing files again ends it.'),
        remove: z.array(z.string().max(200)).max(MAX_FILES).optional().describe('Paths to delete from an existing artifact.'),
        ver: z.number().int().optional().describe('The ver you last read. If it changed since, nothing is saved.'),
        note: z.string().trim().max(120).optional().describe('What changed in this version, in a few words, like "Added the project timeline". Shown in its Versions menu.'),
        run: z.string().optional().describe('The thread id of the Claude Code or Codex run that made this page: it shows in that thread instead of under your reply.'),
        access: ACCESS.optional().describe('Only when someone in the chat asks to share it: private (people who can use you), team (anyone on the team) or link (anyone with the link, no sign-in).'),
        share_with: EMAILS.optional().describe('Only when asked: people to share it with, by email.'),
        unshare: EMAILS.optional().describe('People to stop sharing it with, by email.'),
      },
      run: async ({ run, access, share_with, unshare, ...input }, { bot, origin }) => {
        const sharing = access !== undefined || !!share_with?.length || !!unshare?.length
        if (sharing && input.artifact && !input.files?.length && !input.remove?.length && input.port === undefined) return shared({ botId: bot.id, artifact: input.artifact, access, add: share_with, remove: unshare })
        const place = Origin.safeParse(origin).data
        const threadId = place?.platform === APP_PLATFORM ? place.chat_id.split('.')[0] : undefined
        if (input.port !== undefined) {
          if (!input.artifact || input.files?.length || input.remove?.length) throw new HttpError(400, 'Send artifact and port with no files: publish the site as files first, then show it live.', { param: 'port' })
          const live = await artifactService.goLive({ botId: bot.id, threadId, artifact: input.artifact, port: input.port })
          return `"${live.title}" now shows port ${input.port} live at ${new URL(publicAddress()).origin}${live.path}. Start your dev server listening on 0.0.0.0:${input.port} with the base path ${live.path}, for Vite: npx vite --host 0.0.0.0 --port ${input.port} --base ${live.path}, with server.allowedHosts: true in its config (Next.js: basePath, Astro: base). Leave it running: the preview reloads as you save. When the work is done, build the site and publish the files to end the live preview.`
        }
        const published = await artifactService.publish({ botId: bot.id, threadId: run ? undefined : threadId, createdBy: bot.owner_id, ...input, files: input.files ?? [] })
        if (run) await runs.made({ botId: bot.id, threadId: run, card: { id: published.id, title: published.title, kind: published.kind, access: published.access, size: published.size } })
        if (sharing) return `Published "${published.title}" (${published.id}, ver ${published.ver}). ${await shared({ botId: bot.id, artifact: published.id, access, add: share_with, remove: unshare })}`
        return `Published "${published.title}" (${published.id}, ver ${published.ver}, ${published.access}). It opens at ${pageOf({ botId: bot.id, id: published.id })}.`
      },
    }),
    read_artifact: defineTool({
      description: 'List your artifacts (no arguments), or pass one\'s id to read its title, ver, access, files and kept versions, or with path one file\'s text (up to 400 KB). Pass ver to read an earlier version.',
      input: { artifact: ID.optional(), path: z.string().max(200).optional(), ver: z.number().int().min(1).optional().describe('An earlier version to read, from versions. Leave out for the latest.') },
      run: async ({ artifact, path, ver }, { bot }) => {
        if (artifact) return artifactService.read({ botId: bot.id, artifact, path, ver })
        const list = await artifactService.listForBot({ botId: bot.id })
        return list.length ? list.map((item) => `${item.id} · ${item.title} · ver ${item.ver} · ${item.access} · changed ${item.updatedAt}`).join('\n') : 'You have no artifacts yet.'
      },
    }),
  },
})
