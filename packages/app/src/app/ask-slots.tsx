import { Clock01Icon, Delete02Icon, HelpCircleIcon, Message01Icon, ShieldUserIcon, WebhookIcon } from '@hugeicons/core-free-icons'
import { ASK_KINDS } from '@/app/asks'
import { CoderMark } from '@/components/coder-mark'
import { Glyph } from '@/components/glyph'
import { I } from '@/components/kit'
import { ChatAskIcon } from '@/components/request-card'
import { AskCards, PendingAsks } from '@/features/asks/card'
import type { AskSlots } from '@/features/threads/components/messages'
import type { AskIcon } from '@/lib/asks'

const RequestIcon: AskIcon = ({ ask }) => {
  const Icon = Object.hasOwn(ASK_KINDS.icons, ask.kind) && ASK_KINDS.icons[ask.kind]
  if (Icon) return <Icon ask={ask} />
  const channel = ask.input.kind
  switch (ask.kind) {
    case 'add_channel':
      if (channel === 'discord' || channel === 'telegram' || channel === 'slack') return <Glyph name={channel} size={18} />
      return <I icon={Message01Icon} size={18} />
    case 'use_claude_code': return <CoderMark coder="claude" size={18} />
    case 'use_codex': return <CoderMark coder="codex" size={18} />
    case 'use_gemini': return <CoderMark coder="gemini" size={18} />
    case 'update_channel': return <I icon={ShieldUserIcon} size={18} />
    case 'delete_bot':
    case 'delete_agent':
    case 'remove_channel': return <I icon={Delete02Icon} size={18} />
    case 'move_routine': return <I icon={Clock01Icon} size={18} />
    case 'add_webhook': return <I icon={WebhookIcon} size={18} />
    case 'send_card': return <I icon={Message01Icon} size={18} />
    default: return <I icon={HelpCircleIcon} size={18} className="text-mute" />
  }
}

export const ASKS: AskSlots = {
  Cards: (props) => <ChatAskIcon value={RequestIcon}><AskCards kinds={ASK_KINDS} {...props} /></ChatAskIcon>,
  Pending: (props) => <PendingAsks kinds={ASK_KINDS} {...props} />,
}
