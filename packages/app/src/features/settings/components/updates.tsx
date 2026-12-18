import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowUpRight01Icon } from '@hugeicons/core-free-icons'
import type { Admin } from '@openhut/common/admin/admin.ts'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { ErrorNote } from '@/components/error-note'
import { Hut } from '@/components/hut'
import { I } from '@/components/kit'
import { adminOf, startUpdate } from '@/lib/queries/admin'
import { updateProblem, updateServers } from '@/features/settings/update-all'
import { UPDATES_KEY } from '@/lib/query-keys'
import { Feedback } from '@/components/feedback'
import { cn } from '@/lib/utils'
import { POLL_MS, updatesQuery } from '@/features/settings/api/updates'

export const WHATS_NEW = 'https://openhut.dev/changelog'
const INSTALL = { id: 'install', name: 'OpenHut' }

export function UpdatesSettings() {
  const client = useQueryClient()
  const admin = useQuery(updatesQuery)
  const run = useMutation({
    mutationFn: () => updateServers({ servers: [INSTALL], steps: { start: startUpdate, read: adminOf, say: () => undefined, wait: () => new Promise((resolve) => setTimeout(resolve, POLL_MS)), limit: 900 } }),
    onSettled: () => void client.invalidateQueries({ queryKey: UPDATES_KEY }),
  })
  const server = admin.data?.server
  if (!server) return admin.isPending ? <div className="flex h-11 items-center gap-3 px-2.5" role="status" aria-label="Checking for updates"><span className="size-11 rounded-full bg-soft" /><span className="h-4 w-44 rounded bg-soft" /></div> : <ErrorNote message="Couldn’t reach OpenHut. Try again in a minute." />
  const running = run.isPending || server.update?.status === 'running'
  const failed = !running && server.update?.status === 'failed' ? server.update : null
  const outcome = run.data?.[0]
  const unconfirmed = !running && (run.isError || outcome?.ok === false)
  const to = server.update?.to ?? server.latestBuild
  const ready = running || !!failed || server.updateAvailable
  return <>
    <div className="flex items-center gap-3 px-2.5">
      <Hut mood={ready ? undefined : 'happy'} className={cn('size-11 phone:self-start', running && '[&>svg]:animate-[hop_1.2s_ease-in-out_infinite]')} />
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="text-sm font-medium">{titleOf({ server, running, failed: !!failed, to })}</span>
        <span className="text-[13px]/[18px] text-mute">{running ? 'OpenHut restarts once. Agents pick up where they left off.' : <>OpenHut {server.build}{ready && to && ` → ${to}`}<span className="phone:hidden"> · </span><a href={WHATS_NEW} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 text-action no-underline hover:underline phone:-mb-2 phone:flex phone:min-h-11 phone:w-fit">What’s new<I icon={ArrowUpRight01Icon} size={12} /></a></>}</span>
      </div>
      {running && <Spinner />}
      {!running && (failed || server.updateAvailable) && <Button type="button" onClick={() => run.mutate()}>{failed ? 'Try again' : 'Update now'}</Button>}
    </div>
    <Feedback error={failed || unconfirmed} message={updateProblem(failed?.reason ?? outcome?.reason)} />
  </>
}

function titleOf({ server, running, failed, to }: { server: Admin['server']; running: boolean; failed: boolean; to: string | null }) {
  if (running) return `Updating to ${to}…`
  if (failed) return `Couldn’t update to ${to}`
  return server.updateAvailable ? 'An update is ready' : 'Everything is up to date'
}
