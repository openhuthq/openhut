import { lazyView } from '@/components/error-boundary'

export { useSignOut } from './api'
export { EntryScreen } from './entry'
export const SetupPage = lazyView(() => import('./pages').then((module) => module.SetupPage))
export const SignInPage = lazyView(() => import('./pages').then((module) => module.SignInPage))
export const ResetPage = lazyView(() => import('./pages').then((module) => module.ResetPage))
export const InvitePage = lazyView(() => import('./pages').then((module) => module.InvitePage))
export const TwoFactorPage = lazyView(() => import('./two-factor').then((module) => module.TwoFactorPage))
