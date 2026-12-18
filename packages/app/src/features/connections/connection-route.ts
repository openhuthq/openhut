import { PHONE } from '../../lib/media.ts'
import { navigate, open } from '../../lib/router.ts'
import { withoutBase } from '../../lib/base.ts'

export function openConnection(id: string) {
  const name = `connect:${id}`
  if (!matchMedia(PHONE).matches) return open(name)
  const params = new URLSearchParams(location.search)
  params.set('open', name)
  navigate(`${withoutBase(location.pathname)}?${params}`)
}

export function closeConnection() {
  const from = history.state?.from
  if (typeof from === 'string' && from.split('?')[0] === withoutBase(location.pathname)) history.back()
  else open()
}
