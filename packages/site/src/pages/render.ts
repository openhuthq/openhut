import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { APP_CSS, withAppTokens } from './tokens.ts'
import { TEMPLATES, type Template } from '../../../app/src/features/templates/catalog.ts'
import { BRAND_ICONS, type BrandIcon } from '../../../app/src/components/brand-icons.ts'
import { iconSvg } from '../../../app/src/components/ui/icon-svg.ts'
import { ArrowDown01Icon, ArrowRight02Icon, AtIcon, Cancel01Icon, Clock01Icon, FlashIcon, Globe02Icon, Tick02Icon } from '@hugeicons/core-free-icons'
import { bgColor, faceArt, parseLook, SWATCHES } from '../../../app/src/lib/face.ts'
import { CONNECTION_TITLES, type ConnectionKind } from '../../../common/src/connections/connection.ts'
import { AGENTS } from './agents.ts'
import { blogPages } from './blog.ts'
import { docUrls } from './seo.ts'
import { TEAMS, type Team } from './copy.ts'
import { MARKER, whatsNew } from './whats-new.ts'

const SITE = 'https://openhut.dev'
const ARROW = iconSvg(ArrowRight02Icon, 13)
const GLOBE = iconSvg(Globe02Icon, 14)
const GH_MARK = '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z"/></svg>'

export type Page = { path: string; title: string; description: string; body: string; bodyClass?: string; article?: { image: string; imageWidth: number; imageHeight: number; imageAlt: string; published: string; author: string; authorUrl: string } }

type Card = Template & { group: Team; img: string }

const esc = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const teamOf = (category: string) => TEAMS.find((team) => team.categories.includes(category)) ?? TEAMS[0]
const logoUrl = (kind: string) => `/logos/${kind}.svg`
const appName = (kind: string) => kind === 'slack' ? 'Slack' : CONNECTION_TITLES[kind as ConnectionKind]

export const CARDS: Card[] = TEMPLATES.map((template) => {
  const look = parseLook(JSON.parse(template.face))
  if (!look) throw new Error(`The template ${template.id} has no face.`)
  return { ...template, group: teamOf(template.category), img: `/faces/${template.id}.svg` }
})
const card = (id: string) => {
  const found = CARDS.find((each) => each.id === id)
  if (!found) throw new Error(`No template named ${id}.`)
  return found
}
const teamCards = (team: Team) => CARDS.filter((each) => each.group === team)

function faceSvg(template: Template) {
  const look = parseLook(JSON.parse(template.face))!
  const bg = bgColor(look.bg) ?? bgColor(SWATCHES[look.body].id)
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-6 -2 120 120"><rect x="-6" y="-2" width="120" height="120" fill="${bg}"/>${faceArt({ look })}</svg>`
}

function logoSvg({ icon, sprite }: { icon: BrandIcon; sprite: string }) {
  if (icon.sprite) {
    const match = sprite.match(new RegExp(`<symbol id="${icon.sprite}" viewBox="([^"]+)">([\\s\\S]*?)</symbol>`))
    if (!match) throw new Error(`The logo sprite has no ${icon.sprite}.`)
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${match[1]}">${match[2]}</svg>`
  }
  const viewBox = icon.vb ?? '0 0 24 24'
  if (icon.path) return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}"><path d="${icon.path}" fill="${icon.hex?.startsWith('var(') ? '#0b0b0c' : icon.hex}"/></svg>`
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}">${icon.svg}</svg>`
}

const app = (kind: string) => `<span class="pg-app"><img src="${logoUrl(kind)}" alt="" width="14" height="14">${esc(appName(kind))}</span>`
const appsLine = (template: Template) => template.apps.length ? template.apps.map(app).join('') : `<span class="pg-app">${GLOBE}Browses the web</span>`

const MARK = '<svg class="mk" aria-hidden="true" width="SIZE" height="SIZE" viewBox="0 0 64 64" shape-rendering="crispEdges"><path fill="var(--roof,#1e3a8a)" d="M28 8h8v8h-8z"/><path fill="var(--logo,#1e3a8a)" d="M20 16h8v8h-8zM28 16h8v8h-8zM36 16h8v8h-8zM12 24h8v8h-8zM20 24h8v8h-8zM28 24h8v8h-8zM36 24h8v8h-8zM44 24h8v8h-8zM4 32h8v8h-8zM12 32h8v8h-8zM20 32h8v8h-8zM28 32h8v8h-8zM36 32h8v8h-8zM44 32h8v8h-8zM52 32h8v8h-8zM12 40h8v8h-8zM20 40h8v8h-8zM36 40h8v8h-8zM44 40h8v8h-8zM12 48h8v8h-8zM20 48h8v8h-8zM36 48h8v8h-8zM44 48h8v8h-8z"/></svg>'

function hut({ size }: { size: number }) {
  return MARK.replaceAll('SIZE', String(size))
}

export function nav() {
  const columns = TEAMS.map((team) => {
    const items = team.menu.map(([id, blurb]) => {
      const t = card(id)
      return `<a class="sn-item" href="/templates/${id}"><img src="${t.img}" alt="" width="36" height="36"><span><b>${esc(t.name)}</b><span>${esc(blurb)}</span></span></a>`
    }).join('')
    return `<div class="sn-col"><a class="sn-head" href="/solutions/${team.slug}">${esc(team.name)}${ARROW}</a>${items}</div>`
  }).join('')
  return `<header class="sn">
  <div class="sn-bar">
    <a class="sn-logo" href="/">${hut({ size: 30 })}openhut</a>
    <nav class="sn-links" aria-label="Site">
      <button class="sn-sol" type="button" aria-expanded="false" aria-controls="solutions-menu">Solutions${iconSvg(ArrowDown01Icon, 14)}</button>
  <div class="sn-menu" id="solutions-menu" hidden>
    <div class="sn-panel">
      <div class="sn-cols">${columns}</div>
    </div>
  </div>
      <a class="sn-blog" href="/blog">Blog</a>
    </nav>
    <div class="sn-end">
      <a class="sn-gh" href="/docs/">Docs</a>
      <a class="sn-gh" data-location="nav" href="https://github.com/openhuthq/openhut" target="_blank" rel="noopener">${GH_MARK}GitHub</a>
      ${joinButton({ location: 'nav', style: 'sn-get' })}
    </div>
  </div>
</header>
${WAITLIST}`
}

export function footer() {
  const col = (title: string, links: [string, string][]) => `<div class="sf-col"><h2>${title}</h2>${links.map(([label, href]) => `<a href="${href}"${href.startsWith('https://github.com/openhuthq') ? ' data-location="footer"' : ''}>${esc(label)}</a>`).join('')}</div>`
  return `<footer class="sf">
  <div class="sf-top">
    <div class="sf-brand"><a class="sf-logo" href="/">${hut({ size: 26 })}openhut</a><p>Company agents that run the everyday work and get better every week. On your own server.</p></div>
    <div class="sf-cols">
      ${col('Solutions', TEAMS.map((team) => [team.name, `/solutions/${team.slug}`]))}
      ${col('Product', [['Docs', '/docs/'], ['Changelog', '/changelog'], ['Blog', '/blog'], ['Compare', '/#compare']])}
      ${col('Open source', [['GitHub', 'https://github.com/openhuthq/openhut'], ['Privacy', '/privacy'], ['Terms', '/terms']])}
    </div>
  </div>
  <div class="sf-base"><span>© ${new Date().getFullYear()} OpenHut · MIT license</span></div>
</footer>`
}

const joinButton = ({ location, label = 'Join the waitlist', style = 'wl-btn' }: { location: string; label?: string; style?: string }) => `<button class="${style}" type="button" aria-haspopup="dialog" data-waitlist="${location}">${esc(label)}</button>`
const WAITLIST = `<dialog class="wl" id="waitlist" closedby="any" aria-labelledby="waitlist-title">
  <form method="dialog"><button class="wl-x" aria-label="Close">${iconSvg(Cancel01Icon, 16)}</button></form>
  ${hut({ size: 48 })}
  <h2 id="waitlist-title">Join the waitlist</h2>
  <p>Leave your email and we’ll write when it’s your turn.</p>
  <form class="wl-form" action="/api/waitlist" method="post">
    <input type="email" name="email" required maxlength="254" autocomplete="email" placeholder="you@company.com" aria-label="Email" autofocus>
    <input type="hidden" name="location">
    <button class="wl-btn" type="submit">Join</button>
  </form>
  <p class="wl-msg" role="status"></p>
</dialog>
<script src="/waitlist.js" defer></script>`

function teamPage({ team, illustration }: { team: Team; illustration: string }): Page {
  const agents = teamCards(team)
  const more = agents.length > 6 ? `<span class="pg-more">+${agents.length - 6}</span>` : ''
  const grid = agents.map((t) => `<a class="pg-card" href="/templates/${t.id}"><img src="${t.img}" alt="" width="48" height="48"><span class="pg-card-text"><b>${esc(t.name)}</b><span>${esc(t.summary)}</span></span><span class="pg-apps">${appsLine(t)}</span></a>`).join('')
  return {
    path: `solutions/${team.slug}`,
    title: `${team.h1} · OpenHut`,
    description: team.sub,
    body: `${nav()}
<main>
  <section class="tp-hero">
    <div class="tp-mascots">${agents.slice(0, 6).map((t) => `<img src="${t.img}" alt="" width="44" height="44">`).join('')}${more}</div>
    <h1>${esc(team.h1)}</h1>
    <p>${esc(team.sub)}</p>
    <div class="tp-ctas">${joinButton({ location: `solutions-${team.slug}`, style: 'pg-pri' })}<a class="pg-sec" href="#agents">See the ${agents.length} templates</a></div>
  </section>
  <section class="tp-agents" id="agents">
    <div class="pg-wrap">
      <div class="tp-agents-head"><div><h2>Jobs you can hand off today</h2><p>Pick one, give it the job and change anything by telling it in the chat.</p></div></div>
      <div class="tp-grid">${grid}</div>
    </div>
  </section>
  <section class="tp-learn">
    <div class="pg-wrap tp-learn-row">
      <div class="tp-learn-text"><h2>It’s self-improving</h2><p>No setup screens. Talk to it like a teammate. Correct it once, and it remembers for next time.</p></div>
      <div class="tp-illus">${illustration}</div>
    </div>
  </section>
  <section class="tp-band"><div class="pg-wrap tp-band-box">
    <h2>Hand off your first job</h2>
    <p>Join the waitlist and we’ll write when it’s your turn.</p>
    ${joinButton({ location: `solutions-${team.slug}`, style: 'wl-btn wl-light' })}
  </div></section>
</main>
${footer()}`,
  }
}

const STRIP = ['github', 'slack', 'gmail', 'google', 'drive', 'postgres', 'clickhouse', 'posthog', 'linear', 'betterstack', 'telegram', 'discord', 'mcp']
const STRIP_NAMES: Record<string, string> = { slack: 'Slack', telegram: 'Telegram', discord: 'Discord', mcp: 'MCP' }
const TRIGGER_ICONS = {
  webhook: FlashIcon,
  routine: Clock01Icon,
  mention: AtIcon,
}

function trigger({ kind, label, tech, when, does }: { kind: keyof typeof TRIGGER_ICONS; label: string; tech: string; when: string; does: string }) {
  return `<li class="ap-trig"><span class="ap-ico ap-${kind}" aria-hidden="true">${iconSvg(TRIGGER_ICONS[kind], 18)}</span><div><p class="ap-kind"><span>${label}</span><code>${esc(tech)}</code></p><p class="ap-when">${esc(when)}</p><p class="ap-does">${ARROW}<span>${esc(does)}</span></p></div></li>`
}

function templatePage({ t, illustration }: { t: Card; illustration: string }): Page {
  const copy = AGENTS[t.id]
  if (!copy) throw new Error(`The template ${t.id} has no page copy in agents.ts.`)
  const strip = STRIP.map((kind) => {
    const name = STRIP_NAMES[kind] ?? appName(kind)
    return `<img src="${logoUrl(kind)}" alt="${name}" title="${name}" width="18" height="18">`
  }).join('')
  return {
    path: `templates/${t.id}`,
    title: `${t.name}: ${t.summary.replace(/\.$/, '')} · OpenHut`,
    description: t.about,
    body: `${nav()}
<header class="ap-hero">
  <img class="ap-face" src="${t.img}" alt="" width="96" height="96">
  <div class="ap-head">
    <nav class="ap-crumbs" aria-label="Breadcrumb"><a href="/solutions">Solutions</a><span aria-hidden="true">/</span><a href="/solutions/${t.group.slug}">${esc(t.group.name)}</a></nav>
    <h1>${esc((copy.h1 ?? t.summary).replace(/\.$/, ''))}</h1>
    <p class="ap-sub">${esc(copy.sub ?? t.about)}</p>
    <div class="ap-use">${joinButton({ location: `template-${t.id}`, label: `Use ${t.name}`, style: 'pg-pri' })}<p class="ap-strip"><span>Works with</span>${strip}<span>and any MCP server</span></p></div>
  </div>
</header>
<main>
  <section class="ap-own" aria-labelledby="own">
    <div class="ap-own-head"><h2 id="own">Works on its own</h2><p>It doesn’t wait to be asked. It reacts to events, keeps its own schedule and answers when you mention it.</p></div>
    <div class="ap-own-row">
      <ul class="ap-trigs">
        ${trigger({ kind: 'webhook', label: 'Webhook', tech: `POST /webhooks/${t.id}`, when: copy.webhook[0], does: copy.webhook[1] })}
        ${trigger({ kind: 'routine', label: 'Routine', tech: `cron ${copy.routine[0]}`, when: copy.routine[1], does: copy.routine[2] })}
        ${trigger({ kind: 'mention', label: 'Mention', tech: `@${t.name}`, when: copy.mention[0], does: copy.mention[1] })}
      </ul>
      <figure class="ap-post">
        <figcaption><span class="ap-live"><span aria-hidden="true"></span>Nobody asked. It posted on its own.</span><span>Triggered by <code>${esc(copy.post.trigger)}</code></span></figcaption>
        <div class="ap-msg-card">
          <p class="ap-chan"><img src="${logoUrl('slack')}" alt="" width="14" height="14">${esc(copy.post.channel)}</p>
          <div class="ap-msg"><img src="${t.img}" alt="" width="36" height="36"><div><p class="ap-who"><b>${esc(t.name)}</b><span class="ap-tag">APP</span><span>${esc(copy.post.time)}</span></p><p class="ap-text">${esc(copy.post.text)}</p></div></div>
        </div>
      </figure>
    </div>
  </section>
  <section class="ap-learn" aria-labelledby="improving">
    <div class="ap-learn-row">
      <div class="ap-illus">${illustration}</div>
      <div class="ap-learn-text">
        <h2 id="improving">It’s self-improving</h2>
        <p>No setup screens. Correct it once in the chat and it remembers for next time.</p>
        <div class="ap-fix"><span class="ap-bubble">${esc(copy.fix)}</span><span class="ap-chip">${iconSvg(Tick02Icon, 14)}${esc(copy.remembered)}</span></div>
      </div>
    </div>
  </section>
  <section class="ap-end"><h2>Put ${esc(t.name)} to work</h2>${joinButton({ location: `template-${t.id}` })}</section>
</main>
${footer()}`,
  }
}

export function document({ path, title, description, body, bodyClass = 'oh', article }: Page) {
  const url = `${SITE}/${path}`
  const image = `${SITE}${article?.image ?? '/og.jpg'}`
  const imageAlt = article?.imageAlt ?? 'OpenHut: the company that runs itself'
  const schema = article ? JSON.stringify({ '@context': 'https://schema.org', '@type': 'BlogPosting', headline: title, description, mainEntityOfPage: url, image: `${SITE}${article.image}`, datePublished: article.published, author: { '@type': 'Person', name: article.author, url: article.authorUrl }, publisher: { '@type': 'Organization', name: 'OpenHut', url: SITE } }).replace(/</g, '\\u003c') : undefined
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<link rel="icon" href="/favicon.svg">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="manifest" href="/site.webmanifest">
<meta name="theme-color" content="#ffffff">
<link rel="canonical" href="${url}">
<meta property="og:type" content="${article ? 'article' : 'website'}">
<meta property="og:site_name" content="OpenHut">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${url}">
<meta property="og:image" content="${image}">
<meta property="og:image:width" content="${article?.imageWidth ?? 1200}">
<meta property="og:image:height" content="${article?.imageHeight ?? 630}">
<meta property="og:image:alt" content="${esc(imageAlt)}">
${article ? `<meta property="article:published_time" content="${esc(article.published)}">
<script type="application/ld+json">${schema}</script>
` : ''}<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(description)}">
<meta name="twitter:image" content="${image}">
<meta name="twitter:image:alt" content="${esc(imageAlt)}">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400..700&family=Geist+Mono:wght@400;500&display=swap">
<link rel="stylesheet" href="/site.css">
<script src="/site.js" defer></script>
<script src="/track.js" defer></script>
</head>
<body class="${bodyClass}">
${body}
</body>
</html>
`
}

export async function writePages({ out, illustration }: { out: string; illustration: string }) {
  const pages = [...TEAMS.map((team) => teamPage({ team, illustration })), ...CARDS.map((t) => templatePage({ t, illustration }))]
  await mkdir(join(out, 'faces'), { recursive: true })
  await mkdir(join(out, 'logos'), { recursive: true })
  await mkdir(join(out, 'solutions'), { recursive: true })
  await mkdir(join(out, 'templates'), { recursive: true })
  for (const t of CARDS) await writeFile(join(out, 'faces', `${t.id}.svg`), faceSvg(t))
  const sprite = await readFile(join(import.meta.dirname, '..', '..', '..', 'app', 'src', 'logos.svg'), 'utf8')
  for (const kind of new Set([...CARDS.flatMap((t) => t.apps), ...STRIP])) await writeFile(join(out, 'logos', `${kind}.svg`), logoSvg({ icon: BRAND_ICONS[kind as keyof typeof BRAND_ICONS], sprite }))
  const posts = await blogPages({ nav: nav(), footer: footer() })
  await mkdir(join(out, 'blog'), { recursive: true })
  for (const page of [...pages, ...posts]) await writeFile(join(out, `${page.path}.html`), document(page))
  const appCss = await readFile(APP_CSS, 'utf8')
  const latest = whatsNew({ changelog: await readFile(join(out, 'changelog.html'), 'utf8'), home: await readFile(join(out, 'index.html'), 'utf8'), faces: CARDS.map((t) => t.id) })
  for (const file of ['index.html', 'changelog.html']) {
    const html = (await readFile(join(out, file), 'utf8')).replace(MARKER, () => latest)
    await writeFile(join(out, file), withAppTokens({ html, css: appCss }).replace('<!-- nav -->', nav()).replace(/<!-- waitlist:([a-z]+) -->/g, (_, location) => joinButton({ location })))
  }
  const urls = ['', 'changelog', 'brand', 'privacy', 'terms', ...await docUrls(out), ...[...pages, ...posts].map((page) => page.path)]
  await writeFile(join(out, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((path) => `<url><loc>${SITE}/${path}</loc></url>`).join('\n')}\n</urlset>\n`)
  await writeFile(join(out, 'robots.txt'), `Sitemap: ${SITE}/sitemap.xml\n`)
  return pages
}
