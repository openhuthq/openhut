import { definePlugin } from '../../core/plugin.ts'
import { pushController } from './push-controller.ts'
import { createPushTables } from './push-service.ts'

export const push = definePlugin({
  name: 'push',
  migrate: createPushTables,
  routes: () => ({ '/api/push': pushController }),
})
