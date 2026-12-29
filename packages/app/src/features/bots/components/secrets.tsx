import { PHONE, useMedia } from '@/lib/media'
import { useState } from 'react'
import { Delete02Icon, Key01Icon } from '@hugeicons/core-free-icons'
import type { Bot } from '@openhut/common/bots/bot.ts'
import { BotSecret } from '@openhut/common/bots/secret.ts'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ConfirmButton } from '@/components/confirm-button'
import { LoadError } from '@/components/error-note'
import { I } from '@/components/ui/icon'
import { Row, Rows, SettingsSkeleton } from '@/components/rows'
import { EmptyState } from '@/components/empty-state'
import { formValues } from '@/lib/form'
import { ago } from '@/lib/format'
import { Feedback } from '@/components/feedback'
import { useDeleteSecret, useReplaceSecret, useSecrets } from '@/features/bots/api/secrets'

export function KeysList({ bot }: { bot: Bot }) {
  const secrets = useSecrets(bot.id)
  return <>
    <LoadError of={secrets} />
    {!secrets.data && !secrets.error && <SettingsSkeleton count={4} />}
    {secrets.data?.length === 0 && <EmptyState art="vault" title="Nothing here yet" line={`When ${bot.name} needs a password or API key, it asks you in the chat.`} />}
    <Rows>{secrets.data?.map((secret) => <KeyRow key={secret.id} bot={bot} secret={secret} />)}</Rows>
  </>
}

function KeyRow({ bot, secret }: { bot: Bot; secret: BotSecret }) {
  const phone = useMedia(PHONE)
  const replace = useReplaceSecret(bot.id)
  const remove = useDeleteSecret(bot.id)
  const [replacing, setReplacing] = useState(false)
  return <div>
    <Row icon={<I icon={Key01Icon} size={20} className="text-hue-amber" />} title={secret.name} note={`${secret.hosts.join(', ')} · ${secret.placement === 'body' ? 'POST body' : 'Header'} · ${secret.usedAt ? `Used ${ago(secret.usedAt)} ago` : 'Not used yet'}`}>
      {bot.canEdit && !replacing && <>
        <Button variant="ghost" size="sm" onClick={() => setReplacing(true)}>Replace</Button>
        <ConfirmButton size="icon-sm" className="-mr-1.5 phone:-mr-3.5" label={`Remove ${secret.name}`} question={`Remove ${secret.name}?`} detail={`${bot.name} can’t call ${secret.hosts.join(', ')} with it anymore.`} action="Remove" onConfirm={() => remove.mutate(secret.id)}><I icon={Delete02Icon} size={16} /></ConfirmButton>
      </>}
    </Row>
    {replacing && <form className="flex gap-2 pr-2.5 pb-3 pl-[46px] phone:flex-wrap phone:justify-end phone:px-4" onSubmit={(event) => replace.mutate({ id: secret.id, value: formValues(event)('value') }, { onSuccess: () => setReplacing(false) })}>
      <Input type="password" name="value" aria-label={`New ${secret.name} key`} placeholder="Paste the new key" autoComplete="off" spellCheck={false} required maxLength={4000} autoFocus={!phone} className="flex-1 phone:basis-full" />
      <Button variant="ghost" onClick={() => { replace.reset(); setReplacing(false) }}>Cancel</Button>
      <Button type="submit" disabled={replace.isPending}>{replace.isPending ? 'Saving…' : 'Save'}</Button>
    </form>}
    <Feedback className="px-2.5 pb-3 phone:px-4" error={replacing && replace.error} message="Couldn’t replace this value. Check the new value and try again." />
  </div>
}
