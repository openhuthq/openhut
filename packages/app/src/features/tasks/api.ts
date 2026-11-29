import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { List } from '@openhut/common/api.ts'
import { request } from '@/lib/api-client'
import { BOARD_TASKS_KEY, taskKey, tasksKey } from '@/lib/query-keys'
import { BOARD_STATES } from '@/features/tasks/model'
import { Task, TaskDetail } from '@openhut/common/tasks.ts'

const TASK_LIST = List(Task)
const LIVE_MS = 30_000

export function useTasks({ agentId, live }: { agentId: string; live: boolean }) {
  return useQuery({
    queryKey: tasksKey(agentId),
    queryFn: () => request({ schema: TASK_LIST, of: agentId, path: `/api/tasks?${new URLSearchParams({ agent: agentId })}` }).then((page) => page.data),
    refetchInterval: live ? LIVE_MS : false,
  })
}

export function useBoardTasks() {
  return useQuery({
    queryKey: BOARD_TASKS_KEY,
    queryFn: () => request({ schema: TASK_LIST, path: `/api/tasks?${new URLSearchParams(BOARD_STATES.map((state) => ['state', state]))}` }).then((page) => page.data),
    refetchInterval: LIVE_MS,
  })
}

export function useTask(taskId: string) {
  return useQuery({ queryKey: taskKey(taskId), queryFn: () => request({ schema: TaskDetail, path: taskPath(taskId) }), refetchInterval: LIVE_MS })
}

export function useMoveTask(taskId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (state: 'canceled' | 'todo') => request({ schema: TaskDetail, path: taskPath(taskId), method: 'PATCH', body: { state } }),
    onSuccess: (detail) => {
      client.setQueryData(taskKey(taskId), detail)
      void client.invalidateQueries({ queryKey: tasksKey(detail.agentId) })
    },
  })
}

export function useAddNote(taskId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (text: string) => request({ schema: TaskDetail, path: `${taskPath(taskId)}/notes`, method: 'POST', body: { text } }),
    onSuccess: (detail) => client.setQueryData(taskKey(taskId), detail),
  })
}

function taskPath(taskId: string) {
  return `/api/tasks/${encodeURIComponent(taskId)}`
}
