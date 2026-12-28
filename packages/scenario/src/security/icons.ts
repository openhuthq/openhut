const paths: Record<string, string> = {
  Decepticon: '<path d="m12 2 9 4v5c0 5-4 9-9 11-5-2-9-6-9-11V6z"/><path d="M7.5 9.5 12 13l4.5-3.5M12 13v4"/>',
  Strix:
    '<path d="M3 4l5 3a11 11 0 0 1 8 0l5-3-1 9q-1 5-8 8-7-3-8-8Z"/><circle cx="8.5" cy="12" r="2.2"/><circle cx="15.5" cy="12" r="2.2"/><path d="m11 16 1 1 1-1"/>',
  next: '<path d="m9 6 6 6-6 6"/>',
  back: '<path d="m15 6-6 6 6 6"/>',
  reset: '<path d="M3 11a9 9 0 1 1 2 7M3 4v7h7"/>',
  code: '<path d="m7 7-5 5 5 5M17 7l5 5-5 5M14 4l-4 16"/>',
  lock: '<rect x="4" y="10" width="16" height="11" rx="3"/><path d="M7 10V7a5 5 0 0 1 10 0v3M12 14v3"/>',
  ok: '<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>',
  history: '<path d="M3 11a9 9 0 1 1 2 7M3 5v6h6M12 7v5l3 2"/>',
  arrow: '<path d="M3 12h18m-6-6 6 6-6 6"/>',
  pause: '<circle cx="12" cy="12" r="9"/><path d="M10 9v6m4-6v6"/>',
}
export function icon(key: string) {
  return (
    '<svg viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" fill="none" aria-hidden="true">' +
    paths[key] +
    '</svg>'
  )
}
