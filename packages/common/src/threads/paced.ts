// How a reply arrives, the same as in T3 Code (MIT, pingdotgg/t3code, assistantStreaming.ts): whole Markdown blocks, at most one step
// every 400 ms. When the words stop for 800 ms, everything written so far shows.
const STEP_MS = 400
const IDLE_MS = 800

const FENCE = /^([ \t]*)(`{3,}(?![^`\n]*`)|~{3,})/
const ITEM = /^[ \t]*(?:[-*+]|\d{1,9}[.)])[ \t]/
const ITEM_BEGUN = /^[ \t]*(?:[-*+]|\d{1,9}[.)])[ \t][ \t\r]*[^ \t\r]/
const ITEM_FENCE = /^([ \t]*(?:(?:[-*+]|\d{1,9}[.)])[ \t]{1,4})+)(`{3,}(?![^`\n]*`)|~{3,})/
const TITLE = /^ {0,3}(?:#{1,6}(?:[ \t]|$)|\*\*(?:[^*]|\*(?!\*))+\*\*:?$)/
const HEADING = /^#{1,6}(?:[ \t]|$)/

type Fence = { mark: string; indent: number; least: number }

const widthOf = (space: string): number => [...space].reduce((width, each) => each === '\t' ? width + 4 - width % 4 : width + 1, 0)

// Where the last finished block ends. A title waits for what it titles, and code waits for its closing fence.
export function readyUpTo(text: string): number {
  let ready = 0
  let start = 0
  let titled = false
  let fence: Fence | undefined
  for (let end = text.indexOf('\n'); end >= 0; end = text.indexOf('\n', start)) {
    const line = text.slice(start, end).trimEnd()
    if (fence?.least && line && widthOf(/^[ \t]*/.exec(line)![0]) < fence.least) fence = undefined
    if (!fence && start && !titled && ITEM.test(line)) ready = start
    const found = FENCE.exec(line)
    const inItem = !fence && !found && ITEM_FENCE.exec(line)
    if (found) {
      const [whole, space, mark] = found as unknown as [string, string, string]
      if (!fence) {
        fence = { mark, indent: widthOf(space), least: 0 }
        titled = false
      } else if (mark[0] === fence.mark[0] && mark.length >= fence.mark.length && widthOf(space) <= fence.indent + 3 && line.length === whole.length) {
        fence = undefined
        ready = end + 1
      }
    } else if (inItem) {
      const indent = widthOf(inItem[1]!)
      fence = { mark: inItem[2]!, indent, least: indent }
      titled = false
    } else if (!fence && !line && start) {
      if (!titled) ready = end + 1
    } else if (!fence) {
      if (start && !titled && HEADING.test(line)) ready = start
      titled = TITLE.test(line)
    }
    start = end + 1
  }
  return !fence && start && !titled && ITEM_BEGUN.test(text.slice(start)) ? start : ready
}

export type Paced = { text: string; shown: string; at: number; heard: number; due?: number }

export function paced({ was = { text: '', shown: '', at: -Infinity, heard: 0 }, text, now }: { was?: Paced; text: string; now: number }): Paced {
  const heard = text === was.text ? was.heard : now
  const step = (shown: string, at: number): Paced => {
    return { text, shown, at, heard, ...shown !== text && { due: heard + IDLE_MS } }
  }
  if (now - heard >= IDLE_MS && was.shown !== text) return step(text, now)
  // As in T3, only a new chunk or an idle flush advances the text. Re-renders aren't chunks.
  if (text === was.text) return was
  if (now - was.at < STEP_MS) return step(was.shown, was.at)
  const ready = text.slice(0, readyUpTo(text))
  return text.startsWith(was.shown) && was.shown.startsWith(ready) ? step(was.shown, was.at) : step(ready, now)
}
