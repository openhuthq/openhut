import { PageAction, PageHeader, DesktopNav } from '@/components/ui/page-header'
import { PhoneNav } from '@/components/phone-nav'
import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Delete02Icon, RefreshIcon, UnfoldMoreIcon } from '@hugeicons/core-free-icons'
import type { Bot } from '@openhut/common/bots/bot.ts'
import { Button } from '@/components/ui/button'
import { AskBot } from '@/components/ask-bot'
import { EmptyState } from '@/components/empty-state'
import { SettingsSkeleton } from '@/components/rows'
import { AlertDialog } from '@/components/ui/alert-dialog'
import { Dialog, DialogFoot, DialogTitle } from '@/components/ui/dialog'
import { DropdownMenu, DropdownMenuTrigger, Choice, MenuCard } from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { CopyButton } from '@/components/copy-button'
import { ConfirmButton } from '@/components/confirm-button'
import { WebhookRows } from '@/components/bot-rows'
import { ErrorNote, LoadError } from '@/components/error-note'
import { I } from '@/components/ui/icon'
import { DialogCard } from '@/components/window'
import { Details } from '@/components/request-card'
import { PreviewCard } from '@/components/call-card'
import { masked, oneLink } from '@openhut/common/webhooks/setup.ts'
import { pretty } from '@openhut/common/threads/json.ts'
import { useCreateWebhook, useDeleteWebhook, useRotateWebhook, useUpdateWebhook, useWebhooks, type Webhook } from '@/db/webhooks'
import { ago } from '@/lib/format'
import { formValues } from '@/lib/form'
import { Feedback } from '@/components/feedback'
import { PHONE, useMedia } from '@/lib/media'
import { afterPageChange } from '@/components/push-list'
import { botPath } from '@/config/paths'
import { navigate, open, useOpen, usePath } from '@/lib/router'

export function WebhooksDialog({ bot, selected, onClose }: { selected?: string; bot: Bot; onClose: () => void }) {
  const overlay = useOpen()
  // Earlier standalone links kept the webhook ID in the query.
  if (!selected && overlay?.startsWith('webhooks:')) selected = overlay.slice('webhooks:'.length)
  const setup = usePath() === botPath({ botId: bot.id, dialog: 'setup', detail: 'webhooks' })
  const [adding, setAdding] = useState(false)
  const phone = useMedia(PHONE)
  const webhooks = useWebhooks(bot.id, bot.canEdit)
  const create = useCreateWebhook(bot.id)
  if (!selected && (setup || adding)) return <AddWebhook bot={bot} onClose={setup ? onClose : () => setAdding(false)} onAdded={(id) => { setAdding(false); open(`webhooks:${id}`) }} />
  const footer = webhooks.data && <>
    <form className="flex items-center gap-2 border-t border-hair p-4" onSubmit={(event) => {
      event.preventDefault()
      const form = event.currentTarget
      create.mutate({ name: formValues(event)('name') }, { onSuccess: () => form.reset() })
    }}>
      <Input name="name" aria-label="Webhook name" placeholder="What calls it, like DigitalOcean alerts" maxLength={60} required pattern=".*\S.*" title="Give it a name." autoComplete="off" className="flex-1" />
      <Button type="submit" disabled={create.isPending}>{create.isPending ? 'Adding…' : 'Add'}</Button>
    </form>
    {create.error && <ErrorNote className="mx-4 mb-4 w-auto" message={create.error.message} />}
  </>
  const none = <EmptyState art="webhooks" title="No webhooks yet" line={`Another service can send work to ${bot.name}, like Stripe when a payment fails.`} />
  if (phone) return <PhoneWebhooks id={selected} bot={bot} items={webhooks.data} onClose={onClose} none={none} onAdd={() => setAdding(true)}>
    <LoadError of={webhooks} />
    {!webhooks.data && !webhooks.error && <div className="px-4"><SettingsSkeleton plain count={3} /></div>}
  </PhoneWebhooks>
  const items = selected ? webhooks.data?.filter((item) => item.id === selected) : webhooks.data
  return <DialogCard onClose={onClose} className="max-h-[min(680px,calc(100vh-48px))] w-[560px] gap-0 overflow-hidden p-0">
    <PageHeader as={DialogTitle} trailing={<DesktopNav onClick={onClose} />} title="Webhooks" className="mb-0 min-h-14 border-b border-hair" />
    <div className="flex min-h-0 flex-1 flex-col divide-y divide-hair overflow-auto px-4">
      <LoadError of={webhooks} />
      {!webhooks.data && !webhooks.error && <SettingsSkeleton plain count={3} />}
      {items && (items.length
        ? items.map((webhook) => <WebhookItem key={webhook.id} bot={bot} webhook={webhook} onRemoved={selected ? onClose : undefined} />)
        : selected ? <p className="py-4">This webhook is no longer available.</p>
        : <div className="py-10">{none}</div>)}
    </div>
    {!selected && footer}
  </DialogCard>
}

function AddWebhook({ bot, onClose, onAdded }: { bot: Bot; onClose: () => void; onAdded: (id: string) => void }) {
  const phone = useMedia(PHONE)
  const formId = useId()
  const create = useCreateWebhook(bot.id)
  const label = create.isPending ? 'Adding…' : 'Add'
  return <DialogCard title="Add webhook" phoneAction={<Button form={formId} type="submit" variant="action" disabled={create.isPending}>{label}</Button>} onClose={onClose} className="w-[480px]">
    <form id={formId} className="grid gap-4" onSubmit={(event) => create.mutate({ name: formValues(event)('name') }, { onSuccess: ({ id }) => onAdded(id) })}>
      <label className="grid gap-2 text-sm text-ink">Name<Input name="name" placeholder="What calls it, like DigitalOcean alerts" maxLength={60} required pattern=".*\S.*" title="Give it a name." autoComplete="off" /></label>
      <ErrorNote message={create.error?.message} />
      {!phone && <div className="flex justify-end gap-2"><Button variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" disabled={create.isPending}>{label}</Button></div>}
    </form>
  </DialogCard>
}

function PhoneWebhooks({ bot, id, items, onClose, none, onAdd, children }: {
  id?: string
  bot: Bot; items?: Webhook[]; onClose: () => void; none: ReactNode; onAdd: () => void; children: ReactNode
}) {
  const path = usePath()
  const setup = path === botPath({ botId: bot.id, dialog: 'setup', detail: 'webhooks' })
  const standalone = path === botPath({ botId: bot.id, dialog: 'webhooks' }) || path === botPath({ botId: bot.id, dialog: 'webhooks', detail: id })
  function show(next?: string) {
    if (standalone) navigate(botPath({ botId: bot.id, dialog: 'webhooks', detail: next }), true)
    else open(next ? `webhooks:${next}` : 'webhooks')
  }
  const item = items?.find((each) => each.id === id)
  const list = useRef<HTMLElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const previous = useRef<string | undefined>(id)
  const scroll = useRef(0)
  const back = setup ? onClose : () => show()

  useLayoutEffect(() => {
    const saved = previous.current
    previous.current = id
    if (id) heading.current?.focus({ preventScroll: true })
    else if (saved) return afterPageChange(() => {
      const row = list.current?.querySelector<HTMLElement>(`[data-item="webhooks:${CSS.escape(saved)}"] button`)
      if (list.current) list.current.scrollTop = scroll.current
      row?.focus({ preventScroll: true })
      row?.scrollIntoView({ block: 'nearest' })
    })
  }, [id])

  return <Dialog size="full" onClose={onClose} className="flex-col wrap-anywhere">
    <div key={id} className="flex min-h-0 flex-1 flex-col">
      <PageHeader as={DialogTitle} headingRef={heading} title="Webhooks"
        leading={<PhoneNav back={!!id} onClick={id ? back : onClose} />} actions={!id && items && <PageAction onClick={onAdd}>Add</PageAction>} />
      {children}
      {id ? item ? <WebhookItem key={item.id} bot={bot} webhook={item} onRemoved={back} />
        : items && <p className="p-4">This webhook is no longer available.</p> : <>
        {items?.length === 0 && <div className="min-h-0 flex-1 overflow-auto p-4">{none}</div>}
        {items && items.length > 0 && <nav ref={list} aria-label="Webhooks" className="min-h-0 flex-1 overflow-y-auto px-4">
          <WebhookRows webhooks={items} onOpen={(next) => { scroll.current = list.current?.scrollTop ?? 0; show(next) }} />
        </nav>}
      </>}
    </div>
  </Dialog>
}

function WebhookItem({ bot, webhook, onRemoved }: { bot: Bot; webhook: Webhook; onRemoved?: () => void }) {
  const update = useUpdateWebhook(bot.id)
  const remove = useDeleteWebhook(bot.id)
  function rename(field: HTMLInputElement) {
    const name = field.value.trim()
    field.value = name || webhook.name
    if (name && name !== webhook.name) update.mutate({ id: webhook.id, name })
  }
  return <section data-autofocus tabIndex={-1} className="flex flex-col gap-3 py-4 outline-none phone:min-h-0 phone:flex-1 phone:overflow-y-auto phone:px-4 phone:pt-0 phone:[&>*]:shrink-0">
    <div className="flex min-w-0 items-center gap-2">
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1">
        <Input key={webhook.name} aria-label="Name" defaultValue={webhook.name} maxLength={60} autoComplete="off" className="flex-1 font-medium phone:flex-none"
          onBlur={(event) => rename(event.currentTarget)} onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur() }} />
        <span className="text-xs text-mute">{webhook.lastAt ? `Last received ${ago(webhook.lastAt)} ago` : 'Nothing received yet'}</span>
      </div>
      <ConfirmButton size="icon-sm" label={`Delete ${webhook.name}`} question={`Delete ${webhook.name}?`} detail={`Calls to this address stop reaching ${bot.name}.`} action="Delete" onConfirm={() => { remove.mutate(webhook.id); onRemoved?.() }}><I icon={Delete02Icon} size={16} /></ConfirmButton>
    </div>
    <Field label="Address"><code className="min-w-0 flex-1 truncate font-mono text-xs text-ink phone:order-last phone:basis-full phone:whitespace-normal phone:overflow-visible" title={webhook.url}>{webhook.url}</code><CopyButton text={webhook.url} label="Copy" className="phone:ml-auto" variant="ghost" /></Field>
    <WebhookSecret botId={bot.id} webhook={webhook} />
    <Field label="Events"><EventsPicker value={webhook.threads} onPick={(threads) => update.mutate({ id: webhook.id, threads })} /></Field>
    <Feedback error={update.error} message="Couldn’t save that. Try again." />
    {webhook.refusedAt && <Feedback error message={`A call came ${ago(webhook.refusedAt)} ago without the right secret, so ${bot.name} didn’t get it. Check the secret in the service that calls it.`} />}
    {(!webhook.lastAt || webhook.refusedAt) && <div className="flex flex-col gap-2 text-caption text-body text-pretty">
      <p className="m-0">Paste the address and secret into the service that calls it, then <AskBot variant="link" bot={bot} label={`tell ${bot.name}`} text={`When “${webhook.name}” calls, `} /> what to do with each call.</p>
      {!webhook.rotationUncertain && <p className="m-0">Nowhere to paste our secret, like in Stripe? <CopyButton variant="link" className="px-0 font-medium phone:px-0" text={oneLink({ address: webhook.url, secret: webhook.secret })} label="Copy as one link" /></p>}
    </div>}
    {webhook.filter && <div className="flex min-w-0 items-start gap-2 text-caption"><span className="w-16 shrink-0 pt-1.5 text-mute">Wakes on</span>
      <span className="grid min-w-0 flex-1 gap-1.5"><code className="rounded-md bg-soft px-2 py-1.5 font-mono text-xs whitespace-pre-wrap text-ink [overflow-wrap:anywhere]">{webhook.filter}</code>
        {Boolean(webhook.skipped) && <span className="text-caption text-mute">{webhook.skipped} skipped since the last wake</span>}</span>
    </div>}
    {(webhook.lastPayload !== null || webhook.preview) && <div className="flex min-w-0 items-start gap-2 phone:flex-wrap">
      <div className="min-w-0 flex-1 phone:basis-full">{webhook.lastPayload !== null && <Details label="Last call"><pre className="m-0 max-h-56 overflow-auto phone:max-h-none phone:overflow-visible phone:wrap-anywhere font-mono text-xs whitespace-pre-wrap text-ink">{pretty(webhook.lastPayload)}</pre></Details>}</div>
      {webhook.preview && <PreviewCard card={webhook.preview} name={webhook.name} />}
    </div>}
  </section>
}

function WebhookSecret({ botId, webhook }: { botId: string; webhook: Webhook }) {
  const rotate = useRotateWebhook(botId, webhook.id)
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
      {webhook.rotationUncertain ? <Button ref={trigger} variant="secondary" onClick={rotate.refresh}>Refresh webhook</Button> : <>
        <code className="min-w-0 flex-1 truncate font-mono text-xs text-ink phone:order-last phone:basis-full phone:whitespace-normal phone:overflow-visible">{masked(webhook.secret)}</code>
        <div className="contents phone:ml-auto phone:flex phone:gap-2">
          {!rotate.pending && <CopyButton text={webhook.secret} label="Copy" variant="ghost" />}
          <Button ref={trigger} variant="ghost" size="sm" disabled={rotate.pending} onClick={() => { submitted.current = false; setAsking(true) }}><I icon={RefreshIcon} size={13} />New secret</Button>
        </div>
      </>}
    </Field>
    <Feedback error={webhook.rotationUncertain} message="The secret may have changed. Refresh the webhook before copying the secret or updating senders." />
    <AlertDialog title={`Replace the secret for ${webhook.name}?`} detail="Existing senders will stop authenticating until you update them with the new secret."
      open={asking} onOpenChange={(open) => { if (!open && !submitted.current) dismiss() }}>
      <DialogFoot>
        <Button ref={cancel} variant="secondary" disabled={rotate.pending} onClick={dismiss}>Cancel</Button>
        <Button variant="destructive" disabled={rotate.pending} onClick={submit}>{rotate.pending ? 'Replacing…' : 'Replace secret'}</Button>
      </DialogFoot>
    </AlertDialog>
  </>
}

type Threads = Webhook['threads']

const EVENTS: Record<Threads, string> = {
  group: 'Related ones together',
  each: 'Each one on its own',
}

function EventsPicker({ value, onPick }: { value: Threads; onPick: (threads: Threads) => void }) {
  return <DropdownMenu>
    <DropdownMenuTrigger render={<Button variant="secondary" size="sm" className="w-[200px] min-w-0 max-w-full justify-between phone:flex-1 phone:basis-52" />} aria-label={`Events: ${EVENTS[value]}`}>
      <span className="min-w-0 flex-1 truncate text-left">{EVENTS[value]}</span>
      <I icon={UnfoldMoreIcon} size={12} className="text-mute" />
    </DropdownMenuTrigger>
    <MenuCard label="Events">
      {(['group', 'each'] as const).map((each) => <Choice key={each} name={EVENTS[each]} selected={each === value} onClick={() => each !== value && onPick(each)} />)}
    </MenuCard>
  </DropdownMenu>
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <div className="flex min-h-8 min-w-0 items-center gap-2 text-caption phone:flex-wrap phone:gap-y-0"><span className="w-16 shrink-0 text-mute">{label}</span>{children}</div>
}
