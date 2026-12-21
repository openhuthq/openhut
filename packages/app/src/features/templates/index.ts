import { lazyView } from '@/components/error-boundary'

export { useShareAsTemplate } from './api'
export const TemplatesDialog = lazyView(() => import('./templates-dialog').then((module) => module.TemplatesDialog))
