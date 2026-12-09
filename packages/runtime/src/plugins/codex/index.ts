import { settings } from '../../server/platform/settings.ts'
import { coderPlugin } from '../claude-code/index.ts'

// ponytail: Codex's built-in provider pointed at the gateway by env; a config.toml provider if a Codex release drops OPENAI_BASE_URL.
export const codex = coderPlugin({
  id: 'codex', name: 'Codex', plan: 'ChatGPT plan', does: 'code work or images', command: 'codex', npm: '@openai/codex',
  connected: () => !!settings.codexTokens(),
  env: ({ gateway, token }) => ({ OPENAI_BASE_URL: `${gateway}/u/codex`, OPENAI_API_KEY: token, CODEX_API_KEY: token }),
  guide: `- Work the same way as with Claude Code, in a tmux session named cx-<topic>: codex --dangerously-bypass-approvals-and-sandbox
- One-shot in the repo: codex exec "<brief>".
- Images: ask it to make or edit one and save the file; attach it with MEDIA:<path> when you reply.
- Good for a second opinion on a change the other coding agent made.`,
})
