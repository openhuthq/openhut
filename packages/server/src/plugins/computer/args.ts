import { HttpError } from '../../server/platform/http-error.ts'

type Rule = { sub?: string[]; flags?: string[]; url?: number }

const RULES: Record<string, Rule> = {
  open: { url: 1 }, navigate: { url: 1 }, goto: { url: 1 },
  back: {}, forward: {}, reload: {},
  click: {}, dblclick: {}, hover: {}, focus: {}, check: {}, uncheck: {}, scrollintoview: {},
  fill: {}, type: {}, press: {}, select: {}, drag: {}, scroll: {}, eval: {}, frame: {},
  keyboard: { sub: ['type', 'inserttext'] },
  mouse: { sub: ['move', 'down', 'up', 'wheel'] },
  wait: { flags: ['--text', '--url', '--load'] },
  snapshot: { flags: ['-i', '--interactive', '-c', '--compact', '-d', '--depth', '-s', '--selector'] },
  get: { sub: ['text', 'html', 'value', 'attr', 'title', 'url', 'count', 'box', 'styles'] },
  is: { sub: ['visible', 'enabled', 'checked'] },
  find: { sub: ['role', 'text', 'label', 'placeholder', 'alt', 'title', 'testid', 'first', 'last', 'nth'], flags: ['--name', '--exact'] },
  set: { sub: ['viewport', 'device'] },
  dialog: { sub: ['accept', 'dismiss', 'status'] },
  console: { flags: ['--clear'] },
  errors: { flags: ['--clear'] },
}

export function browserArgs(args: string[]): string[] {
  const [command = '', ...rest] = args
  if (command === 'tab') return tabArgs(rest)
  const rule = Object.hasOwn(RULES, command) ? RULES[command] : undefined
  if (!rule) throw new HttpError(400, `The browser can't run "${command}". Use one of: ${[...Object.keys(RULES), 'tab'].join(', ')}.`)
  if (rule.sub && !rule.sub.includes(rest[0] ?? '')) throw new HttpError(400, `Use "${command}" with one of: ${rule.sub.join(', ')}.`)
  const flag = rest.find((arg) => arg.startsWith('-') && !rule.flags?.includes(arg))
  if (flag !== undefined) throw new HttpError(400, `The browser can't use "${flag}" with "${command}".`)
  if (!rule.url) return args
  if (rest.length !== rule.url) throw new HttpError(400, `Give "${command}" one web address.`)
  return [command, webAddress(rest[0] ?? '')]
}

function tabArgs(rest: string[]): string[] {
  const [what, value, ...more] = rest
  if (more.length) throw new HttpError(400, 'Give "tab" at most two words.')
  if (what === undefined || (what === 'list' && value === undefined)) return ['tab', 'list']
  if (what === 'new') return value === undefined ? ['tab', 'new'] : ['tab', 'new', webAddress(value)]
  if (what === 'close' && (value === undefined || /^t?\d+$/.test(value))) return ['tab', 'close', ...(value === undefined ? [] : [value])]
  if (/^t?\d+$/.test(what) && value === undefined) return ['tab', what]
  throw new HttpError(400, 'Use "tab" with list, new, close or a tab number.')
}

function webAddress(value: string): string {
  if (value === 'about:blank') return value
  const web = /^https?:\/\//i.test(value)
  const text = web ? value : `https://${value}`
  const otherScheme = !web && /^[a-z][a-z\d+.-]*:(?!\d+(?:[/?#]|$))/i.test(value)
  if (otherScheme || !URL.canParse(text)) throw new HttpError(400, 'The browser only opens web addresses, like https://example.com.')
  return new URL(text).href
}
