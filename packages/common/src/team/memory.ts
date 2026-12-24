import * as z from 'zod/mini'

const name = z.string().check(z.trim(), z.minLength(1), z.maxLength(120))
const fields = {
  topic: name, title: name, body: z.string().check(z.trim(), z.minLength(1), z.maxLength(60_000)),
  links: z.array(z.string()).check(z.maxLength(100)),
}
export const Page = z.object({ ...fields, id: z.string(), revision: z.number(), question: z.nullable(z.string()), redirect: z.nullable(z.string()) })
export type Page = z.infer<typeof Page>
const attribution = { actorId: z.string(), author: z.string(), source: z.string(), createdAt: z.string() }
export const Change = z.object({
  ...attribution, revision: z.number(), summary: z.string(),
  changes: z.array(z.object({ before: z.nullable(Page), after: z.nullable(Page) })),
})
export type Change = z.infer<typeof Change>
export const Pages = z.array(z.extend(Page, attribution))
export const History = z.array(Change)
export const Archive = z.array(z.object({ id: z.string(), name: z.string(), entries: z.array(z.string()) }))
export type Archive = z.infer<typeof Archive>
export const Receipt = z.object({ revision: z.number(), page: z.string(), summary: z.string(), status: z.enum(['updated', 'unchanged', 'conflict']) })
export type Receipt = z.infer<typeof Receipt>
