import { lazyRetry, lazyView } from '@/components/error-boundary'
import { Suspense, useEffect, useRef } from 'react'
import { notice } from '@/lib/toast'
import { linkToken, routeOf } from '@/app/routes'
import { Gate } from '@/app/gate'
import { Shell, type ShellRoute } from '@/app/layout/shell'
import { useMe } from '@/lib/queries/people'
import { navigate, Redirect, usePath } from '@/lib/router'
import { RequestError } from '@/lib/api-client'
import { NotSetUp, ScanPage, useSignInLink, WithEscape } from '@/features/phone/scan-page'
import { HutsPage } from '@/features/phone/huts-page'
import { inLauncher, isPhone } from '@/lib/native'

const Welcome = lazyView(() => import('@/cloud/welcome').then((module) => module.Welcome))
const SettingsView = lazyRetry(() => import('@/app/routes/settings').then((module) => module.SettingsView))
const SharePage = lazyView(() => import('@/app/routes/share').then((module) => module.SharePage))
const SetupPage = lazyView(() => import('@/features/auth/pages').then((module) => module.SetupPage))
const TwoFactorPage = lazyView(() => import('@/features/auth/two-factor').then((module) => module.TwoFactorPage))
const SignInPage = lazyView(() => import('@/features/auth/pages').then((module) => module.SignInPage))
const ResetPage = lazyView(() => import('@/features/auth/pages').then((module) => module.ResetPage))
const InvitePage = lazyView(() => import('@/features/auth/pages').then((module) => module.InvitePage))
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
    return path.startsWith('/share/') ? <SharePage token={token} /> : <InvitePage token={token} />
  }
  return <SignedIn path={path} />
}

function SignedIn({ path }: { path: string }) {
  const route = routeOf(path)
  const background = useRef<Background>({ path: '/', route: { page: 'home', adding: false } })
  if (route.page === 'home' || route.page === 'bot' || route.page === 'inbox' || route.page === 'work' || route.page === 'new-thread') background.current = { path, route }
  const me = useMe()
  useLinkedNote()
  const close = () => navigate(background.current.path)
  // One SettingsView for /settings/* and /connections, so moving to Apps swaps content instead of closing and reopening.
  const settings = route.page === 'settings' ? route.tab : route.page === 'connections' ? 'apps' : undefined
  if (me.error instanceof RequestError && me.error.status === 401) return <Redirect to="/login" />
  if (me.data?.needsModel && path !== '/welcome') return <Redirect to="/welcome" />
  return <Gate me={me}>
    {path === '/welcome' ? <Welcome /> : <Shell route={route.page === 'settings' || route.page === 'connections' ? background.current.route : route} />}
    {settings !== undefined && <Suspense fallback={null}><SettingsView tab={settings} onClose={close} /></Suspense>}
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
