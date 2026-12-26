import { test } from 'node:test'
import assert from 'node:assert/strict'
import { browserArgs } from '../../../src/plugins/computer/args.ts'

test('page actions pass, and a web address is made whole', () => {
  assert.deepEqual(browserArgs(['open', 'example.com']), ['open', 'https://example.com/'])
  assert.deepEqual(browserArgs(['open', 'http://example.com:8080/a?b=c']), ['open', 'http://example.com:8080/a?b=c'])
  for (const args of [['snapshot', '-i', '-c', '-d', '4'], ['click', '@e1'], ['fill', '@e2', 'a b'], ['press', 'Control+a'], ['scroll', 'down', '900'], ['get', 'text', 'body'], ['wait', '--load', 'networkidle'], ['tab', '2'], ['tab', 'close', 't3'], ['eval', 'document.title']]) assert.deepEqual(browserArgs(args), args)
  assert.deepEqual(browserArgs(['tab', 'new', 'example.com']), ['tab', 'new', 'https://example.com/'])
})

test('nothing that touches the server or another bot\'s browser passes', () => {
  const refused = [
    ['plugin', 'add', 'x'], ['plugin', 'run', 'x', 'y'], ['install'], ['upgrade'], ['mcp'], ['dashboard', 'start'], ['chat', 'hi'], ['connect', '9222'], ['close', '--all'], ['session', 'list'], ['profiles'],
    ['batch', 'plugin add x'], ['cookies', 'set', '--curl', '/data/app/x'], ['state', 'load', '/data/app/x'], ['upload', '@e1', '/data/app/x'], ['download', '@e1', '/tmp/x'], ['screenshot', '/tmp/x'], ['pdf', '/tmp/x'],
    ['record', 'start', '/tmp/x'], ['trace', 'stop', '/tmp/x'], ['webmcp', 'invoke', 'x', '--params', '@/data/app/x'], ['read', 'http://127.0.0.1:8787/'], ['auth', 'list'], ['stream', 'enable'], ['get', 'cdp-url'],
    ['--session', 'other', 'snapshot'], ['snapshot', '--session', 'other'], ['snapshot', '-i', '--config', '/tmp/x'], ['open', 'https://example.com', '--executable-path', '/bin/sh'], ['click', '@e1', '--cdp', '1'], ['eval', '--stdin'], ['fill', '@e1', '--state=/data/app/x'],
    ['constructor'], ['__proto__'], [''],
    ['open'], ['open', 'file:///data/app/x'], ['open', 'FILE:///etc/passwd'], ['open', 'chrome://version'], ['open', 'view-source:file:///etc/passwd'], ['open', 'data:text/html,x'], ['open', 'javascript:alert(1)'], ['tab', 'new', 'file:///etc/passwd'], ['tab', 'new', '--config', 'x'], ['tab', '--session', 'x'],
  ]
  for (const args of refused) assert.throws(() => browserArgs(args), { status: 400 }, args.join(' '))
})
