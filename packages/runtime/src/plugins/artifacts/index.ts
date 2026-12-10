import * as z from 'zod'
import { ArtifactAccess } from '@openhut/common/artifacts.ts'
import { APP_PLATFORM, definePlugin, defineTool } from '../../core/plugin.ts'
import { Origin } from '../inbox/routines.ts'
import { publicAddress, stableAddress } from '../../server/platform/address.ts'
import { HttpError } from '../../server/platform/http-error.ts'
import { createTables } from './tables.ts'
import { artifactController, fileController, shareController } from './routes.ts'
import { artifactService, MAX_FILES } from './service.ts'
import { addMade } from '../delegate/run.ts'

const ID = z.string().max(60).describe('The artifact\'s id, like art_k3m9x2.')
const EMAILS = z.array(z.email().max(200)).max(50)
const ACCESS = z.enum(ArtifactAccess.options)

export const IMAGES_PROMPT = 'To show an image in chat, put MEDIA:<path> on its own line.'

export const ARTIFACTS_PROMPT = 'Use publish_artifact for standalone pages, charts, PDFs, documents and reports that need more room than a short reply. Summarize the result in chat. To revise one, read it with read_artifact and pass its ID as artifact and its version as ver to publish_artifact. Published files cost nothing to keep, so publish files by default. Only when someone wants to work on a site with you live, publish it as files first, then call publish_artifact with artifact and port and start your dev server as it tells you: they watch it reload as you save, while your computer stays awake. When the work is done, build the site and publish the files: that ends the live preview.'

const pageOf = ({ agentId, id }: { agentId: string; id: string }): string => `${publicAddress()}/agents/${agentId}/a/${id}`

export const artifacts = definePlugin({
  name: 'artifacts',
  migrate: createTables,
  routes: () => ({ '/api/artifacts': artifactController, '/api/shared-artifacts': shareController, '/a': fileController }),
  agent: () => ({ instructions: IMAGES_PROMPT }),
  skill: { description: 'Publish web pages, site builds and previews, reports, PDFs and files people open beside the chat, and share them by link.', guide: ARTIFACTS_PROMPT },
  afterTurn: async (input) => artifactService.card(input),
  tools: {
    publish_artifact: defineTool({
      description: `Publish a web page, PDF, image, Markdown note or other file that people open beside the chat. Send artifact to update one of yours: the files you send replace those paths and remove deletes paths. A new artifact needs an index.html (plus any assets it loads by relative path), or exactly one file, which is what opens. At most ${MAX_FILES} files and 10 MB. Only people who can use you can open it until someone asks you to share it. In the app chat it shows as a card, so don't paste its contents or link as well.`,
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
        run: z.string().optional().describe('The delegate run that made this page: it shows on that run\'s card instead of under your reply.'),
      },
      run: async ({ run, ...input }, { agent, origin }) => {
        const place = Origin.safeParse(origin).data
        const threadId = place?.platform === APP_PLATFORM ? place.chat_id.split('.')[0] : undefined
        if (input.port !== undefined) {
          if (!input.artifact || input.files?.length || input.remove?.length) throw new HttpError(400, 'Send artifact and port with no files: publish the site as files first, then show it live.', { param: 'port' })
          const live = await artifactService.goLive({ agentId: agent.id, threadId, artifact: input.artifact, port: input.port })
          return `"${live.title}" now shows port ${input.port} live at ${new URL(publicAddress()).origin}${live.path}. Start your dev server listening on 0.0.0.0:${input.port} with the base path ${live.path}, for Vite: npx vite --host 0.0.0.0 --port ${input.port} --base ${live.path}, with server.allowedHosts: true in its config (Next.js: basePath, Astro: base). Leave it running: the preview reloads as you save. When the work is done, build the site and publish the files to end the live preview.`
        }
        const published = await artifactService.publish({ agentId: agent.id, threadId: run ? undefined : threadId, createdBy: agent.owner_id, ...input, files: input.files ?? [] })
        if (run) await addMade({ agentId: agent.id, id: run, card: { id: published.id, title: published.title, kind: published.kind, access: published.access, size: published.size } })
        return `Published "${published.title}" (${published.id}, ver ${published.ver}, ${published.access}). It opens at ${pageOf({ agentId: agent.id, id: published.id })}.`
      },
    }),
    read_artifact: defineTool({
      description: 'Read one of your artifacts. Without path you get its title, ver, access and files; with path you get that file\'s text (up to 400 KB) to change and publish again.',
      input: { artifact: ID, path: z.string().max(200).optional() },
      run: (input, { agent }) => artifactService.read({ agentId: agent.id, ...input }),
    }),
    list_artifacts: defineTool({
      description: 'List your artifacts, newest change first: id, title, ver, access and when each changed.',
      input: {},
      run: async (_, { agent }) => {
        const list = await artifactService.listForAgent({ agentId: agent.id })
        return list.length ? list.map((item) => `${item.id} · ${item.title} · ver ${item.ver} · ${item.access} · changed ${item.updatedAt}`).join('\n') : 'You have no artifacts yet.'
      },
    }),
    share_artifact: defineTool({
      description: 'Use this only when someone in the chat asks you to share an artifact. Adds or removes people by email (they can view it) and sets who else can open it: private (only people who can use you), team (anyone on the team) or link (anyone with the link, no sign-in).',
      input: { artifact: ID, access: ACCESS.optional(), add: EMAILS.optional(), remove: EMAILS.optional() },
      run: async (input, { agent }) => {
        const row = await artifactService.shareAsAgent({ agentId: agent.id, ...input })
        const people = row.people.length ? ` Also shared with ${row.people.join(', ')}.` : ''
        if (row.access === 'link' && row.share_token) return `Anyone with this link can open it: ${stableAddress()}/share/${row.share_token}.${people}`
        return `${row.access === 'team' ? 'Anyone on the team' : 'Only people who can use you'} can open it.${people}`
      },
    }),
  },
})
