import { useEffect, useState } from 'react'
import { QrCodeIcon } from '@hugeicons/core-free-icons'
import { Button } from '@/components/ui/button'
import { I } from '@/components/kit'
import { Hut } from '@/components/hut'
import { navigate } from '@/lib/router'
import { LAUNCHER, onLink, savedInstance, scan, shown, signIn, signInUrl } from '@/lib/native'

const DEV_LINKS = import.meta.env.DEV || import.meta.env.VITE_PHONE_DEV_LINKS === '1'
const CAMERA_OPENS_MS = 1500
const BIG = 'h-[52px] w-full justify-center gap-2 rounded-[14px] text-[17px] phone:h-[52px]'

export function ScanPage({ expired = false }: { expired?: boolean }) {
  const [problem, setProblem] = useState<'wrong' | 'camera'>()
  const [ready, setReady] = useState(location.origin !== LAUNCHER || new URLSearchParams(location.search).has('scan'))
  useEffect(() => {
    if (ready) return
    void savedInstance().then((instance) => { if (instance) location.replace(`${instance}/`); else setReady(true) })
  }, [ready])
  useEffect(() => onLink((link) => {
    const url = DEV_LINKS && URL.canParse(link) ? signInUrl(new URL(link).searchParams.get('url') ?? '') : undefined
    if (url) void signIn(url)
  }), [])
  const tap = async () => {
    setProblem(undefined)
    const started = Date.now()
    const text = await scan().catch((error: unknown) => {
      if (!/cancel/i.test(String(Reflect.get(Object(error), 'message'))) || Date.now() - started < CAMERA_OPENS_MS) setProblem('camera')
      return undefined
    })
    if (!text) return
    const url = signInUrl(text)
    if (url) await signIn(url)
    else setProblem('wrong')
  }
  useEffect(() => { if (ready) shown() }, [ready])
  if (!ready) return <div className="h-dvh bg-sidebar" />
  const wrong = problem === 'wrong'
  const title = expired ? 'This code expired' : wrong ? 'That’s not a sign-in code' : 'Welcome to OpenHut'
  const line = expired ? 'Each code works once, for 5 minutes. Make a new one in Settings › Phone.' : 'Scan the code in Settings › Phone on your computer.'
  return <div className="flex h-dvh flex-col bg-sidebar pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] text-center text-ink">
    <title>{`${title} · OpenHut`}</title>
    <div className="flex min-h-0 flex-1 flex-col items-center justify-center px-8">
      <Hut mood={expired || wrong ? 'worried' : undefined} className="still mb-7 size-24" />
      <h1 className="m-0 text-[28px]/[34px] font-bold tracking-[-.03em] text-balance">{title}</h1>
      <p className="m-0 mt-2 max-w-[300px] text-[16px]/[23px] text-balance text-body">{line}</p>
    </div>
    <div className="flex shrink-0 flex-col items-center gap-4 px-6 pt-4 pb-6">
      <Button type="button" variant="primary" className={BIG} onClick={() => void tap()}><I icon={QrCodeIcon} size={20} />{expired || problem ? 'Scan again' : 'Scan QR code'}</Button>
      {problem === 'camera' && <>
        <p role="alert" className="m-0 text-[15px]/[21px] text-balance text-body">Couldn’t open the camera. Let OpenHut use it in Settings, then try again.</p>
        <Button type="button" variant="text" className="h-11 text-[16px]" onClick={() => { location.href = 'app-settings:' }}>Open Settings</Button>
      </>}
      {location.origin !== LAUNCHER && <Button type="button" variant="text" className="text-[15px] text-body" onClick={() => navigate('/login?password')}>Sign in with a password</Button>}
    </div>
  </div>
}
