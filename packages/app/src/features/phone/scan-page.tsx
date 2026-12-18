import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { ArrowLeft01Icon, QrCodeIcon } from '@hugeicons/core-free-icons'
import { Button } from '@/components/ui/button'
import { ConfirmButton } from '@/components/confirm-button'
import { Spinner } from '@/components/ui/spinner'
import { cn } from '@/lib/utils'
import { I } from '@/components/kit'
import { Hut } from '@/components/hut'
import { openhut } from '@/lib/openhut'
import { useEdgeSwipe } from '@/lib/edge'
import { navigate } from '@/lib/router'
import { CLOUD, hutAt, hutOf, launchTo, returnTo } from '@/lib/huts'
import { reachable } from '@/lib/reach'
import { Capacitor } from '@capacitor/core'
import { hereUrl, cameraAllowed, forgetHut, cameraDenied, coverLoad, inLauncher, LAUNCHER, onCameraAllowed, onLink, openHut, savedHuts, savedInstance, scan, shown, signIn, signInUrl, type Hut as SavedHut } from '@/lib/native'

const DEV_LINKS = import.meta.env.DEV || import.meta.env.VITE_PHONE_DEV_LINKS === '1'
const CAMERA_OPENS_MS = 1500
const BIG = 'h-[52px] w-full justify-center gap-2 rounded-[14px] text-base phone:h-[52px]'

const RETURN_KEY = 'openhut.scanOnReturn'

function stored(key: string): string | null {
  try { return localStorage.getItem(key) } catch { return null }
}

function store(key: string, value: string | null) {
  try { if (value === null) localStorage.removeItem(key); else localStorage.setItem(key, value) } catch { return }
}

// An https page can't fetch an http hut (mixed content), except on Android, which allows it: the shell's Can't reach guard catches those.
function answers(url: URL): Promise<boolean> {
  if (location.protocol === 'https:' && url.protocol === 'http:' && Capacitor.getPlatform() !== 'android') return Promise.resolve(true)
  return reachable(hutOf(url))
}

export function useSignInLink({ enabled = true, onStart, onWrong, onDown }: { enabled?: boolean; onStart?: () => void; onWrong?: () => void; onDown?: (host: string) => void } = {}) {
  useEffect(() => enabled ? onLink(async (link) => {
    if (!DEV_LINKS) return shown()
    const url = URL.canParse(link) ? signInUrl(new URL(link).searchParams.get('url') ?? '') : undefined
    const hut = url && url.origin === location.origin ? (await savedHuts()).find((each) => each.origin === hereUrl()) : undefined
    if (url && hut && await openhut.account.me().then(() => true, () => false)) {
      shown()
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
      return navigate('/huts?already=1')
    }
    if (url && onDown && !await answers(url)) {
      shown()
      return onDown(url.host)
    }
    if (url) {
      onStart?.()
      return void signIn(url)
    }
    shown()
    if (onWrong) onWrong()
    else if (!inLauncher()) location.replace('/login?error=phone')
  }) : undefined, [enabled])
}

export function ScanPage({ expired = false }: { expired?: boolean }) {
  const [problem, setProblem] = useState<'wrong' | 'camera' | 'unreachable'>()
  const [down, setDown] = useState('')
  const [checking, setChecking] = useState(false)
  const adding = new URLSearchParams(location.search).get('add')
  const [back, setBack] = useState(() => adding && URL.canParse(adding) ? adding.replace(/\/+$/, '') : undefined)
  const page = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const restored = (event: PageTransitionEvent) => { if (event.persisted) location.reload() }
    addEventListener('pageshow', restored)
    return () => removeEventListener('pageshow', restored)
  }, [])
  const [lapsed, setLapsed] = useState<SavedHut>()
  useEffect(() => {
    if (back) return
    const down = new URLSearchParams(location.search).get('unreachable')
    void Promise.all([savedHuts(), savedInstance()]).then(([huts, instance]) => {
      const here = !inLauncher() && location.pathname === '/login' && !expired ? huts.find((hut) => hut.origin === hereUrl()) : undefined
      setLapsed(here)
      setBack(returnTo({ huts, instance, avoid: here?.origin ?? (down ? huts.find((hut) => new URL(hut.origin).host === down)?.origin : undefined) }))
    })
  }, [])
  const [signing, setSigning] = useState(false)
  const [ready, setReady] = useState(!inLauncher() || new URLSearchParams(location.search).has('scan'))
  useEffect(() => {
    if (ready) return
    void savedInstance().then((instance) => {
      const next = launchTo({ instance, search: location.search })
      if (next) location.replace(next); else setReady(true)
    })
  }, [ready])
  const unreachableAt = (host: string) => { setDown(host); setProblem('unreachable') }
  useSignInLink({ onStart: () => setSigning(true), onWrong: () => setProblem('wrong'), onDown: unreachableAt })
  const tap = async () => {
    if (cameraDenied() || !await cameraAllowed()) return setProblem('camera')
    setProblem(undefined)
    const started = Date.now()
    const text = await scan().catch((error: unknown) => {
      if (!/cancel/i.test(String(Reflect.get(Object(error), 'message'))) || Date.now() - started < CAMERA_OPENS_MS) setProblem('camera')
      return undefined
    })
    if (!text) return
    const url = signInUrl(text)
    if (!url) return setProblem('wrong')
    setChecking(true)
    const up = await answers(url)
    setChecking(false)
    if (!up) return unreachableAt(url.host)
    setSigning(true)
    await signIn(url)
  }
  useEffect(() => {
    if (!ready) return
    shown()
    if (new URLSearchParams(location.search).get('scan') === 'now') void tap()
  }, [ready])
  useEffect(() => {
    const waiting = problem === 'camera' || stored(RETURN_KEY) === '1'
    return waiting ? onCameraAllowed(() => { store(RETURN_KEY, null); void tap() }) : undefined
  }, [problem])
  if (!ready) return <div className="h-dvh bg-sidebar" />
  if (signing) return <div role="status" className="flex h-dvh flex-col items-center bg-sidebar px-8 pt-[calc(50dvh-48px)] text-center text-ink">
    <Hut className="mb-7 size-24" />
    <span className="flex items-center gap-2 text-base text-body"><Spinner />Signing in…</span>
  </div>
  const wrong = problem === 'wrong' || problem === 'unreachable'
  const unreachable = new URLSearchParams(location.search).get('unreachable')
  if (unreachable && !problem) return <Unreachable host={unreachable} />
  const another = !!adding || (!!unreachable && !!back)
  const again = lapsed && !wrong
  const title = expired ? 'This code expired' : problem === 'unreachable' ? `Can’t reach ${down}` : wrong ? 'That’s not a sign-in code' : again ? `Sign in again to ${lapsed.name}` : another ? 'Add a hut' : 'Welcome to OpenHut'
  const line = expired ? 'Each code works once, for 5 minutes. Make a new one in Settings › Phone on your computer.' : problem === 'unreachable' ? `${down} isn’t answering. Check the hut is running and this phone can reach it.` : again ? `You’re signed out of ${location.host}. Scan the code in Settings › Phone there.` : another ? 'Scan the code in Settings › Phone on that hut, on your computer.' : 'Scan the code in Settings › Phone on your computer.'
  return <div ref={page} className={'flex h-dvh flex-col overflow-y-auto bg-sidebar pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] text-center text-ink'}>
    <title>{`${title} · OpenHut`}</title>
    {back && (adding || expired || wrong || lapsed) && <><Button type="button" variant="bare" data-back aria-label="Back" className="fixed top-[calc(env(safe-area-inset-top)+4px)] left-2 z-50 flex h-11 items-center gap-0.5 px-1 text-base text-ink" onClick={() => goBack(back)}><I icon={ArrowLeft01Icon} size={20} />Back</Button><EdgeBack page={page} onBack={() => goBack(back)} /></>}
    <div className="flex flex-1 shrink-0 flex-col items-center px-8 pt-[calc(50dvh-48px-env(safe-area-inset-top))]">
      <Hut mood={expired || wrong ? 'worried' : undefined} className="mb-7 size-24" />
      <h1 className="m-0 text-[24px]/[32px] font-semibold tracking-[-.03em] text-balance">{title}</h1>
      <p className="m-0 mt-2 max-w-[300px] text-base text-balance text-body">{line}</p>
    </div>
    <div className="flex shrink-0 flex-col items-center gap-4 px-6 pt-4 pb-6">
      {problem === 'camera' && <>
        <p role="alert" className="m-0 text-base/[21px] text-balance text-body">Couldn’t open the camera. Let OpenHut use it in Settings, then come back.</p>
        <Button type="button" className={BIG} onClick={() => { store(RETURN_KEY, '1'); location.href = 'app-settings:' }}>Open Settings</Button>
      </>}
      {problem !== 'camera' && <Button type="button" className={BIG} disabled={checking} onClick={() => void tap()}>{checking ? <><Spinner />Checking…</> : <><I icon={QrCodeIcon} size={20} />{expired || wrong ? 'Scan again' : 'Scan QR code'}</>}</Button>}
      {inLauncher() && !back && <Button type="button" variant="link" className="h-11 text-base font-normal text-mute" onClick={() => location.replace(`${CLOUD}/`)}>Sign in with email</Button>}
    </div>
  </div>
}

function goBack(origin: string) {
  if (origin === hereUrl()) return navigate('/', true)
  void openHut(origin)
}

function EdgeBack({ page, onBack }: { page: RefObject<HTMLElement | null>; onBack: () => void }) {
  useEdgeSwipe({ page, onBack })
  return null
}

function Unreachable({ host }: { host: string }) {
  const [trying, setTrying] = useState(false)
  const [hut, setHut] = useState<SavedHut>()
  useEffect(() => { void savedHuts().then((huts) => setHut(hutAt({ huts, host }))) }, [host])
  const huts = () => location.replace(`${LAUNCHER}/?huts`)
  return <div className="flex h-dvh flex-col overflow-y-auto bg-sidebar pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] text-center wrap-anywhere text-ink">
    <title>{`Can’t reach ${hut?.name ?? host} · OpenHut`}</title>
    <div className="flex flex-1 shrink-0 flex-col items-center justify-center px-8 pt-8">
      <Hut mood="asleep" className="mb-7 size-24" />
      <h1 className="m-0 text-[24px]/[32px] font-semibold tracking-[-.03em] text-balance">Can’t reach {hut?.name ?? host}</h1>
      <p className="m-0 mt-2 max-w-[300px] text-base text-balance text-body">{host} isn’t answering.</p>
    </div>
    <div className="flex shrink-0 flex-col items-center gap-3 px-6 pt-4 pb-6">
      <Button type="button" className={BIG} disabled={trying} onClick={() => { setTrying(true); void savedInstance().then((instance) => location.replace(instance ? `${instance}/` : `${LAUNCHER}/?scan`)) }}>{trying ? <><Spinner />Trying…</> : 'Try again'}</Button>
      <Button type="button" variant="secondary" className={BIG} onClick={huts}>Your huts</Button>
      {hut && <ConfirmButton variant="link" className="h-11 text-base text-destructive" question={`Remove ${hut.name}?`} detail="Only from this phone." action="Remove" onConfirm={() => forgetHut(hut.origin).then(huts)}>Remove from this phone</ConfirmButton>}
    </div>
  </div>
}

export function WithEscape({ children }: { children: ReactNode }) {
  const away = () => void Promise.all([savedHuts(), savedInstance()]).then(([huts, instance]) => {
    const other = returnTo({ huts, instance })
    coverLoad()
    location.replace(`${LAUNCHER}/?scan${other ? `&add=${encodeURIComponent(other)}` : ''}`)
  })
  useEffect(() => { shown() }, [])
  useEffect(() => {
    let start: number | undefined
    const down = (event: TouchEvent) => { start = (event.touches[0]?.clientX ?? 99) < 24 ? event.touches[0]?.clientX : undefined }
    const up = (event: TouchEvent) => { if (start !== undefined && (event.changedTouches[0]?.clientX ?? 0) - start > 80) away(); start = undefined }
    window.addEventListener('touchstart', down, { passive: true })
    window.addEventListener('touchend', up)
    return () => { window.removeEventListener('touchstart', down); window.removeEventListener('touchend', up) }
  }, [])
  return <>
    {children}
    <Button type="button" variant="bare" data-back aria-label="Back" className="fixed top-[calc(env(safe-area-inset-top)+4px)] left-2 z-50 flex h-11 items-center gap-0.5 px-1 text-base text-ink" onClick={away}><I icon={ArrowLeft01Icon} size={20} />Back</Button>
  </>
}

export function NotSetUp() {
  return <div className="flex h-dvh flex-col items-center justify-center bg-sidebar px-6 pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] text-center text-ink">
    <title>Finish setting up · OpenHut</title>
    <Hut mood="building" className="mb-7 size-24" />
    <h1 className="m-0 text-[24px]/[32px] font-semibold tracking-[-.03em] text-balance">Not set up yet</h1>
    <p className="m-0 mt-2 max-w-[300px] text-base text-balance text-body">Finish setting up OpenHut on your computer first.</p>
    <Button type="button" className={cn(BIG, 'mt-8')} onClick={() => location.replace(`${LAUNCHER}/?scan`)}><I icon={QrCodeIcon} size={20} />Scan QR code instead</Button>
  </div>
}
