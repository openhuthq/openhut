// A newer draft never replaces the link to the running version.
export function appState(app: { version: number; live: number | null; slug?: string }, base?: string | null) {
  const url = app.live && app.slug && base ? 'https://' + app.slug + '.' + base : undefined
  const update = !!url && app.live !== app.version
  if (!app.version) return { url, update, status: 'Not deployed' }
  return { url, update, status: update ? 'Live · Update ready' : url ? 'Live' : 'Draft' }
}
