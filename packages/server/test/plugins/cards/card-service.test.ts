import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cardService } from '../../../src/plugins/cards/card-service.ts'

const CARD = [
  '{"op":"add","path":"/root","value":"c"}',
  '{"op":"add","path":"/elements/c","value":{"type":"Card","props":{"title":"Deploy #142"},"children":["f","t","acts"]}}',
  '{"op":"add","path":"/elements/f","value":{"type":"Fields","props":{},"children":["f1"]}}',
  '{"op":"add","path":"/elements/f1","value":{"type":"Field","props":{"label":"Tests","value":"312 passed"}}}',
  '{"op":"add","path":"/elements/t","value":{"type":"Table","props":{"headers":["env","p95"],"rows":[["prod","210"]]}}}',
  '{"op":"add","path":"/elements/acts","value":{"type":"Actions","props":{},"children":["ok","logs"]}}',
  '{"op":"add","path":"/elements/ok","value":{"type":"Button","props":{"id":"approve","label":"Approve","style":"primary"}}}',
  '{"op":"add","path":"/elements/logs","value":{"type":"LinkButton","props":{"label":"Logs","url":"https://ci.example.com/142"}}}',
].join('\n')
const reply = `Ready to ship.\n\n\`\`\`spec\n${CARD}\n\`\`\`\n\nSay the word.`

test('a reply without a card passes through untouched', () => {
  assert.deepEqual(cardService.render({ text: 'Just words.' }), { text: 'Just words.' })
})

test('outside the app the card becomes text: fields, a table, choices to reply with, and links', () => {
  const { text } = cardService.render({ text: reply })
  assert.equal(text, 'Ready to ship.\n\n**Deploy #142**\nTests: 312 passed\n```\nenv | p95\nprod | 210\n```\nReply with: Approve\nLogs: https://ci.example.com/142\n\nSay the word.')
})

test('a malformed card is dropped, never sent raw', () => {
  const broken = 'Here.\n\n```spec\n{"op":"add","path":"/root","value":"c"}\n{"op":"add","path":"/elements/c","value":{"type":"Card","props":{}}}\n```'
  assert.deepEqual(cardService.render({ text: broken }), { text: 'Here.' })
  assert.match(cardService.render({ text: '```spec\nnot json\n```' }).text, /malformed/)
})
