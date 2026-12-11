import { lazyRetry, lazyView } from '@/components/error-boundary'
import { Suspense, useEffect, useRef } from 'react'
import { toast, toastFailed } from '@/lib/toast'
import { routeOf } from '@/app/routes'
import { Gate } from '@/app/gate'
import { Shell, type ShellRoute } from '@/app/layout/shell'
import { useMe } from '@/lib/queries/people'
import { navigate, Redirect, usePath } from '@/lib/router'
import { RequestError } from '@/lib/api-client'
import { NotSetUp, ScanPage, useSignInLink, WithEscape } from '@/features/phone/scan-page'
import { HutsPage } from '@/features/phone/huts-page'
import { inLauncher, isPhone } from '@/lib/native'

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
  useSignInLink()
  if (isPhone() && inLauncher()) return new URLSearchParams(location.search).has('huts') ? <HutsPage /> : <ScanPage />
  if (path === '/huts' && isPhone()) return <HutsPage />
  if (path === '/add-hut' && isPhone()) return <ScanPage />
  if (path === '/setup' && isPhone()) return <WithEscape><NotSetUp /></WithEscape>
  if (path === '/setup') return <SetupPage />
  if ((path === '/login' || path === '/reset') && isPhone()) return <ScanPage expired={new URLSearchParams(location.search).get('error') === 'phone'} />
  if (path === '/login') return <SignInPage />
  if (path === '/two-factor') return <TwoFactorPage />
  if (path === '/reset') return <ResetPage />
  if (path.startsWith('/share/')) return <SharePage token={decodeURIComponent(path.slice('/share/'.length))} />
  if (path.startsWith('/invite/')) return <InvitePage token={decodeURIComponent(path.slice('/invite/'.length))} />
  return <SignedIn path={path} />
}

function SignedIn({ path }: { path: string }) {
  const route = routeOf(path)
  const background = useRef<Background>({ path: '/', route: { page: 'home', adding: false } })
  if (route.page === 'home' || route.page === 'agent' || route.page === 'agent-threads' || route.page === 'inbox' || route.page === 'work' || route.page === 'new-thread') background.current = { path, route }
  const me = useMe()
  useLinkedNote()
  const close = () => navigate(background.current.path)
  // One SettingsView for /settings/* and /connections, so moving to Apps swaps content instead of closing and reopening.
  const settings = route.page === 'settings' ? route.tab : route.page === 'connections' ? 'apps' : undefined
  if (me.error instanceof RequestError && me.error.status === 401) return <Redirect to="/login" />
  return <Gate me={me}>
    <Shell route={route.page === 'settings' || route.page === 'connections' ? background.current.route : route} />
    {settings !== undefined && <Suspense fallback={null}><SettingsView tab={settings} onClose={close} /></Suspense>}
  </Gate>
}

const TOASTER_READY_MS = 300
const PLATFORMS: Record<string, string> = { discord: 'Discord', slack: 'Slack', telegram: 'Telegram' }

function useLinkedNote() {
  useEffect(() => {
    const params = new URLSearchParams(location.search)
    const linked = params.get('linked')
    if (!linked) return
    setTimeout(() => {
      if (linked === 'expired') toastFailed('That link has expired', 'Press the button in the chat again for a new one.')
      else toast(`${PLATFORMS[linked] ?? linked} linked`, 'Go back and press the button again.')
    }, TOASTER_READY_MS)
    params.delete('linked')
    history.replaceState(null, '', `${location.pathname}${params.size ? `?${params}` : ''}${location.hash}`)
  }, [])
}
