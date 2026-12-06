import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { ArrowLeft01Icon, QrCodeIcon } from '@hugeicons/core-free-icons'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { cn } from '@/lib/utils'
import { I } from '@/components/kit'
import { Hut } from '@/components/hut'
import { Input } from '@/components/ui/input'
import { toast } from '@/lib/toast'
import { openhut } from '@/lib/openhut'
import { useEdgeSwipe } from '@/lib/edge'
import { navigate } from '@/lib/router'
import { returnTo } from '@/lib/huts'
import { hereUrl, cameraAllowed, cameraDenied, coverLoad, LAUNCHER, onCameraAllowed, onLink, openHut, openInstance, savedHuts, savedInstance, scan, shown, signIn, signInUrl, type Hut as SavedHut } from '@/lib/native'

const DEV_LINKS = import.meta.env.DEV || import.meta.env.VITE_PHONE_DEV_LINKS === '1'
const CAMERA_OPENS_MS = 1500
const BIG = 'h-[52px] w-full justify-center gap-2 rounded-[14px] text-[17px] phone:h-[52px]'

const RETURN_KEY = 'openhut.scanOnReturn'

function stored(key: string): string | null {
  try { return localStorage.getItem(key) } catch { return null }
}

function store(key: string, value: string | null) {
  try { if (value === null) localStorage.removeItem(key); else localStorage.setItem(key, value) } catch { return }
}

export function useSignInLink({ onStart, onWrong }: { onStart?: () => void; onWrong?: () => void } = {}) {
  useEffect(() => onLink(async (link) => {
    if (!DEV_LINKS) return shown()
    const url = URL.canParse(link) ? signInUrl(new URL(link).searchParams.get('url') ?? '') : undefined
    const hut = url && url.origin === location.origin ? (await savedHuts()).find((each) => each.origin === hereUrl()) : undefined
    if (url && hut && await openhut.account.me().then(() => true, () => false)) {
      shown()
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
      return void setTimeout(() => toast(`You’re already signed in to ${hut.name}`), 300)
    }
    if (url) {
      onStart?.()
      return void signIn(url)
    }
    shown()
    if (onWrong) onWrong()
    else if (location.origin !== LAUNCHER) location.replace('/login?error=phone')
  }), [])
}

export function ScanPage({ expired = false }: { expired?: boolean }) {
  const [problem, setProblem] = useState<'wrong' | 'camera' | 'address'>()
  const [asking, setAsking] = useState(() => new URLSearchParams(location.search).has('address'))
  const [address, setAddress] = useState(() => new URLSearchParams(location.search).get('address') ?? '')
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
      const here = location.origin !== LAUNCHER && location.pathname === '/login' && !expired ? huts.find((hut) => hut.origin === hereUrl()) : undefined
      setLapsed(here)
      setBack(returnTo({ huts, instance, avoid: here?.origin ?? (down ? huts.find((hut) => new URL(hut.origin).host === down)?.origin : undefined) }))
    })
  }, [])
  useEffect(() => {
    if (!asking) return
    const failed = new URLSearchParams(location.search).get('unreachable')
    if (failed) return setAddress((typed) => typed || failed)
    if (!adding) void savedInstance().then((instance) => { if (instance) setAddress((typed) => typed || instance.replace(/^https:\/\//, '')) })
  }, [asking])
  const [signing, setSigning] = useState(false)
  const [opening, setOpening] = useState(false)
  useEffect(() => {
    const cancelled = () => setOpening(false)
    addEventListener('openhut:cancelled', cancelled)
    return () => removeEventListener('openhut:cancelled', cancelled)
  }, [])
  const [ready, setReady] = useState(location.origin !== LAUNCHER || new URLSearchParams(location.search).has('scan'))
  useEffect(() => {
    if (ready) return
    void savedInstance().then((instance) => { if (instance) location.replace(`${instance}/`); else setReady(true) })
  }, [ready])
  useSignInLink({ onStart: () => setSigning(true), onWrong: () => setProblem('wrong') })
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
    setSigning(true)
    await signIn(url)
  }
  useEffect(() => { if (ready) shown() }, [ready])
  useEffect(() => {
    const waiting = problem === 'camera' || stored(RETURN_KEY) === '1'
    return waiting ? onCameraAllowed(() => { store(RETURN_KEY, null); void tap() }) : undefined
  }, [problem])
  if (!ready) return <div className="h-dvh bg-sidebar" />
  if (signing) return <div role="status" className="flex h-dvh flex-col items-center bg-sidebar px-8 pt-[calc(50dvh-48px)] text-center text-ink">
    <Hut className="still mb-7 size-24" />
    <span className="flex items-center gap-2 text-[17px] text-body"><Spinner className="mt-0" />Signing in…</span>
  </div>
  const wrong = problem === 'wrong'
  const unreachable = new URLSearchParams(location.search).get('unreachable')
  if (unreachable && !problem && !asking) return <Unreachable host={unreachable} onScan={() => { location.replace(`${LAUNCHER}/?scan`) }} onChange={() => setAsking(true)} />
  const another = !!adding || (!!unreachable && !!back)
  const again = lapsed && !wrong && !asking
  const title = expired ? 'This code expired' : wrong ? 'That’s not a sign-in code' : again ? `Sign in again to ${lapsed.name}` : another ? 'Add a hut' : 'Welcome to OpenHut'
  const line = expired ? 'Each code works once, for 5 minutes. Make a new one in Settings › Phone on your computer.' : again ? `You’re signed out of ${location.host}. Scan the code in Settings › Phone there.` : another ? 'Scan the code in Settings › Phone on that hut, on your computer.' : 'Scan the code in Settings › Phone on your computer.'
  const busy = asking
  return <div ref={page} className={cn('rides-keyboard flex h-dvh flex-col overflow-y-auto bg-sidebar pt-[env(safe-area-inset-top)] pb-[calc(env(safe-area-inset-bottom)+var(--kb,0px))] text-center text-ink', busy && 'justify-center')}>
    <title>{`${title} · OpenHut`}</title>
    {back && (adding || expired || wrong || asking || lapsed) && <><Button type="button" variant="bare" data-back aria-label="Back" className="fixed top-[calc(env(safe-area-inset-top)+4px)] left-2 z-50 flex h-11 items-center gap-0.5 px-1 text-[16px] text-ink" onClick={() => goBack(back)}><I icon={ArrowLeft01Icon} size={20} />Back</Button><EdgeBack page={page} onBack={() => goBack(back)} /></>}
    <div className={cn('flex shrink-0 flex-col items-center px-8', busy ? 'pt-6 pb-4' : 'flex-1 pt-[calc(50dvh-48px-env(safe-area-inset-top))] in-data-keyboard:justify-center in-data-keyboard:pt-0 in-data-keyboard:pb-4')}>
      <Hut mood={expired || wrong ? 'worried' : undefined} className={cn('still mb-7 size-24', asking && 'in-data-keyboard:hidden')} />
      <h1 className="m-0 text-[28px]/[34px] font-bold tracking-[-.03em] text-balance">{title}</h1>
      <p className="m-0 mt-2 max-w-[300px] text-[16px]/[23px] text-balance text-body">{line}</p>
    </div>
    <div className="flex shrink-0 flex-col items-center gap-4 px-6 pt-4 pb-6">
      {problem === 'camera' && <>
        <p role="alert" className="m-0 text-[15px]/[21px] text-balance text-body">Couldn’t open the camera. Let OpenHut use it in Settings, then come back.</p>
        <Button type="button" variant="primary" className={BIG} onClick={() => { store(RETURN_KEY, '1'); location.href = 'app-settings:' }}>Open Settings</Button>
      </>}
      {problem !== 'camera' && <Button type="button" variant={asking ? 'secondary' : 'primary'} className={BIG} onClick={() => void tap()}><I icon={QrCodeIcon} size={20} />{expired || problem === 'wrong' ? 'Scan again' : 'Scan QR code'}</Button>}
      {asking
        ? <form className="flex w-full flex-col gap-3 text-left" onSubmit={(event) => {
          event.preventDefault()
          const origin = originOf(new FormData(event.currentTarget).get('address')?.toString() ?? '')
          if (!origin) return setProblem('address')
          setOpening(true)
          void openInstance(origin)
        }}>
          <label className="px-1 text-[15px] text-body" htmlFor="address">Your OpenHut address</label>
          <Input id="address" name="address" type="text" inputMode="url" autoCapitalize="none" autoCorrect="off" autoFocus required placeholder="agents.example.com" className="h-11 text-[16px]" value={address} onChange={(event) => { setAddress(event.target.value); if (problem === 'address') setProblem(undefined) }} />
          {problem === 'address' && <p role="alert" className="m-0 px-1 text-[15px] text-fail">That isn’t a web address. Enter it like agents.example.com or localhost:8787.</p>}
          <Button type="submit" variant="primary" className={BIG} disabled={!address.trim() || opening} onPointerDown={(event) => event.preventDefault()}>{opening ? <><Spinner className="mt-0 border-card/40 border-t-card" />Opening…</> : 'Continue'}</Button>
        </form>
        : <Button type="button" variant="text" className="h-11 text-[15px] text-body" onClick={() => { if (location.origin === LAUNCHER || adding) { setProblem(undefined); setAsking(true) } else { coverLoad(); location.assign('/login?password') } }}>Sign in with a password</Button>}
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

function originOf(text: string): string | undefined {
  const typed = text.trim()
  const local = /^(localhost|127\.|10\.|192\.168\.|\[?::1)|\.local(:|\/|$)/.test(typed)
  const url = /^https?:\/\//.test(typed) ? typed : `${local ? 'http' : 'https'}://${typed}`
  if (!URL.canParse(url) || !(local || new URL(url).hostname.includes('.'))) return undefined
  const at = new URL(url)
  return `${at.origin}${at.pathname.replace(/\/+$/, '')}`
}

function Unreachable({ host, onScan, onChange }: { host: string; onScan: () => void; onChange: () => void }) {
  const [trying, setTrying] = useState(false)
  const [other, setOther] = useState<SavedHut>()
  useEffect(() => { void savedHuts().then((huts) => setOther(huts.find((hut) => new URL(hut.origin).host !== host))) }, [host])
  return <div className="flex h-dvh flex-col bg-sidebar pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] text-center text-ink">
    <title>{`Couldn’t reach ${host} · OpenHut`}</title>
    <div className="flex min-h-0 flex-1 flex-col items-center px-8 pt-[calc(50dvh-48px-env(safe-area-inset-top))] in-data-keyboard:justify-center in-data-keyboard:pt-0">
      <Hut mood="asleep" className="still mb-7 size-24" />
      <h1 className="m-0 text-[28px]/[34px] font-bold tracking-[-.03em] text-balance">Couldn’t reach {host}</h1>
      <p className="m-0 mt-2 max-w-[300px] text-[16px]/[23px] text-balance text-body">Check your connection, then try again.</p>
    </div>
    <div className="flex shrink-0 flex-col items-center gap-4 px-6 pt-4 pb-6">
      <Button type="button" variant="primary" className={BIG} disabled={trying} onClick={() => { setTrying(true); void savedInstance().then((instance) => { if (instance) location.replace(`${instance}/`); else onScan() }) }}>{trying ? <><Spinner className="mt-0 border-card/40 border-t-card" />Trying…</> : 'Try again'}</Button>
      {other && <Button type="button" variant="text" className="h-11 text-[15px] text-body" onClick={() => void openHut(other.origin)}>Open {other.name}</Button>}
      <Button type="button" variant="text" className="h-11 text-[15px] text-body" onClick={onChange}>Change address</Button>
      {!other && <Button type="button" variant="text" className="h-11 text-[15px] text-body" onClick={onScan}>Scan a new code</Button>}
    </div>
  </div>
}

export function WithEscape({ children }: { children: ReactNode }) {
  const away = () => void Promise.all([savedHuts(), savedInstance()]).then(([huts, instance]) => {
    const other = returnTo({ huts, instance })
    coverLoad()
    location.replace(`${LAUNCHER}/?scan&address=${encodeURIComponent(location.host)}${other ? `&add=${encodeURIComponent(other)}` : ''}`)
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
    <Button type="button" variant="bare" data-back aria-label="Back" className="fixed top-[calc(env(safe-area-inset-top)+4px)] left-2 z-50 flex h-11 items-center gap-0.5 px-1 text-[16px] text-ink" onClick={away}><I icon={ArrowLeft01Icon} size={20} />Back</Button>
  </>
}

export function NotSetUp() {
  return <div className="flex h-dvh flex-col items-center justify-center bg-sidebar px-6 pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] text-center text-ink">
    <title>Finish setting up · OpenHut</title>
    <Hut mood="building" className="still mb-7 size-24" />
    <h1 className="m-0 text-[28px]/[34px] font-bold tracking-[-.03em] text-balance">Not set up yet</h1>
    <p className="m-0 mt-2 max-w-[300px] text-[16px]/[23px] text-balance text-body">Finish setting up OpenHut on your computer first.</p>
    <Button type="button" variant="secondary" className={cn(BIG, 'mt-8')} onClick={() => location.replace(`${LAUNCHER}/?scan`)}><I icon={QrCodeIcon} size={20} />Scan QR code instead</Button>
  </div>
}
