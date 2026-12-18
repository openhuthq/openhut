import type { AvatarState } from '@openhut/common/brand/avatars.js'

export const MOODS = ['looking', 'key', 'building', 'asleep', 'worried', 'party', 'surprised'] as const
export type Mood = (typeof MOODS)[number] | 'happy' | 'idle'

export const hutStates: Record<Mood, AvatarState> = {
  idle: 'idle', happy: 'done', looking: 'thinking', key: 'waiting', building: 'working',
  asleep: 'sleep', worried: 'waiting', surprised: 'thinking', party: 'done',
}
