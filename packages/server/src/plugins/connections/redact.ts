const KEY = '[\\w-]*(?:password|passwd|private[_-]?key|token|secret|connection[_-]?string)[\\w-]*'
const QUOTED = new RegExp(`("${KEY}"\\s*:\\s*)"(?:[^"\\\\]|\\\\.)*"`, 'gi')
const PLAIN = new RegExp(`^(\\s*${KEY}\\s*[:=]\\s*)(?!\\s*\\[hidden\\])\\S.*$`, 'gim')
const CREDENTIALS = /(\b[a-z][a-z0-9+.-]*:\/\/[^\s:/@"']+:)[^\s@/"']+@/gi

const SECRET = /password|passwd|private[_-]?key|token|secret|connection[_-]?string|api[_-]?key|authorization/i

export function redactValues<T extends object>(values: T): T {
  return JSON.parse(JSON.stringify(values), (key, value: unknown) => {
    if (SECRET.test(key) && (typeof value === 'string' || (value && typeof value === 'object'))) return '[hidden]'
    return typeof value === 'string' ? value.replace(CREDENTIALS, '$1[hidden]@') : value
  }) as T
}

export function redact(text: string): string {
  return text.replace(QUOTED, '$1"[hidden]"').replace(PLAIN, '$1[hidden]').replace(CREDENTIALS, '$1[hidden]@')
}
