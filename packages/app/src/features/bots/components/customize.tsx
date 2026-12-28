import { useId, useState } from 'react'
import type { Bot } from '@openhut/common/bots/bot.ts'
import { lookOf } from '@/components/bot-face'
import { ConfirmDialog } from '@/components/confirm-button'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { DialogCard } from '@/components/window'
import { useDeleteBot, useUpdateBot } from '@/db/bots'
import { FacePicker } from '@/features/bots/components/face-picker'
import { checkName } from '@/features/bots/form'
import { formValues } from '@/lib/form'
import { discardKickoff, hasPendingKickoff, releaseKickoff } from '@/lib/kickoff'
import { PHONE, useMedia } from '@/lib/media'
import { notice } from '@/lib/toast'

export function CustomizeDialog({ bot, draft = false, onClose }: { bot: Bot; draft?: boolean; onClose: () => void }) {
  const phone = useMedia(PHONE)
  const formId = useId()
  const updateBot = useUpdateBot(bot.id)
  const remove = useDeleteBot(bot.id)
  const [discard, setDiscard] = useState(false)
  const cancel = () => draft && hasPendingKickoff(bot.id) ? setDiscard(true) : onClose()
  return <DialogCard title="Customize" phoneAction={<Button form={formId} type="submit" variant="action">Save</Button>}
    onClose={cancel} className="max-h-[calc(100vh-32px)] w-[480px]">
    <ConfirmDialog open={discard} onOpenChange={setDiscard} question={`Discard ${bot.name}?`} detail="This deletes the new bot created from the template." action="Discard" onConfirm={() => {
      if (!hasPendingKickoff(bot.id)) return
      discardKickoff(bot.id)
      remove.mutate()
    }} />
    <form id={formId} className="flex flex-col items-center gap-4 text-center phone:gap-2 [&>*]:shrink-0 [&>div>*]:shrink-0" onSubmit={(event) => {
      const field = formValues(event)
      void updateBot.mutateAsync({ name: field('name').trim(), face: field('face') })
        .catch((error: Error) => notice({ title: `Couldn’t save ${bot.name}’s name and face`, note: error.message, failure: true }))
        .finally(() => releaseKickoff(bot.id))
      onClose()
    }}>
      <div className="contents phone:in-data-keyboard:hidden">
        <FacePicker initial={bot.face ?? JSON.stringify(lookOf(bot))} />
      </div>
      <Input data-autofocus name="name" autoComplete="off" required maxLength={40} defaultValue={bot.name} aria-label="Name" onInput={(event) => checkName(event.currentTarget)} className="h-10 phone:h-11 rounded-lg text-center text-base font-medium" />
      {!phone && <Button type="submit" size="block">Save</Button>}
    </form>
  </DialogCard>
}
