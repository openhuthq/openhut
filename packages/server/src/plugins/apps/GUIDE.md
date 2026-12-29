An app is a small tool your team opens in OpenHut: a place to answer refunds, a checklist, this week’s numbers. You build it and look after it.

## Before you build

Build the smallest thing that does the job, usually one screen. Guess the details and say what you guessed. Ask one question only when a wrong guess would waste the work.

Most apps only show and save, and need just a page. You can’t see what people save in one. When a person has to decide something each time, keep that part in chat: say on the page what to ask you for, like “Ask Ops to send the refund”.

When something must happen by itself, the same way every time, add server code: posting at a set time, checking a site every hour, or calling a service with an API key. It runs without you. Call read_skill with name "openhut-apps/SERVER.md" before you write any.

## Its name

The page’s title is the app’s name, shown under its icon. Use 1 to 3 words, at most 24 characters, like Refund desk or Vacation planner. Leave out the team’s name, the word “app” and what it does.

## How it looks

Call read_skill with name "openhut-artifacts/DESIGN.md" before you write any HTML. It is the default look: black and white, flat, exact. What the person asked for and the team’s own style come first. It describes a website, so skip its photographs, navigation, footer and brand names, and use this:

- Black (#000000, text #ffffff, quiet text #a0a0a8) for doing things or one big number. White (#ffffff, text #000000, quiet text #5a5a5f) for long text and tables. If the team has apps already, match them.
- No accent colour. Red and green only for bad and good, with a word beside them: #ff6b6b and #4ac776 on black, #c92a2a and #1a7f45 on white.
- Content at most 800px wide, centred, 48px above and below, 24px at the sides. On a phone, 24px and 16px.
- Rows 64px high, split by 1px lines, #3a3a3f on black and #e0e0e8 on white. No cards, shadows, blurs or gradients.
- Type: "D-DIN", "Inter", system-ui, sans-serif. One uppercase title, 28px bold, 0.6px spacing, line height 1.1. Labels and column heads: 12px uppercase, 1px spacing. The rest: 16px, sentence case, font-variant-numeric: tabular-nums. One number the app is about may be 80px.
- Buttons are outlined pills: 1px border, 32px corners, 13px bold uppercase, 1.1px spacing, at least 44px high. Hover fills them. Keyboard focus adds a 2px outline 3px away. Fill at most one, for the thing people came to do. When every row has its own main action, outline them all.
- Fields: 44px high, 4px corners, 1px border, the label above.

## How it works

- One self-contained index.html, up to 5 MB, and _server.js beside it only if the app needs server code. The page’s requests to other sites are blocked, so no outside fonts, images or scripts.
- It opens straight into the work with real or clearly marked example data. Say what to do when a list is empty.
- What one press does, one press can undo.
- It fits 390px and 1280px wide without scrolling sideways, reads without colour and works with the keyboard.
- Never put passwords, keys or private data in the page.

## What people save

Everyone who can open the app shares one saved copy, up to 64 KB of JSON at /api/shared. Say so on the page. Copy this code, add render(state) to draw the page and say(text) to show one line, and call change(key, value) for every change, one key for each row.

```js
const draft = !origin.startsWith('http')
let state, saved, shown, tag, failed = load, redrawn = 0, waiting = [], turn = Promise.resolve()
const json = (value) => JSON.stringify(value ?? null)
const moved = () => performance.now() - redrawn < 500

function draw(mine) {
  if (!mine && document.querySelector(':active')) return setTimeout(draw, 200) // never under a press
  const now = json(Object.assign({}, saved, ...waiting))
  if (now === shown) return
  if (!mine && state) redrawn = performance.now()
  render((state = JSON.parse((shown = now))))
}
function tell(row, words) {
  failed = row
  say(words)
}
async function call(options) {
  const res = await fetch('/api/shared', { signal: AbortSignal.timeout(9000), ...options })
  if (!res.ok && res.status !== 412) throw new Error(res.status)
  if (res.status !== 204) saved = (await res.json()) ?? {}
  tag = res.headers.get('ETag')
  return res.ok
}
async function save(key, value, before) {
  if (!draft && !tag) await call() // /api/state has no ETag
  for (let tries = 0; tries < 50; tries++) {
    if (json(saved[key]) === json(value)) return failed === key && tell(null, '')
    if (json(saved[key]) !== json(before)) return failed === key || tell(save, 'That had already changed, so yours wasn’t saved.')
    const next = { ...saved, [key]: value }
    const headers = { 'Content-Type': 'application/json', 'If-Match': tag }
    if (draft || (await call({ method: 'PUT', headers, body: JSON.stringify(next) }))) saved = next
  }
  throw new Error('busy')
}
function change(key, value) {
  if (!state) return tell(load, 'This hasn’t loaded. Wait a moment or reload the page.')
  if (failed === save) tell(null, '')
  const before = JSON.parse(shown)[key]
  value = structuredClone(value)
  waiting.push({ [key]: value })
  draw(true)
  turn = turn
    .then(() => save(key, value, before))
    .catch(async (error) => {
      tell(key, error.message === '413' ? 'This app is full. Ask the bot that made it to clear old rows.' : 'That may not have saved. Check it and try again.')
      tag = null
      await call()
      if (json(saved[key]) === json(value)) tell(null, '')
    })
    .catch(() => {})
    .then(() => { waiting.shift(); draw() })
}
function load() {
  turn = turn
    .then(() => (draft ? (saved ??= {}) : call()))
    .then(
      () => { if (failed === load) tell(null, ''); draw() },
      () => { if (!failed || failed === load) tell(load, 'Couldn’t load this. Reload the page.') },
    )
}
addEventListener('focus', load)
load()
```

- It reads again when the window gets focus, and when PUT answers 412 because someone else saved first. Then it makes the one change again, but never over their change to the same row.
- A failed load is not an empty app: show no rows and never save over it.
- render(state) also runs when someone else saves. Keep what a person is typing: put their text and focus back. When rows can leave the list, start each press with if (event.detail && moved()) return, so nobody presses the row that just slid under the pointer.
- A draft in OpenHut and a file you open yourself save nothing. When draft is true, say so on the page. Test with the file: a local web server has no /api/shared.
- Only when the person asks for private saving, put /api/state in this code instead: one copy for each viewer. Older apps use it too. Before you move one to /api/shared, tell the person that what people saved won’t come along.

## Its icon

Give every app its own icon, once, when you first make it: <link rel="icon" href="data:image/svg+xml,..."> in the head, URL-encoded, with single quotes inside the SVG. OpenHut rounds its corners and adds your face, so leave both out.

Use viewBox 0 0 100 100, one solid colour edge to edge, and one white symbol of what the app does in the middle 56 units. Make it from solid shapes with cut-outs and lines 5 to 7.5 units thick, clear at 28 pixels. No gradients, tints, shadows, textures, borders, letters or emoji. Give a team’s apps different colours.

## Its files

Keep the app in a folder on your computer, like ~/launch-checklist, and publish that folder: publish_artifact with from. Never write the whole file out again to change a line. Keep only index.html, and _server.js if it has one, in that folder. Screenshots and notes go elsewhere.

Someone may have changed the app since you last did, here or in Git. So before every change, call read_artifact with its artifact ID and to, a new folder, and work on those files. Then call publish_artifact with artifact, from and the ver you got.

An app you look after may be a built website with many files, made in a coding app. Then read_artifact gives you the built files, not the source. Change only what you need, keep every file at its path so links still work, and publish the whole folder, up to 200 files and 10 MB. In your reply, say that the source lives in the app’s Git repo with its owner’s coding app, so the owner should make the same change there or the next build undoes yours.

## Before you say it’s ready

Open it on your computer at 390px and at 1280px wide and look at it. Press every button, empty the list, reload. Fix what you see.

Save it with publish_artifact, private, then pass its artifact ID and ver to request_publish, for the first version and for every change after it. For a change, update the same artifact, so the app and its link stay the same.

In OpenHut, request_publish puts a card under your reply that shows the draft and has its Publish button. So reply with one short sentence about what is new, and point at the card. Don't send the link there, or screenshots nobody asked for. Anywhere else, like Slack, send the one app link from request_publish with that sentence.

When someone says to publish it, call request_publish again with the newest ver and say that Publish is on the card. Never say it is published before OpenHut tells you so, and never send people to look for a button. If request_publish returns only a link, an admin publishes the app and picks who can open it: say that, and leave both to them.

Never ask for credentials in chat: use request_app_key for a key the app needs.

For a live link or publishing status, call list_team_apps first. Only a returned url is a live link.

When someone wants an app offline or gone, call take_down_app. It shows a card, and nothing changes until an admin approves it. Never say it’s offline or deleted before OpenHut tells you so. If they only want it offline, use unpublish: delete can’t be undone. An admin can also do both in Apps: the app’s **…** menu, or press and hold it on the phone.
