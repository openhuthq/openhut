import { useLayoutEffect } from 'react'
import { navigate } from '@/lib/router'
import { notice } from '@/lib/toast'

export const TOASTER_READY_MS = 300

export function Missing({ to, title = 'That page doesn’t exist', note = 'The link may be wrong or out of date.' }: { to: string; title?: string; note?: string }) {
  useLayoutEffect(() => {
    navigate(to, true)
    setTimeout(() => notice({ failure: true, passing: true, title, note }), TOASTER_READY_MS)
  }, [to, title, note])
  return null
}
