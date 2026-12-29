const LINKED = /(Settings › AI Providers|pick another model in .+?'s settings)/

// What a failed reply asks the person to do opens where they do it.
export function failureParts(error: string): { text: string; to?: 'providers' | 'bot' }[] {
  return error.split(LINKED).map((text, at) => {
    if (at % 2 === 0) return { text }
    return { text, to: text.startsWith('Settings') ? 'providers' as const : 'bot' as const }
  }).filter(({ text }) => text)
}
