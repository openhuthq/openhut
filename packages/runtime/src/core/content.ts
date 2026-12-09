import type { ContentRef } from './agent.ts'
import { HttpError } from '../server/platform/http-error.ts'

export function pathOf(ref: ContentRef): string {
  switch (ref.kind) {
    case 'skill': return `skills/${ref.name}/SKILL.md`
    case 'file': return `home/${ref.name}`
    case 'upload': return `home/uploads/${ref.name}`
    case 'cache': return `cache/${ref.name}`
    case 'instructions': throw new HttpError(400, 'Instructions change through the agent\'s settings.')
  }
}

export function removable(ref: ContentRef): string {
  return ref.kind === 'skill' ? `skills/${ref.name}` : pathOf(ref)
}

export function refOf(path: string): ContentRef {
  if (path.startsWith('home/')) return { kind: 'file', name: path.slice('home/'.length) }
  return { kind: 'skill', name: path.slice('skills/'.length).replace(/\/SKILL\.md$/, '') }
}
