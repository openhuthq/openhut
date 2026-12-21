import { lazyView } from '@/components/error-boundary'

export const WebhooksDialog = lazyView(() => import('./webhooks-dialog').then((module) => module.WebhooksDialog))
