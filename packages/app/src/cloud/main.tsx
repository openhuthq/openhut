import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { CloudApp } from '@/cloud/cloud-app'
import { followTheme } from '@/lib/theme'
import sprite from '@/logos.svg?raw'
import '@fontsource-variable/inter/wght.css'
import '@/index.css'

followTheme()
document.body.insertAdjacentHTML('afterbegin', sprite)
const root = document.getElementById('root')
if (root) createRoot(root).render(<QueryClientProvider client={new QueryClient()}><CloudApp /></QueryClientProvider>)
