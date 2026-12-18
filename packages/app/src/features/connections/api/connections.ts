import { useContext, useEffect, useRef, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Deleted } from '@openhut/common/api.ts'
import { Connection, ConnectionAuthorization, type CreateConnection, type CreateConnectionAuthorization, type ReconnectConnection } from '@openhut/common/connections/connection.ts'
import { request, RequestError } from '@/lib/api-client'
import { connectionKey, CONNECTIONS_KEY, connectionToolsKey, GRANTS_KEY } from '@/lib/query-keys'
import { navigate } from '@/lib/router'
import { closeInApp, isPhone, openInApp } from '@/lib/native'
import { connectedPath, ForAgent } from '@/features/connections/for-agent'
import { withoutBase } from '@/lib/base'

const DELETED_CONNECTION = Deleted('connection')

export function useReconnect(connection: Connection) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (body: ReconnectConnection) => request({ schema: Connection, path: `/api/connections/${encodeURIComponent(connection.id)}`, method: 'PATCH', body }),
    onSuccess: () => Promise.all([CONNECTIONS_KEY, connectionToolsKey(connection.id)].map((queryKey) => client.invalidateQueries({ queryKey }))),
  })
}

export function useCreateConnection() {
  const client = useQueryClient()
  const agentId = useContext(ForAgent)
  return useMutation({
    mutationFn: (body: CreateConnection) => request({ schema: Connection, path: '/api/connections', method: 'POST', body }),
    onSuccess: (connection) => {
      void client.invalidateQueries({ queryKey: CONNECTIONS_KEY })
      client.setQueryData(connectionKey(connection.id), connection)
      navigate(connectedPath({ connectionId: connection.id, agentId }), withoutBase(location.pathname).startsWith('/connections/new/'))
    },
  })
}

const SIGN_IN_POLL_MS = 1500
const SIGN_IN_WAIT_MS = 15 * 60_000
const CLOSED_GRACE_MS = 4000

export function openSignInTab(): Window | null {
  if (isPhone()) return null
  const tab = window.open('', '_blank')
  if (tab) tab.opener = null
  return tab
}
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

export function useAuthorizeConnection({ stay = false }: { stay?: boolean } = {}) {
  const client = useQueryClient()
  const agentId = useContext(ForAgent)
  const live = useRef(true)
  const [url, setUrl] = useState<string>()
  useEffect(() => {
    live.current = true
    return () => { live.current = false }
  }, [])
  const mutation = useMutation({
    mutationFn: async ({ tab, ...body }: CreateConnectionAuthorization & { tab: Window | null }) => {
      const started = await request({ schema: ConnectionAuthorization, path: '/api/connection-authorizations', method: 'POST', body }).catch((err: unknown) => {
        tab?.close()
        throw err
      })
      setUrl(started.authorizationUrl)
      let closedAt: number | undefined
      const phone = isPhone()
      let wake = () => {}
      const unlisten = phone ? openInApp({ url: started.authorizationUrl, onClosed: () => { closedAt ??= Date.now(); wake() } }) : undefined
      if (!phone && tab && !tab.closed) tab.location.href = started.authorizationUrl
      else if (!phone) window.open(started.authorizationUrl, '_blank', 'noopener')
      try {
        for (let waited = 0; live.current && waited < SIGN_IN_WAIT_MS; waited += SIGN_IN_POLL_MS) {
          await Promise.race([sleep(SIGN_IN_POLL_MS), new Promise<void>((resolve) => { wake = resolve })])
          const now = await request({ schema: ConnectionAuthorization, path: `/api/connection-authorizations/${encodeURIComponent(started.id)}` }).catch((err: unknown) => {
            if (err instanceof RequestError && err.status < 500) throw err
            return undefined
          })
          if (now?.status === 'failed') throw new Error(now.error ?? 'The sign-in didn’t finish. Try again.')
          if (now?.status === 'done') return now
          if (tab?.closed) closedAt ??= Date.now()
          if (phone && closedAt) return null
          if (closedAt && Date.now() - closedAt > CLOSED_GRACE_MS) throw new Error('The sign-in tab was closed before it finished. Sign in again.')
        }
        return null
      } finally {
        unlisten?.()
        if (phone) closeInApp()
      }
    },
    onSuccess: (done) => {
      void client.invalidateQueries({ queryKey: CONNECTIONS_KEY })
      if (!done?.connectionId) return
      if (stay) return
      navigate(connectedPath({ connectionId: done.connectionId, agentId }), withoutBase(location.pathname).startsWith('/connections/new/'))
    },
  })
  return { ...mutation, url }
}

export function useDeleteConnection(connection: Connection) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: () => request({ schema: DELETED_CONNECTION, path: `/api/connections/${encodeURIComponent(connection.id)}`, method: 'DELETE' }),
    onSuccess: () => {
      client.setQueryData<Connection[]>(CONNECTIONS_KEY, (connections) => connections?.filter((each) => each.id !== connection.id))
      void client.invalidateQueries({ queryKey: GRANTS_KEY })
    },
  })
}
