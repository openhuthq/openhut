import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Clock01Icon, RefreshIcon, StopCircleIcon } from '@hugeicons/core-free-icons'
import type { KeepAwake } from '@openhut/common/artifacts.ts'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger, MenuCheck } from '@/components/ui/dropdown-menu'
import { I, MenuCard } from '@/components/kit'
import { request } from '@/lib/api-client'
import { withBase } from '@/lib/base'
import { chatSay } from '@/lib/chat-say'
import { toast, toastError } from '@/lib/toast'
import { ArtifactView, type LivePreview } from '@/features/artifacts/artifact'
import { artifactKey } from '@/features/artifacts/artifact-card'

export const awakeLive = (view: ArtifactView): LivePreview | undefined => view.live && !view.live.asleep ? view.live : undefined

export function askAgent(text: string) {
  if (!chatSay.say(text)) toast('Open the chat to ask the agent.')
}

export function LivePill() {
  return <span className="inline-flex shrink-0 items-center gap-[5px] rounded-full bg-soft py-0.5 pr-2 pl-[7px] text-xs text-mute"><span className="size-[7px] shrink-0 rounded-full bg-pass" />Live</span>
}

export function LiveBar({ view, agentName, onReload }: { view: ArtifactView; agentName: string; onReload: () => void }) {
  const client = useQueryClient()
  const hold = useMutation({
    mutationFn: (awake: KeepAwake['awake']) => request({ schema: ArtifactView, path: `/api/artifacts/${encodeURIComponent(view.id)}/live`, method: 'PATCH', body: { awake } }),
    onSuccess: (next) => client.setQueryData(artifactKey(view.id), next),
    onError: toastError,
  })
  if (!view.live) return null
  if (view.live.asleep) return <div className="flex shrink-0 items-center gap-2 border-b border-hair bg-canvas py-2 pr-2.5 pl-4 text-[13px] text-body">
    <span className="size-[7px] shrink-0 rounded-full bg-mute-2" />
    <span className="min-w-0 flex-1">The live preview went to sleep, so this is the published version. Its last changes may not be published yet.</span>
    <Button variant="secondary" size="sm" type="button" onClick={() => askAgent(`Start the live preview of "${view.title}" (${view.id}) again.`)}>Edit live</Button>
  </div>
  const until = view.live.heldUntil ? new Date(view.live.heldUntil) : undefined
  return <div className="flex h-10 shrink-0 items-center gap-1.5 border-b border-hair bg-canvas px-2.5">
    <Button variant="ghost" size="icon-sm" type="button" aria-label="Reload" title="Reload" onClick={onReload}><I icon={RefreshIcon} size={15} /></Button>
    <span className="flex h-7 min-w-0 flex-1 items-center rounded-md bg-soft px-2.5 text-[13px] text-body"><span className="truncate">{location.host}{withBase(view.live.url)}</span></span>
    <DropdownMenu>
      <DropdownMenuTrigger className="flex h-7 shrink-0 items-center gap-1.5 rounded-md border-0 bg-transparent px-2 text-[13px] text-ink hover:bg-soft data-popup-open:bg-soft" disabled={hold.isPending}>
        <I icon={Clock01Icon} size={14} />{until ? `Awake until ${until.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : 'Awake while open'}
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
  </div>
}
