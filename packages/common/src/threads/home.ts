export const BOT_HOME = '/opt/data/home'
export const MAX_HOME_DEPTH = 32

export function fileInHome(path: string): string | undefined {
  const full = path.startsWith('~/') ? `${BOT_HOME}${path.slice(1)}` : path
  if (!full.startsWith(`${BOT_HOME}/`) || full.length > 1024) return undefined
  const segments = full.slice(BOT_HOME.length + 1).split('/')
  return segments.length <= MAX_HOME_DEPTH && segments.every((segment) => segment && segment !== '.' && segment !== '..' && !segment.includes('\0')) ? segments.join('/') : undefined
}

export function replaceMedia(text: string, replace: (path: string) => string) {
  return text.replace(/^[ \t]*MEDIA:[ \t]*(\S+)[ \t]*$/gm, (line, path: string) => /\.[A-Za-z0-9]{1,10}$/.test(path) && fileInHome(path) !== undefined ? replace(path) : line)
}

export const VIDEO_TYPES: Record<string, string> = { mp4: 'video/mp4', m4v: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime' }
export const BARE_PATH = /(?<=^|[\s(["']|MEDIA:)(?:\/opt\/data\/home|~)\/[^\s"'`<>()[\]]*?\.[A-Za-z0-9]{1,10}(?=$|[\s)\]"',;:!?]|\.(?:\s|$))/g
