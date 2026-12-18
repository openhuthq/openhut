import { useQuery } from '@tanstack/react-query'
import * as z from 'zod/mini'
import type { Agent } from '@openhut/common/agents/agent.ts'
import { CopyButton } from '@/components/copy-button'
import { DialogCard } from '@/components/kit'
import { DesktopNav, PageHeader } from '@/components/page-header'
import { Button } from '@/components/ui/button'
import { DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { request } from '@/lib/api-client'
import { formValues } from '@/lib/form'
import { PHONE, useMedia } from '@/lib/media'
import { useUpdateAgent } from '@/lib/queries/agents'

const SshKey = z.object({ key: z.string() })

export function SshDialog({ agent, onClose }: { agent: Agent; onClose: () => void }) {
  const phone = useMedia(PHONE)
  const key = useQuery({ queryKey: ['ssh-key'], queryFn: () => request({ schema: SshKey, path: '/api/agents/ssh-key' }) })
  const update = useUpdateAgent(agent.id)
  const line = key.data && `umask 077 && mkdir -p ~/.ssh && echo '${key.data.key}' >> ~/.ssh/authorized_keys`
  const move = (ssh: string | null) => update.mutate({ ssh }, { onSuccess: onClose })
  const error = key.error ?? update.error
  return <DialogCard phoneTitle="Your own computer" onClose={onClose} className="w-[480px] gap-4 p-6 whitespace-normal phone:px-4">
    {!phone && <PageHeader as={DialogTitle} trailing={<DesktopNav onClick={onClose} />} title="Your own computer" className="mb-0 w-full px-0" />}
    <p className="m-0 text-sm text-body">{agent.name} will run commands over SSH without using Cloud compute credits. Use a dedicated account on an internet-accessible server.</p>
    <div className="grid gap-2"><span className="text-sm text-ink">1. Run this on the computer</span>
      <code className="block max-h-24 overflow-y-auto rounded-lg bg-hover p-3 text-xs wrap-anywhere">{line ?? 'Getting your key…'}</code>
      {line && <CopyButton text={line} label="Copy" className="justify-self-start" />}</div>
    <form className="grid gap-2" onSubmit={(event) => move(formValues(event)('ssh').trim())}>
      <label className="grid gap-2 text-sm text-ink">2. Enter your SSH address<Input name="ssh" required autoComplete="off" spellCheck={false} placeholder="ubuntu@203.0.113.7" defaultValue={agent.ssh ?? ''} /></label>
      <p className="m-0 text-xs text-mute">Anyone who can chat with {agent.name} can run commands as this user. Files stay on the original computer. Browser and live previews require Cloud.</p>
      {error && <p role="alert" className="m-0 text-xs text-fail">{error.message}</p>}
      <div className="flex justify-end gap-2">
        {agent.ssh && <Button type="button" variant="secondary" disabled={update.isPending} onClick={() => move(null)}>Use Cloud</Button>}
        <Button type="submit" disabled={!line || update.isPending}>{update.isPending ? 'Connecting…' : 'Connect'}</Button>
      </div>
    </form>
  </DialogCard>
}
