import { HIDDEN_CHARACTERS } from '@openhut/common/bots/bot.ts'
import { HEADS } from '@openhut/common/brand/avatars.js'

export function suggestedBotName(head: string, bots: { name: string }[]): string {
  const base = HEADS.find((avatar) => avatar.id === head)?.name ?? 'Bot'
  const taken = new Set(bots.map((bot) => bot.name.trim().toLowerCase()))
  let name = base
  for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${base} ${n}`
  return name
}

export function nameProblem(name: string): string {
  if (name.match(HIDDEN_CHARACTERS)) return 'This name has hidden characters. Retype it to save.'
  return name && !/[\p{L}\p{N}]/u.test(name) ? 'Use at least one letter or number.' : ''
}

export function checkName(input: HTMLInputElement): void {
  input.setCustomValidity(nameProblem(input.value))
}
