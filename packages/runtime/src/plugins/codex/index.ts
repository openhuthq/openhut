import { settings } from '../../server/platform/settings.ts'
import { coderPlugin } from '../claude-code/index.ts'

const flagsOf = (gateway: string) => [
  'model_provider=openhut', 'model_providers.openhut.name=OpenHut', `model_providers.openhut.base_url=${gateway}/u/codex`,
  'model_providers.openhut.env_key=CODEX_API_KEY', 'model_providers.openhut.wire_api=responses',
].map((flag) => `-c ${flag}`).join(' ')

export const codex = coderPlugin({
  id: 'codex', name: 'Codex', plan: 'ChatGPT plan', does: 'code work or images', command: 'codex', npm: '@openai/codex',
  connected: () => !!settings.codexTokens(),
  env: ({ gateway, token }) => ({ CODEX_FLAGS: flagsOf(gateway), OPENAI_API_KEY: token, CODEX_API_KEY: token }),
  guide: `- Always start it as codex $CODEX_FLAGS: that signs it in through OpenHut. Without it, it asks you to log in.
- Work the same way as with Claude Code, in a tmux session named cx-<topic>: codex $CODEX_FLAGS --dangerously-bypass-approvals-and-sandbox
- One-shot in the repo: codex $CODEX_FLAGS exec "<brief>".
- Images: ask it to make or edit one and save the file; attach it with MEDIA:<path> when you reply.
- Good for a second opinion on a change the other coding agent made.`,
})
