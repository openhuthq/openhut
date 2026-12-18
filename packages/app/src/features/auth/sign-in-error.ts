const MESSAGES: Record<string, string> = {
  google: 'That Google account can’t sign in here. Use your team email or ask the owner for help.',
  signup_disabled: 'There’s no account for that Google email here. Open your invite link first, then use Google.',
  team: 'That account isn’t on this team. Ask an admin for an invite link, then open it.',
  domain: 'Your team doesn’t allow this email domain. Use your work email or ask the owner for help.',
  phone: 'That phone code expired or was already used. Make a new one in Settings › Phone, or sign in here.',
}

export function signInError(search: string): Error | undefined {
  const errors = new URLSearchParams(search).getAll('error')
  const message = MESSAGES[errors.at(-1) ?? ''] ?? MESSAGES[errors[0] ?? '']
  return message ? new Error(message) : undefined
}
