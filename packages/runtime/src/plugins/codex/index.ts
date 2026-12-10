import { settings } from '../../server/platform/settings.ts'
import { quoted } from '../delegate/run.ts'
import { coderPlugin } from '../claude-code/index.ts'

const flagsOf = (gateway: string) => [
  'model_provider=openhut', 'model_providers.openhut.name=OpenHut', `model_providers.openhut.base_url=${gateway}/u/codex`,
  'model_providers.openhut.env_key=CODEX_API_KEY', 'model_providers.openhut.wire_api=responses',
].map((flag) => `-c ${flag}`).join(' ')

const DROP = new Set(['exec', '--json', '--skip-git-repo-check', '--dangerously-bypass-approvals-and-sandbox'])

export const codexLine = ({ args, session, resume }: { args: string[]; session: string; resume: boolean }): string =>
  `codex $CODEX_FLAGS exec --json --skip-git-repo-check --dangerously-bypass-approvals-and-sandbox ${resume ? `resume ${session} ` : ''}${args.filter((arg) => !DROP.has(arg)).map(quoted).join(' ')}`

export const codex = coderPlugin({
  id: 'codex', name: 'Codex', plan: 'ChatGPT plan', does: 'code work or images', command: 'codex', npm: '@openai/codex', line: codexLine,
  example: '["codex", "exec", "Make a 1600x900 hero image for the blog post"]',
  connected: () => !!settings.codexTokens(),
  env: ({ gateway, token }) => ({ CODEX_FLAGS: flagsOf(gateway), OPENAI_API_KEY: token, CODEX_API_KEY: token }),
  tip: 'For images, ask it to save the file, then attach it with MEDIA:<path>. Good for a second opinion on a change the other coding agent made.',
})
