import * as z from 'zod'
import * as mini from 'zod/mini'
import { AddSecret, SECRET_HEADER, secretPlaceholder } from '@openhut/common/bots/secret.ts'
import { defineAsk, definePlugin } from '../../core/plugin.ts'
import { secretService } from '../../server/bots/secret-service.ts'
import { describeIssues, HttpError } from '../../server/platform/http-error.ts'
import { secretController } from '../../server/bots/secret-controller.ts'
import { createTables } from './tables.ts'

const KEY_LINE = 'Paste the key, on one line, to save it.'

export const SecretAsk = z.object({
  name: z.string().regex(/^[A-Z][A-Z0-9_]{1,39}$/).describe('Capitals, digits and _, like STRIPE_KEY. Your terminal gets $OPENHUT_SECRET_<name>, a stand-in, never the key.'),
  hosts: z.array(z.string().max(253)).min(1).max(10).describe('The API hosts the key may go to, like api.stripe.com. No https://, no path.'),
  placement: z.enum(['header', 'body']).default('header').describe('Where the service expects the key: "header" (default) or "body" (POST form or JSON body, e.g. Phabricator Conduit).'),
  header: z.string().max(200).default(SECRET_HEADER).describe('When placement is "header", how the service wants it, with {value} for the key. Default: Authorization: Bearer {value}. Stripe: Authorization: Bearer {value}; others: X-Api-Key: {value}.'),
})

export const keys = definePlugin({
  name: 'keys',
  skill: { description: 'Ask your owner for an API key or token you need. You get a stand-in in your terminal, never the key.', guide: 'Ask for a key with connect and secret. Your owner pastes it in OpenHut; you never see it. Once saved, call https://<host>/... directly with any CLI or SDK (HTTPS_PROXY is already set), or through $OPENHUT_GATEWAY/x/<host>/<path>. Pass $OPENHUT_SECRET_<name> as the stand-in token when a tool requires one. Never ask anyone to paste a key into a chat.' },
  migrate: createTables,
  routes: () => ({ '/api/bot-keys': secretController }),
  bot: ({ secrets }) => ({
    instructions: keysNote(secrets),
    secrets: Object.fromEntries(secrets.map(({ name }) => [`OPENHUT_SECRET_${name}`, secretPlaceholder(name)])),
  }),
  asks: {
    add_secret: defineAsk({
      input: SecretAsk,
      answer: z.object({ value: z.string({ error: KEY_LINE }).trim().min(1, KEY_LINE).max(4000, KEY_LINE).regex(/^[^\r\n]*$/, KEY_LINE).meta({ secret: true, description: 'Key' }) }),
      title: ({ input }) => {
        const { name, hosts } = secretOf(input)
        return `Save a key, ${name}, sent only to ${hosts.join(', ')}`
      },
      run: async ({ ask: { agentId: botId, input }, answer }) => {
        const secret = secretOf(input)
        await secretService.save({ botId, input: secret, value: answer.value })
        const slot = secret.placement === 'body' ? 'in the POST body' : 'in its configured header'
        return `It's already in your terminal as $OPENHUT_SECRET_${secret.name} (a stand-in, never the key). Call https://${secret.hosts[0]}/… directly with any CLI or SDK via HTTPS_PROXY (or $OPENHUT_GATEWAY/x/${secret.hosts[0]}/… with "Authorization: Agent $OPENHUT_AGENT_TOKEN"), and OpenHut puts the real key ${slot}.`
      },
    }),
  },
})

function secretOf(input: object): AddSecret {
  const parsed = mini.safeParse(AddSecret, input)
  if (!parsed.success) throw new HttpError(400, `That key isn't valid. ${describeIssues(parsed.error.issues)}`)
  return parsed.data
}

function keysNote(secrets: { name: string; hosts: string[]; placement?: 'header' | 'body' }[]): string {
  if (!secrets.length) return ''
  const [first] = secrets
  return `## Keys

Your owner saved these keys for you: ${secrets.map(({ name, hosts, placement }) => `${name} (${placement === 'body' ? 'POST body, ' : ''}only sent to ${hosts.join(', ')})`).join('; ')}. You never see them.
Call https://${first.hosts[0]}/some/path directly with any CLI or SDK (HTTPS_PROXY is already set), or call $OPENHUT_GATEWAY/x/${first.hosts[0]}/some/path with the header "Authorization: Agent $OPENHUT_AGENT_TOKEN": OpenHut adds the real key on its way out. Pass $OPENHUT_SECRET_<NAME> (a stand-in) where a CLI or POST body requires a token; never put a stand-in in a URL or another header, or the gateway refuses it. Need another key? Ask with add_secret.`
}
