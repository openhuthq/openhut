import { defineCatalog, defineSchema } from '@json-render/core'
import { z } from 'zod'

const schema = defineSchema((s) => ({
  spec: s.object({
    root: s.string(),
    elements: s.record(s.object({
      type: s.ref('catalog.components'),
      props: s.propsOf('catalog.components'),
      children: { ...s.array(s.string()), ...s.optional() },
    })),
  }),
  catalog: s.object({ components: s.map({ props: s.zod() }) }),
}))

export const CARD_STATUSES = ['needs_you', 'done', 'info', 'failed'] as const
export const CARD_ICONS = ['place', 'time', 'date', 'star', 'link', 'person', 'file', 'code', 'chart', 'alert', 'check', 'money', 'mail'] as const

const text = z.string().max(3000)
const cell = z.union([z.string().max(500), z.number()])

const components = {
  Card: { props: z.object({ title: z.string().max(150), subtitle: z.string().max(300).optional(), brand: z.string().max(40).optional(), status: z.enum(CARD_STATUSES).optional(), icon: z.enum(CARD_ICONS).optional(), image: z.url().optional() }) },
  Meta: { props: z.object({ icon: z.enum(CARD_ICONS).optional(), text: z.string().max(300) }) },
  Text: { props: z.object({ content: text }) },
  Fields: { props: z.object({}) },
  Field: { props: z.object({ label: z.string().max(100), value: cell }) },
  Table: { props: z.object({ headers: z.array(z.string().max(100)).max(20), rows: z.array(z.array(cell).max(20)).max(100) }) },
  Chart: { props: z.object({ title: z.string().max(150), labels: z.array(z.string().max(50)).max(30), values: z.array(z.number()).max(30) }) },
  Image: { props: z.object({ url: z.url(), alt: z.string().max(300) }) },
  Divider: { props: z.object({}) },
  Actions: { props: z.object({}) },
  Button: { props: z.object({ id: z.string().max(50), label: z.string().max(75), style: z.enum(['primary', 'danger']).optional() }) },
  LinkButton: { props: z.object({ label: z.string().max(75), url: z.url() }) },
  Connect: { props: z.object({ title: z.string().max(150), brand: z.string().max(40).optional(), subtitle: z.string().max(300).optional(), url: z.url() }) },
}

export type CardPart = keyof typeof components

export const cardCatalog = defineCatalog(schema, { components })

const Spec = z.object({
  root: z.string(),
  elements: z.record(z.string(), z.object({ type: z.string(), props: z.record(z.string(), z.unknown()).default({}), children: z.array(z.string()).optional() })),
})

export function parseCard(value: unknown): CardSpec | undefined {
  const spec = Spec.safeParse(value).data
  if (!spec || spec.elements[spec.root]?.type !== 'Card') return undefined
  const valid = Object.values(spec.elements).every((element) => {
    const component = components[element.type as keyof typeof components]
    return component?.props.safeParse(element.props).success && (element.children ?? []).every((id) => id in spec.elements)
  })
  return valid ? spec : undefined
}

export type CardSpec = { root: string; elements: Record<string, CardElement> }
export type CardElement = { type: string; props: Record<string, unknown>; children?: string[] }

export const SPEC_BLOCK = /```spec\n([\s\S]*?)```/

export const CARD_PROMPT = `
## Cards

Use one card in your reply when fields or a table make a short digest, status update or comparison easier to scan. Put the \`\`\`spec block after any text. When you need someone's decision to continue, use send_card.

Inside the block, write one JSON Patch per line: the root first, then each element. Containers list their children's ids.

\`\`\`spec
{"op":"add","path":"/root","value":"card"}
{"op":"add","path":"/elements/card","value":{"type":"Card","props":{"title":"Deploy #142 is ready","status":"needs_you","brand":"github"},"children":["facts","acts"]}}
{"op":"add","path":"/elements/facts","value":{"type":"Fields","props":{},"children":["f1","f2"]}}
{"op":"add","path":"/elements/f1","value":{"type":"Field","props":{"label":"Service","value":"billing-api"}}}
{"op":"add","path":"/elements/f2","value":{"type":"Field","props":{"label":"Tests","value":"312 passed"}}}
{"op":"add","path":"/elements/acts","value":{"type":"Actions","props":{},"children":["ok","logs"]}}
{"op":"add","path":"/elements/ok","value":{"type":"Button","props":{"id":"approve","label":"Approve","style":"primary"}}}
{"op":"add","path":"/elements/logs","value":{"type":"LinkButton","props":{"label":"Logs","url":"https://ci.example.com/142"}}}
\`\`\`

Components (props in braces):
- Card {title, subtitle?, status?, brand?, icon?, image?}: always the root. status is needs_you, done, info or failed and shows as a coloured line under the title (subtitle is the line when there's no status). brand is a service's name (github, postgres, slack) to show its logo; else icon is one of ${CARD_ICONS.join(', ')}. image is a picture URL shown on the left, for a card about one place, product or person.
- Meta {icon?, text}: one small line with an icon, like an address, a rating or a time. Put them after the actions.
- Text {content}: markdown.
- Fields, with Field {label, value} children.
- Table {headers: string[], rows: string[][]}
- Chart {title, labels: string[], values: number[]}: a bar chart.
- Image {url, alt}
- Divider {}
- Actions, with Button {id, label, style?: "primary" | "danger"} and LinkButton {label, url} children.

Never make a card only to show a link or a page: write the link in your reply. A link to one of your artifacts shows as its card on its own.

A Button sends its label back to you as the person's reply. Some chats can't show cards; they get a text version, so the card must make sense as text too.
`
