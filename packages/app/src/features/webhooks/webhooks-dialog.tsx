import { PageHeader, DesktopNav } from '@/components/page-header'
import { PhoneNav } from '@/components/phone-nav'
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowRight01Icon, Delete02Icon, RefreshIcon, UnfoldMoreIcon } from '@hugeicons/core-free-icons'
import type { Agent } from '@openhut/common/agents/agent.ts'
import { Button } from '@/components/ui/button'
import { AlertDialog } from '@/components/ui/alert-dialog'
import { Dialog, DialogFoot, DialogTitle } from '@/components/ui/dialog'
import { DropdownMenu, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Tooltip } from '@/components/ui/tooltip'
import { CopyButton } from '@/components/copy-button'
import { useConfirming } from '@/components/confirm-button'
import { ErrorNote } from '@/components/error-note'
import { Choice, DialogCard, I, Loading, MenuCard, TINY_ICON, SOFT_TRIGGER } from '@/components/kit'
import { Details, Quiet } from '@/components/request-card'
import { PreviewCard } from '@/components/call-card'
import { pretty } from '@/lib/webhook-call'
import { useCreateWebhook, useDeleteWebhook, useRotateWebhook, useUpdateWebhook } from '@/features/webhooks/api'
import { useWebhooks, type Webhook } from '@/lib/queries/webhooks'
import { ago } from '@/lib/format'
import { formValues } from '@/lib/form'
import { Feedback } from '@/components/feedback'
import { PHONE, useMedia } from '@/lib/media'
import { afterPageChange, useEdgeBack } from '@/components/push-list'
import { agentPath } from '@/config/paths'
import { navigate, open, useOpen, usePath } from '@/lib/router'
import { cn } from '@/lib/utils'


export function WebhooksDialog({ agent, selected, onClose }: { selected?: string; agent: Agent; onClose: () => void }) {
  const overlay = useOpen()
  // Earlier standalone links kept the webhook ID in the query.
  if (!selected && overlay?.startsWith('webhooks:')) selected = overlay.slice('webhooks:'.length)
  const webhooks = useWebhooks(agent.id, agent.canEdit)
  const create = useCreateWebhook(agent.id)
  const footer = webhooks.data && <>
    <form className="flex items-center gap-2 border-t border-hair px-6 py-4 phone:shrink-0 phone:flex-wrap phone:px-4 phone:py-3" onSubmit={(event) => {
      event.preventDefault()
      const form = event.currentTarget
      create.mutate({ name: formValues(event)('name') }, { onSuccess: () => form.reset() })
    }}>
      <Input name="name" aria-label="Webhook name" placeholder="What calls it, like DigitalOcean alerts" maxLength={60} required className="flex-1 phone:min-w-0 phone:basis-48 phone:h-11 phone:text-[16px]" />
      <Button type="submit" className="phone:grow" disabled={create.isPending}>Add webhook</Button>
    </form>
    {create.error && <ErrorNote className="mx-6 mb-4 w-auto" message={create.error.message} />}
  </>
  if (useMedia(PHONE)) return <PhoneWebhooks id={selected} agent={agent} items={webhooks.data} onClose={onClose} footer={footer}>
    <ErrorNote className="mx-5 mt-3 w-auto" message={webhooks.error?.message} />
    {!webhooks.data && !webhooks.error && <Loading />}
  </PhoneWebhooks>
  const items = selected ? webhooks.data?.filter((item) => item.id === selected) : webhooks.data
  return <DialogCard onClose={onClose} className="max-h-[min(680px,calc(100vh-48px))] w-[560px] gap-0 overflow-hidden p-0">
    <PageHeader as={DialogTitle} trailing={<DesktopNav onClick={onClose} />} title="Webhooks" className="mb-0 min-h-14 border-b border-hair" />
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto px-6 pb-4 phone:px-3">
      <ErrorNote message={webhooks.error?.message} />
      {!webhooks.data && !webhooks.error && <Loading />}
      {items && (items.length
        ? items.map((webhook) => <WebhookItem key={webhook.id} agent={agent} webhook={webhook} onRemoved={selected ? onClose : undefined} />)
        : selected ? <p>This webhook is no longer available.</p>
        : <Quiet agent={agent} line={`No webhooks yet. Add one here, or ask ${agent.name} for one.`} />)}
    </div>
    {!selected && footer}
  </DialogCard>
}

function PhoneWebhooks({ agent, id, items, onClose, footer, children }: {
  id?: string
  agent: Agent; items?: Webhook[]; onClose: () => void; footer: ReactNode; children: ReactNode
}) {
  const path = usePath()
  const setup = path === agentPath({ agentId: agent.id, dialog: 'setup', detail: 'webhooks' })
  const standalone = path === agentPath({ agentId: agent.id, dialog: 'webhooks' }) || path === agentPath({ agentId: agent.id, dialog: 'webhooks', detail: id })
  function show(next?: string) {
    if (standalone) navigate(agentPath({ agentId: agent.id, dialog: 'webhooks', detail: next }), true)
    else open(next ? `webhooks:${next}` : 'webhooks')
  }
  const item = items?.find((each) => each.id === id)
  const list = useRef<HTMLElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const previous = useRef<string | undefined>(id)
  const scroll = useRef(0)
  const back = setup ? onClose : () => show()
  const detail = useRef<HTMLDivElement>(null)
  useEdgeBack({ page: detail, onBack: back })

  useLayoutEffect(() => {
    const saved = previous.current
    previous.current = id
    if (id) heading.current?.focus({ preventScroll: true })
    else if (saved) return afterPageChange(() => {
      const row = list.current?.querySelector<HTMLElement>(`[data-item="${CSS.escape(saved)}"]`)
      if (list.current) list.current.scrollTop = scroll.current
      row?.focus({ preventScroll: true })
      row?.scrollIntoView({ block: 'nearest' })
    })
  }, [id])

  return <Dialog size="full" onClose={onClose} className="flex-col wrap-anywhere">
    <div key={id} ref={id ? detail : undefined} className="flex min-h-0 flex-1 flex-col">
      <PageHeader as={DialogTitle} headingRef={heading} title={setup && !id ? 'Add webhook' : 'Webhooks'}
        leading={<PhoneNav back={!!id} onClick={id ? back : onClose} />} />
      {children}
      {id ? item ? <WebhookItem key={item.id} agent={agent} webhook={item} onRemoved={back} />
        : items && <p className="p-4">This webhook is no longer available.</p> : <>
        {!setup && items?.length === 0 && <div className="min-h-0 flex-1 overflow-auto p-4"><Quiet agent={agent} line={`No webhooks yet. Add one here, or ask ${agent.name} for one.`} /></div>}
        {!setup && items && items.length > 0 && <nav ref={list} aria-label="Webhooks" className="min-h-0 flex-1 overflow-y-auto px-4">
          {items.map((each) => <Button key={each.id} data-item={each.id} type="button" variant="bare"
            className="flex min-h-14 w-full items-center gap-3 border-b border-hair py-3 hover:bg-hover"
            onClick={() => { scroll.current = list.current?.scrollTop ?? 0; show(each.id) }}>
            <span className="grid min-w-0 flex-1 gap-1">
              <span className="text-base font-medium">{each.name}</span>
              <span className="text-[13px] text-mute">{each.lastAt ? `Last called ${ago(each.lastAt)} ago` : 'Not called yet'}</span>
            </span>
            <I icon={ArrowRight01Icon} size={16} className="shrink-0 text-mute" />
          </Button>)}
        </nav>}
        {footer}
      </>}
    </div>
  </Dialog>
}

function WebhookItem({ agent, webhook, onRemoved }: { agent: Agent; webhook: Webhook; onRemoved?: () => void }) {
  const update = useUpdateWebhook(agent.id)
  const remove = useDeleteWebhook(agent.id)
  const { confirming, setConfirming, box } = useConfirming()
  return <section ref={box} className="flex flex-col gap-3 rounded-xl bg-sidebar p-4 phone:bg-transparent phone:pt-0 phone:min-h-0 phone:flex-1 phone:overflow-y-auto phone:rounded-none phone:[&>*]:shrink-0">
    <div className="flex min-w-0 items-center gap-2">
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3">
        <span className="min-w-0 flex-auto text-sm font-medium text-ink wrap-anywhere">{webhook.name}</span>
        <span className="text-xs text-mute">{webhook.lastAt ? `Last called ${ago(webhook.lastAt)} ago` : 'Not called yet'}</span>
      </div>
      {!confirming && <Tooltip label="Delete webhook"><Button type="button" variant="bare" className={cn(TINY_ICON, 'text-fail phone:size-11')} aria-label={`Delete ${webhook.name}`} onClick={() => setConfirming(true)}><I icon={Delete02Icon} size={15} /></Button></Tooltip>}
    </div>
    <Field label="Address"><code className="min-w-0 flex-1 truncate font-mono text-xs text-ink phone:order-last phone:basis-full phone:whitespace-normal phone:overflow-visible" title={webhook.url}>{webhook.url}</code><CopyButton text={webhook.url} label="Copy" className="phone:ml-auto" variant="ghost" /></Field>
    <WebhookSecret agentId={agent.id} webhook={webhook} />
    <Field label="Threads"><ThreadsPicker value={webhook.threads} disabled={update.isPending} onPick={(threads) => update.mutate({ id: webhook.id, threads })} /></Field>
    <Feedback error={update.error} message="Couldn’t save the Threads choice. Check it and try again." />
    {webhook.filter && <div className="flex min-w-0 items-start gap-2 text-[13px]"><span className="w-16 shrink-0 pt-1.5 text-mute">Wakes on</span>
      <span className="grid min-w-0 flex-1 gap-1.5"><code className="rounded-md bg-soft px-2 py-1.5 font-mono text-xs whitespace-pre-wrap text-ink [overflow-wrap:anywhere]">{webhook.filter}</code>
        {Boolean(webhook.skipped) && <span className="text-[13px] text-mute">{webhook.skipped} skipped since the last wake</span>}</span>
    </div>}
    {(webhook.lastPayload !== null || webhook.preview) && <div className="flex min-w-0 items-start gap-2 phone:flex-wrap">
      <div className="min-w-0 flex-1 phone:basis-full">{webhook.lastPayload !== null && <Details label="Last call"><pre className="m-0 max-h-56 overflow-auto phone:max-h-none phone:overflow-visible phone:wrap-anywhere font-mono text-xs whitespace-pre-wrap text-ink">{pretty(webhook.lastPayload)}</pre></Details>}</div>
      {webhook.preview && <PreviewCard card={webhook.preview} name={webhook.name} />}
    </div>}
    {confirming && <div className="flex items-center gap-2 text-[13px] phone:flex-wrap">
      <span>Calls to this address stop reaching {agent.name}.</span>
      <span className="ml-auto flex gap-2"><Button type="button" variant="secondary" size="sm" autoFocus onClick={() => setConfirming(false)}>Cancel</Button>
        <Button type="button" variant="destructive" size="sm" disabled={remove.isPending} onClick={() => remove.mutate(webhook.id, { onSuccess: onRemoved })}>Delete</Button></span>
    </div>}
    <Feedback error={remove.error} message="This webhook may still receive calls. Check it before trying Delete again." />
  </section>
}

function WebhookSecret({ agentId, webhook }: { agentId: string; webhook: Webhook }) {
  const rotate = useRotateWebhook(agentId, webhook.id)
  const [asking, setAsking] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const cancel = useRef<HTMLButtonElement>(null)
  const submitted = useRef(false)
  useLayoutEffect(() => {
    if (asking) return afterPageChange(() => cancel.current?.focus())
  }, [asking])
  function dismiss() {
    setAsking(false)
    afterPageChange(() => trigger.current?.focus())
  }
  function submit() {
    if (!asking || submitted.current || rotate.pending || webhook.rotationUncertain) return
    submitted.current = true
    rotate.submit(undefined, { onSettled: dismiss })
  }
  return <>
    <Field label="Secret">
      {webhook.rotationUncertain ? <Button ref={trigger} type="button" variant="secondary" onClick={rotate.refresh}>Refresh webhook</Button> : <>
        <code className="min-w-0 flex-1 truncate font-mono text-xs text-ink phone:basis-40 phone:whitespace-normal phone:overflow-visible">{`${webhook.secret.slice(0, 6)}••••••••${webhook.secret.slice(-4)}`}</code>
        <div className="contents phone:ml-auto phone:flex phone:gap-2">
          {!rotate.pending && <CopyButton text={webhook.secret} label="Copy" variant="ghost" />}
          <Button ref={trigger} type="button" variant="ghost" size="sm" disabled={rotate.pending} onClick={() => { submitted.current = false; setAsking(true) }}><I icon={RefreshIcon} size={13} className="text-hue-amber" />New secret</Button>
        </div>
      </>}
    </Field>
    <Feedback error={webhook.rotationUncertain} message="The secret may have changed. Refresh the webhook before copying the secret or updating senders." />
    <AlertDialog title={`Replace the secret for ${webhook.name}?`} detail="Existing senders will stop authenticating until you update them with the new secret."
      open={asking} onOpenChange={(open) => { if (!open && !submitted.current) dismiss() }}>
      <DialogFoot>
        <Button ref={cancel} type="button" variant="secondary" disabled={rotate.pending} onClick={dismiss}>Cancel</Button>
        <Button type="button" variant="destructive" disabled={rotate.pending} onClick={submit}>{rotate.pending ? 'Replacing…' : 'Replace secret'}</Button>
      </DialogFoot>
    </AlertDialog>
  </>
}

type Threads = Webhook['threads']

const THREADS: Record<Threads, string> = {
  group: 'Keep related together',
  each: 'New thread each call',
}

function ThreadsPicker({ value, disabled, onPick }: { value: Threads; disabled: boolean; onPick: (threads: Threads) => void }) {
  return <DropdownMenu>
    <DropdownMenuTrigger className={cn(SOFT_TRIGGER, 'phone:min-w-0 phone:flex-1 phone:basis-52')} disabled={disabled} aria-label={`Threads: ${THREADS[value]}`}>
      <span className="min-w-0 flex-1 truncate text-left">{THREADS[value]}</span>
      <I icon={UnfoldMoreIcon} size={12} className="text-mute" />
    </DropdownMenuTrigger>
    <MenuCard label="Threads">
      {(['group', 'each'] as const).map((each) => <Choice key={each} name={THREADS[each]} selected={each === value} onClick={() => each !== value && onPick(each)} />)}
    </MenuCard>
  </DropdownMenu>
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <div className="flex min-h-8 min-w-0 items-center gap-2 text-[13px] phone:flex-wrap phone:gap-y-0"><span className="w-16 shrink-0 text-mute">{label}</span>{children}</div>
}

