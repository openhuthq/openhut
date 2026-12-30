import { renderHtml } from '@tanstack/markdown/html'
import { replaceMedia } from '@openhut/common/threads/home.ts'
import { wordsOf } from '@openhut/common/threads/reply.ts'

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}

export async function copyMarkdown(markdown: string): Promise<boolean> {
  const reply = replaceMedia(markdown, () => '')
  const html = htmlOf(new DOMParser().parseFromString(renderHtml(reply), 'text/html').body)
  const blob = (type: string, text: string) => ({ [type]: new Blob([text], { type }) })
  try {
    await navigator.clipboard.write([new ClipboardItem({ ...blob('text/plain', wordsOf(reply)), ...blob('text/html', html) })])
    return true
  } catch {
    return copyText(wordsOf(reply))
  }
}

function htmlOf(box: HTMLElement): string {
  for (const extra of box.querySelectorAll('button, svg, [aria-hidden=true], .sr-only')) extra.remove()
  for (const each of box.querySelectorAll('[class], [style]')) for (const name of ['class', 'style']) each.removeAttribute(name)
  const walker = document.createTreeWalker(box, NodeFilter.SHOW_TEXT)
  const texts: Text[] = []
  while (walker.nextNode()) texts.push(walker.currentNode as Text)
  for (const text of texts) {
    const { data, parentElement: parent } = text
    if (!data.includes('\n') || parent?.closest('pre') || !(data.trim() || parent?.tagName === 'P')) continue
    text.replaceWith(...data.split('\n').flatMap((line, at) => at ? [document.createElement('br'), line] : [line]))
  }
  return box.innerHTML
}

// A browser copies text with the colors it has on screen, so the dark theme would paste as white on black.
export function copyWithoutColors() {
  document.addEventListener('copy', (event) => {
    const selection = getSelection()
    if (event.defaultPrevented || !event.clipboardData || !selection?.rangeCount || selection.isCollapsed || event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return
    const box = document.createElement('div')
    box.append(selection.getRangeAt(0).cloneContents())
    event.clipboardData.setData('text/plain', selection.toString())
    event.clipboardData.setData('text/html', htmlOf(box))
    event.preventDefault()
  })
}
