import { appsController, discoveryController, mcpController, requestController, uploadController } from './controller.ts'
import { createTables } from './tables.ts'

export const remote = {
  migrate: createTables,
  routes: () => ({ '/mcp': mcpController, '/mcp/files': uploadController, '/.well-known': discoveryController, '/api/mcp-requests': requestController, '/api/mcp-apps': appsController }),
}
