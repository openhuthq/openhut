import type { Bot } from '@openhut/common/bots/bot.ts'
import { Button, type ButtonVariants } from '@/components/ui/button'
import { botPath } from '@/config/paths'
import { startDraft } from '@/lib/drafts'

export function AskBot({ bot, text, label = `Ask ${bot.name}`, ...look }: ButtonVariants & { bot: Bot; text: string; label?: string }) {
  return <Button {...look} href={botPath({ botId: bot.id })} onClick={() => startDraft({ threadId: bot.id, text })}>{label}</Button>
}
