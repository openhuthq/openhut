type Choice = { label: string; reply: string }

const DRAFT = '{draft}'

// Only the text that was sent is saved, so the button is the one whose reply starts it.
export function chosenIn({ actions = [], note }: { actions?: Choice[]; note?: string | null }): string | undefined {
  return actions.find(({ reply }) => {
    const [start = ''] = reply.split(DRAFT)
    return reply === note || note?.startsWith(`${reply}\n\n`) || (start !== reply && !!start.trim() && note?.startsWith(start))
  })?.label
}

export function answerLine({ ask, name }: { ask: { status: string; note: string | null; input: { actions?: unknown } }; name?: string }): string | undefined {
  if (ask.status === 'declined') return name && `${name} declined`
  if (ask.status !== 'done') return undefined
  const label = chosenIn({ actions: Array.isArray(ask.input.actions) ? ask.input.actions : [], note: ask.note })
  return label ? `${name ?? 'You'} chose ${label}` : name && `${name} answered`
}
