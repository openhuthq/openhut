import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod'
import { botService } from '../bots/bot-service.ts'
import { who } from './identity.ts'
import { usageService } from './usage-service.ts'

export const usageController: FastifyPluginAsyncZod = async (app) => {
  app.get('/', async (req) => usageService.report(await botService.visibleIds({ actor: await who(req) })))
}
