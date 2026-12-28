import * as z from 'zod/mini'
import { Place } from '@openhut/common/channels/channel.ts'
import { Thread, ThreadOrigin } from '@openhut/common/threads/thread.ts'


const Origin = ThreadOrigin
type Origin = z.infer<typeof Origin>

export const SourcedThread = z.extend(Thread, {
  origin: z.optional(Origin), place: z.optional(z.nullable(Place)), readOnly: z.optional(z.boolean()), continueUrl: z.optional(z.nullable(z.string())),
})
export type SourcedThread = z.infer<typeof SourcedThread>


export const Notified = z.array(z.object({ place: Place, text: z.string() }))
export type Notified = z.infer<typeof Notified>

export function placeKey(place: Place): string {
  return [place.platform, place.chat_id, place.thread_id ?? ''].join(':')
}

export function samePlace(a: Place | null | undefined, b: Place | null | undefined): boolean {
  return !!a && !!b && placeKey(a) === placeKey(b)
}

export function placeName(place: Place): string {
  return place.platform === 'discord' || place.platform === 'slack' ? `#${place.chat_name.replace(/^#/, '')}` : place.chat_name
}

export const PLATFORM_WORD: Record<string, string> = { discord: 'Discord', slack: 'Slack', telegram: 'Telegram' }
