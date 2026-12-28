import { Deleted, List } from '@openhut/common/api.ts'
import { BotSecret } from '@openhut/common/bots/secret.ts'
import { defineStore } from '@/db/store'
import { request } from '@/lib/api-client'
import { notice } from '@/lib/toast'

const SECRET_LIST = List(BotSecret)
const DELETED_SECRET = Deleted('agent_key')

const pathOf = (id: string) => `/api/bot-keys/${encodeURIComponent(id)}`

const secrets = defineStore<BotSecret>({
  name: 'bot-secrets',
  part: (secret) => secret.agentId,
  load: async (botId) => (await request({ schema: SECRET_LIST, of: botId, path: `/api/bot-keys?${new URLSearchParams({ agentId: botId })}` })).data,
})

export const useSecrets = (botId: string) => secrets.use(botId)

export function useReplaceSecret(botId: string) {
  return secrets.useChange({ send: ({ id, value }: { id: string; value: string }) => request({ schema: BotSecret, of: botId, path: pathOf(id), method: 'PATCH', body: { value } }) })
}

export function useDeleteSecret(botId: string) {
  return secrets.useChange({
    to: (id: string) => ({ id, patch: null }),
    send: (id) => request({ schema: DELETED_SECRET, of: botId, path: pathOf(id), method: 'DELETE' }).then(() => null),
    onError: () => notice({ title: 'Couldn’t remove the key', note: 'It’s back in the Vault. Try again.', failure: true }),
  })
}
