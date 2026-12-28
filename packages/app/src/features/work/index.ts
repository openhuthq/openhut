import { lazyView } from '@/components/error-boundary'

export const WorkBoard = lazyView(() => import('./board').then((module) => module.WorkBoard))
export { WorkPopover } from './popover'
