import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { TEMPLATES, type Template } from '../../../app/src/features/templates/catalog.ts'
import { BRAND_ICONS, type BrandIcon } from '../../../app/src/components/brand-icons.ts'
import { bgColor, faceArt, parseLook, SWATCHES } from '../../../app/src/lib/face.ts'
import { CONNECTION_TITLES, type ConnectionKind } from '../../../common/src/connections/connection.ts'
import { FEATURED, PEOPLE, RELATED_BLURBS, TEAMS, TIMES, WRITTEN, type Line, type Team } from './copy.ts'

const SITE = 'https://openhut.dev'
const GET = '/#start'
const CURL = 'curl -fsSL https://openhut.dev | sh'
const ARROW = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>'
const GLOBE = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/></svg>'
const GH_MARK = '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z"/></svg>'
const HUT_BODY = '<rect x="27" y="53" width="54" height="45" rx="10" fill="#fbe3c8" stroke="#0b0b0b" stroke-width="5.5"/><path d="M54 20 92 56q3 6-4 6H20q-7 0-4-6z" fill="#f7c948" stroke="#0b0b0b" stroke-width="5.5" stroke-linejoin="round"/><path d="M37 41q4.5 4 9 0t9 0 9 0 9 0M25 52q4.8 4 9.7 0t9.7 0 9.7 0 9.7 0 9.7 0 9.7 0" stroke="#c9952a" stroke-width="2.8" fill="none" stroke-linecap="round"/>'
const HUT_FACE = '<ellipse cx="44" cy="76" rx="5.2" ry="6.2" fill="#0b0b0b"/><ellipse cx="64" cy="76" rx="5.2" ry="6.2" fill="#0b0b0b"/><circle cx="46" cy="73.5" r="2.1" fill="#fff"/><circle cx="66" cy="73.5" r="2.1" fill="#fff"/><path d="M49.5 85q4.5 4 9 0" stroke="#0b0b0b" stroke-width="3" fill="none" stroke-linecap="round"/><path d="M54 20V9.5" stroke="#0b0b0b" stroke-width="3.4" stroke-linecap="round"/><path d="M55.5 9 69 13.5 55.5 18z" fill="#ff5a3c" stroke="#0b0b0b" stroke-width="3" stroke-linejoin="round"/>'
const CHEEKS = '<ellipse cx="37" cy="83" rx="4.3" ry="2.7" fill="#f5a48c"/><ellipse cx="71" cy="83" rx="4.3" ry="2.7" fill="#f5a48c"/>'

export type Page = { path: string; title: string; description: string; body: string; bodyClass?: string }

type Card = Template & { group: Team; img: string; bg: string; does: string }

const esc = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const lowerFirst = (text: string) => text.charAt(0).toLowerCase() + text.slice(1)
const sentence = (text: string) => /[.?!]$/.test(text) ? text : `${text}.`
const teamOf = (category: string) => TEAMS.find((team) => team.categories.includes(category)) ?? TEAMS[0]
const logoUrl = (kind: string) => `/logos/${kind}.svg`
const appName = (kind: string) => kind === 'slack' ? 'Slack' : CONNECTION_TITLES[kind as ConnectionKind]

function mix({ hex, white }: { hex: string; white: number }) {
  const value = parseInt(hex.slice(1), 16)
  return '#' + [value >> 16, (value >> 8) & 255, value & 255].map((channel) => Math.round(255 * white + channel * (1 - white)).toString(16).padStart(2, '0')).join('')
}

function doesOf(template: Template) {
  const head = `# ${template.name}\n\n${template.about}\n\n`
  if (!template.instructions.startsWith(head)) return template.about
  const lines = template.instructions.slice(head.length).split('\n').filter((line) => line.startsWith('- ')).map((line) => sentence(line.slice(2)))
  return [`${template.name} ${lowerFirst(lines[0])}`, ...lines.slice(1)].join(' ')
}

export const CARDS: Card[] = [...TEMPLATES.filter((t) => t.id !== 'egghead'), ...TEMPLATES.filter((t) => t.id === 'egghead')].map((template) => {
  const look = parseLook(JSON.parse(template.face))
  if (!look) throw new Error(`The template ${template.id} has no face.`)
  return { ...template, group: teamOf(template.category), img: `/faces/${template.id}.svg`, bg: bgColor(look.bg) ?? bgColor(SWATCHES[look.body].id) ?? '#ffffff', does: doesOf(template) }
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

function hut({ size, cheeks }: { size: number; cheeks: boolean }) {
  return `<svg viewBox="4 8 100 100" width="${size}" height="${size}" aria-hidden="true">${HUT_BODY}${cheeks ? CHEEKS : ''}${HUT_FACE}</svg>`
}

export function nav({ transparent = false }: { transparent?: boolean } = {}) {
  const columns = TEAMS.map((team) => {
    const count = teamCards(team).length
    const items = team.menu.map(([id, blurb]) => {
      const t = card(id)
      const example = t.examples[0]
      return `<a class="sn-item" href="/templates/${id}" data-id="${id}" data-name="${esc(t.name)}" data-ask="${esc(example.ask)}" data-answer="${esc(example.answer)}"><img src="${t.img}" alt="" width="36" height="36"><span><b>${esc(t.name)}</b><span>${esc(blurb)}</span></span></a>`
    }).join('')
    return `<div class="sn-col"><a class="sn-head" href="/solutions/${team.slug}">${esc(team.name)}${ARROW}</a>${items}<a class="sn-more" href="/solutions/${team.slug}">All ${count} ${esc(team.name.toLowerCase())} templates${ARROW}</a></div>`
  }).join('')
  const first = card(TEAMS[0].menu[0][0])
  return `<header class="sn${transparent ? ' sn-clear' : ''}">
  <div class="sn-bar">
    <a class="sn-logo" href="/">${hut({ size: 34, cheeks: true })}OpenHut</a>
    <nav class="sn-links" aria-label="Site">
      <button class="sn-sol" type="button" aria-expanded="false" aria-controls="solutions-menu">Solutions<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></button>
  <div class="sn-menu" id="solutions-menu" hidden>
    <div class="sn-panel">
      <div class="sn-cols">${columns}</div>
      <div class="sn-strip">
        <div class="sn-say"><img class="sn-cur-img" src="${first.img}" alt="" width="40" height="40"><div><p class="sn-you"><b>You</b><span class="sn-cur-ask">${esc(first.examples[0].ask)}</span></p><p class="sn-it"><b class="sn-cur-name">${esc(first.name)}</b><span class="sn-cur-answer">${esc(first.examples[0].answer)}</span></p></div></div>
        <div class="sn-acts"><a class="sn-how" href="/templates/${first.id}">How ${esc(first.name)} works</a><a class="sn-all" href="/templates">All ${CARDS.length} templates${ARROW}</a></div>
      </div>
    </div>
  </div>
      <a href="/templates">Templates</a><a href="/docs/">Docs</a><a href="/changelog">Changelog</a>
    </nav>
    <div class="sn-end">
      <a class="sn-gh" data-location="nav" href="https://github.com/openhuthq/openhut" target="_blank" rel="noopener">${GH_MARK}GitHub</a>
      <a class="sn-get" href="${GET}">Get started</a>
    </div>
  </div>
</header>`
}

export function footer() {
  const col = (title: string, links: [string, string][]) => `<div class="sf-col"><h2>${title}</h2>${links.map(([label, href]) => `<a href="${href}"${href.startsWith('https://github.com/openhuthq') ? ' data-location="footer"' : ''}>${esc(label)}</a>`).join('')}</div>`
  return `<footer class="sf">
  <div class="sf-top">
    <div class="sf-brand"><a class="sf-logo" href="/">${hut({ size: 30, cheeks: false })}OpenHut</a><p>Self-improving agents for your team, on your own server.</p></div>
    <div class="sf-cols">
      ${col('Solutions', TEAMS.map((team) => [team.name, `/solutions/${team.slug}`]))}
      ${col('Product', [['Templates', '/templates'], ['Docs', '/docs/'], ['Changelog', '/changelog'], ['Compare', '/#compare']])}
      ${col('Open source', [['GitHub', 'https://github.com/openhuthq/openhut'], ['Hermes Agent', 'https://github.com/NousResearch/hermes-agent'], ['Privacy', '/privacy'], ['Terms', '/terms']])}
    </div>
  </div>
  <div class="sf-base"><span>© ${new Date().getFullYear()} OpenHut · MIT license</span><span>Powered by Hermes Agent</span></div>
</footer>`
}

const curl = ({ dark = false, location }: { dark?: boolean; location: string }) => `<div class="pg-curl${dark ? ' pg-curl-dark' : ''}"><code><span>$ </span>${CURL}</code><button type="button" data-location="${location}" data-copy="${CURL}">Copy</button></div>`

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
    <div class="tp-ctas"><a class="pg-pri" href="${GET}">Get started</a><a class="pg-sec" href="#agents">See the ${agents.length} templates</a></div>
  </section>
  <section class="tp-agents" id="agents">
    <div class="pg-wrap">
      <div class="tp-agents-head"><div><h2>Ready-made agents for ${esc(team.lower)}</h2><p>Start from one, then change anything by telling it in the chat.</p></div><a href="/templates">All ${CARDS.length} templates</a></div>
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
    <h2>Give your team its first agent today</h2>
    <p>Free and open source. One command installs OpenHut on your server.</p>
    ${curl({ dark: true, location: `solutions-${team.slug}` })}
  </div></section>
</main>
${footer()}`,
  }
}

function templatesPage(): Page {
  const searchText = (t: Card) => [t.name, t.summary, t.group.name, ...t.apps.map(appName)].join(' ').toLowerCase()
  const featured = FEATURED.map((f) => {
    const t = card(f.id)
    return `<a class="tg-feat" href="/templates/${t.id}" style="background:${f.tint}"><span class="tg-feat-top"><img src="${t.img}" alt="" width="56" height="56"><span>${esc(t.group.name)}</span></span><span class="tg-feat-text"><b>${esc(t.name)}</b><span>${esc(f.why)}</span></span><span class="tg-quote"><b>“${esc(f.ask)}”</b><span>${esc(f.answer)}</span></span></a>`
  }).join('')
  const grid = [card('egghead'), ...CARDS.filter((t) => t.id !== 'egghead')].map((t) => `<a class="tg-card" href="/templates/${t.id}" data-search="${esc(searchText(t))}"><span class="tg-card-top"><img src="${t.img}" alt="" width="44" height="44"><span><b>${esc(t.name)}</b><span>${esc(t.group.name)}</span></span></span><span class="tg-sum">${esc(t.summary)}</span><span class="pg-apps tg-apps">${appsLine(t)}</span></a>`).join('')
  const teamWords = TEAMS.map((team) => team.name.toLowerCase())
  return {
    path: 'templates',
    title: 'Templates · OpenHut',
    description: `${CARDS.length} ready-made agents for engineering, sales, support and product teams.`,
    body: `${nav()}
<main class="pg-wrap tg">
  <header class="tg-head">
    <h1>Agents that already know the job</h1>
    <p>${CARDS.length} templates for ${teamWords.slice(0, -1).join(', ')}, and ${teamWords.at(-1)}. Pick one, connect your apps, and talk to it in Slack, WhatsApp, Telegram or Discord.</p>
  </header>
  <label class="tg-search"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#5f5f67" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg><span class="pg-sr">Search templates</span><input type="search" placeholder="Search templates" autocomplete="off"></label>
  <section class="tg-start" aria-labelledby="start-here"><h2 id="start-here">Start here</h2><div class="tg-feats">${featured}</div></section>
  <section class="tg-all" aria-labelledby="all-templates">
    <h2 id="all-templates"><span class="tg-heading">All templates</span><span class="tg-count">· ${CARDS.length}</span></h2>
    <div class="tg-grid">${grid}</div>
    <div class="tg-empty" hidden><p class="tg-empty-title"></p><p>Start a blank agent and tell it the job in your own words. It learns the rest as you work together.</p><a class="pg-pri pg-pri-sm" href="${GET}">Start a blank agent</a></div>
  </section>
  <section class="tg-blank"><div><h2>Don’t see the job you need?</h2><p>Start a blank agent and describe the work. Correct it once and it remembers.</p></div><a class="pg-pri pg-pri-sm" href="${GET}">Start a blank agent</a></section>
</main>
${footer()}`,
  }
}

function templatePage(t: Card): Page {
  const written = WRITTEN[t.id]
  const index = CARDS.indexOf(t)
  const lines: Line[] = written?.convo ?? t.examples.map((example, i) => ({ who: (index + i) % PEOPLE.length, time: TIMES[i % TIMES.length][0], replyTime: TIMES[i % TIMES.length][1], ask: example.ask, answer: example.answer }))
  const related = written?.related ?? CARDS.filter((each) => each.group === t.group && each.id !== t.id).slice(0, 3).map((each) => each.id)
  const tint = mix({ hex: t.bg, white: .5 })
  const appWords = written?.appWords ?? (t.apps.length ? t.apps.map(appName).join(' and ') : '')
  const ctaSub = appWords ? `Install OpenHut on your server, pick ${t.name} and connect ${appWords}. It takes about two minutes.` : `Install OpenHut on your server and pick ${t.name}. It takes about two minutes.`
  const convo = lines.map((line) => {
    const p = PEOPLE[line.who]
    const link = line.link ? `<p class="up-link"><img src="${logoUrl(line.link.app)}" alt="" width="16" height="16"><b>${esc(line.link.title)}</b><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#12a150" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg><span>${esc(line.link.meta)}</span></p>` : ''
    return `<div class="up-pair">
      <div class="up-msg"><span class="up-av" aria-hidden="true" style="background:${p.color}">${p.initial}</span><div><p class="up-who"><b>${p.person}</b><span>${line.time}</span></p><p class="up-text"><span class="up-at">@${esc(t.name)}</span>${esc(line.ask)}</p></div></div>
      <div class="up-msg"><img class="up-av" src="${t.img}" alt="" width="38" height="38"><div><p class="up-who"><b>${esc(t.name)}</b><span class="up-tag">APP</span><span>${line.replyTime}</span></p><p class="up-text">${esc(line.answer)}</p>${link}</div></div>
    </div>`
  }).join('')
  const rel = related.map(card).map((r) => `<li><img src="${r.img}" alt="" width="32" height="32"><span><a class="up-rel" href="/templates/${r.id}">${esc(r.name)}</a> ${esc(RELATED_BLURBS[r.id] ?? lowerFirst(r.summary))}.</span></li>`).join('')
  return {
    path: `templates/${t.id}`,
    title: `${t.name}: ${t.summary.replace(/\.$/, '')} · OpenHut`,
    description: t.about,
    body: `<div class="up-top" style="--tint:${tint}">
${nav({ transparent: true })}
<header class="up-hero">
  <nav class="up-crumbs" aria-label="Breadcrumb"><a href="/templates">Templates</a><span aria-hidden="true">/</span><a href="/solutions/${t.group.slug}">${esc(t.group.name)}</a></nav>
  <img class="up-face" src="${t.img}" alt="" width="112" height="112">
  <p class="up-name">${esc(t.name)}</p>
  <h1>${esc(written?.h1 ?? t.summary)}</h1>
  <p class="up-sub">${esc(written?.sub ?? t.about)}</p>
  <a class="pg-pri up-use" href="${GET}">Use this template</a>
  <p class="up-works"><span>Works with</span>${[...t.apps, 'slack'].map(app).join('')}</p>
</header>
</div>
<main>
  <section class="up-thread" aria-labelledby="thread"><h2 id="thread">A day in #${written?.channel ?? t.group.channel}</h2><div class="up-convo">${convo}</div></section>
  <article class="up-prose">
    <div class="up-rule"></div>
    <section><h2>What it does</h2><p>${esc(written?.does ?? t.does)}</p></section>
    <section><h2>Yours to shape</h2><p>Tell it what you want in plain words, right in the chat. Correct it once and it remembers. It runs sealed in its own sandbox on your server, so your keys stay with you and agents never see them. OpenHut is free and open source, and you bring your own Claude or ChatGPT plan.</p></section>
    <section><h2>Works well with</h2><ul class="up-related">${rel}</ul></section>
  </article>
  <section class="up-end">
    <img src="${t.img}" alt="" width="64" height="64">
    <h2>Put ${esc(t.name)} to work today</h2>
    <p>${esc(ctaSub)}</p>
    ${curl({ location: `template-${t.id}` })}
  </section>
</main>
${footer()}`,
  }
}

export function document({ path, title, description, body, bodyClass = 'pg' }: Page) {
  const url = `${SITE}/${path}`
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<link rel="icon" href="/hut.svg">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<meta name="theme-color" content="#ffffff">
<link rel="canonical" href="${url}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="OpenHut">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${url}">
<meta property="og:image" content="${SITE}/og.jpg">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Fredoka:wght@600&family=Inter:wght@400..700&family=Geist+Mono:wght@400;500&display=swap">
<link rel="stylesheet" href="/site.css">
<script src="/site.js" defer></script>
<script src="/track.js" defer></script>
<script src="/copy.js" defer></script>
</head>
<body class="${bodyClass}">
${body}
</body>
</html>
`
}

export async function writePages({ out, illustration }: { out: string; illustration: string }) {
  const pages = [...TEAMS.map((team) => teamPage({ team, illustration })), templatesPage(), ...CARDS.map(templatePage)]
  await mkdir(join(out, 'faces'), { recursive: true })
  await mkdir(join(out, 'logos'), { recursive: true })
  await mkdir(join(out, 'solutions'), { recursive: true })
  await mkdir(join(out, 'templates'), { recursive: true })
  for (const t of CARDS) await writeFile(join(out, 'faces', `${t.id}.svg`), faceSvg(t))
  const sprite = await readFile(join(import.meta.dirname, '..', '..', '..', 'app', 'src', 'logos.svg'), 'utf8')
  for (const kind of new Set([...CARDS.flatMap((t) => t.apps), 'slack'])) await writeFile(join(out, 'logos', `${kind}.svg`), logoSvg({ icon: BRAND_ICONS[kind as keyof typeof BRAND_ICONS], sprite }))
  for (const page of pages) await writeFile(join(out, `${page.path}.html`), document(page))
  for (const file of ['index.html', 'changelog.html']) {
    const html = await readFile(join(out, file), 'utf8')
    await writeFile(join(out, file), html.replace('<!-- nav -->', nav()))
  }
  const urls = ['', 'changelog', 'brand', 'privacy', 'terms', 'docs/', ...pages.map((page) => page.path)]
  await writeFile(join(out, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((path) => `<url><loc>${SITE}/${path}</loc></url>`).join('\n')}\n</urlset>\n`)
  return pages
}
