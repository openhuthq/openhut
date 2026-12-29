import { Button } from '@/components/ui/button'
import { startersFor } from '@/features/templates/catalog'

export function Starters({ about, onPick }: { about: string; onPick: (text: string) => void }) {
  const starters = startersFor(about)
  if (!starters.length) return null
  return <div className="flex flex-col items-start gap-2 pt-1">
    {starters.map((text) => <Button key={text} variant="outline" className="max-w-full" onClick={() => onPick(text)}><span className="truncate">{text}</span></Button>)}
  </div>
}
