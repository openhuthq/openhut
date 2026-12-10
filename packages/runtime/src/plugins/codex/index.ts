import { settings } from '../../server/platform/settings.ts'
import { coderPlugin, STEER } from '../claude-code/index.ts'

const flagsOf = (gateway: string) => [
  'model_provider=openhut', 'model_providers.openhut.name=OpenHut', `model_providers.openhut.base_url=${gateway}/u/codex`,
  'model_providers.openhut.env_key=CODEX_API_KEY', 'model_providers.openhut.wire_api=responses',
].map((flag) => `-c ${flag}`).join(' ')

export const codex = coderPlugin({
  id: 'codex', name: 'Codex', plan: 'ChatGPT plan', does: 'code work or images', command: 'codex', npm: '@openai/codex',
  connected: () => !!settings.codexTokens(),
  env: ({ gateway, token }) => ({ CODEX_FLAGS: flagsOf(gateway), OPENAI_API_KEY: token, CODEX_API_KEY: token }),
  run: ({ brief, session }) => `codex $CODEX_FLAGS exec --json --skip-git-repo-check --dangerously-bypass-approvals-and-sandbox ${session ? `resume ${session} ` : ''}${brief}`,
  guide: `${STEER('codex')}
- Images: ask it to make or edit one and save the file; attach it with MEDIA:<path> when you reply.
- Good for a second opinion on a change the other coding agent made.`,
})
