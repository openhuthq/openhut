import { createHash } from 'node:crypto'
import * as z from 'zod/mini'
import { isFacePng, SaveBotFace, type BotFace } from '@openhut/common/bots/face.ts'
import { botService } from '../../server/bots/bot-service.ts'
import { config } from '../../server/platform/config.ts'
import { db } from '../../server/platform/db.ts'
import { emit, log } from '../../server/platform/events.ts'
import { HttpError, messageOf } from '../../server/platform/http-error.ts'
import { defineController, securityAccess } from '../../server/platform/security-access.ts'
import type { Caller } from '../../server/team/identity.ts'

const Uploaded = z.object({ url: z.string() })
const githubFace = (botId: string) => db.selectFrom('avatar').selectAll().where('agent_id', '=', botId).where('platform', '=', 'github').executeTakeFirst()

export const faceService = {
  async get({ actor, botId }: { actor: Caller; botId: string }): Promise<BotFace> {
    await botService.requireVisible({ actor, id: botId })
    const row = await githubFace(botId)
    return { object: 'agent_face', agentId: botId, sha256: row?.sha256 ?? null }
  },

  async save({ actor, botId, png }: { actor: Caller; botId: string; png: string }): Promise<BotFace> {
    await botService.requireOwner({ actor, id: botId })
    const bytes = Buffer.from(png, 'base64')
    if (!isFacePng(bytes)) throw new HttpError(400, 'Send a 64×64 PNG under 20 KB.', { param: 'png' })
    const sha256 = createHash('sha256').update(bytes).digest('hex')
    const saved = await db.insertInto('avatar').values({ agent_id: botId, platform: 'github', sha256, png, url: null })
      .onConflict((conflict) => conflict.columns(['agent_id', 'platform']).doUpdateSet({ sha256, png, url: null }).where('avatar.sha256', '!=', sha256)).executeTakeFirst()
    if (saved.numInsertedOrUpdatedRows) emit({ name: 'agent.face_saved', actor, target: { type: 'agent', id: botId, sha256 } })
    return { object: 'agent_face', agentId: botId, sha256 }
  },

  async publicUrl({ botId }: { botId: string }): Promise<string | null> {
    const row = await githubFace(botId)
    if (!row?.sha256 || !row.png) return null
    if (row.url) return row.url
    const url = await upload({ sha256: row.sha256, png: row.png }).catch((err: unknown) => {
      log.warn({ event: 'github.face_upload_failed', agent: botId, error: messageOf(err) })
      return null
    })
    if (url) await db.updateTable('avatar').set({ url }).where('agent_id', '=', botId).where('platform', '=', 'github').where('sha256', '=', row.sha256).execute()
    return url
  },
}

async function upload({ sha256, png }: { sha256: string; png: string }): Promise<string> {
  const res = await fetch(config.facesUrl, { method: 'POST', headers: { 'content-type': 'image/png' }, body: Buffer.from(png, 'base64'), signal: AbortSignal.timeout(5000) })
  if (!res.ok) throw new Error(`openhut.dev answered ${res.status}`)
  const { url } = z.parse(Uploaded, await res.json())
  if (!url.startsWith('https://') || !url.endsWith(`/a/${sha256}.png`)) throw new Error(`openhut.dev answered with an unexpected address ${url.slice(0, 100)}`)
  return url
}

export const faceController = defineController(async (app) => {
  app.get('/:botId/face', GetRequest, async (req) => faceService.get({ actor: req.actor, botId: req.params.botId }))

  app.put('/:botId/face', SaveRequest, async (req) => faceService.save({ actor: req.actor, botId: req.params.botId, png: req.body.png }))
})

const BotParams = z.object({ botId: z.string().check(z.maxLength(40)) })
const GetRequest = { config: { security: securityAccess.bot({ level: 'visible', source: { from: 'param', key: 'botId' } }) }, schema: { params: BotParams } }
const SaveRequest = { config: { security: securityAccess.bot({ level: 'owner', source: { from: 'param', key: 'botId' } }) }, schema: { params: BotParams, body: SaveBotFace } }
