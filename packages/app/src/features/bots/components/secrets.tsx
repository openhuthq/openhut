import { PHONE, useMedia } from '@/lib/media'
import { useState } from 'react'
import { Key01Icon } from '@hugeicons/core-free-icons'
import type { Bot } from '@openhut/common/bots/bot.ts'
import { BotSecret } from '@openhut/common/bots/secret.ts'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ConfirmButton } from '@/components/confirm-button'
import { ErrorNote } from '@/components/error-note'
import { I } from '@/components/ui/icon'
import { SceneLoading } from '@/components/empty-art'
import { EmptyState } from '@/components/empty-state'
import { formValues } from '@/lib/form'
import { ago } from '@/lib/format'
import { Feedback } from '@/components/feedback'
import { useDeleteSecret, useReplaceSecret, useSecrets } from '@/features/bots/api/secrets'

export function KeysList({ bot }: { bot: Bot }) {
  const secrets = useSecrets(bot.id)
  return <>
      <ErrorNote message={secrets.error?.message} />
      {!secrets.data && !secrets.error && <SceneLoading />}
      {secrets.data && (secrets.data.length
        ? secrets.data.map((secret) => <KeyRow key={secret.id} bot={bot} secret={secret} />)
        : <EmptyState art="vault" title="Nothing here yet" line={`When ${bot.name} needs a password or API key, it asks you in the chat.`} />)}
  </>
}

function KeyRow({ bot, secret }: { bot: Bot; secret: BotSecret }) {
  const phone = useMedia(PHONE)
  const replace = useReplaceSecret(bot.id)
  const remove = useDeleteSecret(bot.id)
  const [replacing, setReplacing] = useState(false)
  return <div className="flex flex-col gap-2 rounded-lg px-2 py-2 hover:bg-hover">
    <div className="flex min-w-0 items-center gap-3">
      <I icon={Key01Icon} size={17} className="shrink-0 text-hue-amber" />
      <span className="grid min-w-0 flex-1">
        <span className="truncate font-mono text-xs text-ink">{secret.name}</span>
        <span className="truncate text-xs text-mute">{secret.hosts.join(', ')} · {secret.placement === 'body' ? 'POST body' : 'Header'} · {secret.usedAt ? `Used ${ago(secret.usedAt)} ago` : 'Not used yet'}</span>
      </span>
      {bot.canEdit && !replacing && <span className="flex shrink-0 gap-1">
        <Button variant="ghost" size="sm" onClick={() => setReplacing(true)}>Replace</Button>
        <ConfirmButton size="sm" question={`Remove ${secret.name}?`} detail={`${bot.name} can’t call ${secret.hosts.join(', ')} with it anymore.`} action="Remove"
          failure="Couldn’t remove this item. Check the Vault and try again." onConfirm={() => remove.mutateAsync(secret.id)}>Remove</ConfirmButton>
      </span>}
    </div>
    {replacing && <form className="flex gap-2 pl-8 phone:flex-wrap phone:justify-end phone:pl-0" onSubmit={(event) => replace.mutate({ id: secret.id, value: formValues(event)('value') }, { onSuccess: () => setReplacing(false) })}>
      <Input type="password" name="value" aria-label={`New ${secret.name} key`} placeholder="Paste the new key" autoComplete="off" spellCheck={false} required maxLength={4000} autoFocus={!phone} className="flex-1 phone:basis-full" />
      <Button type="submit" size="sm" disabled={replace.isPending}>Save</Button>
      <Button variant="ghost" size="sm" onClick={() => { replace.reset(); setReplacing(false) }}>Cancel</Button>
    </form>}
    <Feedback error={replacing && replace.error} message="Couldn’t replace this value. Check the new value and try again." />
  </div>
}
