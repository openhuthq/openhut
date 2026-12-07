import { config } from '../config.ts'
import { esc, LOGO, page, usd } from './layout.ts'

export type MachineKind = 'credits' | 'failed' | 'asleep'

export function machinePage({ kind, name, slug, owner, balance }: { kind: MachineKind; name: string; slug: string; owner: boolean; balance: number }): string {
  const open = `${config.url}/orgs/${encodeURIComponent(slug)}/open`
  const views: Record<MachineKind, { title: string; body: string }> = {
    failed: { title: 'Couldn’t start your computer', body: `<h1>Couldn’t start your computer</h1><p>${esc(name)} didn’t answer. We’ve been told.</p><p><a class="btn primary" href="${esc(open)}">Try again</a></p>` },
    asleep: { title: `${name} is asleep`, body: `<h1>${esc(name)} is asleep</h1><p>People in this organization can start it by signing in.</p><p><a class="btn primary" href="${esc(open)}">Sign in</a></p>` },
    credits: {
      title: 'Out of credits',
      body: `<h1>Out of credits</h1><p>${esc(name)} is paused because ${owner ? 'your' : 'its owner’s'} balance is ${usd(balance)}. Everything comes back when credits are added.</p>
<p>${owner ? `<a class="btn primary" href="${esc(config.url)}/billing">Billing</a> <a class="btn" href="${esc(open)}?export=1">Export</a>` : 'Ask the owner of this organization to add credits.'}</p>`,
    },
  }
  const view = views[kind]
  return page({ title: view.title, body: `<div class="center">${LOGO}${view.body}</div>` })
}
