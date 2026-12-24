import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { discord, gone, mention } from '../../../../src/server/integrations/discord/discord.ts'
import { db, migrate } from '../../../../src/server/platform/db.ts'
import { seal } from '../../../../src/server/platform/secrets.ts'
import { send } from '../../../../src/plugins/channels/discord-bots.ts'
import type { CardSpec } from '@openhut/common/cards/card.ts'
import { HOME_ORG } from '../../../../src/server/platform/org-scope.ts'
import { addPeople } from '../../people.ts'

const at = (chat: string, thread?: string) => ({ platform: 'discord', chat_id: chat, ...thread && { thread_id: thread }, chat_name: '' })

const TOKEN = 'fake-test-token'
const SEEN = '1234567890123456789'
const HIDDEN = '9876543210987654321'

function fakeDiscord(t: TestContext, { flags = 1 << 18, user = 200 } = {}) {
  const calls: { path: string; auth: string }[] = []
  t.mock.method(globalThis, 'fetch', async (url: string | URL, init?: RequestInit) => {
    const path = new URL(String(url)).pathname.replace('/api/v10', '')
    calls.push({ path, auth: new Headers(init?.headers).get('authorization') ?? '' })
    if (path === '/users/@me') return Response.json(user === 200 ? { id: '1', username: 'ops' } : { message: '401: Unauthorized' }, { status: user })
    if (path === '/applications/@me') return Response.json({ id: '1', flags })
    if (path === `/channels/${SEEN}`) return Response.json({ id: SEEN, name: 'on-call' })
    return Response.json({ message: 'Missing Access' }, { status: 403 })
  })
  return calls
}

test('connecting checks the token as a bot, the Message Content intent, and that the bot sees each channel', async (t) => {
  const calls = fakeDiscord(t)
  assert.equal(await discord.verify({ botToken: TOKEN, channels: [SEEN] }), '@ops')
  assert.deepEqual(calls.map((each) => each.path), ['/users/@me', '/applications/@me', `/channels/${SEEN}`])
  assert.ok(calls.every((each) => each.auth === `Bot ${TOKEN}`))
})

test('a wrong token is refused', async (t) => {
  fakeDiscord(t, { user: 401 })
  await assert.rejects(discord.verify({ botToken: TOKEN, channels: [SEEN] }), /didn't accept the bot token \(HTTP 401\)/)
})

test('a bot without the Message Content intent is refused, since Hermes asks for it and Discord would drop the connection', async (t) => {
  fakeDiscord(t, { flags: 0 })
  await assert.rejects(discord.verify({ botToken: TOKEN, channels: [SEEN] }), /Turn on Message Content Intent/)
})

test('a channel the bot can\'t see asks for an invite', async (t) => {
  fakeDiscord(t, { flags: 1 << 19 })
  await assert.rejects(discord.verify({ botToken: TOKEN, channels: [SEEN, HIDDEN] }), new RegExp(`@ops can't see channel ${HIDDEN}\\. In Discord, open the channel's settings, then Permissions, and add @ops`))
})

test('a public bot is refused, so nobody else can add it to their server', async (t) => {
  t.mock.method(globalThis, 'fetch', async (url: string | URL) => {
    const path = new URL(String(url)).pathname.replace('/api/v10', '')
    if (path === '/users/@me') return Response.json({ id: '1', username: 'ops' })
    return Response.json({ id: '1', flags: 1 << 18, bot_public: true })
  })
  await assert.rejects(discord.verify({ botToken: TOKEN, channels: [] }), /Turn Public Bot off on the Bot page/)
})

test('the invite link carries the bot\'s id and fixed permissions, no secret', () => {
  const id = '1198765432109876543'
  const link = new URL(discord.invite(`${Buffer.from(id).toString('base64')}.GhTq2x.secret-part-of-the-token`))
  assert.equal(link.origin + link.pathname, 'https://discord.com/oauth2/authorize')
  assert.deepEqual(Object.fromEntries(link.searchParams), { client_id: id, permissions: '309304822848', scope: 'bot' })
})

test('channels to pick are the text channels of every server the bot joined, grouped by server', async (t) => {
  const posted: string[] = []
  t.mock.method(globalThis, 'fetch', async (url: string | URL, init?: RequestInit) => {
    const path = new URL(String(url)).pathname.replace('/api/v10', '')
    if (path === '/users/@me/guilds') return Response.json([{ id: 'g1', name: 'Acme HQ' }])
    if (path === '/guilds/g1/channels') return Response.json([{ id: SEEN, name: 'juniper', type: 0 }, { id: '2', name: 'Voice', type: 2 }, { id: '3', name: 'news', type: 5 }])
    if (path === `/channels/${SEEN}/messages` && init?.method === 'POST') { posted.push(String(init.body)); return Response.json({ id: 'm1' }) }
    return Response.json({}, { status: 404 })
  })
  assert.deepEqual((await discord.conversations({ botToken: TOKEN })).map((each) => [each.name, each.group]), [['juniper', 'Acme HQ'], ['news', 'Acme HQ']])
  assert.deepEqual(await discord.greet({ botToken: TOKEN, ids: [SEEN, HIDDEN], discordName: '@Juniper' }), [HIDDEN])
  assert.match(posted[0] ?? '', /Hi, I'm Juniper\. Mention @Juniper and I'll answer in a thread\./)
})

test('private channels are listed with whether the bot can read them, from its roles and the channel\'s overwrites', async (t) => {
  const VIEW = String(1 << 10)
  t.mock.method(globalThis, 'fetch', async (url: string | URL) => {
    const path = new URL(String(url)).pathname.replace('/api/v10', '')
    if (path === '/users/@me/guilds') return Response.json([{ id: 'g1', name: 'Acme HQ' }])
    if (path === '/users/@me') return Response.json({ id: 'bot', username: 'ops' })
    if (path === '/guilds/g1') return Response.json({ id: 'g1', roles: [{ id: 'g1', permissions: VIEW }, { id: 'r-bot', permissions: '0' }, { id: 'r-admin', permissions: String(1 << 3) }] })
    if (path === '/guilds/g1/members/bot') return Response.json({ roles: ['r-bot'] })
    if (path === '/guilds/g1/channels') return Response.json([
      { id: '1', name: 'general', type: 0, permission_overwrites: [] },
      { id: '2', name: 'secret', type: 0, permission_overwrites: [{ id: 'g1', type: 0, allow: '0', deny: VIEW }] },
      { id: '3', name: 'ops-room', type: 0, permission_overwrites: [{ id: 'g1', type: 0, allow: '0', deny: VIEW }, { id: 'r-bot', type: 0, allow: VIEW, deny: '0' }] },
      { id: '4', name: 'by-name', type: 0, permission_overwrites: [{ id: 'g1', type: 0, allow: '0', deny: VIEW }, { id: 'bot', type: 1, allow: VIEW, deny: '0' }] },
      { id: '5', name: 'muted', type: 0, permission_overwrites: [{ id: 'r-bot', type: 0, allow: '0', deny: VIEW }] },
    ])
    return Response.json({}, { status: 404 })
  })
  assert.deepEqual((await discord.conversations({ botToken: TOKEN })).map((each) => [each.name, each.type, each.joined]), [
    ['general', 'public', true], ['secret', 'private', false], ['ops-room', 'private', true], ['by-name', 'private', true], ['muted', 'public', false],
  ])
})

test('a bot with Administrator reads every private channel', async (t) => {
  t.mock.method(globalThis, 'fetch', async (url: string | URL) => {
    const path = new URL(String(url)).pathname.replace('/api/v10', '')
    if (path === '/users/@me/guilds') return Response.json([{ id: 'g1', name: 'Acme HQ' }])
    if (path === '/users/@me') return Response.json({ id: 'bot', username: 'ops' })
    if (path === '/guilds/g1') return Response.json({ id: 'g1', roles: [{ id: 'g1', permissions: '0' }, { id: 'r-admin', permissions: String(1 << 3) }] })
    if (path === '/guilds/g1/members/bot') return Response.json({ roles: ['r-admin'] })
    if (path === '/guilds/g1/channels') return Response.json([{ id: '2', name: 'secret', type: 0, permission_overwrites: [{ id: 'g1', type: 0, allow: '0', deny: String(1 << 10) }] }])
    return Response.json({}, { status: 404 })
  })
  assert.deepEqual((await discord.conversations({ botToken: TOKEN })).map((each) => [each.type, each.joined]), [['private', true]])
})

test('a server member reads as their server nickname, else their display name, else their username', async (t) => {
  const members: Record<string, unknown> = {
    '/guilds/1/members/11': { nick: 'El Nazer (DB)', user: { username: 'elnazer', global_name: 'Nazer', bot: true } },
    '/guilds/1/members/12': { nick: null, user: { username: 'ana', global_name: 'Ana' } },
    '/guilds/1/members/13': { user: { username: 'ben' } },
  }
  t.mock.method(globalThis, 'fetch', async (url: string | URL) => {
    const found = members[new URL(String(url)).pathname.replace('/api/v10', '')]
    return found ? Response.json(found) : Response.json({ message: 'Unknown Member' }, { status: 404 })
  })
  const name = (userId: string) => discord.memberName({ botToken: TOKEN, guildId: '1', userId })
  assert.deepEqual(await Promise.all(['11', '12', '13', '14'].map(name)), ['El Nazer (DB)', 'Ana', 'ben', undefined])
})

test('a channel, thread or message deleted in Discord reads as gone, on our own calls and the chat adapter\'s', async (t) => {
  const posted: string[] = []
  t.mock.method(globalThis, 'fetch', async (url: string | URL, init?: RequestInit) => {
    const path = new URL(String(url)).pathname.replace('/api/v10', '')
    if (init?.method === 'POST') posted.push(path)
    if (path === `/channels/${HIDDEN}`) return Response.json({ message: 'Unknown Channel', code: 10003 }, { status: 404 })
    if (path === `/channels/${SEEN}`) return Response.json({ id: SEEN, guild_id: '1' })
    return Response.json({ message: 'Unknown Message', code: 10008 }, { status: 404 })
  })
  const deleted = await send({ botToken: TOKEN, place: at(HIDDEN), text: 'hi', files: [] }).catch((err: unknown) => err)
  assert.ok(gone(deleted))
  assert.deepEqual(posted, [])
  assert.ok(gone(await send({ botToken: TOKEN, place: at(SEEN), text: 'hi', files: [] }).catch((err: unknown) => err)))
  assert.ok(gone(new Error('Discord API error: 404 {"message": "Unknown Channel", "code": 10003}')))
  assert.ok(gone(JSON.stringify([{ status: 404, error: '{"message": "Unknown Message", "code": 10008}' }])))
  assert.ok(!gone(new Error('Discord API error: 403 {"message": "Missing Access", "code": 50001}')))
})

test('a post into a message that has no thread yet starts one from it, and no post carries link previews', async (t) => {
  const MESSAGE = '1111111111111111111'
  const threads = new Set<string>()
  const posted: { path: string; body: Record<string, unknown> }[] = []
  t.mock.method(globalThis, 'fetch', async (url: string | URL, init?: RequestInit) => {
    const path = new URL(String(url)).pathname.replace('/api/v10', '')
    if (init?.method === 'POST') posted.push({ path, body: JSON.parse(String(init.body)) as Record<string, unknown> })
    if (path === `/channels/${SEEN}/messages/${MESSAGE}/threads`) {
      threads.add(MESSAGE)
      return Response.json({ id: MESSAGE })
    }
    if (path === `/channels/${MESSAGE}`) return threads.has(MESSAGE) ? Response.json({ id: MESSAGE, guild_id: '1', parent_id: SEEN }) : Response.json({ message: 'Unknown Channel', code: 10003 }, { status: 404 })
    if (path === `/channels/${SEEN}`) return Response.json({ id: SEEN, guild_id: '1' })
    if (path.endsWith('/messages')) return Response.json({ id: '2222222222222222222' })
    return Response.json({ message: 'Missing Access' }, { status: 403 })
  })
  const sent = await send({ botToken: TOKEN, place: at(SEEN, MESSAGE), text: 'Replica caught up, closing SRE-380.', files: [] })
  assert.deepEqual(posted.map((each) => each.path), [`/channels/${SEEN}/messages/${MESSAGE}/threads`, `/channels/${MESSAGE}/messages`])
  assert.equal(posted[0]?.body.name, 'Replica caught up, closing SRE-380.')
  assert.equal(posted[1]?.body.flags, 1 << 2)
  assert.equal(sent.url, `https://discord.com/channels/1/${MESSAGE}/2222222222222222222`)
  await send({ botToken: TOKEN, place: at(SEEN, MESSAGE), text: 'And green again.', files: [] })
  assert.equal(posted.filter((each) => each.path.endsWith('/threads')).length, 1)
})

test('a bot\'s name after @ becomes a real tag of its bot, the longest name first, and nothing else is tagged', () => {
  const targets = [{ name: 'CI', id: '11' }, { name: 'CI Fixer', id: '22' }]
  assert.deepEqual(mention({ text: '@CI Fixer, can you look? @ci too. @CIA and @Mo stay. @everyone', targets }), { text: '<@22>, can you look? <@11> too. @CIA and @Mo stay. @everyone', users: ['22', '11'] })
  assert.deepEqual(mention({ text: 'Thanks @Mo', targets }), { text: 'Thanks @Mo', users: [] })
})

test('a post tags only bots of bots in the same org that are in the server, and lets only those ping', async (t) => {
  const tokenOf = (id: string) => `${Buffer.from(id).toString('base64')}.GhTq2x.secret`
  const [ME, FIXER, OUTSIDER, ABSENT] = ['3000000000000000001', '3000000000000000002', '3000000000000000003', '3000000000000000004']
  await migrate()
  await addPeople({ id: 'usr_mention1', email: 'mention@example.com', role: 'owner', removed_at: null })
  const bots = [['ag_mention1', 'Planner', HOME_ORG, ME], ['ag_mention2', 'CI Fixer', HOME_ORG, FIXER], ['ag_mention3', 'Outsider', 'org_b', OUTSIDER], ['ag_mention4', 'Absent', HOME_ORG, ABSENT]]
  for (const [index, [id, name, org, tokenSeed]] of bots.entries()) {
    await db.insertInto('agent').values({ id, name, org_id: org, owner_id: 'usr_mention1', instructions: '#', model: 'sonnet', net: 60 + index, channel_key: seal('k'.repeat(48)) }).execute()
    await db.insertInto('channel').values({ id: `ch_${id}`, org_id: org, agent_id: id, kind: 'discord', status: 'connected', account: null, owner_address: '', open: false, allowed: SEEN, secrets: seal(JSON.stringify({ botToken: tokenOf(tokenSeed) })) }).execute()
  }
  const posted: Record<string, unknown>[] = []
  t.mock.method(globalThis, 'fetch', async (url: string | URL, init?: RequestInit) => {
    const path = new URL(String(url)).pathname.replace('/api/v10', '')
    if (path === `/channels/${SEEN}`) return Response.json({ id: SEEN, guild_id: 'g1' })
    if (path.startsWith('/guilds/g1/members/')) return path.endsWith(ABSENT) ? Response.json({ message: 'Unknown Member', code: 10007 }, { status: 404 }) : Response.json({ user: { id: path.split('/').pop() } })
    if (path === `/channels/${SEEN}/messages`) { posted.push(JSON.parse(String(init?.body)) as Record<string, unknown>); return Response.json({ id: 'm1' }) }
    return Response.json({ message: 'Missing Access' }, { status: 403 })
  })
  await send({ botToken: tokenOf(ME), place: at(SEEN), text: '@CI Fixer please fix it. cc @Outsider @Absent @Planner @Mo', files: [] })
  assert.equal(posted[0]?.content, `<@${FIXER}> please fix it. cc @Outsider @Absent @Planner @Mo`)
  assert.deepEqual(posted[0]?.allowed_mentions, { parse: [], users: [FIXER] })
})

test('a card is its own message through the chat adapter, with real buttons, a link for a connect request, and no pings; a text post tags roles by exact name and people only through their linked Discord account; only those ping', async (t) => {
  const tokenOf = (id: string) => `${Buffer.from(id).toString('base64')}.GhTq2x.secret`
  const [ME] = ['3000000000000000001']
  await migrate()
  const posted: Record<string, unknown>[] = []
  t.mock.method(globalThis, 'fetch', async (url: string | URL, init?: RequestInit) => {
    const { pathname } = new URL(String(url))
    const path = pathname.replace('/api/v10', '')
    if (path === `/channels/${SEEN}`) return Response.json({ id: SEEN, guild_id: 'g1' })
    if (path === '/guilds/g1/roles') return Response.json([{ id: 'r1', name: 'On-call' }])
    if (path === '/guilds/g1/members/search') return Response.json([{ nick: 'Ziyad', user: { id: '4000000000000000009', username: 'ziyad' } }])
    if (path.startsWith('/guilds/g1/members/')) return Response.json({ user: { id: path.split('/').pop() } })
    if (path === `/channels/${SEEN}/messages`) { posted.push(JSON.parse(String(init?.body)) as Record<string, unknown>); return Response.json({ id: `m${posted.length}` }) }
    return Response.json({ message: 'Missing Access' }, { status: 403 })
  })
  const card: CardSpec = { root: 'card', elements: {
    card: { type: 'Card', props: { title: 'Morning digest', status: 'needs_you', brand: 'github' }, children: ['f', 'chart', 'link', 'acts'] },
    f: { type: 'Fields', props: {}, children: ['v'] },
    v: { type: 'Field', props: { label: 'Needs you', value: '@Mo OK the fix.' } },
    chart: { type: 'Chart', props: { title: 'Runs', labels: ['Mon', 'Tue'], values: [3, 5] } },
    link: { type: 'Connect', props: { title: 'Connect GitHub', url: 'https://example.com/connect' } },
    acts: { type: 'Actions', props: {}, children: ['ok', 'logs'] },
    ok: { type: 'Button', props: { id: 'ok', label: 'Approve' } },
    logs: { type: 'LinkButton', props: { label: 'Logs', url: 'https://ci.example.com/1' } },
  } }
  const sent = await send({ botToken: tokenOf(ME), place: at(SEEN), text: 'Here is today.', card, files: [] })
  assert.equal(sent.messageId, 'm1')
  assert.deepEqual(posted[0], { content: 'Here is today.', allowed_mentions: { parse: [] }, flags: 1 << 2 })
  assert.deepEqual(posted[1]?.allowed_mentions, { parse: [] })
  const shown = JSON.stringify(posted[1])
  for (const each of ['Morning digest', 'Needs you', 'Approve', 'https://ci.example.com/1', 'Connect GitHub', 'https://example.com/connect', 'Mon']) assert.ok(shown.includes(each), each)
  posted.length = 0
  await addPeople([{ id: 'usr_link1', email: 'mo@example.com', role: 'member', name: 'Mo AbuAboud' }, { id: 'usr_link2', email: 'hazem@example.com', role: 'member', name: 'Hazem Adel' }, { id: 'usr_link3', email: 'hana@example.com', role: 'member', name: 'Hazem Two' }, { id: 'usr_link4', email: 'gone@example.com', role: 'member', name: 'Gone', removed_at: new Date() }])
  await db.insertInto('chat_identity').values([{ platform: 'discord', user_id: '4000000000000000001', member_id: 'usr_link1' }, { platform: 'discord', user_id: '4000000000000000002', member_id: 'usr_link2' }, { platform: 'discord', user_id: '4000000000000000003', member_id: 'usr_link3' }, { platform: 'discord', user_id: '4000000000000000004', member_id: 'usr_link4' }, { platform: 'slack', user_id: 'U1', member_id: 'usr_link2' }]).execute()
  await send({ botToken: tokenOf(ME), place: at(SEEN), files: [], text: '@Mo please OK the fix, @Hazem Adel review it. @On-call watch it. @Hazem, @Ziyad, @Gone, @Mona, @everyone and @here stay text. mo@example.com too.' })
  assert.deepEqual(posted, [{ content: '<@4000000000000000001> please OK the fix, <@4000000000000000002> review it. <@&r1> watch it. @Hazem, @Ziyad, @Gone, @Mona, @everyone and @here stay text. mo@example.com too.', allowed_mentions: { parse: [], users: ['4000000000000000002', '4000000000000000001'], roles: ['r1'] }, flags: 1 << 2 }])
})

test('a MEDIA: screenshot in the Hermes cache folder uploads too; a path outside home and cache stays as text', async (t) => {
  const { mediaIn } = await import('../../../../src/plugins/channels/channel-service.ts')
  const { bot } = await import('../../../../src/core/bot.ts')
  const asked: unknown[] = []
  t.mock.method(bot.content, 'read', async (_id: string, ref: unknown) => { asked.push(ref); return Buffer.from('jpg') })
  const media = await mediaIn({ botId: 'ag_x', text: 'Shots:\nMEDIA:/opt/data/cache/scratch/prshots/desk-top.jpg\nMEDIA:/opt/data/cache/../config.yaml\nMEDIA:/etc/passwd' })
  assert.deepEqual(asked, [{ kind: 'cache', name: 'scratch/prshots/desk-top.jpg' }])
  assert.deepEqual(media.files.map((file) => file.filename), ['desk-top.jpg'])
  assert.equal(media.text, 'Shots:\n\nMEDIA:/opt/data/cache/../config.yaml\nMEDIA:/etc/passwd')
})

test('a bot\'s MEDIA: image goes up as a Discord attachment after the text, not as the raw line', async (t) => {
  const { mediaIn } = await import('../../../../src/plugins/channels/channel-service.ts')
  const { bot } = await import('../../../../src/core/bot.ts')
  t.mock.method(bot.content, 'read', async (_id: string, ref: { name: string }) => ref.name === 'changelog.jpg' ? Buffer.from('jpg') : null)
  const media = await mediaIn({ botId: 'ag_x', text: 'Here is the preview.\n\nMEDIA:/opt/data/home/changelog.jpg\n\nMEDIA:/opt/data/home/gone.png\n\nThoughts?' })
  assert.equal(media.text, 'Here is the preview.\n\nMEDIA:/opt/data/home/gone.png\n\nThoughts?', 'a file that can\'t be read stays as its line')
  assert.deepEqual(media.files.map((file) => file.filename), ['changelog.jpg'])
  const posted: { body: unknown }[] = []
  t.mock.method(globalThis, 'fetch', async (url: string | URL, init?: RequestInit) => {
    const path = new URL(String(url)).pathname.replace('/api/v10', '')
    if (init?.method === 'POST') posted.push({ body: init.body })
    if (path === `/channels/${SEEN}`) return Response.json({ id: SEEN, guild_id: '1' })
    return Response.json({ id: `m${posted.length}` })
  })
  await send({ botToken: TOKEN, place: at(SEEN), text: media.text, files: media.files })
  assert.equal(posted.length, 2)
  const form = posted[1]?.body as FormData
  assert.ok(form instanceof FormData)
  assert.equal(await (form.get('files[0]') as Blob).text(), 'jpg')
})
