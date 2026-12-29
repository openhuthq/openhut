import { PHONE } from '../../lib/media.ts'
import { navigate } from '../../lib/router.ts'
import { withoutBase } from '../../lib/base.ts'

export function openConnection(id: string) {
  const params = new URLSearchParams(location.search)
  const over = params.has('open')
  params.set('open', `connect:${id}`)
  navigate(`${withoutBase(location.pathname)}?${params}`, !matchMedia(PHONE).matches && over)
}

export function closeConnection() {
  const path = withoutBase(location.pathname)
  const from = history.state?.from
  if (typeof from === 'string' && from.split('?')[0] === path) return history.back()
  const params = new URLSearchParams(location.search)
  params.delete('open')
  navigate(params.size ? `${path}?${params}` : path, true)
}
