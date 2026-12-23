import { INTERVIEW_PROMPT, isStarter } from '@openhut/common/asks/ask.ts'
import { definePlugin } from '../../core/plugin.ts'

export const onboarding = definePlugin({
  name: 'onboarding',
  bot: ({ agent: bot }) => ({ instructions: isStarter(bot) ? INTERVIEW_PROMPT : '' }),
})
