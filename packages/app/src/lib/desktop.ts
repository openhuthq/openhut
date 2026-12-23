export const desktopOs = /OpenHutDesktop\/(mac|windows|linux)/.exec(navigator.userAgent)?.[1]
if (desktopOs) document.documentElement.dataset.desktop = desktopOs

export function syncBadge(count: number): void {
  const badge = navigator as Navigator & { setAppBadge?: (n: number) => Promise<void>; clearAppBadge?: () => Promise<void> }
  if (count > 0) void badge.setAppBadge?.(count)?.catch?.(() => undefined)
  else void badge.clearAppBadge?.()?.catch?.(() => undefined)
}
