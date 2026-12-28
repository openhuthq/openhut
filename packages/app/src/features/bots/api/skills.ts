import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Deleted, List } from '@openhut/common/api.ts'
import { Skill } from '@openhut/common/bots/skill.ts'
import { bots } from '@/db/bots'
import { defineStore } from '@/db/store'
import { request } from '@/lib/api-client'
import { skillKey } from '@/lib/query-keys'
import { notice } from '@/lib/toast'

const SKILL_LIST = List(Skill)
const DELETED_SKILL = Deleted('skill')

const pathOf = (skillId: string) => `/api/skills/${encodeURIComponent(skillId)}`

const skills = defineStore<Skill>({
  name: 'skills',
  part: (skill) => skill.agentId,
  load: async (botId) => (await request({ schema: SKILL_LIST, of: botId, path: `/api/skills?${new URLSearchParams({ agentId: botId })}` })).data,
})

export function useSkills(botId: string) {
  return skills.use(botId, { refetchInterval: (query) => !query.state.data?.length && bots.read()?.find((bot) => bot.id === botId)?.status === 'running' ? 3_000 : false })
}

export function useSkill({ skillId, botId }: { skillId: string; botId: string }) {
  return useQuery({ queryKey: skillKey(skillId), queryFn: () => request({ schema: Skill, of: botId, path: pathOf(skillId) }) })
}

export function useUpdateSkill({ skillId, botId }: { skillId: string; botId: string }) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (body: string) => request({ schema: Skill, of: botId, path: pathOf(skillId), method: 'PATCH', body: { body } }),
    onSuccess: async (skill) => {
      client.setQueryData(skillKey(skill.id), skill)
      await skills.put({ ...skill, body: null })
    },
  })
}

export function useDeleteSkill({ skillId, botId }: { skillId: string; botId: string }) {
  const client = useQueryClient()
  return skills.useChange({
    to: () => ({ id: skillId, patch: null }),
    send: () => request({ schema: DELETED_SKILL, of: botId, path: pathOf(skillId), method: 'DELETE' }).then(() => null),
    after: () => client.removeQueries({ queryKey: skillKey(skillId) }),
    onError: () => notice({ title: 'Couldn’t delete the skill', note: 'It’s back on the list. Try again.', failure: true }),
  })
}
