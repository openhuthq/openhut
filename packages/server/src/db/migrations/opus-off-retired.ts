import { query } from '../../server/platform/db.ts'
import { log } from '../../server/platform/events.ts'

export async function opusOffRetired(): Promise<void> {
  const [old, now] = ['anthropic/claude-opus-5.5', 'anthropic/claude-opus-5.6']
  const bots = await query(`update agent set model = $2 where model = $1`, [`openrouter:${old}`, `openrouter:${now}`])
  const rows = await query(`update setting set value = replace(value, $1, $2)
    where name in ('default_model', 'provider_models_openrouter') and value like '%' || $1 || '%' and value not like '%' || $2 || '%'`, [old, now])
  if (!bots.changed && !rows.changed) return
  log.info({ event: 'db.opus_off_retired', agents: bots.changed, settings: rows.changed })
  const { settings } = await import('../../server/platform/settings.ts')
  await settings.reload()
}
