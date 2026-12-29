import { useEffect, useState } from 'react'
import { Tablet01Icon } from '@hugeicons/core-free-icons'
import { clockOf } from '@openhut/common/routines/schedule.ts'
import type { Phone } from '@openhut/common/team/phone.ts'
import { Button } from '@/components/ui/button'
import { ConfirmButton } from '@/components/confirm-button'
import { Feedback } from '@/components/feedback'
import { LoadError } from '@/components/error-note'
import { Row, Rows, Section } from '@/components/rows'
import { I } from '@/components/ui/icon'
import { Step } from '@/components/window'
import { DEVICE_HUE, DEVICE_ICONS } from '@/components/custom/device'
import { QrCode } from '@/components/qr-code'
import { dayOf } from '@/lib/when'
import { useMakeCode, usePhones, useSignOutPhone } from '@/features/settings/api/phones'

export function PhoneSettings() {
  const code = useMakeCode()
  const { mutate, isIdle } = code
  useEffect(() => { if (isIdle) mutate() }, [isIdle, mutate])
  const now = useNow()
  const left = code.data ? Math.min(code.data.expiresIn * 1000, Math.max(0, code.submittedAt + code.data.expiresIn * 1000 - now)) : 0
  const phones = usePhones({ watching: left > 0 })
  const url = code.data?.url
  const loading = code.isIdle || code.isPending
  return <>
    <LoadError of={[{ error: code.error, isFetching: code.isPending, refetch: () => code.mutate() }, phones]} />
    {!code.error && <div className="flex shrink-0 items-center gap-7 px-2.5 max-[840px]:flex-col max-[840px]:gap-5">
      <div className="grid size-[216px] shrink-0 place-items-center overflow-hidden rounded-xl bg-soft [&_canvas]:block [&_canvas]:size-[200px]!">
        {url && left > 0 ? <div className="bg-white p-2"><QrCode text={url} label="Sign-in code" /></div>
          : <span role="status" className="text-sm text-mute">{loading ? 'Creating code…' : 'Code expired'}</span>}
      </div>
      <div className="flex min-w-0 flex-col gap-3">
        <Step n={1} state="now" title="Get OpenHut on your iPhone"><Button variant="link" className="self-start" href="https://apps.apple.com/us/app/openhut/id6836418708" target="_blank" rel="noreferrer">Open the App Store</Button></Step>
        <Step n={2} state="now" title="Open it and tap Scan QR code" />
        <Step n={3} state="now" title="Point the camera at this code" />
        <div className="ml-[34px] flex flex-col items-start gap-2">
          <p className="m-0 text-caption text-mute tabular-nums">This code signs you in once.</p>
          <div className="flex flex-wrap items-center gap-3">
            <Button variant="secondary" size="sm" disabled={loading} onClick={() => mutate()}>New code</Button>
            {left > 0 && <span className="text-caption text-mute tabular-nums">{clock(left)} left</span>}
          </div>
        </div>
      </div>
    </div>}
    {!!phones.data?.length && <Section title="Signed in">
      <Rows>{phones.data.map((phone) => <PhoneRow key={phone.id} phone={phone} />)}</Rows>
    </Section>}
  </>
}

function PhoneRow({ phone }: { phone: Phone }) {
  const signOut = useSignOutPhone()
  const at = new Date(phone.signedInAt)
  return <Row icon={<I icon={phone.device === 'iPad' ? Tablet01Icon : DEVICE_ICONS.iphone} size={20} className={DEVICE_HUE} />} title={phone.device}
    note={<>Signed in {relative(dayOf({ at, now: new Date() }))} at {clockOf(at)}<Feedback error={signOut.error} message="This device may still be signed in. Check the list and try again." /></>}>
    <ConfirmButton size="sm" variant="destructive-ghost" label={`Sign out ${phone.device}`} question={`Sign out this ${phone.device}?`} detail="You’ll need a new code to sign in again." action="Sign out" disabled={signOut.isPending} onConfirm={() => signOut.mutate({ id: phone.id })}>Sign out</ConfirmButton>
  </Row>
}

const relative = (day: string): string => day === 'Today' || day === 'Yesterday' ? day.toLowerCase() : day

function clock(ms: number): string {
  const seconds = Math.ceil(ms / 1000)
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

function useNow() {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(tick)
  }, [])
  return now
}
