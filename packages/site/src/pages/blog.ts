import { readFile } from 'node:fs/promises'
import type { Page } from './render.ts'

const path = 'blog/ai-assistants-vs-company-bots'
const title = 'Personal AI assistants vs. company bots: Who owns the work?'
const description = 'Compare Meta Muse, OpenAI Dots, Grok Bot, and OpenHut by task ownership, permissions, and team handoffs. See what to test before automating shared work.'
const article = { author: 'Mo AbuAboud', authorUrl: 'https://github.com/abuaboud', published: '2026-12-08', image: '/blog/company-bots-cover.png' }

export async function blogPages({ nav, footer }: { nav: string; footer: string }): Promise<Page[]> {
  const content = await readFile(new URL('./company-bots.html', import.meta.url), 'utf8')
  return [{
    path: 'blog', title: 'OpenHut Blog', description: 'Practical guides for people building and running AI agents at work.',
    body: `${nav}<main class="bl-index"><p class="bl-kicker">OpenHut Blog</p><h1>Working with agents</h1><p>Practical guides for running AI agents at work.</p><a class="bl-card" href="/${path}"><img src="${article.image}" width="960" height="420" alt=""><div><p class="bl-kicker">AI agents</p><h2>${title}</h2><p>${description}</p><p>${article.author}</p></div></a></main>${footer}`,
  }, {
    path, title, description, article,
    body: `${nav}<main class="bl-shell"><article class="bl-layout"><header class="bl-head"><p class="bl-kicker"><a href="/blog">OpenHut Blog</a> / AI agents</p><h1>${title}</h1><p class="bl-dek">How Muse, Dots, Grok Bot, and OpenHut fit different jobs, and what to test before a team depends on one.</p><div class="bl-byline"><img src="/blog/mo-abuaboud.webp" width="40" height="40" alt=""><div><a href="${article.authorUrl}" rel="author">${article.author}</a><br><time datetime="${article.published}">December 8, 2026</time></div></div><figure class="bl-cover"><img src="${article.image}" width="960" height="420" alt="A cat naps on a note marked Just for me while a little robot races off with a giant note marked For everyone."><figcaption>One note can stay on your desk. The other has people waiting on it.</figcaption></figure></header><aside class="bl-rail"><nav aria-label="On this page"><p class="bl-kicker">On this page</p><a href="#comparison">At a glance</a><a href="#difference">The difference</a><a href="#tools">When to pick each</a><a href="#pilot">Run a pilot</a><a href="#sources">Sources</a></nav></aside><div class="bl-body">${content}</div></article></main>${footer}`,
  }]
}
