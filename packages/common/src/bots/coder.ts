// The coding bots a bot may steer, preferred first.
export const CODERS = ['claude', 'codex', 'gemini'] as const
export type Coder = (typeof CODERS)[number]
export const CODER_LOOK = {
  claude: { name: 'Claude Code', glyph: 'claude' },
  codex: { name: 'Codex', glyph: 'codex' },
  gemini: { name: 'Gemini', glyph: 'gemini' },
} as const
export const isCoder = (value: unknown): value is Coder => CODERS.includes(value as Coder)
