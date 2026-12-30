import { createRoot } from 'react-dom/client'
import { App } from '@/app/app'
import { loadBeforeClick } from '@/app/preload'
import { AppProvider } from '@/app/provider'
import { DEV_LABEL } from '@/app/dev-pill'
import hutDev from '@/favicon-dev.svg'
import { openhut } from '@/lib/openhut'
import { followEvents } from '@/db/live'
import { showWithoutMotion } from '@/lib/first-load'
import { followTheme } from '@/lib/theme'
import { copyWithoutColors } from '@/lib/clipboard'
import { followKeyboard } from '@/lib/focus'
import { guardForms } from '@/lib/forms'
import sprite from '@/logos.svg?raw'
import '@fontsource-variable/inter/wght.css'
import '@fontsource/geist-mono/400.css'
import '@fontsource/geist-mono/500.css'
import '@/index.css'

showWithoutMotion()
followEvents()
followTheme()
guardForms()
followKeyboard()
copyWithoutColors()
loadBeforeClick()
document.body.insertAdjacentHTML('afterbegin', sprite)
if (DEV_LABEL) {
  Reflect.set(globalThis, 'openhutFetch', (path: string, init?: RequestInit) => openhut.fetch({ path, init }))
  document.title = 'OpenHut Dev'
  document.querySelector<HTMLLinkElement>('link[rel=icon]')?.setAttribute('href', hutDev)
}
const root = document.getElementById('root')
if (root) createRoot(root).render(<AppProvider><App /></AppProvider>)
