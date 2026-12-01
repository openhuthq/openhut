import { cardToDiscordPayload } from '@chat-adapter/discord'
import { toCard } from '@json-render/chat'
import type { Spec } from '@json-render/core'
import type { CardElement, CardSpec } from '@openhut/common/cards/card.ts'
import { barsText } from '../slack/slack-card.ts'

export type DiscordEmbed = { title?: string; description?: string; color?: number; fields?: { name: string; value: string; inline?: boolean }[] }
export type DiscordCard = { embeds: DiscordEmbed[]; components: unknown[] }

const ACCENT = 0xe0915a
const INLINE = 40
const MAX = { title: 256, description: 4096, fields: 25, name: 256, value: 1024, total: 6000 }

export function discordCard(card: CardSpec): DiscordCard | undefined {
  try {
    const payload = cardToDiscordPayload(toCard(forDiscord(card) as Spec, { limits: { fields: MAX.fields } })) as DiscordCard
    const embeds = payload.embeds.map((embed) => ({ ...embed, color: ACCENT, ...embed.fields && { fields: embed.fields.map((field) => ({ ...field, inline: !field.value.includes('\n') && field.value.length <= INLINE }) ) } }))
    return embeds.every(fits) ? { embeds, components: payload.components } : undefined
  } catch {
    return undefined
  }
}

export const cardWords = (card: DiscordCard): string => card.embeds.flatMap((embed) => [embed.title ?? '', embed.description ?? '', ...(embed.fields ?? []).flatMap((field) => [field.name, field.value])]).join('\n')

function forDiscord(card: CardSpec): CardSpec {
  const elements: Record<string, CardElement> = {}
  const choices: string[] = []
  for (const [id, element] of Object.entries(card.elements)) {
    const props = element.props
    switch (element.type) {
      case 'Card': elements[id] = { ...element, props: { title: props.title, subtitle: props.subtitle } }; break
      case 'Table': {
        const headers = props.headers as string[]
        const rows = props.rows as (string | number)[][]
        elements[id] = { type: 'Fields', props: {}, children: rows.map((_, index) => `${id}-${index}`) }
        rows.forEach((row, index) => { elements[`${id}-${index}`] = { type: 'Field', props: rowField({ headers, row }) } })
        break
      }
      case 'Chart': elements[id] = { type: 'Text', props: { content: `${props.title}\n\`\`\`\n${barsText(props)}\n\`\`\`` } }; break
      case 'Image': elements[id] = { type: 'Text', props: { content: `[${props.alt}](${props.url})` } }; break
      case 'Connect': elements[id] = { type: 'Text', props: { content: `[${props.title}](${props.url})` } }; break
      case 'Button': choices.push(String(props.label)); break
      default: elements[id] = { ...element }
    }
  }
  for (const [id, element] of Object.entries(elements)) {
    if (element.type === 'Actions' && !element.children?.some((child) => child in elements)) delete elements[id]
  }
  for (const element of Object.values(elements)) {
    if (element.children) element.children = element.children.filter((child) => child in elements)
  }
  const root = elements[card.root]
  if (choices.length && root) {
    elements[`${card.root}-reply`] = { type: 'Text', props: { content: `Reply with: ${choices.join(' / ')}` } }
    root.children = [...root.children ?? [], `${card.root}-reply`]
  }
  return { root: card.root, elements }
}

function rowField({ headers, row }: { headers: string[]; row: (string | number)[] }): { label: string; value: string } {
  const [first = '', ...rest] = row.map(String)
  if (!rest.length) return { label: headers[0] || '-', value: first || '-' }
  return { label: first || '-', value: rest.map((cell, index) => headers[index + 1] ? `${headers[index + 1]}: ${cell}` : cell).join('\n') }
}

function fits(embed: DiscordEmbed): boolean {
  const fields = embed.fields ?? []
  const total = (embed.title?.length ?? 0) + (embed.description?.length ?? 0) + fields.reduce((sum, field) => sum + field.name.length + field.value.length, 0)
  return (embed.title?.length ?? 0) <= MAX.title && (embed.description?.length ?? 0) <= MAX.description && fields.length <= MAX.fields && total <= MAX.total
    && fields.every((field) => field.name.length > 0 && field.name.length <= MAX.name && field.value.length > 0 && field.value.length <= MAX.value)
}
