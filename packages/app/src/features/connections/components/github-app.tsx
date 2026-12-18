import { ConnectionSetup } from '@/features/connections/components/connection-page'
import { closeInApp, isPhone, openInApp } from '@/lib/native'
import { useEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react'
import { AlertCircleIcon, CheckmarkCircle02Icon, CircleIcon } from '@hugeicons/core-free-icons'
import { useMutation, useQueries } from '@tanstack/react-query'
import { Button, buttonVariants } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Glyph } from '@/components/glyph'
import { ConfirmButton } from '@/components/confirm-button'
import { I, PILL, Row, Rows, SettingsSkeleton } from '@/components/kit'
import { Field } from '@/components/sheet'
import { initialsOf } from '@/lib/format'
import { appName, avatarUrl, ownerSuggestions, rememberOwner, setupStage, slugOf, type Owner } from '@/features/connections/github-setup'
import { Autocomplete, AutocompleteInput, AutocompleteItem, ComboboxContent, ComboboxList } from '@/components/ui/combobox'
import { fieldError, formError } from '@/lib/api-client'
import { open } from '@/lib/router'
import { PHONE, useMedia } from '@/lib/media'
import { cn } from '@/lib/utils'
import { createGithubApp, publicOrgsQuery, removeGithubApp, useGithubApp, useGithubAppChange } from '@/features/connections/api/github-app'

const OWNERS = 'openhut.github.owners'
const LOGIN = /^[a-z\d][a-z\d-]{0,38}$/i
const AVATAR_DELAY_MS = 300
const CLOSED_EARLY = 'GitHub closed before it finished.'
export const STEADY = 'mt-[max(24px,calc(50vh-150px))] mb-auto'
const CLOSED_GRACE_MS = 4000
const SIZES: Record<number, string> = { 20: 'size-5', 24: 'size-6', 28: 'size-7' }

export type Sheet = Pick<ComponentProps<typeof ConnectionSetup>, 'className' | 'icon' | 'title' | 'blurb' | 'safe' | 'error' | 'foot' | 'onSubmit' | 'children'>

export function GitHubRow() {
  const query = useGithubApp()
  const info = query.data
  if (!info) return query.error ? <Row icon={<Glyph name="github" size={20} />} title="GitHub" note="Couldn’t load GitHub settings" onClick={() => void query.refetch()}>Try again</Row> : <SettingsSkeleton />
  const app = info.app
  const asked = info.askedBy.length ? ` · ${info.askedBy.join(', ')} asked for it` : ''
  return <Row icon={<Glyph name="github" size={20} />} title="GitHub" note={app ? `${app.slug}[bot] · on ${app.owner}${repos(app.repositories, ' · ')}` : `Lets agents open pull requests as your team’s bot${asked}`}>
    <Button type="button" variant="ghost" className={PILL} data-admin-step="github" onClick={() => open('github')}>{app ? 'Manage' : 'Set up'}</Button>
  </Row>
}

export function GitHubDialogs({ opened, extra }: { opened: string | null; extra?: ReactNode }) {
  const info = useGithubApp().data
  if (!info || opened !== 'github') return null
  return <GitHubDialog onClose={() => open()} extra={info.app ? extra : undefined} />
}

function GitHubDialog({ onClose, extra }: { onClose: () => void; extra?: ReactNode }) {
  const { sheet } = useGithubSetup({ onClose })
  return <ConnectionSetup modal brand="github" className={STEADY} onClose={onClose} {...sheet}>{sheet.children}{extra}</ConnectionSetup>
}

function repos(count: number | null, before: string): string {
  if (count === null) return ''
  return `${before}${count} ${count === 1 ? 'repository' : 'repositories'}`
}

export function Avatar({ url, name, org, size = 24 }: { url: string; name: string; org: boolean; size?: number }) {
  const [broken, setBroken] = useState(false)
  const shape = org ? 'rounded-[5px]' : 'rounded-full'
  if (broken || !url) return <span className={cn(SIZES[size] ?? 'size-6', 'grid shrink-0 place-items-center bg-ink text-xs font-semibold text-card', shape)}>{initialsOf({ name, count: 1 })}</span>
  return <img src={url} alt="" width={size} height={size} onError={() => setBroken(true)} className={cn('shrink-0 object-cover shadow-[0_0_0_1px_var(--hair)]', shape)} />
}

function remembered(): string[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(OWNERS) ?? '[]')
    return Array.isArray(saved) ? saved.filter((each): each is string => typeof each === 'string') : []
  } catch {
    return []
  }
}

function remember(owner: string): void {
  try { localStorage.setItem(OWNERS, JSON.stringify(rememberOwner({ owners: remembered(), owner }))) } catch { return }
}

function usePublicOrgs(logins: string[]): Owner[] {
  return useQueries({
    queries: logins.filter((login) => LOGIN.test(login)).map(publicOrgsQuery),
    combine: (results) => results.flatMap((result) => result.data ?? []),
  })
}

function OwnerField({ owner, onChange, error }: { owner: string; onChange: (owner: string) => void; error?: string }) {
  const phone = useMedia(PHONE)
  const [saved] = useState(remembered)
  const login = useSettled(owner.trim())
  const known = saved.length ? saved : [login].filter(Boolean)
  const items = ownerSuggestions({ remembered: known, orgs: usePublicOrgs(known) })
  return <Field label="Owner" error={error}>
    <Autocomplete items={items} value={owner} onValueChange={(value) => onChange(value)} itemToStringValue={(item: Owner) => item.login} openOnInputClick>
      <span className="relative flex items-center">
        <span className="pointer-events-none absolute left-2 flex">{login ? <Avatar key={login} url={avatarUrl(login)} name={login} org size={20} /> : <Glyph name="github" size={20} />}</span>
        <AutocompleteInput render={<Input className="pl-9" />} placeholder="Empty for your own account" aria-label="Owner" autoComplete="off" spellCheck={false} autoFocus={!phone} />
      </span>
      <ComboboxContent>
        <ComboboxList>{(item: Owner) => <AutocompleteItem key={item.login} value={item}><Avatar url={item.avatarUrl} name={item.login} org={item.org} size={20} /><span className="truncate">{item.login}</span></AutocompleteItem>}</ComboboxList>
      </ComboboxContent>
    </Autocomplete>
  </Field>
}

function useSettled(value: string): string {
  const [settled, setSettled] = useState(value)
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), AVATAR_DELAY_MS)
    return () => clearTimeout(timer)
  }, [value])
  return settled
}

const Skeleton = ({ className }: { className: string }) => <i aria-hidden className={cn('block shrink-0 animate-pulse bg-soft', className)} />

function Status({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return <Rows><Row icon={icon} title={children} /></Rows>
}

export function useGithubSetup({ onClose, onDone }: { onClose: () => void; onDone?: () => void }): { started: boolean; sheet: Sheet } {
  const [started, setStarted] = useState(false)
  const [owner, setOwner] = useState(() => remembered()[0] ?? '')
  const [named, setNamed] = useState<string>()
  const [blocked, setBlocked] = useState<string>()
  const [lost, setLost] = useState(false)
  const tab = useRef<Window | null>(null)
  const query = useGithubApp({ live: started })
  const app = query.data?.app
  const stage = setupStage({ started, app })
  const login = owner.trim()
  const name = named ?? appName({ owner: login, host: location.hostname })
  const remove = useGithubAppChange(removeGithubApp)
  const unlisten = useRef<() => void>(undefined)
  const go = (url: string) => {
    if (isPhone()) {
      unlisten.current?.()
      unlisten.current = openInApp({ url, onClosed: () => { void query.refetch().then(({ data }) => { if (setupStage({ started: true, app: data?.app }) !== 'done') setStarted(false) }) } })
      return
    }
    if (tab.current && !tab.current.closed) tab.current.location.href = url
    else setBlocked(url)
  }
  const create = useMutation({
    mutationFn: createGithubApp,
    onSuccess: ({ url }) => go(url),
    onError: () => {
      tab.current?.close()
      setStarted(false)
    },
  })
  const start = () => {
    if (!isPhone()) tab.current = window.open('', 'openhut-github', 'popup,width=1020,height=780')
    setLost(false)
    setBlocked(undefined)
    setStarted(true)
    if (app) return go(app.installUrl)
    remember(login)
    create.mutate({ ...login && { owner: login }, name: name.trim() })
  }
  useEffect(() => {
    if (stage !== 'done') return
    tab.current?.close()
    if (isPhone()) closeInApp()
    unlisten.current?.()
    onDone?.()
  }, [stage])
  useEffect(() => {
    if (!started || stage === 'done' || isPhone()) return
    let closedAt = 0
    const timer = setInterval(() => {
      if (!tab.current?.closed) return
      if (!closedAt) void query.refetch()
      closedAt ||= Date.now()
      if (Date.now() - closedAt > CLOSED_GRACE_MS) setLost(true)
    }, 500)
    return () => clearInterval(timer)
  }, [started, stage])
  const cancel = () => {
    tab.current?.close()
    onClose()
  }
  const primary = (label: string) => <Button type="button" onClick={start}>{label}</Button>
  const openGithub = (url: string) => <a href={url} target="_blank" rel="noreferrer" className={buttonVariants({ variant: 'default' })} onClick={() => setBlocked(undefined)}>Open GitHub</a>
  const following = () => {
    if (lost) return primary('Try again')
    if (blocked) return openGithub(blocked)
    return <Button type="button" variant="secondary" onClick={() => tab.current?.focus()} className={isPhone() ? 'hidden' : undefined}>Show GitHub</Button>
  }
  const pending = <Skeleton className="size-5 rounded-full" />
  const idle = <I icon={CircleIcon} size={20} className="text-mute-2" />
  const stopped = <I icon={AlertCircleIcon} size={20} className="text-fail" />
  if (stage === 'form') return {
    started,
    sheet: {
      title: 'Set up GitHub',
      blurb: `Agents open pull requests as ${slugOf(name) || 'your bot'}[bot].`,
      error: formError(create.error, ['name', 'owner']),
      safe: isPhone() ? undefined : 'GitHub opens in a small window.',
      onSubmit: (event) => {
        event.preventDefault()
        start()
      },
      foot: <><Button type="button" data-cancel variant="secondary" onClick={cancel}>Cancel</Button><Button type="submit" disabled={!name.trim() || create.isPending}>Continue on GitHub</Button></>,
      children: <>
        <OwnerField owner={owner} onChange={setOwner} error={fieldError(create.error, 'owner')} />
        <Field label="Name" error={fieldError(create.error, 'name')}>
          <Input value={name} maxLength={34} onInput={(event) => setNamed(event.currentTarget.value)} aria-label="Name" autoComplete="off" spellCheck={false} />
        </Field>
      </>,
    },
  }
  if (!app) return {
    started,
    sheet: {
      icon: lost ? <Glyph name="github" size={28} /> : <Skeleton className="size-7 rounded-[6px]" />,
      title: `${slugOf(name).replaceAll('-', '\u2011')}[bot]`,
      blurb: `on ${login || 'your account'}`,
      safe: blocked && !lost ? 'Your browser blocked the window.' : undefined,
      foot: following(),
      children: lost ? <Status icon={stopped}>{CLOSED_EARLY}</Status> : <Status icon={pending}>Creating app…</Status>,
    },
  }
  const installed = stage === 'done' || (!started && !!app.repositories)
  const live = started && !installed
  const line = () => {
    if (installed) return <Status icon={<I icon={CheckmarkCircle02Icon} size={20} className="text-hue-green" />}><a href={app.installUrl} target="_blank" rel="noreferrer" className="text-ink underline-offset-2 hover:underline">Installed on {repos(app.repositories, '')}</a></Status>
    if (live && !lost) return <Status icon={pending}>Installing…</Status>
    if (lost) return <Status icon={stopped}>{CLOSED_EARLY}</Status>
    return <Status icon={idle}>{app.repositories === null ? 'GitHub didn’t answer' : 'Not installed yet'}</Status>
  }
  const action = () => {
    if (live) return following()
    if (!installed) return primary('Install on GitHub')
  }
  return {
    started,
    sheet: {
      icon: <Avatar url={app.avatarUrl} name={app.slug} org size={28} />,
      title: `${app.slug.replaceAll('-', '\u2011')}[bot]`,
      blurb: `on ${app.owner}`,
      safe: live ? (blocked && !lost ? 'Your browser blocked the window.' : undefined) : app.managed ? 'Run by OpenHut' : <ConfirmButton variant="destructive" size="sm" question="Remove GitHub?" detail="Agents lose access to GitHub." action="Remove"
        failure="Couldn’t remove GitHub. Check the app and try again." onConfirm={() => remove.mutateAsync(undefined).then(onClose)}>Remove</ConfirmButton>,
      foot: <>{!app.managed && <a href={app.settingsUrl} target="_blank" rel="noreferrer" className="inline-flex h-8 items-center text-[13px] text-mute no-underline hover:text-ink hover:underline">Add an avatar on GitHub</a>}{action()}</>,
      children: line(),
    },
  }
}
