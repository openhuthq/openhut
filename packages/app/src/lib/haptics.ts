import { Capacitor } from '@capacitor/core'

type HapticsModule = typeof import('@capacitor/haptics')

let mod: Promise<HapticsModule | undefined> | undefined

function run(fn: (haptics: HapticsModule) => Promise<void>) {
  if (typeof window === 'undefined' || !Capacitor.isNativePlatform()) return
  mod ??= import('@capacitor/haptics').catch(() => undefined)
  void mod.then((loaded) => loaded && fn(loaded).catch(() => undefined))
}

export const haptic = {
  light: () => run(({ Haptics, ImpactStyle }) => Haptics.impact({ style: ImpactStyle.Light })),
  medium: () => run(({ Haptics, ImpactStyle }) => Haptics.impact({ style: ImpactStyle.Medium })),
  selection: () => run(({ Haptics }) => Haptics.selectionChanged()),
  success: () => run(({ Haptics, NotificationType }) => Haptics.notification({ type: NotificationType.Success })),
  error: () => run(({ Haptics, NotificationType }) => Haptics.notification({ type: NotificationType.Error })),
}
