import { definePlugin } from '../../core/plugin.ts'
import { appsController, discoveryController, mcpController, requestController } from './controller.ts'
import { createTables } from './tables.ts'

export const remote = definePlugin({
  name: 'remote',
  migrate: createTables,
  routes: () => ({ '/mcp': mcpController, '/.well-known': discoveryController, '/api/mcp-requests': requestController, '/api/mcp-apps': appsController }),
})
