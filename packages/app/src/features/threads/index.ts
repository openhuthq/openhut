import { lazyView } from '@/components/error-boundary'

export { Chat, NewChat, ThreadPane } from './components/chat'
export { FILE_PREFIX, FilePane } from './components/file-pane'
export { ChatMarkdown, ChatParts, type AskSlots } from './components/messages'
export { TABLE_PREFIX, TablePane } from './components/table-pane'
export { HeadIcon, useBotThreads } from './components/threads-card'
export { useTracked } from './components/tracked-threads'
export { tabMark } from './rows'
export { shownTitle, unread } from './thread-row'
export const NewThread = lazyView(() => import('./components/new-thread').then((module) => module.NewThread))
export const ThreadsDialog = lazyView(() => import('./components/threads-dialog').then((module) => module.ThreadsDialog))
