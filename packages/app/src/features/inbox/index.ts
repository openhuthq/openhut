import { lazyTab } from '@/components/error-boundary'

export { AskCards, OneAsk, PendingAsks } from './ask-card'
export { useInboxCount } from './count'
export const Inbox = lazyTab({ load: () => import('./inbox').then((module) => module.Inbox), title: 'Inbox' })
