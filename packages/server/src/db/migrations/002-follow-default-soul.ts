import { sql } from 'kysely'
import { db } from '../../server/platform/db.ts'
import type { Migration } from './index.ts'

// Boot used to copy DEFAULT_SOUL into empty rows. Restore the empty marker
// only for exact copies of the shipped defaults, leaving every edit intact.
const previousDefaults = [
  '8803ef0cd0b0d91c9fab15d1078df4e47785a670f006f732b45cb902fee45a25', // 0c965c7d4
  'ff32b1e152aee0b575f40b36878f673eb6d69e4019b0db65c6b91f624a6b08b6', // baea84915
  '339eb0624fe384949eff00c06757a980809f5342649a95714309d8a3b0956ba3', // b0b9e01ea
  'dde28820581ffb690e7c90a4ab6ce7857c0440427af960c7d455c805213fdddf', // 2b3e97126
]

export const followDefaultSoul: Migration = {
  id: '002-follow-default-soul',
  async run() {
    await sql`update agent set soul = '' where encode(sha256(convert_to(soul, 'UTF8')), 'hex') in (${sql.join(previousDefaults)})`.execute(db)
  },
}
