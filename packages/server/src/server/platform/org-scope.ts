import { AsyncLocalStorage } from 'node:async_hooks'
import type { IncomingMessage } from 'node:http'
import type { FastifyInstance } from 'fastify'
import {
  AliasNode, BinaryOperationNode, ColumnNode, IdentifierNode, JoinNode, OnConflictNode, OperationNodeTransformer, OperatorNode, QueryNode, ReferenceNode, TableNode,
  ValueListNode, ValueNode, ValuesNode, type DeleteQueryNode, type InsertQueryNode, type KyselyPlugin, type OperationNode, type PluginTransformQueryArgs,
  type PluginTransformResultArgs, type QueryResult, type RootOperationNode, type SelectQueryNode, type UnknownRow, type UpdateQueryNode,
} from 'kysely'
import { config } from './config.ts'
import { log } from './events.ts'
import { HttpError } from './http-error.ts'

export const HOME_ORG = 'org_home'
export const ALL = '*'
const GLOBAL = new Set(['org', 'migration', 'account', 'session', 'auth_account', 'auth_verification', 'two_factor', 'jwks', 'oauth_client', 'oauth_resource', 'oauth_client_resource', 'oauth_refresh_token', 'oauth_access_token', 'oauth_consent', 'oauth_client_assertion'])
const KEYED = new Set(['setting', 'thread'])
const ROOT = /^\/(api\/(cloud|health|auth)|health|auth|sign-out|two-factor)(\/|\?|$)/
const SLUG = /^\/([a-z0-9][a-z0-9_-]{1,38}[a-z0-9])(?=\/|$|\?)/

type Scope = { org: string; seen?: Set<string> }
type Org = { id: string; slug: string }
const store = new AsyncLocalStorage<Scope>()
const bySlug = new Map<string, string>()
const slugs = new Map<string, string>()
const asked = new WeakMap<IncomingMessage, string>()
let single = !config.cloud

export function updatable(): boolean {
  if (!config.cloud) return true
  const org = orgScope.maybe()
  return !!config.cloudUpdates && !!org && orgScope.slugOf(org) === config.cloudUpdates
}

export const orgScope = {
  get single(): boolean { return single },
  set single(on: boolean) { single = on },

  remember({ id, slug }: Org): void {
    for (const [known, org] of bySlug) if (org === id) bySlug.delete(known)
    bySlug.set(slug, id)
    slugs.set(id, slug)
  },

  forget(id: string): void {
    const slug = slugs.get(id)
    if (slug) bySlug.delete(slug)
    slugs.delete(id)
  },

  ids: (): string[] => single ? [HOME_ORG] : [...slugs.keys()],

  slugOf: (id: string): string | undefined => slugs.get(id),

  async each(fn: () => unknown): Promise<void> {
    for (const org of orgScope.ids()) await store.run({ org }, async () => fn())
  },

  loop: (fn: () => unknown) => (): Promise<void> => orgScope.each(fn),

  split(url: string): { org?: string; url: string } {
    if (single) return { url }
    const match = SLUG.exec(url)
    const org = match && (bySlug.get(match[1]!) ?? (slugs.has(match[1]!) ? match[1] : undefined))
    return org ? { org, url: url.slice(match[0].length) || '/' } : { url }
  },

  current(): string {
    const org = store.getStore()?.org ?? (single ? HOME_ORG : undefined)
    if (!org || org === ALL) throw new Error('This query ran with no org set.')
    return org
  },

  maybe: (): string | undefined => store.getStore()?.org ?? (single ? HOME_ORG : undefined),

  run: <T>(org: string, fn: () => T): T => store.run({ org }, fn),

  everywhere: <T>(fn: () => T): T => store.run({ org: ALL }, fn),

  plugin: undefined as unknown as KyselyPlugin,

  seen: (): Set<string> | undefined => store.getStore()?.seen,

  track: <T>(org: string, fn: () => T): T => store.run({ org, seen: new Set() }, fn),

  rewriteUrl(req: IncomingMessage): string {
    const { org, url } = orgScope.split(req.url ?? '/')
    if (org) asked.set(req, org)
    return url
  },

  hooks(app: FastifyInstance): void {
    app.addHook('onRequest', (req, _reply, done) => {
      const org = asked.get(req.raw)
      if (org) orgScope.track(org, done)
      else if (!single && req.url.startsWith('/api/') && !ROOT.test(req.url)) done(new HttpError(404, `There's no ${req.method} ${req.url.split('?')[0]}.`))
      else done()
    })
    app.addHook('onSend', async (req, _reply, payload) => {
      const org = asked.get(req.raw)
      const others = [...orgScope.seen() ?? []].filter((each) => each !== org)
      if (!org || !others.length) return payload
      log.error({ event: 'org.leak_blocked', org, others, path: req.url.split('?')[0] })
      throw new HttpError(500, 'Something went wrong on our side. Try again.')
    })
  },
}

class Scoper extends OperationNodeTransformer {
  private readonly org: string
  constructor(org: string) {
    super()
    this.org = org
  }

  protected override transformSelectQuery(node: SelectQueryNode): SelectQueryNode {
    const next = super.transformSelectQuery(node)
    return this.scoped(next, next.from?.froms ?? [])
  }

  protected override transformUpdateQuery(node: UpdateQueryNode): UpdateQueryNode {
    const next = super.transformUpdateQuery(node)
    return this.scoped(next, [...next.table ? [next.table] : [], ...next.from?.froms ?? []])
  }

  protected override transformDeleteQuery(node: DeleteQueryNode): DeleteQueryNode {
    const next = super.transformDeleteQuery(node)
    return this.scoped(next, [...next.from.froms, ...next.using?.tables ?? []])
  }

  protected override transformInsertQuery(node: InsertQueryNode): InsertQueryNode {
    const next = super.transformInsertQuery(node)
    const table = next.into && nameOf(next.into)
    if (!table || GLOBAL.has(table) || !next.columns || next.columns.some((column) => column.column.name === 'org_id')) return next
    if (next.values?.kind !== 'ValuesNode') throw new Error(`Insert into ${table} needs values to get its org.`)
    const values = ValuesNode.create((next.values as ValuesNode).values.map((row) => row.kind === 'PrimitiveValueListNode'
      ? { ...row, values: [...row.values, this.org] }
      : ValueListNode.create([...(row as ValueListNode).values, ValueNode.create(this.org)])))
    const onConflict = next.onConflict?.columns && KEYED.has(table)
      ? OnConflictNode.cloneWith(next.onConflict, { columns: [ColumnNode.create('org_id'), ...next.onConflict.columns] })
      : next.onConflict
    return { ...next, columns: [...next.columns, ColumnNode.create('org_id')], values, onConflict }
  }

  private scoped<T extends SelectQueryNode | UpdateQueryNode | DeleteQueryNode>(node: T, froms: readonly OperationNode[]): T {
    let next = node
    for (const from of froms) {
      const filter = this.filterFor(from)
      if (filter) next = QueryNode.cloneWithWhere(next, filter)
    }
    if (next.joins) next = { ...next, joins: next.joins.map((join) => this.joined(join)) }
    return next
  }

  private joined(join: JoinNode): JoinNode {
    const filter = this.filterFor(join.table)
    return filter ? JoinNode.cloneWithOn(join, filter) : join
  }

  private filterFor(from: OperationNode): OperationNode | undefined {
    const table = from.kind === 'AliasNode' ? (from as AliasNode).node : from
    if (table.kind !== 'TableNode') return undefined
    const name = nameOf(table as TableNode)
    if (GLOBAL.has(name)) return undefined
    const ref = from.kind === 'AliasNode' ? ((from as AliasNode).alias as IdentifierNode).name : name
    return BinaryOperationNode.create(ReferenceNode.create(ColumnNode.create('org_id'), TableNode.create(ref)), OperatorNode.create('='), ValueNode.create(this.org))
  }
}

const nameOf = (table: TableNode): string => table.table.identifier.name

class Tables extends OperationNodeTransformer {
  readonly names = new Set<string>()
  readonly aliases = new Set<string>()
  protected override transformTable(node: TableNode): TableNode {
    this.names.add(nameOf(node))
    return super.transformTable(node)
  }
  protected override transformAlias(node: AliasNode): AliasNode {
    if (IdentifierNode.is(node.alias)) this.aliases.add(node.alias.name)
    return super.transformAlias(node)
  }
}

function onlyGlobal(node: RootOperationNode): boolean {
  const tables = new Tables()
  tables.transformNode(node)
  const real = [...tables.names].filter((name) => !tables.aliases.has(name))
  return real.length > 0 && real.every((name) => GLOBAL.has(name))
}

orgScope.plugin = {
  transformQuery({ node }: PluginTransformQueryArgs): RootOperationNode {
    const org = orgScope.maybe()
    if (org === ALL) return node
    if (!org) {
      if (node.kind === 'RawNode' || onlyGlobal(node)) return node
      throw new Error('This query ran with no org set.')
    }
    return new Scoper(org).transformNode(node)
  },
  async transformResult({ result }: PluginTransformResultArgs): Promise<QueryResult<UnknownRow>> {
    const seen = orgScope.seen()
    if (seen) for (const row of result.rows) if (typeof row.org_id === 'string') seen.add(row.org_id)
    return result
  },
}
