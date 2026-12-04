import { lazyRetry } from '@/components/error-boundary'
import { Suspense, useRef } from 'react'
import { routeOf } from '@/app/routes'
import { Gate } from '@/app/gate'
import { Shell, type ShellRoute } from '@/app/layout/shell'
import { useMe } from '@/lib/queries/people'
import { navigate, Redirect, usePath } from '@/lib/router'
import { RequestError } from '@/lib/api-client'
import { NotSetUp, ScanPage, useSignInLink, WithEscape } from '@/features/phone/scan-page'
import { isPhone, LAUNCHER } from '@/lib/native'
import { SharePage } from '@/app/routes/share'
import { InvitePage, ResetPage, SetupPage, SignInPage } from '@/features/auth/pages'

const SettingsView = lazyRetry(() => import('@/app/routes/settings').then((module) => module.SettingsView))
const PRELOAD_MS = 1500
if (typeof window !== 'undefined') setTimeout(() => void import('@/app/routes/settings').catch(() => undefined), PRELOAD_MS)

type Background = { path: string; route: ShellRoute }

export function App() {
  const path = usePath()
  useSignInLink()
  if (isPhone() && location.origin === LAUNCHER) return <ScanPage />
  if (path === '/add-hut' && isPhone()) return <ScanPage />
  if (path === '/setup' && isPhone()) return <WithEscape><NotSetUp /></WithEscape>
  if (path === '/setup') return <SetupPage />
  if (path === '/login' && isPhone() && !new URLSearchParams(location.search).has('password')) return <ScanPage expired={new URLSearchParams(location.search).get('error') === 'phone'} />
  if (path === '/login' && isPhone()) return <WithEscape><SignInPage /></WithEscape>
  if (path === '/login') return <SignInPage />
  if (path === '/reset' && isPhone()) return <WithEscape><ResetPage /></WithEscape>
  if (path === '/reset') return <ResetPage />
  if (path.startsWith('/share/')) return <SharePage token={decodeURIComponent(path.slice('/share/'.length))} />
  if (path.startsWith('/invite/')) return <InvitePage token={decodeURIComponent(path.slice('/invite/'.length))} />
  return <SignedIn path={path} />
}

function SignedIn({ path }: { path: string }) {
  const route = routeOf(path)
  const background = useRef<Background>({ path: '/', route: { page: 'home', adding: false } })
  if (route.page === 'home' || route.page === 'agent' || route.page === 'inbox' || route.page === 'tasks' || route.page === 'new-thread') background.current = { path, route }
  const me = useMe()
  const close = () => navigate(background.current.path)
  // One SettingsView for /settings/* and /connections, so moving to Apps swaps content instead of closing and reopening.
  const settings = route.page === 'settings' ? route.tab : route.page === 'connections' ? 'apps' : undefined
  if (me.error instanceof RequestError && me.error.status === 401) return <Redirect to="/login" />
  return <Gate me={me}>
    <Shell route={route.page === 'settings' || route.page === 'connections' ? background.current.route : route} />
    {settings !== undefined && <Suspense fallback={null}><SettingsView tab={settings} onClose={close} /></Suspense>}
  </Gate>
}
