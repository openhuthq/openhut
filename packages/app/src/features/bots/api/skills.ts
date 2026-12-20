import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Deleted, List } from '@openhut/common/api.ts'
import type { Bot } from '@openhut/common/bots/bot.ts'
import { Skill } from '@openhut/common/bots/skill.ts'
import { request } from '@/lib/api-client'
import { botKey, skillKey, skillsKey } from '@/lib/query-keys'

const SKILL_LIST = List(Skill)
const DELETED_SKILL = Deleted('skill')

export function useSkills(botId: string) {
  const client = useQueryClient()
  return useQuery({
    queryKey: skillsKey(botId),
    queryFn: () => request({ schema: SKILL_LIST, of: botId, path: `/api/skills?${new URLSearchParams({ agentId: botId })}` }).then((page) => page.data),
    refetchInterval: (query) => !query.state.data?.length && client.getQueryData<Bot>(botKey(botId))?.status === 'running' ? 3_000 : false,
  })
}

export function useSkill({ skillId, botId }: { skillId: string; botId: string }) {
  return useQuery({ queryKey: skillKey(skillId), queryFn: () => request({ schema: Skill, of: botId, path: skillPath(skillId) }) })
}

export function useUpdateSkill({ skillId, botId }: { skillId: string; botId: string }) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (body: string) => request({ schema: Skill, of: botId, path: skillPath(skillId), method: 'PATCH', body: { body } }),
    onSuccess: (skill) => {
      client.setQueryData(skillKey(skill.id), skill)
      client.setQueryData<Skill[]>(skillsKey(skill.agentId), (skills) => skills?.map((each) => each.id === skill.id ? { ...skill, body: null } : each))
    },
  })
}

export function useDeleteSkill({ skillId, botId }: { skillId: string; botId: string }) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: () => request({ schema: DELETED_SKILL, of: botId, path: skillPath(skillId), method: 'DELETE' }),
    onSuccess: () => {
      client.removeQueries({ queryKey: skillKey(skillId) })
      client.setQueryData<Skill[]>(skillsKey(botId), (skills) => skills?.filter((each) => each.id !== skillId))
    },
  })
}

function skillPath(skillId: string) {
  return `/api/skills/${encodeURIComponent(skillId)}`
}
