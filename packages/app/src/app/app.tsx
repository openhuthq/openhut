import { lazyRetry, lazyView, TabFallback } from '@/components/error-boundary'
import { Suspense, useEffect, useRef } from 'react'
import { notice } from '@/lib/toast'
import { linkToken, routeOf } from '@/app/routes'
import { Gate } from '@/app/gate'
import { Shell, type ShellRoute } from '@/app/layout/shell'
import { useMe } from '@/db/people'
import { PHONE, useMedia } from '@/lib/media'
import { navigate, Redirect, usePath } from '@/lib/router'
import { RequestError } from '@/lib/api-client'
import { inLauncher, isPhone } from '@/lib/native'
import { SharePage } from '@/features/artifacts'
import { InvitePage, ResetPage, SetupPage, SignInPage, TwoFactorPage } from '@/features/auth'
import { HutsPage, NotSetUp, ScanPage, WithEscape, useSignInLink } from '@/features/phone'
import { ChatMarkdown } from '@/features/threads'

const Welcome = lazyView(() => import('@/app/routes/welcome').then((module) => module.Welcome))
const SettingsView = lazyRetry(() => import('@/app/routes/settings').then((module) => module.SettingsView))
const PRELOAD_MS = 1500
if (typeof window !== 'undefined') setTimeout(() => void import('@/app/routes/settings').catch(() => undefined), PRELOAD_MS)

type Background = { path: string; route: ShellRoute }

export function App() {
  const path = usePath()
  const launcher = isPhone() && inLauncher()
  const scan = launcher ? !new URLSearchParams(location.search).has('huts') : isPhone() && (path === '/add-hut' || path === '/login' || path === '/reset')
  // ScanPage handles sign-in links itself, including invalid codes.
  useSignInLink({ enabled: !scan })
  if (scan) return <ScanPage expired={!launcher && path !== '/add-hut' && new URLSearchParams(location.search).get('error') === 'phone'} />
  if (launcher || (path === '/huts' && isPhone())) return <HutsPage />
  if (path === '/setup' && isPhone()) return <WithEscape><NotSetUp /></WithEscape>
  if (path === '/setup') return <SetupPage />
  if (path === '/login') return <SignInPage />
  if (path === '/two-factor') return <TwoFactorPage />
  if (path === '/reset') return <ResetPage />
  if (path.startsWith('/share/') || path.startsWith('/invite/')) {
    const token = linkToken(path)
    if (!token) return <Redirect to="/" />
    return path.startsWith('/share/') ? <SharePage token={token} Markdown={ChatMarkdown} /> : <InvitePage token={token} />
  }
  return <SignedIn path={path} />
}

function SignedIn({ path }: { path: string }) {
  const route = routeOf(path)
  const phone = useMedia(PHONE)
  const background = useRef<Background>({ path: '/', route: { page: 'home', adding: false } })
  const inShell = route.page === 'home' || route.page === 'bot' || route.page === 'inbox' || route.page === 'work' || route.page === 'new-thread' || (phone && route.page === 'settings')
  if (inShell) background.current = { path, route }
  const me = useMe()
  useLinkedNote()
  const close = () => navigate(background.current.path)
  // One SettingsView for /settings/* and /connections, so moving to Apps swaps content instead of closing and reopening.
  let settings: string | undefined
  if (route.page === 'settings') settings = route.tab
  else if (route.page === 'connections') settings = 'apps'
  const inlineSettings = phone && route.page === 'settings'
  const settingsView = settings !== undefined && <Suspense fallback={inlineSettings ? <TabFallback title="Settings" /> : null}><SettingsView tab={settings} inline={inlineSettings} onClose={close} /></Suspense>
  if (me.error instanceof RequestError && me.error.status === 401) return <Redirect to="/login" />
  if (me.data?.needsModel && path !== '/welcome') return <Redirect to="/welcome" />
  const shellRoute: ShellRoute = inShell ? route : background.current.route
  return <Gate me={me}>
    {path === '/welcome' ? <Welcome /> : <Shell route={shellRoute} settings={inlineSettings ? settingsView : undefined} />}
    {!inlineSettings && settingsView}
  </Gate>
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
