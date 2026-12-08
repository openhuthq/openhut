let current: ((text: string) => void) | undefined

export const chatSay = {
  set(say: ((text: string) => void) | undefined) { current = say },
  say(text: string): boolean {
    if (!current) return false
    current(text)
    return true
  },
}
