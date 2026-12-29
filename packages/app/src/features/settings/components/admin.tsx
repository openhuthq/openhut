import { useState, type ReactNode } from 'react'
import { Analytics01Icon, Globe02Icon, Mail01Icon, SquareLock02Icon } from '@hugeicons/core-free-icons'
import { telemetryHostname } from '@openhut/common/telemetry.ts'
import { AllowedDomains, type InstallSettings } from '@openhut/common/team/team.ts'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Switch } from '@/components/ui/switch'
import { LoadError } from '@/components/error-note'
import { Glyph } from '@/components/glyph'
import { BoneRows, Line, Row, Rows, Section, SettingsSkeleton } from '@/components/rows'
import { Busy } from '@/components/status'
import { I } from '@/components/ui/icon'
import { DialogCard, SetupSheet } from '@/components/window'
import { Field } from '@/components/sheet'
import { GoogleClientGuide } from '@/components/google-client-guide'
import { fieldError, formError } from '@/lib/api-client'
import { formValues } from '@/lib/form'
import { longDate } from '@/lib/format'
import { PHONE, useMedia } from '@/lib/media'
import { open, useOpen } from '@/lib/router'
import { Feedback } from '@/components/feedback'
import { useInstallSettings, useUpdateInstallSettings } from '@/db/install-settings'
import { useTestEmail } from '@/features/settings/api/admin'


const CONNECTION_BONES = [{ icon: <Glyph name="google_sign_in" size={20} />, title: 'Google', note: 'Gmail, Drive and Calendar', action: 'button' }] as const
const SETUP_BONES = [
  { icon: <I icon={SquareLock02Icon} size={20} className="text-hue-violet" />, title: 'Sign-in', note: 'Any email', action: 'button' },
  { icon: <I icon={Globe02Icon} size={20} className="text-hue-slate" />, title: 'Address', note: 'https://bots.example.com', action: 'button' },
  { icon: <I icon={Mail01Icon} size={20} className="text-hue-blue" />, title: 'Email', note: 'smtp.example.com:587', action: 'button' },
  { icon: <I icon={Analytics01Icon} size={20} className="text-hue-green" />, title: 'Share usage data', note: 'Includes your bot count and team name or work email domain', action: 'button' },
] as const

export function AdminSettings({ githubRow, githubDialog }: { githubRow: ReactNode; githubDialog: (extra: ReactNode) => ReactNode }) {
  const settings = useInstallSettings()
  const update = useUpdateInstallSettings()
  const footer = useUpdateInstallSettings()
  const opened = useOpen()
  const [asking, setAsking] = useState(false)
  const data = settings.data
  if (!data && settings.error) return <LoadError of={settings} />
  if (!data) return <><Section title="Connections"><Rows>{githubRow}<BoneRows rows={CONNECTION_BONES} /></Rows></Section><Section title="Setup"><SettingsSkeleton rows={SETUP_BONES} /></Section></>
  const hostname = telemetryHostname(data.address.url)
  const until = data.address.certificateUntil
  const https = until ? `Certificate until ${longDate.format(new Date(until))}` : 'No certificate yet'
  const edit = (step: string, label: string) => <Button size="sm" variant="ghost" data-admin-step={step} onClick={() => open(step)}>{label}</Button>
  return <>
  <Section title="Connections">
    <Rows>
      {githubRow}
      <Row icon={<Glyph name="google_sign_in" size={20} />} title="Google" note={data.google.set ? <Line>Gmail, Drive and Calendar{data.google.signIn && ', and sign-in'}</Line> : 'Gmail, Drive and Calendar'}>{edit('google-sign-in', data.google.set ? 'Edit' : 'Set up')}</Row>
    </Rows>
  </Section>
  <Section title="Setup">
  <Rows>
    <Row icon={<I icon={SquareLock02Icon} size={20} className="text-hue-violet" />} title="Sign-in" note={`${data.allowedDomains.length === 0 ? 'Any email' : data.allowedDomains.length === 1 ? data.allowedDomains[0] : `${data.allowedDomains.length} email domains`} · Passwords ${data.passwordSignIn ? 'on' : 'off'}`}>{edit('sign-in', 'Edit')}</Row>
    <Row icon={<I icon={Globe02Icon} size={20} className="text-hue-slate" />} title="Address" note={data.address.url ? <Line>{`${data.address.url} · ${data.address.proxy ? 'HTTPS by your proxy' : https}`}</Line> : 'Not set'}>{edit('address', 'Edit')}</Row>
    <Row icon={<I icon={Mail01Icon} size={20} className="text-hue-blue" />} title="Email" note={data.smtp.set ? <Line>{`${data.smtp.host}:${data.smtp.port} · from ${data.smtp.from}`}</Line> : 'Sends sign-in links and invites'}>{edit('email', data.smtp.set ? 'Edit' : 'Set up')}</Row>
    <Row icon={<I icon={Analytics01Icon} size={20} className="text-hue-green" />} title="Share usage data" note={data.usageData ? 'Includes your bot count and team name or work email domain' : 'Off'}>
      <Switch disabled={update.isPending} checked={data.usageData} aria-label="Share usage data" onCheckedChange={(on) => on ? setAsking(true) : update.mutate({ usageData: false })} />
    </Row>
    {data.usageData && hostname && <Row icon={<I icon={Globe02Icon} size={20} className="text-hue-slate" />} title="Include server hostname" note={`Send ${hostname} to openhut.dev now and with usage events`}>
      <Switch disabled={update.isPending} checked={data.shareHostname} aria-label="Include server hostname" onCheckedChange={(on) => update.mutate({ shareHostname: on ? hostname : null })} />
    </Row>}
    {asking && <ShareDialog busy={update.isPending} onClose={() => setAsking(false)} onShare={() => update.mutate({ usageData: true }, { onSettled: () => setAsking(false) })} />}
    <Feedback className="px-2.5 py-2 phone:px-4" error={update.error} message="Couldn’t change usage sharing. Check the switch and try again." />
    {opened === 'sign-in' && <SignInSheet settings={data} />}
    {opened === 'address' && <AddressSheet settings={data} />}
    {opened === 'google-sign-in' && <GoogleSignInSheet settings={data} />}
    {opened === 'email' && <SmtpSheet settings={data} />}
    {githubDialog(<label className="flex flex-wrap items-center gap-3 border-t border-hair pt-4">
      <span className="grid min-w-0 flex-1 gap-0.5"><span className="text-caption text-ink">Sign bots’ work</span><span className="text-xs text-mute">{data.githubFooter ? 'Adds “Opened by <bot>, an AI bot” under their pull requests, issues and first comments' : 'Off · no footer'}</span></span>
      <Switch disabled={footer.isPending} checked={data.githubFooter} aria-label="Sign bots’ work on GitHub" onCheckedChange={(on) => footer.mutate({ githubFooter: on })} />
      <Feedback className="basis-full" error={footer.error} message="Couldn’t change the GitHub signature. Check the switch and try again." />
    </label>)}
  </Rows>
  </Section>
  </>
}

function ShareDialog({ busy, onClose, onShare }: { busy: boolean; onClose: () => void; onShare: () => void }) {
  return <DialogCard title="Share usage data with openhut.dev?" onClose={onClose} className="w-[440px]">
    <p className="m-0">Shares how many bots you have and your team name. If the name is blank, OpenHut shares the owner’s work email domain instead.</p>
    <div className="flex justify-end gap-2"><Button variant="secondary" disabled={busy} onClick={onClose}>Keep it off</Button><Button disabled={busy} onClick={onShare}>Share</Button></div>
  </DialogCard>
}

function SignInSheet({ settings }: { settings: InstallSettings }) {
  const update = useUpdateInstallSettings()
  const [invalid, setInvalid] = useState<string>()
  const [password, setPassword] = useState(settings.passwordSignIn)
  const close = () => open()
  const alternatives = [settings.google.signIn && 'Google', settings.smtp.set && 'an email link'].filter(Boolean).join(' or ')
  return <SetupSheet modal brand="openhut" title="Sign-in" blurb="Choose how people on your team can sign in." safe="People already signed in stay signed in." onClose={close}
    error={formError(update.error, ['allowedDomains'])}
    onSubmit={(event) => {
      const domains = formValues(event)('domains').split(/[,\s]+/).filter(Boolean)
      const parsed = AllowedDomains.safeParse(domains)
      if (!parsed.success) return setInvalid(parsed.error.issues[0]?.message)
      setInvalid(undefined)
      update.mutate({ allowedDomains: parsed.data, passwordSignIn: password }, { onSuccess: close })
    }}
    foot={<><Button data-cancel variant="secondary" onClick={close}>Cancel</Button>{update.isPending ? <Busy label="Saving…" /> : <Button type="submit">Save</Button>}</>}>
    <Field label="Allowed email domains" error={invalid ?? fieldError(update.error, 'allowedDomains')}>
      <Textarea name="domains" rows={2} className="max-h-40 resize-none" spellCheck={false} autoCapitalize="none" autoComplete="off" placeholder="example.com" defaultValue={settings.allowedDomains.join('\n')} />
      <span className="text-xs text-mute">Enter one domain per line, including any subdomains. Leave blank to allow all domains.</span>
    </Field>
    <label className="flex items-center gap-3 border-t border-hair pt-4">
      <span className="grid min-w-0 flex-1 gap-1">
        <span className="text-sm font-medium text-ink">Email and password</span>
        <span className="text-caption text-mute">{alternatives ? `People can ${password ? 'also ' : ''}sign in with ${alternatives}.` : 'Set up Google sign-in or email links before turning this off.'}</span>
      </span>
      <Switch checked={password} disabled={!alternatives || update.isPending} aria-label="Email and password" onCheckedChange={setPassword} />
    </label>
  </SetupSheet>
}

function AddressSheet({ settings }: { settings: InstallSettings }) {
  const update = useUpdateInstallSettings()
  const [address, setAddress] = useState(settings.address.url ?? '')
  const close = () => open()
  return <SetupSheet modal brand="openhut" title="Address" blurb={settings.address.proxy ? 'Your proxy serves this address over HTTPS.' : 'Point its DNS at this server, and OpenHut gets the certificate itself. Behind a tunnel like Tailscale Funnel? Enter its address, with the port if it has one.'} safe="Everyone signs in again at the new address." onClose={close}
    error={formError(update.error, ['address'])}
    onSubmit={(event) => {
      event.preventDefault()
      const origin = address.trim().replace(/\/+$/, '')
      update.mutate({ address: origin }, { onSuccess: () => { if (URL.canParse(origin) && new URL(origin).origin !== location.origin) location.assign(`${new URL(origin).origin}/login`); else close() } })
    }}
    foot={<><Button data-cancel variant="secondary" onClick={close}>Cancel</Button>{update.isPending ? <Busy label="Saving…" /> : <Button type="submit">Save</Button>}</>}>
    <Field label="Address" error={fieldError(update.error, 'address')}><Input mono type="url" required value={address} onInput={(event) => setAddress(event.currentTarget.value)} placeholder="https://bots.example.com" autoComplete="off" /></Field>
  </SetupSheet>
}

function GoogleSignInSheet({ settings }: { settings: InstallSettings }) {
  const update = useUpdateInstallSettings()
  const close = () => open()
  const on = settings.google.signIn
  const [changing, setChanging] = useState(false)
  const pasting = changing || !settings.google.set
  return <SetupSheet modal brand="google_sign_in" title="Google" blurb="Your own OAuth client lets people connect Google apps and sign in with Google." safe="Only people on the team can sign in with Google." onClose={close}
    error={formError(update.error, ['googleClientId', 'googleClientSecret'])}
    onSubmit={(event) => {
      const field = formValues(event)
      const client = !pasting ? {} : { googleClientId: field('clientId').trim(), googleClientSecret: field('clientSecret').trim() }
      update.mutate({ ...client, ...!changing && { googleSignIn: true } }, { onSuccess: close })
    }}
    foot={update.isPending ? <Busy label="Saving…" /> : changing
      ? <><Button variant="secondary" onClick={() => { update.reset(); setChanging(false) }}>Cancel</Button><Button type="submit">Save</Button></>
      : on
      ? <><Button variant="secondary" onClick={() => update.mutate({ googleSignIn: false }, { onSuccess: close })}>Turn off</Button><Button data-cancel variant="secondary" onClick={close}>Done</Button></>
      : <><Button data-cancel variant="secondary" onClick={close}>Cancel</Button><Button type="submit">Turn on</Button></>}>
    {!pasting
      ? <div className="flex flex-col items-start gap-3">
        <p className="m-0 text-caption text-body wrap-anywhere">Client {settings.google.clientId}. Redirect URI: <code className="font-mono text-xs break-all text-ink">{settings.google.signInRedirectUri}</code></p>
        {settings.google.clientId && <Button variant="secondary" size="sm" onClick={() => { update.reset(); setChanging(true) }}>Change client</Button>}
      </div>
      : <GoogleClientGuide redirectUris={[settings.google.signInRedirectUri, settings.google.connectionsRedirectUri]} error={update.error} />}
  </SetupSheet>
}

function SmtpSheet({ settings }: { settings: InstallSettings }) {
  const update = useUpdateInstallSettings()
  const close = () => open()
  const error = update.error
  const smtp = settings.smtp
  const test = useTestEmail()
  const phone = useMedia(PHONE)
  const [port, setPort] = useState<string>()
  const [edited, setEdited] = useState(false)
  const testButton = smtp.set && !edited && <Button variant="ghost" disabled={test.isPending} onClick={() => test.mutate()}>{test.isPending ? 'Sending…' : 'Send test email'}</Button>
  return <SetupSheet modal brand="smtp" title="Email" blurb="Sends sign-in links, invites and password resets. Any SMTP service works." safe="The password stays on this server." onClose={close}
    error={formError(error, ['smtpHost', 'smtpPort', 'smtpUser', 'smtpPassword', 'smtpFrom'])}
    onSubmit={(event) => {
      const field = formValues(event)
      const smtpPort = Number(field('smtpPort').trim() || 587)
      const wrong = Number.isInteger(smtpPort) && smtpPort > 0 && smtpPort < 65536 ? undefined : 'Enter a number, like 587.'
      setPort(wrong)
      if (wrong) return
      update.mutate({ smtpHost: field('smtpHost').trim(), smtpPort, smtpUser: field('smtpUser').trim(), smtpPassword: field('smtpPassword'), smtpFrom: field('smtpFrom').trim() }, { onSuccess: close })
    }}
    foot={<>{!phone && testButton}<Button data-cancel variant="secondary" className="phone:in-data-keyboard:hidden" onClick={close}>Cancel</Button>{update.isPending ? <Busy label="Saving…" /> : <Button type="submit">Save</Button>}</>}>
    <div className="contents" onInput={() => setEdited(true)}>
    <div className="grid grid-cols-[minmax(0,1fr)_88px] gap-2.5">
      <Field label="Host" error={fieldError(error, 'smtpHost')}><Input mono name="smtpHost" required defaultValue={smtp.host ?? ''} placeholder="e.g. smtp.example.com" autoComplete="off" /></Field>
      <Field label="Port" error={port ?? fieldError(error, 'smtpPort')}><Input mono name="smtpPort" defaultValue={String(smtp.port ?? 587)} inputMode="numeric" autoComplete="off" /></Field>
    </div>
    <Field label="Username" error={fieldError(error, 'smtpUser')}><Input mono name="smtpUser" defaultValue={smtp.user ?? ''} placeholder="e.g. apikey" autoComplete="off" /></Field>
    <Field label="Password" error={fieldError(error, 'smtpPassword')}><Input mono name="smtpPassword" type="password" placeholder={smtp.set ? 'Unchanged' : '••••••••'} autoComplete="off" /></Field>
    <Field label="From address" error={fieldError(error, 'smtpFrom')}><Input name="smtpFrom" type="email" required defaultValue={smtp.from ?? ''} placeholder="openhut@example.com" autoComplete="off" /></Field>
    </div>
    {phone && testButton}
    <Feedback error={test.error} message={test.error?.message} />
    {test.data && <Feedback message={`Test email sent. Check ${test.data.to}, including spam.`} />}
  </SetupSheet>
}
