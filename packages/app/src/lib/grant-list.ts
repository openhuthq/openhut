type Authority = { data?: unknown; isError: boolean; isPaused?: boolean; isPlaceholderData?: boolean; isFetching: boolean }

export function settled(query: Omit<Authority, 'isFetching'>) {
  return query.data != null && !query.isError && !query.isPlaceholderData && !query.isPaused
}

export function authoritative(query: Authority) {
  return settled(query) && !query.isFetching
}

type Query<T> = Authority & { data?: T[] }

export function grantList<T extends { id: string }>(connections: Query<T>, grants: Query<{ connectionId: string }>, canEdit: boolean) {
  if (connections.isError || grants.isError) return { state: 'error' } as const
  if (connections.isPlaceholderData || grants.isPlaceholderData || !connections.data || !grants.data) return { state: 'loading' } as const
  const granted = new Set(grants.data.map(grant => grant.connectionId))
  return {
    state: 'ready',
    used: connections.data.filter(connection => granted.has(connection.id)),
    other: connections.data.filter(connection => !granted.has(connection.id)),
    writable: canEdit && authoritative(connections) && authoritative(grants),
  } as const
}
