import { readFileSync } from 'node:fs'
import { navy } from '@openhut/common/brand/mark.ts'

// 64px PNG of markSvg(navy). Send it inline so opening email never contacts the site.
const mark = readFileSync(new URL('./mark.png', import.meta.url))
const cid = 'mark@openhut.dev'
const escape = (text: string) => text.replace(/[&<>"']/g, char => `&#${char.charCodeAt(0)};`)
const ignore = "If you didn't ask for this, you can ignore this email."

type Message = {
  subject: string
  title: string
  body: string
  code?: string
  action?: { label: string; url: string }
  note?: string
}

function message({ subject, title, body, code, action, note }: Message) {
  const text = [code && `${code} is your OpenHut sign-in code.`, body, action && `${action.label}: ${action.url}`, note].filter(Boolean).join('\n\n')
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;background:#ffffff">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center" style="padding:32px 20px">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:480px"><tr>
<td align="left" style="font-family:Inter,-apple-system,BlinkMacSystemFont,'Segoe UI',Arial,sans-serif;color:#111111;overflow-wrap:anywhere">
  <div style="font-size:24px;line-height:32px;font-weight:600;letter-spacing:-0.03em"><img src="cid:${cid}" alt="" width="32" height="32" style="vertical-align:middle;margin-right:6px"><span style="vertical-align:middle">openhut</span></div>
  <h1 style="margin:28px 0 8px;font-size:24px;line-height:32px;font-weight:600;letter-spacing:-0.02em">${escape(title)}</h1>
  ${code ? `<p style="margin:16px 0;font:600 32px/40px 'Geist Mono',Menlo,Consolas,monospace;letter-spacing:4px;color:${navy}">${escape(code)}</p>` : ''}
  <p style="margin:0;color:#363636;font-size:15px;line-height:23px">${escape(body)}</p>
  ${action ? `<p style="margin:20px 0 0"><a href="${escape(action.url)}" style="display:inline-block;background:${navy};border:10px solid ${navy};border-width:10px 18px;border-radius:8px;color:#ffffff;font-size:14px;line-height:20px;font-weight:600;text-decoration:none">${escape(action.label)}</a></p>` : ''}
  ${note ? `<p style="margin:28px 0 0;border-top:1px solid #ebebeb;padding-top:16px;font-size:13px;line-height:18px;color:#6f6f6f">${escape(note)}</p>` : ''}
</td></tr></table>
</td></tr></table></body></html>`
  return { subject, text, html, attachments: [{ cid, content: mark, contentType: 'image/png' }] }
}

export type Email = ReturnType<typeof message>

export const emails = {
  signInCode: (code: string) => message({
    subject: 'Your OpenHut code', title: 'Your sign-in code', code,
    body: 'This code works once and expires in 5 minutes.', note: ignore,
  }),
  signInLink: (url: string) => message({
    subject: 'Sign in to OpenHut', title: 'Sign in to OpenHut',
    body: 'This link works once and expires in 10 minutes.', action: { label: 'Sign in', url }, note: ignore,
  }),
  invite: ({ inviter, team, url }: { inviter: string; team?: string; url: string }) => message({
    subject: `${inviter} invited you to ${team ? `${team} on ` : ''}OpenHut`, title: `Join ${team ?? 'your team'}`,
    body: `${inviter} invited you to join ${team ?? 'their team'} on OpenHut.`, action: { label: 'Join team', url },
    note: 'This invitation works once and expires in 7 days.',
  }),
  passwordReset: (url: string) => message({
    subject: 'Reset your OpenHut password', title: 'Reset your password',
    body: 'This link works once and expires in 1 hour.', action: { label: 'Reset password', url }, note: ignore,
  }),
  test: (address: string) => message({
    subject: 'OpenHut test email', title: 'Email is working',
    body: `${address} can now send invitations and password resets.`,
  }),
  topUp: (email: string, team: string) => message({
    subject: `OpenHut top-up interest from ${team}`, title: 'Credit top-up request',
    body: `${email} selected Top up credits for ${team}.`, note: 'No payment was taken and no credits were added.',
  }),
}
