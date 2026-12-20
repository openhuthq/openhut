// Bots were agents until 2026-12: older apps, scripts and bookmarks still call /api/agents and /api/agent-keys.
export function oldPath(url: string): string {
  return url.replace(/^\/api\/agent(s|-keys)(?=[/?]|$)/, '/api/bot$1')
}
