import { sign, verify } from '../../plugins/artifacts/service.ts'
import { botService } from '../bots/bot-service.ts'
import { HttpError } from '../platform/http-error.ts'
import { orgScope } from '../platform/org-scope.ts'
import { threadService } from '../threads/thread-service.ts'
import { mcpAddress, mcpApps } from './apps-service.ts'

const LASTS_MS = 15 * 60_000
type Place = { thread: string; app: string }
const idOf = ({ thread, app }: Place): string => `upload.${orgScope.maybe()}.${thread}.${app}`

export const uploads = {
  address: ({ thread, app }: Place): string => `${mcpAddress()}/files/${thread}/${app}/${sign({ id: idOf({ thread, app }), ms: LASTS_MS })}/`,

  async check({ thread, app, sig }: Place & { sig: string }): Promise<void> {
    if (!verify({ id: idOf({ thread, app }), sig })) throw new HttpError(403, 'This upload address no longer works. Get a new one with read_thread.')
    await botService.requireUse({ actor: await mcpApps.mayChat(app), id: await threadService.botIdOf(thread) })
  },

  async save({ thread, app, name, body }: Place & { name: string; body: unknown }): Promise<string> {
    if (!/^[^/\\\p{C}]{1,255}$/u.test(name) || /^\.+$/.test(name)) throw new HttpError(400, 'End the address with one plain file name, like report.pdf.')
    if (!Buffer.isBuffer(body) || !body.length) throw new HttpError(400, 'That file is empty. To send a folder, pack it with tar first.')
    const file = await threadService.upload({ actor: await mcpApps.mayChat(app), id: thread, file: { name }, body })
    return `Saved. Give this path in your next message: ~/uploads/${file.name}\n`
  },
}
