import { lazyTab, lazyView } from '@/components/error-boundary'

export const PhoneWork = lazyTab({ load: () => import('./phone').then((module) => module.PhoneWork), title: 'Work' })
export const WorkBoard = lazyView(() => import('./board').then((module) => module.WorkBoard))
