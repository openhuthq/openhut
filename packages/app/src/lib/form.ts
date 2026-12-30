import type { ClipboardEvent, FormEvent } from 'react'

export function formValues(event: FormEvent<HTMLFormElement>) {
  event.preventDefault()
  const data = new FormData(event.currentTarget)
  return (name: string) => {
    const value = data.get(name)
    return typeof value === 'string' ? value : ''
  }
}

// People copy the service's whole message, or the token with a space after it. Only the token goes in.
export const pasteToken = ({ pattern, into }: { pattern: string; into?: (box: HTMLInputElement) => HTMLInputElement }) => (event: ClipboardEvent<HTMLInputElement>): void => {
  const token = new RegExp(pattern).exec(event.clipboardData.getData('text'))?.[0]
  if (!token) return
  event.preventDefault()
  const box = into?.(event.currentTarget) ?? event.currentTarget
  box.value = token
  box.dispatchEvent(new Event('input', { bubbles: true }))
}

export const POSTGRES_URL = String.raw`postgres(ql)?://\S+?(?=['"]?(\s|$))`
