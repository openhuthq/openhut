import { definePlugin } from '../../core/plugin.ts'
import { providerController } from './provider-controller.ts'
import { transcribeController } from './transcribe.ts'

export const models = definePlugin({
  name: 'models',
  routes: () => ({ '/api/providers': providerController, '/api': transcribeController }),
})
