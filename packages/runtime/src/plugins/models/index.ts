import { definePlugin } from '../../core/plugin.ts'
import { providerController } from '../../server/models/provider-controller.ts'
import { transcribeController } from '../../server/models/transcribe.ts'

export const models = definePlugin({
  name: 'models',
  routes: () => ({ '/api/providers': providerController, '/api': transcribeController }),
})
