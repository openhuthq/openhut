It exports one class, App. There is one copy of it, and it keeps its own small SQLite database and sets an alarm for the next thing to do. The page calls it at /api/app/..., and it gets the path after that. This is a whole one:

```js
import { DurableObject } from 'cloudflare:workers'

export class App extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env)
    ctx.blockConcurrencyWhile(async () => {
      ctx.storage.sql.exec("CREATE TABLE IF NOT EXISTS item (id TEXT PRIMARY KEY, text TEXT NOT NULL, at INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'waiting')")
      await this.plan()
    })
  }

  async plan() {
    const [next] = this.ctx.storage.sql.exec("SELECT min(at) AS at FROM item WHERE status = 'waiting'")
    if (next.at) await this.ctx.storage.setAlarm(Math.max(next.at, Date.now() + 1000))
    else await this.ctx.storage.deleteAlarm()
  }

  async fetch(request) {
    const { pathname } = new URL(request.url)
    if (pathname !== '/items') return new Response('Not found', { status: 404 })
    if (request.method === 'GET') return Response.json([...this.ctx.storage.sql.exec('SELECT * FROM item ORDER BY at')])
    const { text, at } = await request.json()
    if (typeof text !== 'string' || !text.trim() || !Number.isFinite(at)) return Response.json({ error: 'Send text and at, in milliseconds.' }, { status: 400 })
    const id = crypto.randomUUID()
    this.ctx.storage.sql.exec('INSERT INTO item (id, text, at) VALUES (?, ?, ?)', id, text, at)
    await this.plan()
    return Response.json({ id })
  }

  async alarm() {
    for (;;) {
      const [item] = this.ctx.storage.sql.exec("UPDATE item SET status = 'sending' WHERE id = (SELECT id FROM item WHERE status = 'waiting' AND at <= ? ORDER BY at LIMIT 1) RETURNING *", Date.now())
      if (!item) break
      await this.ctx.storage.sync()
      const sent = await fetch('https://api.example.com/send', { method: 'POST', headers: { Authorization: 'Bearer ' + this.env.EXAMPLE_KEY }, body: item.text }).catch(() => undefined)
      this.ctx.storage.sql.exec('UPDATE item SET status = ? WHERE id = ?', sent ? (sent.ok ? 'sent' : 'failed') : 'check', item.id)
    }
    await this.plan()
  }
}
```

- An alarm can run twice after a crash, and people can change things while it waits for another site. So take one item at a time and save that you’re about to send it before you do, as above. An item left at “sending” or “check” may or may not have gone out: show it to a person, and never send it again by yourself.
- Set the alarm again in the constructor, as above. Taking an app offline uses the old alarm up.
- A draft in OpenHut has no server of its own. It reads the live app’s data with GET, only for an admin or the owner of the app’s bot, and saves nothing, and before the first publish it has nothing to read. So when a GET answers 409, show clearly marked example data, never an error.
- X-OpenHut-Viewer says who is asking: the person’s email, or bot (you, or a draft). OpenHut checked it, so nothing else on the page needs a sign-in.
- Change things only on POST, PUT, PATCH or DELETE, never on GET. Check everything you’re sent.
- Keys come from this.env, like this.env.EXAMPLE_KEY. Never return one, write it in an error or put it in the file.
- Show failures on the page with what to do next. Nobody reads logs.
- Only import from cloudflare:, and bundle anything else into the file. No sockets, files or other storage.
- Data stays through updates, so add columns, and never drop a table people use.
