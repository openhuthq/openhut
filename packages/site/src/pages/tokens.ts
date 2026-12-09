import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const MOCK_TO_APP = { side: 'sidebar', canvas: 'canvas', card: 'card', ink: 'ink', body: 'body', mute: 'mute', 'mute-2': 'mute-2', hair: 'hair', soft: 'soft', mid: 'mid', hover: 'hover', picked: 'picked', tint: 'tint', wait: 'wait', primary: 'primary' }
const START = '/* app tokens: copied from packages/app/src/index.css (light) by src/pages/tokens.ts */'
const END = '/* end app tokens */'
export const APP_CSS = join(import.meta.dirname, '..', '..', '..', 'app', 'src', 'index.css')
export const HOME = join(import.meta.dirname, '..', '..', 'public', 'index.html')

export function lightTokens(css: string): Record<string, string> {
  const base = css.slice(css.indexOf('@layer base'))
  const root = base.slice(base.indexOf(':root'), base.indexOf('}', base.indexOf(':root')))
  return Object.fromEntries([...root.matchAll(/--([a-z0-9-]+):\s*([^;]+);/g)].map(([, name, value]) => [name, value!.trim()]))
}

export function mockTokens(css: string): string {
  const light = lightTokens(css)
  const pairs = Object.entries(MOCK_TO_APP).map(([mock, app]) => `--a-${mock}:${light[app] ?? ''};`)
  return `${START}\n  ${pairs.join(' ')}\n  ${END}`
}

export function withAppTokens({ html, css }: { html: string; css: string }): string {
  const from = html.indexOf(START)
  const to = html.indexOf(END)
  if (from < 0 || to < 0) return html
  return html.slice(0, from) + mockTokens(css) + html.slice(to + END.length)
}

if (process.argv[1] === import.meta.filename) await writeFile(HOME, withAppTokens({ html: await readFile(HOME, 'utf8'), css: await readFile(APP_CSS, 'utf8') }))
