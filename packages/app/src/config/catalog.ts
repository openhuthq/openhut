import type { Connection, ConnectionKind } from '@openhut/common/connections/connection.ts'
import type { BrandName } from '@/components/brand-icons'

export type CatalogName = ConnectionKind
export type Integration = { name: CatalogName; title: string; blurb: string; gets: string[]; safe: string[]; short: string; safeLine: string; warn?: string; eta: string }

const SIGNED_IN = (service: string) => [
  `Agents act as the person who signs in, with their ${service} access.`,
  'Only agents you pick can use it.',
  'Your sign-in is stored safely on this computer and refreshed for you.',
]

export const SHELVES: { shelf: string; items: Integration[] }[] = [
  { shelf: 'Data', items: [
    {
      name: 'postgres', short: 'Read-only database access', safeLine: 'Read-only. Agents never see the connection string.', eta: '2 minutes', title: 'Postgres', blurb: 'Read-only access to a Postgres database.',
      gets: ['tables: every table and its columns', 'query: one read-only SELECT, 15 s and 1000 rows at most', 'explain: a query\'s plan, without running it'],
      safe: ['Every query runs in a read-only transaction.', 'Superusers and roles that can run programs are refused.', 'Agents never see the connection string.'],
    },
    {
      name: 'clickhouse', short: 'Read-only database access', safeLine: 'Read-only. Agents never see the password.', eta: '2 minutes', title: 'ClickHouse', blurb: 'Read-only access to a ClickHouse database, like the one that holds your logs.',
      gets: ['databases and tables: what is there, with row counts', 'describe: a table\'s columns and types', 'query: one read-only SELECT, 15 s and 1000 rows at most'],
      safe: ['Every query runs in ClickHouse\'s read-only mode, so nothing can change.', 'Agents never see the address or the password.'],
    },
    {
      name: 'betterstack', short: 'Search your logs', safeLine: 'Read-only. Agents never see the token.', eta: '1 minute', title: 'Better Stack', blurb: 'Search and query your logs in Better Stack Telemetry.',
      gets: ['sources: every log source', 'search: log lines that contain some text, in a time range', 'query: one read-only SQL query over a source, 1000 rows at most'],
      safe: ['Agents only read logs. Nothing changes in Better Stack.', 'The token is stored safely on this computer and never shown again.'],
    },
    {
      name: 'convex', short: 'Tables, functions and logs', safeLine: 'The deploy key is stored safely on this computer.', warn: 'Running functions can change data. Let only agents you trust with writes use it.', eta: '1 minute', title: 'Convex', blurb: 'Convex’s official MCP server for one deployment, through its deploy key.',
      gets: ['tables and data: the schema and pages of documents', 'functionSpec and run: every function, and calling one', 'runOneoffQuery: a read-only query you write', 'logs: recent runs, console lines and errors', 'Whatever else Convex adds to its MCP server'],
      safe: ['run can change data: let only agents you trust with writes use it.', 'Environment-variable tools are off, so agents never see the deployment’s secrets.', 'The server runs on this computer; the deploy key is stored safely here and never shown again.'],
    },
    {
      name: 'posthog', short: 'Insights, events and flags', safeLine: 'Agents act as you.', eta: 'One approval', title: 'PostHog', blurb: 'Events, insights and feature flags, with your sign-in.',
      gets: ['Insights, trends and funnels', 'HogQL queries over your events', 'Feature flags and experiments', 'Error tracking issues', 'Whatever else PostHog adds to its MCP server'],
      safe: SIGNED_IN('PostHog'),
    },
  ] },
  { shelf: 'Work', items: [
    {
      name: 'linear', short: 'Issues and projects', safeLine: 'Agents act as you.', eta: 'One approval', title: 'Linear', blurb: 'Search, read and file issues as the person who connects.',
      gets: ['Search and read issues, projects and cycles', 'File issues, update them and comment', 'Read documents, teams and people'],
      safe: SIGNED_IN('Linear'),
    },
    {
      name: 'composio', short: 'X, Notion, HubSpot and hundreds more', safeLine: 'Agents act as you, in the apps you connect in Composio.', warn: 'Agents can post, send and change things in every app you connect in Composio, so connect only the ones they need. Composio’s sign-in page calls OpenHut unverified; that’s expected, so click Allow.', eta: 'One approval', title: 'Composio', blurb: 'One sign-in for X (Twitter), Notion, HubSpot, Reddit and hundreds more apps, through Composio Connect.',
      gets: ['Search Composio’s apps and their actions', 'Run an action, like posting on X or adding a Notion page', 'A sign-in link when an app isn’t connected in Composio yet'],
      safe: SIGNED_IN('Composio'),
    },
    {
      name: 'github', short: 'Code, commits and pull requests', safeLine: 'The bot reaches only the repositories you install it on.', warn: 'Agents can push commits and open pull requests in the repositories you pick, and clone them.', eta: 'One approval', title: 'GitHub', blurb: 'This server’s own GitHub App: agents commit and open pull requests as its bot.',
      gets: ['Read files, commits and branches', 'Create branches, commit files and open pull requests, as the bot', 'Search code, read and file issues, review pull requests', 'Read code and push branches from the agent’s terminal, through OpenHut, which adds the key', "Whatever else GitHub adds to its MCP server"],
      safe: ['The bot is this server’s own GitHub App, set up once by an admin: it reaches only the repositories it is installed on.', 'Agents never see its private key or a token: git goes through OpenHut, which adds it.', 'Commits show as the bot, not as a person.'],
    },
    {
      name: 'excalidraw', short: 'Diagrams shared as a link', safeLine: 'Drawings live on excalidraw.com. Anyone with the link can open them.', eta: 'One click', title: 'Excalidraw', blurb: 'Excalidraw’s official MCP server: agents draw a diagram and send a link that opens it. No account or key.',
      gets: ['read_me: how to draw a hand-drawn diagram', 'export_to_excalidraw: a link that opens it on excalidraw.com, where people can edit it'],
      safe: ['Anyone with the link can open the drawing, so leave secrets out.', 'There is no account or key to leak.'],
    },
    {
      name: 'gmail', short: 'Mail, labels and drafts', safeLine: 'No tool sends mail. Agents leave drafts for you.', eta: 'One approval', title: 'Gmail', blurb: 'Search, read, label and draft mail.',
      gets: ['search_threads, get_thread and get_message', 'Labels: list, create, apply and remove', 'Drafts: create and read', 'Trash and spam, never a permanent delete'],
      safe: ['No tool sends mail: agents leave drafts for you.', ...SIGNED_IN('Google')],
    },
    {
      name: 'drive', short: 'Files and folders', safeLine: 'Agents can change only files they created.', eta: 'One approval', title: 'Google Drive', blurb: 'Search, read and create files as the person who connects.',
      gets: ['search_files and list_recent_files', 'read_file_content and download_file_content', 'create_file and copy_file', 'File metadata and permissions'],
      safe: ['Agents can only change files they created.', ...SIGNED_IN('Google')],
    },
    {
      name: 'google', short: 'Docs, Sheets, Slides and Calendar', safeLine: 'Agents act as you.', eta: 'One approval', title: 'Google Workspace', blurb: 'Docs, Sheets, Slides and Calendar.',
      gets: ['Docs: read_doc and update_doc', 'Sheets: get_values, update_values and update_formulas', 'Slides: read_presentation and update_presentation', 'Calendar: list_events, suggest_time and create_event'],
      safe: SIGNED_IN('Google'),
    },
    {
      name: 'google_chat', short: 'Spaces and messages', safeLine: 'Agents act as you.', eta: 'One approval', title: 'Google Chat', blurb: 'Read spaces and messages and post as you.',
      gets: ['Search and read spaces, members and messages', 'Post messages as the person who connects'],
      safe: SIGNED_IN('Google'),
    },
    {
      name: 'google_contacts', short: 'Contacts and directory', safeLine: 'Read-only.', eta: 'One approval', title: 'Google Contacts', blurb: "Look people up in your contacts and your organization’s directory.",
      gets: ['Search contacts and the directory', 'Read profiles: names, emails and phone numbers'],
      safe: ['Read-only: agents can’t add or change contacts.', ...SIGNED_IN('Google')],
    },
  ] },
  { shelf: 'Any MCP', items: [
    {
      name: 'mcp', short: 'Any remote MCP server', safeLine: 'Calls leave from this computer, never from agents.', eta: '1 minute', title: 'Custom MCP', blurb: 'Any remote MCP server: a URL plus a header or OAuth. Shared and granted like the rest.',
      gets: ['Every tool the server lists, named mcp_<tool>', 'Described to agents by the server itself'],
      safe: ['Calls leave from this computer, never from the agents.', 'Loopback, link-local and agent addresses are refused.', 'Headers and tokens are sealed on this server.'],
    },
  ] },
]

export const INTEGRATIONS = SHELVES.flatMap((shelf) => shelf.items)

export function integration(name: string): Integration | undefined {
  return INTEGRATIONS.find((each) => each.name === name)
}

export function titleOf(kind: CatalogName): string {
  return integration(kind)?.title ?? kind
}

export function uniqueName({ title, taken }: { title: string; taken: string[] }) {
  if (!taken.includes(title)) return title
  let n = 2
  while (taken.includes(`${title} ${n}`)) n += 1
  return `${title} ${n}`
}

export type AppRow = { key: string; brand: BrandName; title: string; note: string; item?: Integration; connection?: Connection; href?: string }

export function appRows({ items, connections }: { items: Integration[]; connections: Connection[] }): AppRow[] {
  const rows = [
    ...items.filter((item) => item.name === 'mcp' || !connections.some((connection) => connection.kind === item.name)).map((item) => ({ key: item.name, brand: item.name, title: item.title, note: item.short, item })),
    ...connections.map((connection) => ({ key: connection.id, brand: connectionBrand(connection), title: connection.name, note: kindNote(connection), connection, href: `/connections/${connection.id}` })),
  ]
  return byName(rows, (row) => row.title)
}

export function byName<T>(list: T[], name: (each: T) => string): T[] {
  return [...list].sort((a, b) => name(a).localeCompare(name(b), undefined, { sensitivity: 'base' }))
}

export function kindNote(connection: Pick<Connection, 'kind' | 'name' | 'account'>): string {
  const branded = connection.kind === 'mcp' && connectionBrand(connection) !== 'mcp'
  return [branded ? '' : titleOf(connection.kind), connection.account].filter(Boolean).join(' · ')
}

export function chipMarks<T extends string>(kinds: T[]): { shown: T[]; more: number } {
  const unique = [...new Set(kinds)]
  return { shown: unique.slice(0, 3), more: Math.max(0, unique.length - 3) }
}

const BRANDED_HOSTS: { brand: BrandName; domain: string }[] = [
  { brand: 'digitalocean', domain: 'digitalocean.com' },
  { brand: 'cloudflare', domain: 'cloudflare.com' },
  { brand: 'linear', domain: 'linear.app' },
  { brand: 'slack', domain: 'slack.com' },
]

export function connectionBrand(connection: Pick<Connection, 'kind' | 'account'> & { name?: string }): BrandName {
  if (connection.kind !== 'mcp') return connection.kind
  const host = connection.account.split(' · ')[0] ?? ''
  const named = connection.name?.toLowerCase().replace(/[^a-z]/g, '')
  return BRANDED_HOSTS.find(({ brand, domain }) => host === domain || host.endsWith(`.${domain}`) || named === brand)?.brand ?? 'mcp'
}
