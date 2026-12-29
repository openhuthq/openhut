import assert from 'node:assert/strict'
import { test } from 'node:test'
import { emails } from '../../../../src/server/integrations/smtp/templates.ts'

test('every OpenHut email includes the inline mark and the same details in plain text', () => {
  const url = 'https://agents.example.com/'
  for (const [mail, detail] of [
    [emails.signInCode('012345'), '5 minutes'],
    [emails.signInLink(url), '10 minutes'],
    [emails.invite({ inviter: 'Sam', team: 'Northwind', url }), 'Sam invited you to join Northwind on OpenHut.'],
    [emails.passwordReset(url), '1 hour'],
    [emails.test(url), url],
    [emails.topUp('sam@example.com', 'ops'), 'No payment was taken'],
  ] as const) {
    const [mark] = mail.attachments
    assert.equal(mark.contentType, 'image/png')
    assert.ok(mail.html.includes(`src="cid:${mark.cid}"`))
    assert.ok(mail.html.includes(detail))
    assert.ok(mail.text.includes(detail))
  }
})

test('escape dynamic copy and keep the complete one-time link in both formats', () => {
  const url = 'https://agents.example.com/verify?token=abc&callbackURL=%2F'
  for (const mail of [emails.signInLink(url), emails.invite({ inviter: 'A <img> & B', url }), emails.passwordReset(url)]) {
    assert.ok(mail.text.includes(url))
    assert.ok(mail.html.includes(`href="${url.replace('&', '&#38;')}"`))
    assert.equal(mail.html.includes('A <img>'), false)
  }
  const code = emails.signInCode('012345')
  assert.match(code.html, />012345</)
  assert.match(code.text, /^012345 /)
})
