import type { AskIcon, AskKinds, AskRow, AskView } from '@/lib/asks'

const found = import.meta.glob<{ rows?: Record<string, AskRow>; cards?: Record<string, AskView>; icons?: Record<string, AskIcon> }>('../features/*/asks.tsx', { eager: true })

export const ASK_KINDS: AskKinds = {
  rows: Object.assign({}, ...Object.values(found).map((each) => each.rows)),
  cards: Object.assign({}, ...Object.values(found).map((each) => each.cards)),
  icons: Object.assign({}, ...Object.values(found).map((each) => each.icons)),
}
