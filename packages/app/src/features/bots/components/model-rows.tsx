import type React from 'react'
import { AiMagicIcon } from '@hugeicons/core-free-icons'
import type { Bot } from '@openhut/common/bots/bot.ts'
import { I } from '@/components/ui/icon'
import { useUpdateBot } from '@/db/bots'
import { useIsAdmin } from '@/db/people'
import { useProviders } from '@/db/models'
import { ModelPicker, ModelValue } from '@/components/model-picker'
import { Feedback } from '@/components/feedback'
import { open } from '@/lib/router'
import { useContext } from 'react'
import type { ProviderId } from '@openhut/common/models/provider.ts'
import { ModelSetup } from '@/lib/model-setup'
import { RowValue } from '@/components/rows'

export function useBotProviders(_bot: Bot) {
  return useProviders().data
}

export function ModelRows({ bot, lead, className = 'flex h-8 w-full items-center gap-2.5 rounded-md px-2.5 text-left text-sm whitespace-nowrap text-ink hover:bg-hover' }: { bot: Bot; lead?: React.ReactNode; className?: string }) {
  const providers = useBotProviders(bot)
  const update = useUpdateBot(bot.id)
  const admin = useIsAdmin()
  const setup = useContext(ModelSetup)
  const model = (update.isPending ? update.variables.model : undefined) ?? bot.model
  const effort = (update.isPending ? update.variables.effort : undefined) ?? bot.effort
  const setUp = (id: ProviderId) => {
    setup?.begin(id, (model) => update.mutate({ model }))
    open(id)
  }
  const effortOnly = update.variables && 'effort' in update.variables && !('model' in update.variables)
  return <>
    <ModelPicker ref={setup?.trigger} providers={providers} value={model} effort={effort} phoneTitle={`${bot.name}’s model`} onEffort={(effort) => effort !== bot.effort && update.mutate({ effort })} onPick={(key, draft) => key && update.mutate({ model: key, ...draft && { effort: draft } })} onSetUp={admin && bot.canEdit ? setUp : undefined} disabled={!bot.canEdit} className={className} label="Model" row>
      {lead ?? <I icon={AiMagicIcon} size={15} className="text-mute" />}Model<RowValue><ModelValue providers={providers} value={model} known={model === bot.model ? bot.modelName : null} effort={effort} /></RowValue>
    </ModelPicker>
    <Feedback className="px-3 py-2" error={update.error} message={effortOnly ? 'Couldn’t save effort. Choose it again.' : 'Couldn’t save the model. Choose a model again.'} />
  </>
}
