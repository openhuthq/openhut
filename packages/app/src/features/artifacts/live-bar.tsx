import { useState, type ReactNode } from 'react'
import { agentPath } from '@/config/paths'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Clock01Icon, RefreshIcon, StopCircleIcon } from '@hugeicons/core-free-icons'
import type { KeepAwake } from '@openhut/common/artifacts.ts'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger, MenuCheck } from '@/components/ui/dropdown-menu'
import { Dot, I, MenuCard } from '@/components/kit'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { request } from '@/lib/api-client'
import { withBase } from '@/lib/base'
import { chatSay } from '@/lib/chat-say'
import { Feedback } from '@/components/feedback'
import { ArtifactView, type LivePreview } from '@/features/artifacts/artifact'
import { artifactKey } from '@/features/artifacts/artifact-card'

export const awakeLive = (view: ArtifactView): LivePreview | undefined => view.live && !view.live.asleep ? view.live : undefined

export function LiveBar({ view, agentName, onReload, children }: { view: ArtifactView; agentName: string; onReload: () => void; children?: ReactNode }) {
  const client = useQueryClient()
  const [blocked, setBlocked] = useState(false)
  const hold = useMutation({
    mutationFn: (awake: KeepAwake['awake']) => request({ schema: ArtifactView, path: `/api/artifacts/${encodeURIComponent(view.id)}/live`, method: 'PATCH', body: { awake } }),
    onSuccess: (next) => client.setQueryData(artifactKey(view.id), next),
  })
  if (!view.live) return null
  if (view.live.asleep) return <>
    <div className="flex shrink-0 items-center gap-2 border-b border-hair bg-canvas py-2 pr-2.5 pl-4 text-[13px] text-body">
      <Dot tone="off" />
      <span className="min-w-0 flex-1">Preview asleep. Showing the published version.</span>
      <Button variant="secondary" size="sm" type="button" onClick={() => setBlocked(!chatSay.say(`Start the live preview of "${view.title}" (${view.id}) again.`))}>Edit live</Button>
      {children}
    </div>
    <Feedback className="px-3 py-2" error={blocked} message={<>Couldn’t send the request. <a className="underline" href={agentPath({ agentId: view.agentId })}>Open chat</a> and ask for a live preview.</>} />
  </>
  const until = view.live.heldUntil ? new Date(view.live.heldUntil) : undefined
  const awake = until ? `Awake until ${until.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : 'Awake while open'
  return <>
    <div className="flex h-10 shrink-0 items-center gap-1.5 border-b border-hair bg-canvas px-2.5 phone:h-11">
      <Button variant="ghost" size="icon-sm" type="button" aria-label="Reload" title="Reload" onClick={onReload}><I icon={RefreshIcon} size={15} /></Button>
      <Badge variant="secondary"><Dot tone="on" />Live</Badge>
      <Input readOnly aria-label="Live address" value={`${location.host}${withBase(view.live.url)}`} className="h-7 flex-1 text-[13px] phone:hidden" onFocus={(event) => event.currentTarget.select()} />
      <span className="flex-1 sm:hidden phone:block" />
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button type="button" variant="ghost" size="sm" disabled={hold.isPending} className="phone:min-w-11" aria-label={awake} title={awake} />}>
          <I icon={Clock01Icon} size={14} /><span className="phone:hidden">{awake}</span>
        </DropdownMenuTrigger>
        <MenuCard label="Keep awake" row>
          <DropdownMenuLabel>Keep {agentName}’s computer awake</DropdownMenuLabel>
          <DropdownMenuItem onClick={() => hold.mutate('open')}>While this panel is open<MenuCheck on={!until} /></DropdownMenuItem>
          <DropdownMenuItem onClick={() => hold.mutate('1h')}>For 1 hour</DropdownMenuItem>
          <DropdownMenuItem onClick={() => hold.mutate('4h')}>For 4 hours</DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={() => hold.mutate('sleep')}><I icon={StopCircleIcon} />Sleep now</DropdownMenuItem>
        </MenuCard>
      </DropdownMenu>
      {children}
    </div>
    <Feedback className="px-3 py-2" error={hold.error} message="Couldn’t change when the preview sleeps. Choose a time again." />
  </>
}
