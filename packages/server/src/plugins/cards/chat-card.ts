import type { CardElement as ChatCard } from 'chat'
import { toCard } from '@json-render/chat'
import type { Spec } from '@json-render/core'
import type { CardElement, CardSpec } from '@openhut/common/cards/card.ts'

export function chatCard(card: CardSpec): ChatCard | undefined {
  try {
    return toCard(forChat(card) as Spec)
  } catch {
    return undefined
  }
}

function forChat(card: CardSpec): CardSpec {
  const elements: Record<string, CardElement> = {}
  for (const [id, element] of Object.entries(card.elements)) {
    const props = element.props
    switch (element.type) {
      case 'Chart': elements[id] = { type: 'Chart', props: { title: props.title, chart: { type: 'bar', categories: props.labels, series: [{ name: String(props.title), values: props.values }] } } }; break
      case 'Meta': elements[id] = { type: 'Text', props: { content: props.text } }; break
      case 'Connect':
        elements[id] = { type: 'Actions', props: {}, children: [`${id}-link`] }
        elements[`${id}-link`] = { type: 'LinkButton', props: { label: String(props.title).slice(0, 75), url: props.url } }
        break
      case 'Button': elements[id] = { ...element, props: { ...props, value: props.label } }; break
      default: elements[id] = element
    }
  }
  return { root: card.root, elements }
}
