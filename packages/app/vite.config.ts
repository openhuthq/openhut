import path from 'node:path'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import type { Plugin } from 'vite'
import { cloudStub } from './cloud-stub.ts'

const RUNTIME = `http://127.0.0.1:${process.env.PORT ?? 8787}`
const BASE = (process.env.OPENHUT_BASE ?? '').replace(/\/+$/, '')
const unbased = (url: string) => url.slice(BASE.length)

function builtUrl({ filename, hostType }: { filename: string; hostType: string }) {
  if (hostType === 'js') return { runtime: `new URL(${JSON.stringify(filename)},document.baseURI).href` }
  if (hostType === 'css') return { relative: true }
  return undefined
}

const CLOUD_FILE = /^\/(?:@|src\/|node_modules\/|api\/|auth\/)|\.\w+$/

function cloudEntry(): Plugin {
  return {
    name: 'openhut-cloud',
    enforce: 'post',
    configureServer: (server) => {
      server.middlewares.use((req, res, next) => void cloudStub(req, res, next))
      server.middlewares.use((req, _res, next) => {
        if (req.method === 'GET' && !CLOUD_FILE.test((req.url ?? '/').split('?')[0])) req.url = '/cloud.html'
        next()
      })
    },
    generateBundle: (_options, bundle) => {
      const page = bundle['cloud.html']
      if (page) page.fileName = 'index.html'
    },
  }
}

export default defineConfig(({ command, mode }) => mode === 'cloud' ? {
  root: import.meta.dirname,
  base: command === 'build' ? '/cloud/' : '/',
  cacheDir: 'node_modules/.vite-cloud',
  plugins: [react(), tailwindcss(), cloudEntry()],
  resolve: { alias: { '@': path.resolve(import.meta.dirname, './src') } },
  build: { outDir: 'dist/cloud', emptyOutDir: true, target: 'es2022', chunkSizeWarningLimit: 600, rollupOptions: { input: path.resolve(import.meta.dirname, 'cloud.html') } },
} : ({
  root: import.meta.dirname,
  base: command === 'serve' ? `${BASE}/` : '/',
  plugins: [react(), tailwindcss(), {
    name: 'openhut-base',
    transformIndexHtml: (html: string) => command === 'serve' && BASE ? html.replace('<base href="/">', `<base href="${BASE}/">`) : html,
  }],
  envPrefix: ['VITE_', 'OPENHUT_DEV_LABEL'],
  resolve: { alias: { '@': path.resolve(import.meta.dirname, './src') } },
  build: { outDir: 'dist', emptyOutDir: true, target: 'es2022' },
  experimental: { renderBuiltUrl: (filename: string, { hostType }: { hostType: string }) => builtUrl({ filename, hostType }) },
  server: { proxy: {
    [`^${BASE}/api`]: { target: RUNTIME, ws: true, headers: { authorization: 'Bearer dev' }, rewrite: unbased },
    [`^${BASE}/a/`]: { target: RUNTIME, rewrite: unbased },
    [`^${BASE}/live/`]: { target: RUNTIME, ws: true, rewrite: unbased },
  } },
}))
