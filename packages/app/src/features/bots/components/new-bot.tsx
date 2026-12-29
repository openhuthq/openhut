import { useEffect, useState, type ComponentType } from 'react'
import { AiMagicIcon, UserMultipleIcon } from '@hugeicons/core-free-icons'
import { DEFAULT_EFFORT, type Effort, type ProviderId } from '@openhut/common/models/provider.ts'
import { HEADS } from '@openhut/common/brand/avatars.js'
import { lookOf } from '@/components/bot-face'
import { lookFor } from '@/lib/face'
import { Button } from '@/components/ui/button'
import { useIsAdmin, useMe } from '@/db/people'
import { PhoneHeader } from '@/components/push-list'
import { Dialog } from '@/components/ui/dialog'
import { I } from '@/components/ui/icon'
import { Input } from '@/components/ui/input'
import { Row, Rows } from '@/components/rows'
import { ErrorNote, LoadError } from '@/components/error-note'
import { DialogCard } from '@/components/window'
import { useCreateBot, useBots } from '@/db/bots'
import { checkName, suggestedBotName } from '@/features/bots/form'
import { ModelSetup, useModelSetup } from '@/lib/model-setup'
import { firstModel, stepOf } from '@/lib/models'
import { useProviders } from '@/db/models'
import { ModelPicker } from '@/components/model-picker'
import { FacePicker } from '@/features/bots/components/face-picker'
import { AccessPicker, type Access } from '@/features/bots/components/access'
import { formValues } from '@/lib/form'
import { PHONE, TOUCH, useMedia } from '@/lib/media'
import { open, useOpen } from '@/lib/router'

type ModelSteps = ComponentType<{ step: ProviderId | undefined; signing: boolean; prepare: boolean; onSigned: () => void }>

export function NewBotDialog({ onClose, modelSteps }: { onClose: () => void; modelSteps: ModelSteps }) {
  const form = <BotForm modelSteps={modelSteps} onClose={onClose} />
  if (useMedia(PHONE)) return <Dialog size="full" label="New bot" onClose={onClose} className="flex-col">{form}</Dialog>
  return <DialogCard title="New bot" onClose={onClose} className="max-h-[calc(100vh-32px)] w-[480px]">{form}</DialogCard>
}

function BotForm({ modelSteps: Steps, onClose }: { modelSteps: ModelSteps; onClose: () => void }) {
  const [editedName, setName] = useState<string>()
  const createBot = useCreateBot()
  const touch = useMedia(TOUCH)
  const phone = useMedia(PHONE)
  const loaded = useProviders()
  const providers = loaded.data
  const [picked, setPicked] = useState<string | null>()
  const [effort, setEffort] = useState<Effort>(DEFAULT_EFFORT)
  const [access, setAccess] = useState<Access>({ shared: false, people: [] })
  const me = useMe().data?.user
  const [signing, setSigning] = useState(false)
  const opened = useOpen()
  const setup = stepOf(opened)
  const loadedBots = useBots().data
  // The bots there were before this one, so its face and name hold still once it joins them.
  const [bots, setBots] = useState(loadedBots)
  if (!bots && loadedBots) setBots(loadedBots)
  const [heads] = useState(() => HEADS.map(({ id }) => id).sort(() => Math.random() - 0.5))
  const used = new Set(bots?.map((bot) => lookOf(bot).head))
  const face = lookFor('new', heads.find((id) => !used.has(id)) ?? heads[0])
  const admin = useIsAdmin()
  const model = picked === undefined ? firstModel(providers) : picked
  // Keep the pre-setup choice, including None, across late provider refreshes.
  useEffect(() => {
    if (setup && providers && picked === undefined) setPicked(model)
  }, [setup, providers, picked, model])
  const none = Boolean(providers && !providers.some((provider) => provider.connected))
  const selection = useModelSetup(signing ? 'claude' : setup)
  const setUp = (id: ProviderId) => {
    setPicked(model)
    selection.begin(id, setPicked)
    if (id === 'claude') setSigning(true)
    else open(id)
  }
  return <form className="flex w-full flex-col items-center gap-4 phone:min-h-0 phone:flex-1 phone:items-stretch phone:gap-0" onSubmit={(event) => {
    if (event.target !== event.currentTarget) return
    const field = formValues(event)
    const name = field('name').trim()
    if (name) createBot.mutate({ name, face: field('face'), ...model && { model }, effort, ...access })
  }}>
    <div className="hidden shrink-0 phone:block">
      <PhoneHeader title="New bot" label="New bot" onClose={onClose} action={<Button type="submit" variant="action" disabled={createBot.isPending || !providers}>{createBot.isPending ? 'Creating…' : 'Create'}</Button>} />
    </div>
    <div className="contents phone:flex phone:min-h-0 phone:flex-1 phone:flex-col phone:items-center phone:gap-4 phone:overflow-y-auto phone:overscroll-contain phone:pb-4 phone:px-4 phone:[&>*]:shrink-0">
      <ModelSetup value={selection}><Steps step={setup} signing={signing} prepare={none && admin} onSigned={() => setSigning(false)} /></ModelSetup>
      <FacePicker initial={JSON.stringify(face)} compact>{(head) => {
        const suggestion = suggestedBotName(head, bots ?? [])
        return <Input name="name" required maxLength={40} value={editedName ?? suggestion} placeholder={suggestion} aria-label="Name"
          onChange={(event) => { setName(event.currentTarget.value); checkName(event.currentTarget) }} autoFocus={!touch && !phone} onFocus={(event) => { if (!editedName) event.currentTarget.select() }} autoComplete="off" spellCheck={false} enterKeyHint="go"
          className="h-auto w-full rounded-none border-0 bg-transparent p-0 text-center text-[22px]/[1.3] font-semibold shadow-none focus-visible:ring-0 text-ink outline-none placeholder:text-mute-2" />
      }}</FacePicker>
      <div className="-mx-2.5 self-stretch phone:mx-0">
        <Rows>
          <Row icon={<I icon={AiMagicIcon} size={20} className="text-hue-violet" />} title="Model" wide>
            <ModelPicker ref={selection.trigger} variant="field" providers={providers} value={model} phoneTitle="New bot model" onPick={(key, draft) => { setPicked(key); if (draft) setEffort(draft) }} effort={effort} onEffort={setEffort} onSetUp={admin ? setUp : undefined} label="Model" />
          </Row>
          <Row icon={<I icon={UserMultipleIcon} size={20} className="text-hue-amber" />} title="Who can use it" wide>
            <AccessPicker owner={me?.email ?? ''} value={access} onChange={setAccess} />
          </Row>
        </Rows>
      </div>
      <Button type="submit" size="block" className="phone:hidden" disabled={createBot.isPending || !providers}>{createBot.isPending ? 'Creating…' : 'Create bot'}</Button>
      {!providers && <LoadError of={loaded} />}
      <ErrorNote message={createBot.error?.message} />
    </div>
  </form>
}
