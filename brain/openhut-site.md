# The site (`private/site`)

> Moved (2026-11-25): the site now lives in the public repo openhuthq/openhut; this page describes it as it was in `private/site`.

- Waitlist (owner, 2026-12-04): the site's pages show a "Join the waitlist" form instead of the install command, which lives in `/docs/install/`; `curl -fsSL https://openhut.dev | sh` still works. `POST /api/waitlist` (`src/waitlist.ts`, 5 tries a minute per IP) posts each signup to a private channel through the Worker secret `WAITLIST_WEBHOOK` (to move it: `wrangler secret put WAITLIST_WEBHOOK --name openhut-site`). That channel is the only copy of the list.
- openhut.dev: `/` is `install.sh` unless `Accept` has `text/html` or the user agent is a link-preview bot (Slack, X, WhatsApp, Discord… send `*/*`; `PREVIEW_BOT` in `src/worker.ts`), then the home page. Every page carries og/twitter tags pointing at `/og.jpg` (the hero scene with the logo and headline, rendered with headless Chrome); `/brand`; `/changelog`; `/openhut.tgz` is the tarball; `/docs/<page>`.
- It's the Worker `openhut-site` (static assets, `run_worker_first`) in the owner's Cloudflare account,
  on the custom domains openhut.dev and www. `src/worker.ts` only picks `install.sh` for curl and sets headers;
  every response is `Cache-Control: no-cache`, so the edge never serves a tarball that doesn't match `install.sh`.
- `npm -w @openhut/site run deploy` builds the docs (`packages/docs`), copies `public/` and the docs into `dist/` (`src/build.ts`), copies `dist/install.sh` and
  `dist/openhut.tgz` from `scripts/release.sh` next to them, and runs `wrangler deploy`.
- `public/index.html` and `public/brand.html` are single files with their styles and script inline, so the page CSP
  allows `'unsafe-inline'` scripts. The docs need it too: Fumadocs hydrates from inline scripts.
- The home page revamp (owner, 2026-11-17): the hero is an interactive replica of the desktop app, not a screenshot
  and not a generic product mock. It copies `packages/desktop/src/renderer` by hand in vanilla JS inside `index.html`:
  the tokens of `index.css` (as `--a-*`, kept light in any theme), the creature generator (`creature.tsx`, with the
  palette and costume picked per agent so Growth, Support, Ops and Sales look like the app's screenshots), the brand
  marks (`logos.svg` and `brand-icons.ts`, as one inline sprite) and the Hugeicons paths the app uses (inlined from
  `@hugeicons/core-free-icons`). Agents switch, each with its own scripted question that types itself, a tool tile and
  a streamed answer; the composer answers typed messages (a question gets a canned answer, anything else is saved to
  memory and the panel's note count goes up); Stop/Start, Clear and Delete confirm in place; Model and Runs on are
  menus; Settings (all five tabs) and Connections open as the app's fixed-size dialog; the sidebar collapses with the
  spring. When the app's UI changes, change the replica in the same PR.
- Window sizes: 1180×740 at full size, scaled down to fit; below 1000 px of room it is the app's narrow layout
  (900 wide, no right panel, as the app below 1100pt); below 640 px it is one pane with the agents as a row of faces.
- Arrangement (2026-11-17): headline, one line, then ONE download button above the window so it shows without
  scrolling, then the window centred and big. A two-column version
  (text and downloads left, window right) was tried: at 1440 the window drops to the narrow layout without its panel.
- The download control (owner, 2026-11-18): ONE component, a black split pill: "Download for Mac" with the Apple logo
  (or "Download for Linux" with Tux on Linux), a divider, and a chevron that opens a white menu of the builds we ship:
  macOS · Apple silicon, Linux · .deb, Linux · .AppImage, All downloads (GitHub releases). It lives once in
  `<template id="dl-tpl">`; every `.dl-slot` (hero, the beach card) is filled from it, and the slot's plain "Download for
  Mac" link is the no-JS fallback. Detection:
  `navigator.userAgentData.platform`, else `navigator.platform`, else the user agent; only Linux (not Android, not
  ChromeOS) switches. Clicks track `mac_download_clicked` / `linux_download_clicked {format}`; All downloads counts as
  `github_clicked`. "Continue in web" (owner, 2026-11-25) is the primary button wherever the download was: it links to
  app.openhut.dev, sits before the download pill (now `btn sec`), and clicks track `web_app_clicked {location}`. The Worker also sends `app_downloaded {platform}` on every `/download/*` 302, so downloads from the
  docs count too. Never name a class `.split`: the sections already use it.
- GitHub release downloads are slow and erratic (measured 2026-11-18, same Mac, 50 MB each): GitHub 5.8 MB/s then
  0.12 MB/s; Cloudflare's edge 49 and 54 MB/s. Release assets come from one Azure blob store, not a CDN. The v0.3.0
  Windows setup is 252 MB: the guest's Linux `claude` 92 MB, Electron ~100, microsandbox 31, locales 8, PGlite 5.
  Workers static assets cap a file at 25 MiB, so the builds live in R2 (see `openhut-deploy.md`, Downloads).
- Footer (owner, 2026-11-18): on the page background under a hairline: logo, tagline and © on the left,
  Product / Resources / Community columns, then "MIT licensed" and the GitHub mark.
- No closing band (owner, 2026-11-18, #165): the black night band (stars, moon, sand, "Give your team its first agent
  today") looked out of place as the only dark block and asked for the download twice. The beach card ("Free, open
  source, working in two minutes") is the close: its Download button sits under the three steps (tracked as
  `location: start`), the critter parade walks on its sand (five on phones), and the footer follows.
- Changelog: check every page's inline scripts with `node --check` after editing them: a stray `})` once
  left the changelog's mascots blank.
- The rest of the page follows the app's calm: Inter headings at a few sizes, sentence case, grey pills, hairline
  cards, colour only from faces, brand marks and status dots. Bebas Neue and IBM Plex Mono are gone from the home page
  (the docs and `/brand` still use them). Sections and their substance are unchanged: channels, shape it as you go,
  browser, sealed and scoped, usage and cost.
- No curl on any page (owner, 2026-11-17): the pages sell the app; Linux visitors get the Linux download. `/` still
  serves `install.sh` to curl because the app's "Add a computer" uses it. Old changelog entries keep their wording.
- Never reuse a short generic class across the page and the app copy: the panel's `.sec` once turned `.btn.sec`
  into a column and stacked the GitHub icon over its label.
- How it works (owner, 2026-11-18): the "Sealed and scoped" band is replaced by an architecture section, still
  `id="sealed"`: "One app. Your computers do the work." A laptop drawing (This Mac, a mini app on its screen) and a
  rack server (Linux server), each with its own Agent Runtime: a "Sealed box" per agent, a "Key safe" that holds every
  password and Postgres, joined by a "private network". One Move button carries Ops between them without changing
  the section's height. Its CSS is scoped under `#sealed`; its script lives in the page script and uses the same
  face/ic/lg/talk helpers. The headline breaks after "One app." only above 720px.
- No section snapping any more: the hero is taller than a screen and the wheel handler fought the chat's own scroll.
- Never name a class or id `ad-*`, `ads`, `banner-ad` and the like: ad blockers hide matching elements with cosmetic filters, and the page just shows an empty box. The usage card was `ad-top`/`ad-rows` and vanished for anyone with uBlock; it is `wu-*` now.

- The changelog (`public/changelog.html`, owner 2026-11-18) is highlights only, not a log of every release: one `<article class="item">` per big change, newest first, each with a date, a version pill, a plain headline, one or two lines and a real screenshot in a grey `.shot` (a dialog crop gets `class="dlg"` or `mid`). Fixes, polish and small changes stay out; it doesn't have to map exactly to releases. Its header and footer are the home page's, copied rule for rule (same `.wrap`, 68px `.nav`, links and footer columns), so moving between the two pages shifts nothing; when the home page's header or footer changes, copy it here too. Screenshots are the dev app with `seed-ui.ts` data. In a Chrome window that won't resize, the Chrome tool's `zoom` fails; set `document.documentElement.style.zoom = 1.4`, take a full screenshot with `save_to_disk` and crop it with `sips --cropToHeightWidth h w --cropOffset y x`.

## The beach (owner, 2026-11-15)

- The brand is a cozy beach, as sprinkles only (owner, 2026-11-15, after a full beach brand page and a beach
  sign-in scene were "a little too much"): the home and brand pages get a small sun, a wave under the headline,
  and on home a moon and a sand strip under the crew. The dashboard has no beach (owner removed the panel's sand line,
  2026-11-15). (The dashboard's night-scene sign-in pages went with sign-in, 2026-11-17.)
- The name is always "OpenHut", never all caps. The wordmark is Fredoka 600 in the site, docs and dashboard, because
  Bebas Neue has only capitals. Keep the name out of Bebas headings and uppercase eyebrows.
- (Superseded 2026-12-10 by `decisions/block-hut-logo.md`.) The hut's roof had two scalloped thatch rows.
  Below 24 px the brand page uses a small cut: no thatch lines, dot eyes, a bigger flag.

- OpenHut is open source under MIT (owner, 2026-11-15). The home page links to github.com/openhuthq/openhut in the nav,
  under the hero, beside the closing install command and in the footer; `/brand` has it in the nav.

## The docs (`packages/docs`)

- Fumadocs on TanStack Start, prerendered to static files under `/docs/`, copied from Skyfleet's docs
  (`private/site` there). Search is a static index at `/docs/search.json`.
- Pages are MDX in `content/docs`, ordered by `meta.json`. Frontmatter `icon:` names a mascot in `public/mascots/`
  (the home page's creatures, rendered to SVG), or `logo:<name>` for a brand logo in `public/logos/`. It shows in the
  sidebar and on the same line as the title.
- What the owner wants (2026-11-13, after rejecting two versions): the same branding as the home page (Bebas Neue
  headings, IBM Plex Mono copy, black code bars, screenshots on a grey stage in a black-outlined window), and brief:
  one page per feature, a real dashboard screenshot, three or four one-line steps, nothing else. No overview or
  concepts pages, no flow strips, no coloured icon tiles.
- Screenshots in `public/screenshots/` are the real dashboard with `node scripts/seed-ui.ts` data, retaken 2026-11-13 at 1456x830 (`agent.jpg` on 2026-11-14 at 1456x822)
  (the Chrome tool's full-viewport `zoom` with `save_to_disk`, which leaves the cursor out more often than `screenshot`; a `scale` below 1 saves a small file). `seed-ui.ts` hardcodes port 8787; on another `PORT`, seed from a copy with the port swapped.
- The browser's live view can't be shot locally (the memory sandbox has no browser). On internal, Scout has Browser on: open `/agents/<id>/browser` first (Activity lists only steps made while it's open), then ask Scout in chat to `agent-browser open` a page and `snapshot -i`, which list as Opened and Read the page; a scroll done with `eval` shows the raw word "evaluate". Take over to scroll it yourself, then hand back. The Chrome tool's `zoom` on just the page region saves about 1.5x, close to the 1280x800 stream (2026-11-17).
- (Superseded by the app replica, 2026-11-17.) The home page hero followed Gumloop's (owner, 2026-11-13): a row of mascots, the headline "Build, manage & share
  agents with your team", then one window that mocks the real product (agent list, chat, the agent's instructions and
  skills) with a "Shared with your team" card over its corner. The point is build an agent and share it with your
  team; deploying is a detail. A two-window version (Slack beside a OpenHut panel) was rejected the same day.
- The home page has too many sections (owner, 2026-11-15). Combine them Gumloop-style: one heading, a few big tiles,
- Browser band (owner, 2026-11-17, after Gumloop's "A real browser for every agent"): compact, two columns. On the left, a live window cycles three real stream frames from an agent's browser (`public/browse/`); on the right, the heading, a working Take over toggle and three one-line facts. A two-row bento with a paragraph per tile was too wordy. Rebalanced (owner, 2026-11-17): heading, one line ("Take over when a site needs a login."), the three facts at 14px, then one small grey "Take over"/"Hand back" pill with a muted status beside it. No Driving/Watching card, no black full-width button.
  then a row of small tiles. A small fact (Bring your own Claude) is a tile, never its own section. Setting up from
  Claude or Cursor and self-improving are one story. Proposal (8 bands down to 4): claude.ai/artifact/VKx4ggE5DioFPUZQXAUspk.
- Docs sidebar groups (2026-11-17, the desktop app): Get started (Install, Computers, MCP), Features (Multiple
  agents, Self-improvement), Integrations (Slack, WhatsApp, Telegram, Connections, Claude plan), Manage (Security,
  Upgrade, Uninstall). The docs never show curl: Install is Download, open, first agent, then an optional computer
  added from Settings › Computers over Tailscale SSH.
- Screenshots (2026-11-17): `agent`, `computers`, `models` and `connect` are the desktop app (2360x1520 window shots
  scaled to 1456 wide); `slack`, `whatsapp` and `telegram` are the old dashboard's dialogs cropped to the dialog until
  they're retaken in the app. `.stage img` keeps a narrow shot at its own size. The MCP page has no shot: the dev
  build's commands show a checkout path; take it from the packaged app.

## The brand in the dashboard (`packages/desktop/src/renderer`)

- Owner, 2026-11-13: the dashboard uses the site's brand. Black primary (`--primary` is ink), the hut (`src/hut.svg`,
  the site's file) as logo and favicon, Fredoka 600 for the wordmark, Bebas Neue for display headings, Inter for text. `components/avatar.tsx` is the site's creature generator; creatures breathe and blink.
- Owner, 2026-11-13: **New agent** is a black button that creates "New agent" at once and opens its page at
  `/agents/<id>/name`, where the title is selected to type over. The name is edited in place (a `contenteditable`
  heading, no text box): double-click it or use the pencil shown on hover, Enter or click away saves, Escape cancels.

## Claims the pages must not make (2026-11-18)

- A content review of the home page redesign checked every claim against the code. Don't claim:
  - Routines a person sets up in a form. Since 2026-11-20 agents set up their own (`decisions/openhut-routines.md`): "every morning at 9" and "chase them until they pay" are fine to claim, as the agent's doing; "ping me when they reply" isn't, since routines run on time, not on events.
  - Per-action grants or "asks first". A grant is one agent on one connection, Allowed or Off.
  - Memory notes that show where they came from or when they were used. Notes are plain strings.
  - API keys for models. The options are a Claude plan or a Codex (ChatGPT) plan.
  - Connections moving with an agent. A move carries the agent's channels, chats and home, and grants come back only where the target has the same connection.
  - Email-open tracking.
- The live page's WhatsApp scene ("Send me this every morning at 9") and Telegram scene ("opened the proposal three times", "Ping me if they reply") break these rules. Fix them when the redesign lands.
- Redesign shipped (owner, 2026-11-18; artifact claude.ai/artifact/PaPPU6HwUKxbXFuyJMGWvC). The home page is now: headline "Build, manage & share agents with your team" (the value-led "Give every job on your team an agent that learns it" was tried and reverted by the owner the same day, #169) with "Powered by Hermes Agent" and the Nous girl logo (`public/hermes.svg`, from the hermes-agent repo, linking to it) under the download button, the app replica on a pixel cove (`public/scenes/hero-band.jpg`), "Meet your team where they work", "Agents that browse the web" (window on its own scene), "Where your agents live" (two 4:3 scene cards, Mac and own server), "Free, open source, working in two minutes" (white card on a beach panel; it is also the close, the night band is gone). The architecture section and Usage & cost are gone. On phones the app replica and the channel scenes show their desktop layout scaled down (like capy.ai), never a one-pane phone layout. This supersedes the older section notes above where they disagree. Owner calls so far: keep "Meet your team where they work"; drop the big inline value sentence band; no jobs grid (the hero app already shows agents with different jobs, so it's redundant); no "one week with an agent" timeline story. No "Everything a teammate needs" bento; keep the old "Agents that browse the web" section instead. Visuals: dusk.bot-style pixel-art scenes generated with Codex (`codex exec` with image generation; day island with the hut, night lighthouse, sailboat, beach panorama) behind white cards in "Where your agents live" and the closing "Free, open source" panel. The owner asked for these at full strength (2026-11-18), which overrides "beach as sprinkles only" for this redesign. Every change gets checked at 390 and 360 px phone widths. Later calls (2026-11-18): "Where" is two options (Mac, own server) with Move only as a sentence; the scenes are shown big (4:3); the browser section gets a scene too; the hero app replica sits on a pixel scene (its fit() must subtract the parent padding). A "What teams hand to OpenHut" use-case section was tried and cut the same day as boring (no use-case grid either way). Before that, it followed the hero, after capy.ai use cases, Gumloop use cases and Relevance AI team tabs: team pills that rotate, three live panels per team (question, tool, answer), only real connections. Gotcha: shell heredocs with `$$(` trip Claude Code's removal safety check; write such scripts to a file first.
- Gotcha (2026-11-18): inside a cross-origin iframe (the artifact viewer, any embed), an `IntersectionObserver` with no `root` ignores `rootMargin`, so scroll-story steps fire one step early. Pass `root: document`.
- /stats is gone (owner, 2026-11-25): openhut.dev/stats 404s like any unknown path; the admin page is cloud.openhut.dev/admin. `stats-band.jpg` stays because the admin page loads it. The note below is history.
- /stats (owner, 2026-11-18): variant A "Cove" from the variants artifact (claude.ai/artifact/6W1icAUUz5ioKDJA8zHWoR): `public/scenes/stats-band.jpg` (a pixel village of huts, made with Codex from `hero-band.jpg` so it matches) with "Huts around the world" and four white total tiles over the sky, then a three-column grid of white cards: installs over time, how people run it, new installs per day, messages over time, where they talk (real Slack, WhatsApp and Telegram logos), countries with flags, download presses. All time, public, no password, no intro.

## How OpenHut compares (owner, 2026-11-18)

- A section on the home page, `id="compare"`, between "Where your agents live" and the closing "Free, open source" card. It was a `/compare` page first; the owner moved it to the home page the same day. Nav and footer "Compare" links (home, changelog, stats) go to `/#compare`.
- One compact table: OpenHut (grey column), Hermes Agent ("OpenHut runs on it"), OpenClaw, Grok Bot, Lindy, Gumloop, each with its real logo (`public/compare-logos/`, from each site's favicon; Hermes is `/hermes.svg`). Never name that folder `compare/`: next to a `compare.html` it can shadow the page. Six rows: free and open source, runs on your computer or VPS, a sandbox per agent, keys agents never see, Slack/WhatsApp/Telegram, built for a team.
- Owner calls: very simple; only the most popular competitors (no DuskBot, it isn't a real product; Grok Bot instead of Claude Cowork). Hermes stays, but as what OpenHut builds on: its gaps read "OpenHut adds it" in teal. No "no terminal needed" or "your own plan" rows: nobody cares, and the Claude plan claim is risky in public.
- Claims come from each product's own docs and pricing, checked 2026-11-18. What a hosted product doesn't publish (sandboxing, key handling) is a "?" (Not published), never a guess. Recheck prices before each launch.
- Classes are `cx-*` (the app replica owns the short names). On phones the table swipes, with the labels and the OpenHut column pinned.

- A `/download/<platform>` redirect lives in `site/public/_redirects`, and `src/worker.ts` lists the paths it counts as `app_downloaded`. Change both together, or downloads go uncounted (Windows, 2026-11-18, #210). Any other redirect there (like `/docs/security` → `/security`, #305) still needs the test updated; `_redirects` wins over the built docs pages.

- **Sub-processor wording.** Anything that goes through our relay or cloud (even end-to-end encrypted) likely still makes us a GDPR sub-processor, because the relay sees IP addresses and timing. Say "we can't read your data", not "we're not a sub-processor". Only a customer-run relay earns the second claim (options brief: https://claude.ai/artifact/P3rFWvY6qNCZuk1p1yADQf). Check with a lawyer before it goes on the site.
- "Where your agents live" art (owner, 2026-11-21): the two cards are flat illustrations in the mascot/avatar style (thick black outlines, blush, no pixel art), not scenery, and tell the story: Ops and Support working at a laptop by day; Growth and Support working on a server at night while a closed laptop sleeps. Avatars are drawn as clean round heads, no pale glow or shadow under them. The white status cards over the pictures are gone. Made with Codex image generation, passing the `packages/docs/public/mascots/*.svg` avatars (rendered to PNG) as references. Gotcha: `codex exec -i <img>` treats every following argument as another image, so pipe the prompt on stdin.

## Generated art (owner, 2026-11-21)

- Site header (owner, 2026-11-22): Docs, Changelog, GitHub only. Compare, Security and Brand live in the footer. Change all four pages (index, changelog, security, stats) together.
- Marketing art stays mature and in the site's own look: pixel-art beach scenes behind real product UI, creature faces for colour. Pixar/Disney-style 3D character renders were rejected as "child level". "Disney creativity" means the motion and interaction, not the imagery.
- New pixel scenes that match `public/scenes/` come from the Codex CLI's image tool with the existing scenes attached: `codex exec --skip-git-repo-check -s workspace-write --image=hero-band.jpg --image=where-server.jpg "Generate ONE image… copy it to ./name.png" < /dev/null`. Use `--image=` (with `=`): plain `-i file "prompt"` takes the prompt as a second image path. Without `< /dev/null` it waits on stdin in the background. Ask for an empty centre so a UI card can sit on it. Codex returns a ~1700px PNG on white: resize to the card size with `cwebp -resize`. For a transparent icon, flood-fill the white from the edges (pngjs is in the root node_modules) rather than keying out all white, which punches holes in white shapes like clouds.
- Security page (owner, 2026-11-21, draft: https://claude.ai/artifact/RrgSxAHMMfd6gFaRJBFdiF): the message is "even if we get hacked, your data doesn't", shown with live product components, not promised. The technology names (AES-256-GCM, HPKE, Ed25519, Noise, BIP39, Passkeys, gVisor) get big tiles of their own; plain cards that repeated earlier sections were rejected as redundant. Short sentences, simple words. Never compare the relay to WhatsApp (its end-to-end layer is Signal, not Noise); WireGuard is the honest comparison.
- The site's page CSP (`PAGE_CSP` in `src/worker.ts`) allows scripts only from openhut.dev, so a library from a CDN silently fails. Self-host it under `site/public/vendor/` (the security page loads GSAP 3.12.5 from there). The security page is a single file generated from its artifact draft; its header and footer are copied from `index.html`, so change all three pages together.

## Showing OpenHut Cloud on the site

Easy to get wrong in pictures and copy (caught in review, 2026-11-22):
- The phone never reads cloud data. It is a remote for the Mac through the relay, with no cloud account; on the cloud side it only lets a new Mac in by scanning its code.
- There are no live cursors. Presence is faces on the agent, a name ring on the field being edited ("Alex is editing") and "X is typing".
- Messages between Macs go through the cloud as encrypted records, never Mac to Mac; the agent runs on one computer.
- Don't promise "in seconds" for a new Mac: it needs Google sign-in plus a scan, an admin's 4 words or the kit, then a download.
- "Only your devices can read it" is loose next to teams: Shared agents are readable by teammates' devices. Say "you and your team".
- Removing someone or "Not me" cuts off cloud access; keys don't change unless an admin clicks Reset encryption.
- "Not me" is for your own account's devices; removing a teammate is "Remove", and only admins choose who's in.
- Touch ID needs a passkey added first on an unlocked Mac, macOS 15 or later, and is Mac only; Reset encryption and Make a new kit drop it.
- After a restore, agents come back but don't start on the new Mac by themselves: they still belong to the old Mac until it's removed or someone clicks Run it here. Don't write "and start running".
- The cloud stores content it can't read, but it does see emails, members, device names and timing, so never "only ever sees scrambled text".
- Marketing copy says outcomes, not technicals (owner, 2026-11-22): what the person gets ("waiting on any Mac you sign in to"), never how it works (keys, records, relay). Plainness beats cleverness: "Private, even from us" was rejected as cryptic (owner, 2026-11-22); "End-to-end encrypted. We can't read your data." is fine because people know the phrase. Pictures may show the mechanism without labels; the details live behind "How it works" and "Security" links.
- index.html is one file with the hero's app replica in it: new sections must prefix their classes (e.g. `oc-`), since generic names like `.mac` or `.bubble` collide with the replica's and break the other demo silently.
- Checking the live home page from a script: plain `curl https://openhut.dev/` gets a 302 to `install.sh` (that's what makes `curl openhut.dev | sh` work). Send a browser User-Agent and `Accept: text/html` to get the page, and search the text with tags stripped: headings are split across lines.

## Hero (2026-12-07, openhut#958)

- The headline sits 80–160px from the top (`clamp(80px,10vw,160px)`). For comparison: Tasklet is at ~170px, Linear ~205px, Vercel ~460px. Under 100px on desktop looks cramped.
- The rotating word sits on a `--sun` marker, like Tasklet's highlight.
