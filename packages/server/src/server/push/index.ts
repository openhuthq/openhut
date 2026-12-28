import { pushController } from './push-controller.ts'
import { listen, log } from '../platform/events.ts'
import { pushService, createPushTables } from './push-service.ts'

export const push = {
  start() {
    listen(({ name, target, properties }) => {
      if (name === 'reply.saved' && target) void pushService.replied(target.id, typeof properties?.messageId === 'string' ? properties.messageId : undefined).catch(() => log.warn({ event: 'push.schedule_failed', thread: target.id }))
    })
  },
  migrate: createPushTables,
  routes: () => ({ '/api/push': pushController }),
}
