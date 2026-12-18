import { HIDDEN_CHARACTERS } from '@openhut/common/agents/agent.ts'
import { HEADS } from '@openhut/common/brand/avatars.js'

export function suggestedAgentName(head: string, agents: { name: string }[]): string {
  const base = HEADS.find((avatar) => avatar.id === head)?.name ?? 'Agent'
  const taken = new Set(agents.map((agent) => agent.name.trim().toLowerCase()))
  let name = base
  for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${base} ${n}`
  return name
}

export function nameProblem(name: string): string {
  return name.match(HIDDEN_CHARACTERS) ? 'This name has hidden characters. Retype it to save.' : ''
}

export function checkName(input: HTMLInputElement): void {
  input.setCustomValidity(nameProblem(input.value))
  if (!input.validity.valid) input.reportValidity()
}
