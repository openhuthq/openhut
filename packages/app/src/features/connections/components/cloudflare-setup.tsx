import { useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import * as z from 'zod/mini'
import { request } from '@/lib/api-client'
import { Button, Press } from '@/components/ui/button'
import { Step } from '@/components/window'
import { ConnectionSetup } from './connection-page'

const zones = z.array(z.object({ id: z.string(), name: z.string(), account: z.string() }))

export function CloudflareSetup({
  id,
  ticket,
  canceled,
  onClose,
  onReady,
}: {
  id: string
  ticket: string | null
  canceled: boolean
  onClose: () => void
  onReady: () => void
}) {
  const [picked, pick] = useState('')
  const [restart, setRestart] = useState(false)
  const choosing = !!ticket && !restart
  const list = useQuery({
    queryKey: ['app-zones', ticket],
    enabled: choosing,
    retry: false,
    queryFn: () => request({ schema: zones, path: '/api/team-apps/zones', method: 'POST', body: { ticket } }),
  })
  const zone = list.data?.find((item) => item.id === picked) ?? list.data?.[0]
  const connect = useMutation({
    mutationFn: async () => {
      if (choosing && zone) {
        await request({
          schema: z.object({ base: z.string() }),
          path: '/api/team-apps/connect',
          method: 'POST',
          body: { ticket, zone: zone.id },
        })
        onReady()
      } else {
        const data = await request({ schema: z.object({ url: z.string() }), path: '/api/team-apps/authorize', method: 'POST', body: { id } })
        window.location.assign(data.url)
      }
    },
  })
  const error = connect.error?.message ?? (choosing ? list.error?.message : undefined)
  return (
    <ConnectionSetup
      modal
      brand="cloudflare"
      onClose={onClose}
      title={choosing ? 'Choose where apps will live' : 'Connect Cloudflare'}
      blurb={choosing ? 'Choose an active domain in your Cloudflare account.' : 'Set up private hosting once for your team.'}
      safe="Bots never receive your Cloudflare credentials."
      error={error}
      foot={
        <>
          <Button
            variant="ghost"
            disabled={connect.isPending}
            onClick={() => {
              if (!choosing) return onClose()
              setRestart(true)
              connect.reset()
            }}
          >
            {choosing ? 'Sign in again' : 'Cancel'}
          </Button>
          <Button onClick={() => connect.mutate()} disabled={connect.isPending || (choosing && !zone)}>
            {connect.isPending ? 'Connecting…' : choosing ? 'Connect domain' : 'Continue to Cloudflare'}
          </Button>
        </>
      }
    >
      {choosing ? (
        <div className="grid gap-2">
          {list.isPending && <span>Checking your domains…</span>}
          {list.data?.length === 0 && <span>No active domains found. Choose an account with an active domain.</span>}
          {list.data?.map((item) => (
            <Press
              key={item.id}
              aria-pressed={zone?.id === item.id}
              onClick={() => pick(item.id)}
              className="flex items-center justify-between rounded-lg border border-hair p-3 text-left aria-pressed:bg-picked"
            >
              <span>
                {item.name}
                <span className="block text-caption text-mute">{item.account}</span>
              </span>
              {zone?.id === item.id && <span>✓</span>}
            </Press>
          ))}
          {zone && (
            <p className="text-sm text-body">
              Apps will use addresses like expenses.internal.{zone.name}. OpenHut checks Zero Trust and sign-in now. Nothing goes live until you
              publish.
            </p>
          )}
        </div>
      ) : (
        <div className="grid gap-4 text-sm text-body">
          {canceled && <p>Sign-in canceled. Your draft is still private.</p>}
          <Step n={1} title="Sign in to Cloudflare">
            Use an account with an active domain and Zero Trust. OpenHut needs Workers Admin to create apps. It can manage Workers, D1 and Access policies and read your domains and DNS records.
          </Step>
          <Step n={2} title="Choose your domain">
            OpenHut checks the account and sets up a private address for each app when you publish.
          </Step>
          <Step n={3} title="Choose who can sign in">
            Only selected teammates can open each app. Cloudflare usage charges may apply.
          </Step>
        </div>
      )}
    </ConnectionSetup>
  )
}
