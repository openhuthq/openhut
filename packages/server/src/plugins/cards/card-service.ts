import { compileSpecStream, SPEC_DATA_PART_TYPE } from '@json-render/core'
import { parseCard, SPEC_BLOCK, type CardSpec } from '@openhut/common/cards/card.ts'
import { replyOf } from '@openhut/common/threads/reply.ts'
import type { ChatMessage } from '@openhut/common/threads/thread.ts'
import { barsText, tableText } from '../../server/integrations/slack/slack-card.ts'

const BROKEN = 'I tried to show this as a card, but the card was malformed.'

export const cardService = {
  render({ text }: { text: string }): { text: string } {
    const { rest, card, broken } = cardOf(text)
    if (broken) return { text: rest || BROKEN }
    if (!card) return { text }
    return { text: text.replace(SPEC_BLOCK, () => cardText(card)).trim() }
  },
}

export function cardOf(text: string): { rest: string; card?: CardSpec; broken?: true } {
  const block = SPEC_BLOCK.exec(text)
  if (!block) return { rest: text }
  const card = parseCard(compiled(block[1]))
  const rest = text.replace(block[0], '').replace(/\n{3,}/g, '\n\n').trim()
  return card ? { rest, card } : { rest, broken: true }
}

export function cardIn(parts: ChatMessage['parts']): CardSpec | undefined {
  const part = replyOf(parts).reply.find((each) => each.type === SPEC_DATA_PART_TYPE)
  const data = part && 'data' in part ? part.data as { type?: string; spec?: unknown } : undefined
  return data?.type === 'flat' ? parseCard(data.spec) : undefined
}

export function cardText(card: CardSpec): string {
  const walk = (id: string): string[] => {
    const element = card.elements[id]
    if (!element) return []
    const props = element.props
    const children = () => (element.children ?? []).flatMap(walk)
    switch (element.type) {
      case 'Card': return [`**${props.title}**`, ...(props.subtitle ? [String(props.subtitle)] : []), ...children()]
      case 'Text': return [String(props.content)]
      case 'Meta': return [String(props.text)]
      case 'Field': return [`${props.label}: ${props.value}`]
      case 'Fields': return children()
      case 'Table': return [`\`\`\`\n${tableText(props)}\n\`\`\``]
      case 'Chart': return [String(props.title), `\`\`\`\n${barsText(props)}\n\`\`\``]
      case 'Image': return [`${props.alt}: ${props.url}`]
      case 'LinkButton': return [`${props.label}: ${props.url}`]
      case 'Connect': return [`${props.title}${props.subtitle ? ` · ${props.subtitle}` : ''}: ${props.url}`]
      case 'Actions': return actionsText(card, element.children ?? [])
      default: return []
    }
  }
  return walk(card.root).join('\n')
}

function actionsText(card: CardSpec, ids: string[]): string[] {
  const elements = ids.flatMap((id) => card.elements[id] ?? [])
  const choices = elements.filter((element) => element.type === 'Button').map((element) => String(element.props.label))
  const links = elements.filter((element) => element.type === 'LinkButton').map((element) => `${element.props.label}: ${element.props.url}`)
  return [...(choices.length ? [`Reply with: ${choices.join(' / ')}`] : []), ...links]
}

function compiled(jsonl: string): unknown {
  try { return compileSpecStream(jsonl) } catch { return undefined }
}
