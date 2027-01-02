import { replaceMedia } from '@openhut/common/threads/home.ts'

const FENCE = /^\s{0,3}(```|~~~)/

export function bullets(text: string): string {
  let fenced = false
  return text.split('\n').map((line) => {
    if (FENCE.test(line)) fenced = !fenced
    return fenced ? line : line.replace(/^(\s*)• /, '$1- ')
  }).join('\n')
}

export function media(text: string): string {
  return replaceMedia(text, path => `![](${path})`)
}
