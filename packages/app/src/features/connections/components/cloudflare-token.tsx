import { useMutation } from '@tanstack/react-query'
import * as z from 'zod/mini'
import { request, RequestError } from '@/lib/api-client'
import { formValues } from '@/lib/form'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Field } from '@/components/sheet'
import { Step } from '@/components/window'
import { ConnectionSetup } from './connection-page'

export function CloudflareToken({ page, domain, onClose, onTicket }: { page: string; domain?: string; onClose: () => void; onTicket: (ticket: string) => void }) {
  const send = useMutation({
    networkMode: 'always',
    mutationFn: (token: string) => request({ schema: z.object({ ticket: z.string() }), path: '/api/team-apps/token', method: 'POST', body: { token } }),
    onSuccess: ({ ticket }) => onTicket(ticket),
  })
  const problem = send.error instanceof RequestError ? send.error.message : 'OpenHut didn’t answer. Check your connection and try again.'
  return (
    <ConnectionSetup
      modal
      brand="cloudflare"
      onClose={onClose}
      title={domain ? 'Reconnect Cloudflare' : 'Connect Cloudflare'}
      blurb={domain ? 'Your apps keep their addresses.' : 'Once, for your whole team.'}
      safe="The token stays on this server. Bots never see it."
      onSubmit={(event) => {
        const token = formValues(event)('token').trim()
        if (token) send.mutate(token)
      }}
      foot={<>
        <Button data-cancel variant="secondary" onClick={onClose}>Cancel</Button>
        <Button type="submit" disabled={send.isPending} focusableWhenDisabled>{send.isPending ? 'Checking…' : 'Continue'}</Button>
      </>}
    >
      <div data-autofocus tabIndex={-1} className="grid gap-4 text-sm text-body outline-none">
        <Step n={1} title="Create a token">
          <span>Use the Cloudflare account that has {domain ?? 'your domain'}, with <a href="https://developers.cloudflare.com/cloudflare-one/setup/" target="_blank" rel="noreferrer" className="text-ink underline underline-offset-2">Zero Trust turned on</a>. The permissions are filled in for you. Choose <b className="font-medium text-ink">Review token</b>, then create it.</span>
          <div><Button variant="secondary" size="sm" href={page} target="_blank" rel="noreferrer">Open Cloudflare</Button></div>
        </Step>
        <Step n={2} title="Paste it here">
          <Field label="Cloudflare token" error={send.isError ? problem : undefined}><Input mono name="token" type="password" required placeholder="Paste the token" autoComplete="off" /></Field>
        </Step>
      </div>
    </ConnectionSetup>
  )
}
