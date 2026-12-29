import { useSyncExternalStore } from 'react'

export type Theme = 'system' | 'light' | 'dark'
export type Look = 'light' | 'dark'

const KEY = 'theme'
const DARK = '(prefers-color-scheme: dark)'

function savedTheme(): Theme {
  try {
    const saved = localStorage.getItem(KEY)
    return saved === 'light' || saved === 'dark' ? saved : 'system'
  } catch { return 'system' }
}

function resolveTheme({ theme, systemDark }: { theme: Theme; systemDark: boolean }): Look {
  if (theme === 'system') return systemDark ? 'dark' : 'light'
  return theme
}

const THEME_COLOR = { light: '#ffffff', dark: '#161616' } as const

function syncChrome(look: Look) {
  let meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
  if (!meta) {
    meta = document.createElement('meta')
    meta.name = 'theme-color'
    document.head.append(meta)
  }
  meta.content = THEME_COLOR[look]
}

function apply() {
  const look = resolveTheme({ theme: savedTheme(), systemDark: matchMedia(DARK).matches })
  syncChrome(look)
  if (document.documentElement.dataset.theme === look) return
  document.documentElement.dataset.theme = look
  dispatchEvent(new Event('themechange'))
}

export function setTheme(theme: Theme) {
  try {
    if (theme === 'system') localStorage.removeItem(KEY)
    else localStorage.setItem(KEY, theme)
  } catch { return }
  apply()
  dispatchEvent(new Event('themechange'))
}

export function followTheme() {
  apply()
  matchMedia(DARK).addEventListener('change', apply)
  addEventListener('storage', apply)
}

function subscribe(onChange: () => void) {
  addEventListener('themechange', onChange)
  return () => removeEventListener('themechange', onChange)
}

export function useLook(): Look {
  return useSyncExternalStore(subscribe, () => document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light')
}

export function useTheme(): Theme {
  return useSyncExternalStore(subscribe, savedTheme)
}
