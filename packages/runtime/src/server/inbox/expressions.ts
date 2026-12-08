import { newQuickJSWASMModuleFromVariant, shouldInterruptAfterDeadline, type QuickJSWASMModule } from 'quickjs-emscripten-core'

const MEMORY_MB = 8
const STACK_KB = 512
const TIMEOUT_MS = 50
const PAYLOAD_MAX = 256 * 1024
const RESULT_MAX = 4 * 1024

let engine: Promise<QuickJSWASMModule> | undefined

export type Evaluated = { value?: unknown; error?: string }

export async function attempt({ source, payload }: { source: string; payload: unknown }): Promise<Evaluated> {
  const input = JSON.stringify(payload ?? null)
  if (input.length > PAYLOAD_MAX) return { error: 'The payload is over 256 KB, so functions don\'t run on it.' }
  engine ??= newQuickJSWASMModuleFromVariant(import('@jitl/quickjs-wasmfile-release-sync'))
  const runtime = (await engine).newRuntime()
  runtime.setMemoryLimit(MEMORY_MB * 1024 * 1024)
  runtime.setMaxStackSize(STACK_KB * 1024)
  runtime.setInterruptHandler(shouldInterruptAfterDeadline(Date.now() + TIMEOUT_MS))
  const context = runtime.newContext()
  try {
    const ran = context.evalCode(`JSON.stringify((${source})(JSON.parse(${JSON.stringify(input)})))`)
    if (ran.error) {
      const thrown: unknown = context.dump(ran.error)
      ran.error.dispose()
      return { error: messageOf(thrown) }
    }
    const output: unknown = context.dump(ran.value)
    ran.value.dispose()
    if (typeof output !== 'string') return {}
    if (output.length > RESULT_MAX) return { error: 'The result is over 4 KB.' }
    return { value: JSON.parse(output) }
  } finally {
    context.dispose()
    runtime.dispose()
  }
}

export async function evaluate(source: string, payload: unknown): Promise<unknown> {
  return (await attempt({ source, payload })).value
}

function messageOf(thrown: unknown): string {
  const message = typeof thrown === 'object' && thrown !== null && 'message' in thrown ? String(thrown.message) : String(thrown)
  return message === 'interrupted' ? `Script execution timed out after ${TIMEOUT_MS} ms.` : message
}
