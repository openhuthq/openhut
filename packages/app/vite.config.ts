import path from 'node:path'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

const RUNTIME = `http://127.0.0.1:${process.env.PORT ?? 8787}`
const BASE = (process.env.OPENHUT_BASE ?? '').replace(/\/+$/, '')
const unbased = (url: string) => url.slice(BASE.length)

function builtUrl({ filename, hostType }: { filename: string; hostType: string }) {
  if (hostType === 'js') return { runtime: `new URL(${JSON.stringify(filename)},document.baseURI).href` }
  if (hostType === 'css') return { relative: true }
  return undefined
}

export default defineConfig(({ command }) => ({
  root: import.meta.dirname,
  base: command === 'serve' ? `${BASE}/` : '/',
  plugins: [react(), tailwindcss(), {
    name: 'openhut-base',
    transformIndexHtml: (html: string) => command === 'serve' && BASE ? html.replace('<base href="/">', `<base href="${BASE}/">`) : html,
  }],
  envPrefix: ['VITE_', 'OPENHUT_DEV_LABEL'],
  resolve: { alias: { '@': path.resolve(import.meta.dirname, './src') } },
  build: { outDir: 'dist', emptyOutDir: true, target: 'es2022' },
  worker: { format: 'es' as const },
  optimizeDeps: { include: ['shiki/core', 'shiki/engine/javascript', 'shiki/langs'] },
  experimental: { renderBuiltUrl: (filename: string, { hostType }: { hostType: string }) => builtUrl({ filename, hostType }) },
  server: { proxy: {
    [`^${BASE}/api`]: { target: RUNTIME, ws: true, headers: { authorization: 'Bearer dev' }, rewrite: unbased },
    [`^${BASE}/a/`]: { target: RUNTIME, rewrite: unbased },
    [`^${BASE}/live/`]: { target: RUNTIME, ws: true, rewrite: unbased },
  } },
}))
