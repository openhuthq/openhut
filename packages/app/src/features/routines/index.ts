import { lazyView } from '@/components/error-boundary'

export const RoutinesDialog = lazyView(() => import('./routines-dialog').then((module) => module.RoutinesDialog))
