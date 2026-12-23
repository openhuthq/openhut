import { markSvg } from '@openhut/common/brand/mark.ts'

const HUT = markSvg()

export function page(sentence: string, { title, tab = 'OpenHut', close = false }: { title?: string; tab?: string; close?: boolean } = {}): string {
  const escape = (text: string) => text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`)
  const heading = title ? `<h1 style="margin:0 0 8px;font-size:22px;line-height:1.25;font-weight:600;letter-spacing:-.01em">${escape(title)}</h1>` : ''
  return `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${escape(tab)}</title><body style="margin:0;display:grid;place-items:center;min-height:90vh;font:15px/1.5 -apple-system,system-ui,sans-serif;color:#0b0b0b;background:#fafaf9"><main style="max-width:420px;padding:0 16px;text-align:center"><div style="width:84px;height:84px;margin:0 auto 16px">${HUT}</div>${heading}<p style="margin:0;color:#45464a">${escape(sentence)}</p></main>${close ? '<script>if (window.opener) window.close()</script>' : ''}</body>`
}

export function posting({ url, field, value }: { url: string; field: string; value: string }): string {
  const attr = (text: string) => text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`)
  return `<!doctype html><meta charset="utf-8"><title>OpenHut</title><form method="post" action="${attr(url)}"><input type="hidden" name="${attr(field)}" value="${attr(value)}"><noscript><button>Continue</button></noscript></form><script>document.forms[0].submit()</script>`
}
