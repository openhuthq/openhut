import { betterAuth } from 'better-auth'
import { APIError, createAuthMiddleware } from 'better-auth/api'
import { magicLink } from 'better-auth/plugins/magic-link'
import { twoFactor } from 'better-auth/plugins/two-factor'
import { CamelCasePlugin } from 'kysely'
import { config } from '../platform/config.ts'
import { messageOf } from '../platform/http-error.ts'
import { log } from '../platform/events.ts'
import { basePath, publicAddress } from '../platform/address.ts'
import { db } from '../platform/db.ts'
import { checkPassword, hashPassword, keyFor, newId } from '../platform/secrets.ts'
import { settings, type Smtp } from '../platform/settings.ts'
import { smtp } from '../integrations/smtp/smtp.ts'
import { mailFromFounder } from './emails.ts'
import { sharedGoogleClient } from '../../plugins/connections/google.ts'

const DAY_S = 86_400
const PREFIX: Record<string, string> = { user: 'acc', session: 'ses', account: 'aac', verification: 'ver', twoFactor: 'tfa' }
const SIGN_IN_PATHS = ['/magic-link/verify', '/callback/google']
const NOT_ON_TEAM = 'That account isn’t on this team. Ask the owner for an invite.'
let built: { key: string; auth: Auth } | undefined

export type Auth = ReturnType<typeof build>

export const approvedEmail = (email: string): boolean => config.approved.some((rule) => rule.startsWith('@') ? email.endsWith(rule) : email === rule)

export const mailServer = (): Smtp | undefined => config.cloud ? config.smtp : settings.smtp()

export const authBase = (): string => config.cloud ?? publicAddress()

export const authPath = (path: string): string => `${config.cloud ? '' : basePath()}${path}`

export function auth(): Auth {
  const google = googleClient()
  const key = JSON.stringify([authBase(), google, !!mailServer()])
  if (built?.key !== key) built = { key, auth: build(google) }
  return built.auth
}

function build(google: { id: string; secret: string } | undefined) {
  const base = new URL(authBase())
  const twoFactors = twoFactor({ issuer: 'OpenHut', allowPasswordless: true, twoFactorTable: 'two_factor' })
  const server = mailServer()
  return betterAuth({
    appName: 'OpenHut',
    baseURL: authBase(),
    basePath: '/api/auth',
    rateLimit: { enabled: false },
    secret: keyFor('better-auth').toString('hex'),
    trustedOrigins: [base.origin, ...config.devKeySha256 ? ['http://localhost:5173', 'http://127.0.0.1:5173'] : []],
    database: { db: db.withPlugin(new CamelCasePlugin()), type: 'postgres' },
    user: { modelName: 'account', fields: { image: 'picture' }, additionalFields: { approvedAt: { type: 'date', required: false, input: false } } },
    session: { modelName: 'session', fields: { userId: 'accountId' }, expiresIn: 30 * DAY_S, additionalFields: { device: { type: 'string', required: false, input: false } } },
    account: { modelName: 'auth_account', accountLinking: { trustedProviders: ['google'] } },
    verification: { modelName: 'auth_verification' },
    advanced: {
      cookiePrefix: config.cloud ? 'openhut' : `openhut${basePath().replace(/[^a-z0-9]+/gi, '_')}`,
      useSecureCookies: base.protocol === 'https:',
      defaultCookieAttributes: { path: authPath('/') },
      database: { generateId: ({ model }) => newId(PREFIX[model] ?? 'aut') },
    },
    emailAndPassword: {
      enabled: !config.cloud, disableSignUp: true,
      password: { hash: hashPassword, verify: ({ hash, password }) => checkPassword({ password, stored: hash }) },
    },
    socialProviders: google ? {
      google: { clientId: google.id, clientSecret: google.secret, prompt: 'select_account', redirectURI: googleRedirectUri(), disableImplicitSignUp: !config.cloud },
    } : {},
    databaseHooks: {
      user: {
        create: {
          before: async (user) => ({ data: { ...user, approvedAt: approvedEmail(user.email) ? new Date() : null } }),
          after: async (user) => { if (config.cloud && !approvedEmail(user.email)) void welcome(user) },
        },
      },
      session: { create: { before: async (session) => { await mayStart(session.userId) } } },
    },
    plugins: [
      twoFactors,
      ...server ? [magicLink({
        expiresIn: 600, disableSignUp: !config.cloud, storeToken: 'hashed',
        sendMagicLink: async ({ email, url }) => {
          await smtp.send({ server: mailServer() ?? server, to: email, subject: 'Sign in to OpenHut', text: `Open this link to sign in to OpenHut. It works once, for 10 minutes.\n\n${url}\n\nIf you didn't ask for this, ignore this email.` })
            .catch(() => { throw new APIError('BAD_GATEWAY', { message: 'We couldn’t send the email just now. Try again in a minute, or sign in another way.' }) })
        },
      })] : [],
      {
        id: 'openhut-two-factor-everywhere',
        hooks: {
          after: [{
            matcher: (ctx) => SIGN_IN_PATHS.includes(ctx.path ?? ''),
            handler: createAuthMiddleware(async (ctx) => {
              const asked = await twoFactors.hooks.after[0]!.handler(ctx) as { response?: { twoFactorRedirect?: boolean }; headers?: Headers } | undefined
              if (!asked?.response?.twoFactorRedirect) return
              const headers = new Headers(asked.headers)
              headers.set('location', authPath('/two-factor'))
              throw new APIError('FOUND', undefined, headers)
            }),
          }],
        },
      },
    ],
  })
}

async function mayStart(accountId: string): Promise<void> {
  if (config.cloud) return
  const member = await db.selectFrom('member').select('id').where('account_id', '=', accountId).where('removed_at', 'is', null).executeTakeFirst()
  if (!member) throw new APIError('FORBIDDEN', { message: NOT_ON_TEAM })
}

function googleClient(): { id: string; secret: string } | undefined {
  if (config.cloud) return sharedGoogleClient()
  return settings.googleSignIn() ? settings.googleClient() : undefined
}

export const googleRedirectUri = (): string => config.cloud ? `${config.cloud}/auth/google/callback` : `${publicAddress()}/api/google-sign-in/callback`

function welcome({ id, email }: { id: string; email: string }): void {
  mailFromFounder({ kind: 'waitlist', to: email }).catch((err: unknown) => log.warn({ event: 'waitlist.email_failed', account: id, error: messageOf(err) }))
}
