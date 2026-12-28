import { useContext } from 'react'
import { AiMagicIcon } from '@hugeicons/core-free-icons'
import type { Bot } from '@openhut/common/bots/bot.ts'
import type { ProviderId } from '@openhut/common/models/provider.ts'
import { Feedback } from '@/components/feedback'
import { ModelPicker, ModelValue } from '@/components/model-picker'
import { Row } from '@/components/rows'
import { I } from '@/components/ui/icon'
import { useUpdateBot } from '@/db/bots'
import { useProviders } from '@/db/models'
import { useIsAdmin } from '@/db/people'
import { ModelSetup } from '@/lib/model-setup'
import { open } from '@/lib/router'

export function ModelRow({ bot }: { bot: Bot }) {
  const providers = useProviders().data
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
    <Row icon={<I icon={AiMagicIcon} size={20} className="text-hue-violet" />} title="Model" wide>
      <ModelPicker ref={setup?.trigger} variant="field" row label="Model" phoneTitle={`${bot.name}’s model`} providers={providers} value={model} effort={effort} disabled={!bot.canEdit}
        onEffort={(effort) => effort !== bot.effort && update.mutate({ effort })} onPick={(key, draft) => key && update.mutate({ model: key, ...draft && { effort: draft } })} onSetUp={admin && bot.canEdit ? setUp : undefined}>
        <ModelValue providers={providers} value={model} known={model === bot.model ? bot.modelName : null} effort={effort} />
      </ModelPicker>
    </Row>
    <Feedback className="px-2.5 py-2 phone:px-4" error={update.error} message={effortOnly ? 'Couldn’t save effort. Choose it again.' : 'Couldn’t save the model. Choose a model again.'} />
  </>
}
