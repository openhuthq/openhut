import * as z from 'zod/mini'
import { config } from '../../../server/platform/config.ts'
import { messageOf } from '../../../server/platform/http-error.ts'
import { checkedAddress, guardedLookup } from '../../../server/platform/network.ts'
import { settings } from '../../../server/platform/settings.ts'
import { getJson, keyed, listed, parse, refuse, type Provider } from './shared.ts'

const ModelList = z.object({ data: z.array(z.object({ id: z.string(), created: z.optional(z.number()) })) })
const base = (): string => settings.providerBaseUrl('compatible').replace(/\/+$/, '')
const keyedCompatible = keyed({
  id: 'compatible',
  origin: '',
  listModels: async (key) => parse({ id: 'compatible', schema: ModelList, body: await getJson({ id: 'compatible', url: `${base()}/models`, key }) })
    .data.map((model) => listed(model.id, { created: model.created ?? null })),
})

export const compatible: Provider = {
  ...keyedCompatible,
  upstream: {
    ...keyedCompatible.upstream,
    get origin() { return base() },
    lookup: config.cloud ? guardedLookup : undefined,
    credential: async (bot, incoming, path) => {
      if (config.cloud) await checkedAddress(new URL(base()).hostname).catch((err: unknown) => refuse(messageOf(err)))
      return keyedCompatible.upstream.credential(bot, incoming, path)
    },
    apply: ({ out, secret }) => {
      out.path = out.path.replace(/^\/v1/, '')
      out.headers.set('authorization', `Bearer ${secret}`)
    },
  },
}
