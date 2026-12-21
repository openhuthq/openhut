import { createHighlighterCore, type HighlighterCore } from 'shiki/core'
import { createJavaScriptRegexEngine } from 'shiki/engine/javascript'
import { bundledLanguages } from 'shiki/langs'

let shiki: Promise<HighlighterCore> | undefined

const highlighter = () => shiki ??= Promise.all([import('shiki/themes/github-light.mjs'), import('shiki/themes/github-dark.mjs')])
  .then(([light, dark]) => createHighlighterCore({ themes: [light.default, dark.default], langs: [], engine: createJavaScriptRegexEngine() }))

self.onmessage = async ({ data }: MessageEvent<{ id: number; code: string; lang: string; look: string }>) => {
  const grammar = bundledLanguages[data.lang as keyof typeof bundledLanguages]
  if (!grammar) return self.postMessage({ id: data.id })
  try {
    const found = await highlighter()
    await found.loadLanguage(grammar)
    self.postMessage({ id: data.id, lines: found.codeToTokensBase(data.code, { lang: data.lang, theme: `github-${data.look}` }) })
  } catch {
    self.postMessage({ id: data.id })
  }
}
