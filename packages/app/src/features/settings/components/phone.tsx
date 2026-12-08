import { useEffect, useState } from 'react'
import { Tablet01Icon } from '@hugeicons/core-free-icons'
import type { Phone } from '@openhut/common/team/phone.ts'
import { Button } from '@/components/ui/button'
import { useConfirming } from '@/components/confirm-button'
import { ErrorNote } from '@/components/error-note'
import { I, PILL, Row, Rows, Section, Step } from '@/components/kit'
import { DEVICE_HUE, DEVICE_ICONS } from '@/components/custom/device'
import { QrCode } from '@/components/qr-code'
import { Spinner } from '@/components/ui/spinner'
import { dayOf, timeOf } from '@/lib/when'
import { useMakeCode, usePhones, useSignOutPhone } from '@/features/settings/api/phone'

export function PhoneSettings() {
  const code = useMakeCode()
  const { mutate } = code
  useEffect(() => mutate(), [mutate])
  const now = useNow()
  const left = code.data ? Math.min(code.data.expiresIn * 1000, Math.max(0, code.submittedAt + code.data.expiresIn * 1000 - now)) : 0
  const phones = usePhones({ watching: left > 0 })
  const url = code.data?.url
  return <>
    <ErrorNote message={code.error?.message ?? phones.error?.message} />
    <div className="flex items-center gap-7 px-2.5">
      <div className="grid size-[216px] shrink-0 place-items-center overflow-hidden rounded-lg bg-white p-2 [&_canvas]:block [&_canvas]:size-[200px]!">
        {url && left > 0 ? <QrCode text={url} label="Sign-in code" /> : code.isPending ? <Spinner /> : <Button type="button" variant="secondary" size="sm" onClick={() => mutate()}>New code</Button>}
      </div>
      <div className="flex min-w-0 flex-col gap-4">
        <Step n={1} state="now" title="Get OpenHut on your iPhone" />
        <Step n={2} state="now" title="Open it and tap Scan QR code" />
        <Step n={3} state="now" title="Point the camera at this code" />
        <div className="ml-[34px] flex flex-col items-start gap-2">
          <p className="m-0 text-[13px]/[18px] text-mute">{left ? `It signs in as you, once, within 5 minutes · ${clock(left)} left` : 'This code expired.'}</p>
          <Button type="button" variant="ghost" size="sm" className={`${PILL} -ml-2.5`} disabled={code.isPending} onClick={() => mutate()}>New code</Button>
        </div>
      </div>
    </div>
    {!!phones.data?.length && <Section title="Signed in">
      <Rows>{phones.data.map((phone) => <PhoneRow key={phone.id} phone={phone} />)}</Rows>
    </Section>}
  </>
}

function PhoneRow({ phone }: { phone: Phone }) {
  const signOut = useSignOutPhone()
  const { confirming, setConfirming, box } = useConfirming()
  const at = new Date(phone.signedInAt)
  return <Row icon={<I icon={phone.device === 'iPad' ? Tablet01Icon : DEVICE_ICONS.iphone} size={20} className={DEVICE_HUE} />} title={phone.device}
    note={confirming ? 'It needs a new code to sign in again.' : `Signed in ${relative(dayOf({ at, now: new Date() }))} at ${timeOf(at)}`}>
    {confirming
      ? <div ref={box} className="flex items-center gap-1.5">
        <Button type="button" variant="secondary" className={PILL} autoFocus onClick={() => setConfirming(false)}>Cancel</Button>
        <Button type="button" variant="destructive" className={PILL} disabled={signOut.isPending} onClick={() => signOut.mutate({ id: phone.id })}>Sign out</Button>
      </div>
      : <Button type="button" variant="destructive" className={PILL} aria-label={`Sign out ${phone.device}`} onClick={() => setConfirming(true)}>Sign out</Button>}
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
