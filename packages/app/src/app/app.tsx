import { lazyRetry, lazyView } from '@/components/error-boundary'
import { Suspense, useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { notice } from '@/lib/toast'
import { hasParentEntry, linkToken, needsNoModel, routeOf } from '@/app/routes'
import { Gate } from '@/app/gate'
import { Shell, type ShellRoute } from '@/app/layout/shell'
import { useMe } from '@/db/people'
import { useSetup } from '@/db/setup'
import { BASE } from '@/lib/base'
import { navigate, Redirect, underneath, usePath } from '@/lib/router'
import { pendingApp } from '@/lib/pending-app'
import { RequestError } from '@/lib/api-client'
import { SharePage } from '@/features/artifacts'
import { AllowAppPage, InvitePage, ResetPage, SetupPage, SignInPage, TwoFactorPage } from '@/features/auth'
import { ChatMarkdown } from '@/features/threads'

const Welcome = lazyView(() => import('@/app/routes/welcome').then((module) => module.Welcome))
const SettingsView = lazyRetry(() => import('@/app/routes/settings').then((module) => module.SettingsView))

type Background = { path: string; route: ShellRoute }

export function App() {
  const path = usePath()
  if (path === '/setup') return <SetupPage />
  if (path === '/login') return <SignInPage />
  if (path === '/two-factor') return <TwoFactorPage />
  if (path === '/reset') return <ResetPage />
  if (path === '/allow-app') return <AllowAppPage />
  if (path.startsWith('/share/') || path.startsWith('/invite/')) {
    const token = linkToken(path)
    if (!token) return <Redirect to="/" />
    return path.startsWith('/share/') ? <SharePage token={token} Markdown={ChatMarkdown} /> : <InvitePage token={token} />
  }
  return <SignedIn path={path} />
}

function SignedIn({ path }: { path: string }) {
  const route = routeOf(path)
  const background = useRef<Background>({ path: '/', route: { page: 'home', adding: false } })
  const inShell = route.page === 'home' || route.page === 'bot' || route.page === 'inbox' || route.page === 'apps'
  if (inShell) background.current = { path, route }
  const me = useMe()
  const setup = useSetup()
  useLinkedNote()
  const resuming = useMemo(() => me.data && path === '/' ? pendingApp.take() : undefined, [me.data, path])
  useEffect(() => { if (resuming) location.replace(resuming) }, [resuming])
  useEffect(() => { if (me.data) pendingApp.arrived() }, [me.data])
  const close = () => underneath(() => {
    if (hasParentEntry(history.state?.from, background.current.path)) history.back()
    else navigate(background.current.path, true)
  })
  // One SettingsView for /settings/* and /connections, so moving to Connections swaps content instead of closing and reopening.
  let settings: string | undefined
  if (route.page === 'settings') settings = route.tab
  else if (route.page === 'connections') settings = 'connections'
  const settingsView = settings !== undefined && <Suspense fallback={null}><SettingsView tab={settings} onClose={close} /></Suspense>
  if (me.error instanceof RequestError && me.error.status === 401) return <SignedOut path={path} />
  if (resuming) return null
  if (me.data?.needsModel && path !== '/welcome' && !needsNoModel(route)) return <Redirect to="/welcome" />
  const shellRoute: ShellRoute = inShell ? route : background.current.route
  return <Gate me={me} ready={!setup.isPending || setup.failureCount > 0}>
    {path === '/welcome' ? <Welcome /> : <Shell route={shellRoute} />}
    {settingsView}
    {route.page === 'missing' && <Missing to={background.current.path} />}
  </Gate>
}

// Signing in opens the page that was asked for, not Home.
function SignedOut({ path }: { path: string }) {
  useLayoutEffect(() => {
    if (path !== '/' || BASE) pendingApp.save()
    navigate('/login', true)
  }, [path])
  return null
}

function Missing({ to }: { to: string }) {
  useLayoutEffect(() => {
    navigate(to, true)
    setTimeout(() => notice({ failure: true, passing: true, title: 'That page doesn’t exist', note: 'The link may be wrong or out of date.' }), TOASTER_READY_MS)
  }, [to])
  return null
}

const TOASTER_READY_MS = 300
const PLATFORMS = new Map([['discord', 'Discord'], ['slack', 'Slack'], ['telegram', 'Telegram']])

function useLinkedNote() {
  useEffect(() => {
    const params = new URLSearchParams(location.search)
    const linked = params.get('linked')
    if (!linked) return
    setTimeout(() => {
      if (linked === 'expired') return notice({ failure: true, title: 'That link has expired', note: 'Press the button in the chat again for a new link.' })
      const platform = PLATFORMS.get(linked) ?? 'your chat'
      notice({ title: `Return to ${platform}`, note: 'Press the button in the chat again to continue.' })
    }, TOASTER_READY_MS)
    params.delete('linked')
    history.replaceState(history.state, '', `${location.pathname}${params.size ? `?${params}` : ''}${location.hash}`)
  }, [])
}
