import { config, rules } from '../config.ts'
import type { Statement } from '../ledger.ts'
import type { OrgRow } from '../orgs.ts'
import { esc, HUT, page, usd } from './layout.ts'

type Person = { email: string; name: string | null }

const top = (person: Person) => `<div class="top">${HUT}<a href="/" style="text-decoration:none;font-weight:600">OpenHut</a><span class="grow"></span>
<a class="btn ghost" href="/">Organizations</a><a class="btn ghost" href="/billing">Billing</a>
<span class="mute small">${esc(person.email)}</span><form class="inline" method="post" action="/sign-out"><button class="btn ghost">Sign out</button></form></div>`

const mark = (name: string) => `<div class="mark">${esc(name.slice(0, 1).toUpperCase())}</div>`

export function signInPage({ to, error }: { to: string; error: boolean }): string {
  const dev = config.devSignIn ? `<form method="post" action="/auth/dev" style="margin-top:24px;text-align:left"><input type="hidden" name="to" value="${esc(to)}">
<div class="field"><label for="email">Email (dev only)</label><input id="email" name="email" type="email" required placeholder="you@example.com"></div><button class="btn">Sign in</button></form>` : ''
  return page({ title: 'Sign in', body: `<div class="center"><div style="margin:0 auto 20px">${HUT}</div><h1>Sign in to OpenHut</h1><p>Your agents, in every organization you belong to.</p>
${error ? '<p class="error">Sign-in didn’t finish. Try again.</p>' : ''}
<p><a class="btn primary" href="/auth/google?to=${encodeURIComponent(to)}">Continue with Google</a></p>${dev}</div>` })
}

export function waitlistPage({ person, orgs }: { person: Person; orgs: OrgRow[] }): string {
  return page({ title: 'You’re on the waitlist', body: `<div class="wrap">${top(person)}<h1>You’re on the waitlist</h1>
<p>We’ll email ${esc(person.email)} when you can create organizations. You get $5 of credits to start.</p>
${orgs.length ? `<h2>Organizations you belong to</h2>${orgList(orgs)}` : ''}</div>` })
}

const orgList = (orgs: OrgRow[]) => `<div class="card">${orgs.map((org) => `<div class="row">${mark(org.name)}<div class="grow"><div class="name">${esc(org.name)}</div>
<div class="note">${esc(org.address.replace(/^https?:\/\//, ''))}${org.owner ? ' · You own it' : ''}</div></div>
<a class="btn ghost" href="/orgs/${esc(org.slug)}/open">Open</a>
${org.owner ? `<form class="inline" method="post" action="/orgs/${esc(org.slug)}/delete" onsubmit="return confirm('Delete ${esc(org.name)}? Its agents, chats and files go with it.')"><button class="btn danger">Delete</button></form>` : ''}</div>`).join('')}</div>`

export function orgsPage({ person, orgs, owned, balance, error, values }: { person: Person; orgs: OrgRow[]; owned: number; balance: number; error?: string; values?: { slug?: string; name?: string } }): string {
  const left = rules.maxOwnedOrgs - owned
  const form = left > 0 ? `<h2>New organization</h2><form class="card" method="post" action="/orgs" style="padding:16px">
${error ? `<p class="error">${esc(error)}</p>` : ''}
<div class="field"><label for="name">Name</label><input id="name" name="name" required maxlength="60" value="${esc(values?.name)}" placeholder="Side project" oninput="var s=document.getElementById('slug');if(!s.dataset.edited)s.value=this.value.normalize('NFKD').replace(/[\\u0300-\\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,40)"></div>
<div class="field"><label for="slug">Address</label><div class="suffix"><span>${esc(config.url.replace(/^https?:\/\//, ''))}/</span><input id="slug" name="slug" minlength="3" maxlength="40" pattern="[a-z0-9-]+" value="${esc(values?.slug)}" placeholder="side-project" oninput="this.dataset.edited=this.value?'1':''"></div></div>
<p class="small mute">Its usage comes from your balance (${usd(balance)} left), because you own it. You can own ${left} more.</p>
<button class="btn primary">Create organization</button></form>` : `<p class="small mute" style="margin-top:16px">You own ${rules.maxOwnedOrgs} organizations, the most you can. Delete one to make another.</p>`
  return page({ title: 'Organizations', body: `<div class="wrap">${top(person)}<h1>Organizations</h1><p>Each one has its own agents, apps, people and computer.</p>
${orgs.length ? orgList(orgs) : ''}${form}</div>` })
}

export function billingPage({ person, statement, updatedAt }: { person: Person; statement: Statement; updatedAt: Date | null }): string {
  const ago = updatedAt ? `updated ${Math.max(0, Math.round((Date.now() - updatedAt.getTime()) / 60_000))} min ago` : 'not synced yet'
  const orgRows = statement.orgs.map((org) => `<details class="row" style="display:block"><summary style="display:flex;gap:12px;align-items:center;cursor:pointer;list-style:none">
${mark(org.name)}<div class="grow"><div class="name">${esc(org.name)}</div><div class="note">AI ${usd(org.ai)} · Computer ${usd(org.computer)}</div></div><span>${usd(org.ai + org.computer)}</span></summary>
<div style="margin:10px 0 0 40px">${org.agents.length ? org.agents.map((agent) => `<div class="row" style="padding:8px 0"><div class="grow">${esc(agent.name)}<div class="note">AI ${usd(agent.micros)} · ${agent.turns} turns</div></div><span>${usd(agent.micros)}</span></div>`).join('') : '<p class="small mute">No agent usage this month.</p>'}
<div class="row" style="padding:8px 0"><div class="grow">OpenHut computer<div class="note">Running time and starts</div></div><span>${usd(org.computer)}</span></div></div></details>`).join('')
  return page({ title: 'Billing', body: `<div class="wrap">${top(person)}<h1>Billing</h1><p>Your balance. Organizations you own spend from it.</p>
<div class="card" style="padding:16px"><div class="big">${usd(statement.balance)} <span class="mute" style="font-size:15px;font-weight:400">left of ${usd(statement.granted)}</span></div>
<div class="stats"><span>AI ${usd(statement.ai)}</span><span>Computer ${usd(statement.computer)}</span><span>${ago}</span></div></div>
<div class="note-box">No payments yet. When you run low, ask us and we’ll add credits. <a class="btn ghost" href="mailto:hello@openhut.dev?subject=${encodeURIComponent('Credits for ' + person.email)}">Ask for credits</a></div>
<h2>By organization · this month</h2>${orgRows ? `<div class="card">${orgRows}</div>` : '<p class="small mute">You don’t own any organizations yet.</p>'}
<p class="small mute" style="margin-top:16px">Each organization’s computer is saved once a day, so at most a day of work can be lost.</p></div>` })
}
