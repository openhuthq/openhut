import { betterAuth } from 'better-auth'
import { APIError, createAuthMiddleware } from 'better-auth/api'
import { emailOTP } from 'better-auth/plugins/email-otp'
import { magicLink } from 'better-auth/plugins/magic-link'
import { twoFactor } from 'better-auth/plugins/two-factor'
import { CamelCasePlugin } from 'kysely'
import { config } from '../platform/config.ts'
import { basePath, publicAddress } from '../platform/address.ts'
import { db } from '../platform/db.ts'
import { checkPassword, hashPassword, keyFor, newId } from '../platform/secrets.ts'
import { settings, type Smtp } from '../platform/settings.ts'
import { smtp } from '../integrations/smtp/smtp.ts'

const DAY_S = 86_400
const PREFIX: Record<string, string> = { user: 'acc', session: 'ses', account: 'aac', verification: 'ver', twoFactor: 'tfa' }
const SIGN_IN_PATHS = ['/magic-link/verify', '/callback/google']
const NOT_SENT = 'We couldn’t send the email just now. Try again in a minute, or sign in another way.'
const NOT_ON_TEAM = 'That account isn’t on this team. Ask an admin for an invite link, then open it.'
let built: { key: string; auth: Auth } | undefined

export type Auth = ReturnType<typeof build>

export const mailServer = (): Smtp | undefined => config.cloud ? config.smtp : settings.smtp()

export const authBase = (): string => config.cloud ?? publicAddress()

export const authPath = (path: string): string => `${config.cloud ? '' : basePath()}${path}`

export const DOMAIN_DENIED = 'Your team doesn’t allow this email domain. Use your work email or ask the owner for help.'

export const emailDomain = (email: string): string => email.slice(email.lastIndexOf('@') + 1).toLowerCase()

export function allowsEmail(email: string): boolean {
  if (config.cloud) return true
  const { domains } = settings.signIn()
  return !domains.length || domains.includes(emailDomain(email))
}

export function auth(): Auth {
  const google = googleClient()
  const password = !config.cloud && settings.signIn().password
  const key = JSON.stringify([authBase(), google, !!mailServer(), password])
  if (built?.key !== key) built = { key, auth: build(google, password) }
  return built.auth
}

function build(google: { id: string; secret: string } | undefined, password: boolean) {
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
    account: { modelName: 'auth_account', accountLinking: { trustedProviders: ['google'], requireLocalEmailVerified: !!config.cloud } },
    verification: { modelName: 'auth_verification' },
    advanced: {
      cookiePrefix: config.cloud ? 'openhut' : `openhut${basePath().replace(/[^a-z0-9]+/gi, '_')}`,
      useSecureCookies: base.protocol === 'https:',
      defaultCookieAttributes: { path: authPath('/') },
      database: { generateId: ({ model }) => newId(PREFIX[model] ?? 'aut') },
    },
    emailAndPassword: {
      enabled: password, disableSignUp: true,
      password: { hash: hashPassword, verify: ({ hash, password }) => checkPassword({ password, stored: hash }) },
    },
    socialProviders: google ? {
      google: { clientId: google.id, clientSecret: google.secret, prompt: 'select_account', redirectURI: googleRedirectUri(), disableImplicitSignUp: !config.cloud },
    } : {},
    databaseHooks: {
      session: { create: { before: async (session) => { await mayStart(session.userId) } } },
      account: { create: { after: async (account) => { if (account.providerId === 'google') await dropUnproven(account.userId) } } },
    },
    plugins: [
      twoFactors,
      ...server ? [magicLink({
        expiresIn: 600, disableSignUp: !config.cloud, storeToken: 'hashed',
        sendMagicLink: async ({ email, url }) => {
          if (!allowsEmail(email)) throw new APIError('FORBIDDEN', { message: DOMAIN_DENIED })
          await smtp.send({ server: mailServer() ?? server, to: email, subject: 'Sign in to OpenHut', text: `Open this link to sign in to OpenHut. It works once, for 10 minutes.\n\n${url}\n\nIf you didn't ask for this, ignore this email.` })
            .catch(() => { throw new APIError('BAD_GATEWAY', { message: NOT_SENT }) })
        },
      }), emailOTP({
        otpLength: 6, expiresIn: 300, allowedAttempts: 5, storeOTP: 'hashed', disableSignUp: !config.cloud,
        sendVerificationOTP: async ({ email, otp }) => {
          if (!allowsEmail(email)) throw new APIError('FORBIDDEN', { message: DOMAIN_DENIED })
          await smtp.send({ server: mailServer() ?? server, to: email, subject: 'Your OpenHut code', text: `${otp} is your OpenHut sign-in code. It works once, for 5 minutes. If you didn't ask for it, ignore this email.` })
            .catch(() => { throw new APIError('BAD_GATEWAY', { message: NOT_SENT }) })
        },
      })] : [],
      {
        id: 'openhut-two-factor-everywhere',
        hooks: {
          after: [{ matcher: (ctx) => ctx.path === '/sign-in/email-otp', handler: twoFactors.hooks.after[0]!.handler }, {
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
  const member = await db.selectFrom('member').innerJoin('account', 'account.id', 'member.account_id')
    .select('account.email').where('member.account_id', '=', accountId).where('member.removed_at', 'is', null).executeTakeFirst()
  if (!member) throw new APIError('FORBIDDEN', { message: NOT_ON_TEAM })
  if (!allowsEmail(member.email)) throw new APIError('FORBIDDEN', { message: DOMAIN_DENIED })
}

async function dropUnproven(accountId: string): Promise<void> {
  const account = await db.selectFrom('account').select('email_verified').where('id', '=', accountId).executeTakeFirst()
  if (account?.email_verified !== false) return
  await db.deleteFrom('auth_account').where('user_id', '=', accountId).where('provider_id', '=', 'credential').execute()
  await db.deleteFrom('session').where('account_id', '=', accountId).execute()
}

function googleClient(): { id: string; secret: string } | undefined {
  if (config.cloud) return config.googleSignInClient
  return settings.signIn().google ? settings.googleClient() : undefined
}

export const googleRedirectUri = (): string => config.cloud ? `${config.cloud}/auth/google/callback` : `${publicAddress()}/api/google-sign-in/callback`


