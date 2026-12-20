import { PageHeader, DesktopNav } from '@/components/page-header'
import { PHONE, useMedia } from '@/lib/media'
import { useId, useState } from 'react'
import { ConfirmDialog } from '@/components/confirm-button'
import { discardKickoff, hasPendingKickoff, releaseKickoff } from '@/lib/kickoff'
import type { Bot } from '@openhut/common/bots/bot.ts'
import { Button } from '@/components/ui/button'
import { DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { DialogCard } from '@/components/kit'
import { useUpdateBot } from '@/lib/queries/bots'
import { useDeleteBot } from '@/features/bots/api/bots'
import { lookOf } from '@/components/bot-face'
import { FacePicker } from '@/features/bots/components/face-picker'
import { checkName } from '@/features/bots/form'
import { formValues } from '@/lib/form'

export function CustomizeDialog({ bot, draft = false, onClose }: { bot: Bot; draft?: boolean; onClose: () => void }) {
  const phone = useMedia(PHONE)
  const formId = useId()
  const updateBot = useUpdateBot(bot.id)
  const remove = useDeleteBot(bot.id)
  const [discard, setDiscard] = useState(false)
  const cancel = () => {
    if (updateBot.isPending || remove.isPending) return
    if (draft && hasPendingKickoff(bot.id)) setDiscard(true)
    else onClose()
  }
  return <DialogCard phoneTitle="Customize"
    phoneAction={<Button form={formId} type="submit" variant="ghost" className="phone:px-2 text-action" disabled={updateBot.isPending}>{updateBot.isPending ? 'Saving…' : 'Save'}</Button>}
    onClose={cancel} className="max-h-[calc(100vh-32px)] w-[480px] items-center p-6 text-center phone:gap-2 phone:px-4 [&_form>*]:shrink-0 [&_form>div>*]:shrink-0">
    <ConfirmDialog open={discard} onOpenChange={setDiscard} question={`Discard ${bot.name}?`} detail="This deletes the new bot created from the template." action="Discard" onConfirm={async () => {
      if (!hasPendingKickoff(bot.id)) return
      await remove.mutateAsync()
      discardKickoff(bot.id)
    }} />
    <form id={formId} className="contents" onSubmit={(event) => {
      const field = formValues(event)
      updateBot.mutate({ name: field('name').trim(), face: field('face') }, { onSuccess: () => { releaseKickoff(bot.id); onClose() } })
    }}>
      {!phone && <PageHeader as={DialogTitle} trailing={<DesktopNav onClick={cancel} />} title="Customize" className="mb-0 w-full px-0 text-left" />}
      <div className="contents phone:in-data-keyboard:hidden">
        <FacePicker initial={bot.face ?? JSON.stringify(lookOf(bot))} />
      </div>
      <Input name="name" autoComplete="off" required maxLength={40} defaultValue={bot.name} aria-label="Name" onInput={(event) => checkName(event.currentTarget)} className="h-10 phone:h-11 rounded-lg text-center text-base font-medium" />
      {!phone && <Button type="submit" size="lg" className="w-full" disabled={updateBot.isPending}>{updateBot.isPending ? 'Saving…' : 'Save'}</Button>}
      {updateBot.error && <p role="alert" className="m-0 text-xs text-fail">{updateBot.error.message}</p>}
    </form>
  </DialogCard>
}
