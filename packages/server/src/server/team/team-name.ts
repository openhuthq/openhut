import { config } from '../platform/config.ts'
import { db } from '../platform/db.ts'
import { orgScope } from '../platform/org-scope.ts'
import { settings } from '../platform/settings.ts'

export async function teamName(): Promise<string | undefined> {
  const saved = settings.teamName()
  if (saved || !config.cloud) return saved
  return (await db.selectFrom('org').select('name').where('id', '=', orgScope.current()).executeTakeFirst())?.name
}
