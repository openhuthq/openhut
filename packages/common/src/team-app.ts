// The app preview follows the latest version, even from an older publish request.
export function draftAfterDecline(status: string, version: number, app?: { version: number; live: number | null }) {
  if (status !== 'declined' || !app || app.version === app.live) return
  return app.version === version ? 'Open draft' : 'Open latest draft'
}

// A newer draft never replaces the link to the running version.
export function appState(app: { version: number; live: number | null; slug?: string; deployment?: 'domain' | 'failed' }, base?: string | null) {
  const url = app.live && app.slug && base ? 'https://' + app.slug + '.' + base : undefined
  const update = !!url && app.live !== app.version
  if (app.deployment === 'domain') return { url, update, status: 'Publishing', step: 'Waiting for the domain and sign-in' }
  if (app.deployment === 'failed') return { url, update, status: 'Publish failed', step: 'An admin can review and retry in Apps' }
  if (!app.version) return { url, update, status: 'Not deployed' }
  return { url, update, status: update ? `Version ${app.version} is ready` : url ? 'Live' : 'Draft' }
}
