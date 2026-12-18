import type { ReactNode } from 'react'
import type { IconSvgElement } from '@hugeicons/react'
import { Icon } from '@/components/ui/icon'
import { AlertCircleIcon, CheckmarkBadge01Icon } from '@hugeicons/core-free-icons'
import type { Agent } from '@openhut/common/agents/agent.ts'
import { Badge } from '@/components/ui/badge'

const BADGE_CHECK = badge(CheckmarkBadge01Icon, 'text-pass')
const ALERT = badge(AlertCircleIcon)
const STATUS = {
  connected: { word: 'Connected', tip: 'Agents can use it', variant: 'secondary', icon: BADGE_CHECK },
  signed_out: { word: 'Signed out', tip: 'Its sign-in expired. Reconnect to keep using it.', variant: 'outline', icon: ALERT },
  rejected: { word: 'Login rejected', tip: 'It turned down the login. Reconnect to fix it.', variant: 'outline', icon: ALERT },
  failing: { word: 'Not working', tip: 'Its last few calls failed', variant: 'outline', icon: ALERT },
} satisfies Record<string, { word: string; tip: string; variant: 'secondary' | 'destructive' | 'outline'; icon: ReactNode }>

export function StatusBadge({ status, tip = STATUS[status].tip, word = STATUS[status].word }: { status: keyof typeof STATUS; tip?: string; word?: string }) {
  return <Badge variant={STATUS[status].variant} title={tip}>{STATUS[status].icon}{word}</Badge>
}

function badge(svg: IconSvgElement, className?: string) {
  return <Icon icon={svg} className={className} />
}

export function agentState(agent: Agent) {
  if (agent.health === 'no_seat') return agent.health
  if (agent.status === 'paused' || agent.status === 'stopped' || agent.status === 'missing') return 'asleep'
  if (!agent.health || agent.health === 'answering') return 'running'
  return agent.health
}
