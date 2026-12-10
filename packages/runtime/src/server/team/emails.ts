import { createElement as h, type ReactNode } from 'react'
import { Body } from '@react-email/body'
import { Button } from '@react-email/button'
import { Container } from '@react-email/container'
import { Head } from '@react-email/head'
import { Html } from '@react-email/html'
import { Img } from '@react-email/img'
import { Link } from '@react-email/link'
import { Preview } from '@react-email/preview'
import { render } from '@react-email/render'
import { Section } from '@react-email/section'
import { Text } from '@react-email/text'
import { config } from '../platform/config.ts'
import { smtp } from '../integrations/smtp/smtp.ts'

export type Email = { subject: string; html: string; text: string }

const FOUNDER = { name: 'Mo from OpenHut', replyTo: 'mo@openhut.dev' }

const INK = '#0b0b0c'
const BODY = '#3a3a40'
const MUTE = '#6f6f76'
const HAIR = '#ebebeb'
const FONT = 'Inter, ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif'
const ART = 'https://openhut.dev/email'
const TITLE = { margin: 0, fontSize: 22, lineHeight: '28px', fontWeight: 600, color: INK, letterSpacing: '-0.01em' }
const LINE = { margin: '10px 0 0', fontSize: 15, lineHeight: '24px', color: BODY }
const ASK = { ...LINE, margin: '20px 0 0' }
const SIGNED = { ...LINE, margin: '16px 0 0', fontSize: 14, color: MUTE }

export const emails = {
  waitlist: (email: string): Promise<Email> => page({
    subject: 'Saved you a spot', email, art: 'waitlist', alt: 'Hut waiting in line with ticket #42 and a cup of tea',
    preview: 'You’re on the OpenHut waitlist. Hut is keeping your seat warm.',
    body: [
      h(Text, { style: TITLE, key: 1 }, 'Saved you a spot'),
      h(Text, { style: LINE, key: 2 }, 'Thanks for joining the OpenHut waitlist! Hut is keeping your seat warm, and we’ll email you the second it’s your turn.'),
      h(Text, { style: ASK, key: 3 }, 'One favor while you wait: hit reply and tell me the first thing you’d hand to an agent. It comes straight to me.'),
    ],
  }),

  approved: (email: string): Promise<Email> => page({
    subject: 'You’re in!', email, art: 'approved', alt: 'Hut throwing confetti outside an open door',
    preview: 'It’s your turn. Your OpenHut is ready, come on in.',
    body: [
      h(Text, { style: TITLE, key: 1 }, 'You’re in!'),
      h(Text, { style: LINE, key: 2 }, 'It’s your turn. Your OpenHut is ready, and Hut can’t wait to meet your team.'),
      h(Section, { style: { marginTop: 20 }, key: 3 }, h(Button, {
        href: config.cloud ?? 'https://cloud.openhut.dev',
        style: { backgroundColor: INK, color: '#ffffff', fontSize: 14, fontWeight: 500, lineHeight: '20px', borderRadius: 8, padding: '9px 16px', textDecoration: 'none' },
      }, 'Come on in →')),
      h(Text, { style: ASK, key: 4 }, 'Tell me how the first week goes, good or bad. Just hit reply. It comes straight to me.'),
    ],
  }),
}

export async function mailFromFounder({ kind, to }: { kind: keyof typeof emails; to: string }): Promise<void> {
  if (!config.smtp) return
  const email = await emails[kind](to)
  await smtp.send({ server: config.smtp, to, ...email, name: FOUNDER.name, replyTo: FOUNDER.replyTo })
}

async function page({ subject, email, art, alt, preview, body }: { subject: string; email: string; art: string; alt: string; preview: string; body: ReactNode[] }): Promise<Email> {
  const doc = h(Html, { lang: 'en' },
    h(Head, null, h('meta', { name: 'color-scheme', content: 'light' }), h('meta', { name: 'supported-color-schemes', content: 'light' })),
    h(Preview, null, preview),
    h(Body, { style: { margin: 0, padding: '32px 12px', backgroundColor: '#f4f4f6', fontFamily: FONT } },
      h(Container, { style: { maxWidth: 480, margin: '0 auto', backgroundColor: '#ffffff', border: `1px solid ${HAIR}`, borderRadius: 14, overflow: 'hidden' } },
        h(Section, { style: { backgroundColor: '#fbf6ec' } }, h(Img, { src: `${ART}/${art}.png`, width: '480', height: '200', alt, style: { display: 'block', width: '100%', height: 'auto' } })),
        h(Section, { style: { padding: '28px 32px 30px' } }, ...body, h(Text, { style: SIGNED }, 'Mo, founder of OpenHut'))),
      h(Text, { style: { maxWidth: 480, margin: '16px auto 0', fontSize: 12, lineHeight: '18px', color: MUTE, textAlign: 'center' } },
        `You signed up with ${email} · `, h(Link, { href: 'https://openhut.dev', style: { color: MUTE, textDecoration: 'underline' } }, 'OpenHut'))))
  return { subject, html: await render(doc), text: await render(doc, { plainText: true }) }
}
