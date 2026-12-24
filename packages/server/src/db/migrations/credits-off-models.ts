import { query } from '../../server/platform/db.ts'
import { log } from '../../server/platform/events.ts'

export async function creditsOffModels(): Promise<void> {
  const managed = `org_id in (select org_id from setting where name = 'provider_label_openrouter')`
  const has = (name: string) => `exists (select 1 from setting where setting.org_id = agent.org_id and name = '${name}')`
  const bots = await query(`update agent set model = case
    when ${has('seat_token')} then 'claude:sonnet'
    when ${has('codex_tokens')} then 'codex:gpt-6.3-astra'
    when not (${managed}) and ${has('provider_key_openrouter')} and exists (
      select 1 from setting s, jsonb_array_elements(s.value::jsonb->'models') m
      where s.org_id = agent.org_id and s.name = 'provider_models_openrouter'
        and m->>'id' = substr(agent.model, 9) and m->>'on' = 'true'
    ) then 'openrouter:' || substr(model, 9)
    else 'claude:sonnet' end where model like 'credits:%' or (model like 'openrouter:%' and ${managed})`)
  const rows = await query(`delete from setting where name like 'provider_%_credits'
    or (name = 'default_model' and value like 'credits:%') or (name = 'voice_provider' and value = 'credits')
    or (${managed} and (name in ('provider_key_openrouter', 'provider_models_openrouter', 'provider_label_openrouter')
      or (name = 'default_model' and value like 'openrouter:%') or (name = 'voice_provider' and value = 'openrouter')))`)
  if (!bots.changed && !rows.changed) return
  log.info({ event: 'db.credits_off_models', agents: bots.changed, settings: rows.changed })
  const { settings } = await import('../../server/platform/settings.ts')
  await settings.reload()
}
