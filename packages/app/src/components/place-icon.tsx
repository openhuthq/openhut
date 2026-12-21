import { BubbleChatIcon } from '@hugeicons/core-free-icons'
import { Glyph } from '@/components/glyph'
import { I } from '@/components/ui/icon'
import { PLATFORM_WORD, placeName, type SourcedThread } from '@/lib/places'

const GLYPHS = ['slack', 'telegram', 'discord'] as const

export function PlaceIcon({ platform, size = 14 }: { platform: string; size?: number }) {
  const glyph = GLYPHS.find((each) => each === platform)
  return glyph ? <Glyph name={glyph} size={size} /> : <I icon={BubbleChatIcon} size={size} className="text-hue-blue" />
}

export function PlaceMark({ place }: { place: SourcedThread['place'] }) {
  if (!place) return null
  const app = PLATFORM_WORD[place.platform] ?? place.platform
  const label = place.chat_name ? `${placeName(place)} in ${app}` : app
  return <span role="img" aria-label={label} title={label} className="flex shrink-0"><PlaceIcon platform={place.platform} size={14} /></span>
}
