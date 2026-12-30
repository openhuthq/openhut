import { type UIMessageChunk } from 'ai'
import { parseSpecStreamLine, SPEC_DATA_PART_TYPE } from '@json-render/core'

const FENCE = '```spec'

function mayBeCard(line: string): boolean {
  return FENCE.startsWith(line) || line.startsWith(FENCE) || /^\{\s*(?:"|$)/.test(line)
}

// The library's own pipeJsonRender keeps back every line from its first backtick to its end, so a paragraph with `code` in it
// would show all at once. Only words that can still turn out to be part of a card wait here.
export function pipeCards(stream: ReadableStream<UIMessageChunk>): ReadableStream<UIMessageChunk> {
  let id = 'text'
  let open = false
  let fenced = false
  let line = ''
  return stream.pipeThrough(new TransformStream<UIMessageChunk, UIMessageChunk>({
    transform: (chunk, controller) => {
      if (chunk.type === 'text-delta') {
        for (const piece of chunk.delta.split(/(?<=\n)|(?=[`{])/)) {
          line += piece
          if (!fenced && !mayBeCard(line)) say(controller)
          else if (piece.endsWith('\n')) settle(controller)
        }
        return
      }
      if (chunk.type === 'text-start' || chunk.type === 'text-end') end(controller)
      if (chunk.type === 'text-start') ({ id } = chunk)
      if (chunk.type !== 'text-end') controller.enqueue(chunk)
      open ||= chunk.type === 'text-start'
    },
    flush: end,
  }))

  function say(controller: TransformStreamDefaultController<UIMessageChunk>) {
    if (line && !open) controller.enqueue({ type: 'text-start', id: id += '+' })
    if (line) controller.enqueue({ type: 'text-delta', id, delta: line })
    open ||= !!line
    line = ''
  }

  function close(controller: TransformStreamDefaultController<UIMessageChunk>) {
    if (open) controller.enqueue({ type: 'text-end', id })
    open = false
  }

  function settle(controller: TransformStreamDefaultController<UIMessageChunk>) {
    const said = line.trim()
    const patch = said ? parseSpecStreamLine(said) : null
    if (patch) {
      close(controller)
      controller.enqueue({ type: SPEC_DATA_PART_TYPE, data: { type: 'patch', patch } })
    } else if (fenced) fenced = said !== '```'
    else if (said.startsWith(FENCE)) fenced = true
    else return say(controller)
    line = ''
  }

  function end(controller: TransformStreamDefaultController<UIMessageChunk>) {
    settle(controller)
    close(controller)
    fenced = false
  }
}
