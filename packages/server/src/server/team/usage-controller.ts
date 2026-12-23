import { botService } from '../bots/bot-service.ts'
import { defineController, securityAccess } from '../platform/security-access.ts'
import { usageService } from './usage-service.ts'

export const usageController = defineController(async (app) => {
  app.get('/', { config: { security: securityAccess.member() } }, async (req) => usageService.report(await botService.visibleIds({ actor: req.actor })))
})
