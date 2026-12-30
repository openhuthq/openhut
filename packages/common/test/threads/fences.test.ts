import test from 'node:test'
import assert from 'node:assert/strict'
import { withFences } from '../../src/threads/fences.ts'

test('code pasted without a fence gets one, and everything else stays as it is', () => {
  const code = '# usage\ndef main():\n    print(__name__)\n\n    return 1\n\nmain()'
  assert.equal(withFences(`Why does this fail?\n\n${code}\n\nThanks`), `Why does this fail?\n\n\`\`\`\n${code}\n\`\`\`\n\nThanks`)
  assert.equal(withFences('if (a) {\n\treturn\n}'), '```\nif (a) {\n\treturn\n}\n```')
  assert.equal(withFences('services:\n  web:\n    image: hut'), '```\nservices:\n  web:\n    image: hut\n```')
  assert.equal(withFences('def a():\n    pass\n\n\ndef b():\n    pass'), '```\ndef a():\n    pass\n\n\ndef b():\n    pass\n```')
  assert.equal(withFences('<ul>\n  <li>One</li>\n</ul>'), '```\n<ul>\n  <li>One</li>\n</ul>\n```')
  for (const pasted of ['/**\n * Adds\n */\nfunction add(a) {\n  return a\n}', 'services:\n  web:\n    ports:\n      - 80:80', 'for a, b in rows: # each\n    print(a)']) assert.equal(withFences(pasted), `\`\`\`\n${pasted}\n\`\`\``)
  const began = process.cpuUsage()
  withFences(`for x ${'in:# '.repeat(4000)}`)
  assert.ok(process.cpuUsage(began).user < 1_000_000, 'odd text never holds up the chat')
  const plain = ['if you see them, ask:\n  Sam Lee', 'while you are there, open:\n  https://example.com/a', 'for example:\n  call Sam', 'Ship it to:\n  Sam Lee\n  12 Main St', 'Look at this:\n  https://example.com/a', 'Please ask:\n  @Scout to check the logs', 'Plan for today:\n\tCall Sam', 'Things:\n  - one\n  - two', '~~~\nif (a) {\n  b\n}\n~~~']
  for (const same of [...plain, 'Hi\n\n\n**there**', '- one:\n  more of it\n- two', '1. First:\n\n   Then this', `\`\`\`py\n${code}\n\`\`\``, 'Dear Sam,\n    thanks', '# Title\ntext']) assert.equal(withFences(same), same)
})
