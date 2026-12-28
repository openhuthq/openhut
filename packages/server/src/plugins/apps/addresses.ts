import type { Kysely } from 'kysely'
import type { Database } from '../../server/platform/db-schema.ts'
import { HttpError } from '../../server/platform/http-error.ts'

const reserved = new Set([
  'api', 'auth', 'oauth', 'login', 'logout', 'sign-in', 'sign-out', 'signin', 'signout', 'signup', 'billing', 'settings', 'organizations', 'orgs',
  'new', 'start', 'admin', 'assets', 'static', 'connect', 'gateway', 'health', 'status', 'docs', 'help', 'www', 'app', 'internal', 'cloud', 'mail',
  'dev', 'account', 'allow-app', 'mcp', 'delete-account', 'me', 'a', 'inbox', 'apps', 'localhost', 'cdn-cgi',
])

export function readable(title: string) {
  const name = title.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40).replace(/^-|-$/g, '') || 'team-app'
  return reserved.has(name) ? name + '-app' : name
}

type Address = { db: Kysely<Database>; id: string; name: string }

async function reserve({ db, id, name }: Address) {
  const legacy = await db.selectFrom('team_app').select('id').where('slug', '=', name).where('id', '!=', id).executeTakeFirst()
  if (legacy) return
  const saved = await db.insertInto('team_app_address').values({ app: id, name }).onConflict((oc) => oc.doNothing()).returning('app').executeTakeFirst()
  if (saved) return 'new'
  const prior = await db.selectFrom('team_app_address').select('app').where('name', '=', name).executeTakeFirst()
  if (prior?.app === id) return 'ours'
}

export async function firstAddress({ db, id, name }: Address) {
  const stem = readable(name)
  for (let n = 1; ; n++) {
    const label = n === 1 ? stem : stem + '-' + n
    if (await reserve({ db, id, name: label })) return label
  }
}

export async function chooseAddress(props: Address) {
  const { name } = props
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name) || name.length > 63) throw new HttpError(400, 'Use letters, numbers and single hyphens for the app address.')
  if (reserved.has(name)) throw new HttpError(409, 'That address is reserved. Choose another one.')
  const claim = await reserve(props)
  if (!claim) throw new HttpError(409, 'Another app uses that address. Choose another one.')
  return claim === 'new'
}
