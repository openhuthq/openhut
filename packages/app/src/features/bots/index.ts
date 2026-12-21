import { lazyView } from '@/components/error-boundary'

export { ChannelDialog } from './channels/channels'
export { FacePicker } from './components/face-picker'
export { DoesDialog, SyncFace } from './components/panel'
export const CustomizeDialog = lazyView(() => import('./components/customize').then((module) => module.CustomizeDialog))
export const NewBotDialog = lazyView(() => import('./components/new-bot').then((module) => module.NewBotDialog))
export const SetupDialog = lazyView(() => import('./components/setup-dialog').then((module) => module.SetupDialog))
