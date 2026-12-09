import { useEffect, useState, type ReactNode } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { Meter } from '@/components/ui/meter'
import { Hut } from '@/components/hut'
import { toastError, toastFailed } from '@/lib/toast'
import { adminOf, startUpdate } from '@/lib/queries/admin'
import { updateServers } from '@/features/settings/update-all'
import { updatesQuery } from '@/features/settings/api/updates'
import { UPDATES_KEY } from '@/lib/query-keys'

const INSTALL = { id: 'install', name: 'OpenHut' }

export function UpdateEverything() {
  const server = useQuery(updatesQuery).data?.server
  const client = useQueryClient()
  const [doing, setDoing] = useState('')
  const servers = server?.updateAvailable ? [INSTALL] : []

  const run = useMutation({
    mutationFn: async () => {
      const outcomes = await updateServers({
        servers,
        steps: { start: startUpdate, read: adminOf, say: setDoing, wait: () => new Promise((resolve) => setTimeout(resolve, 3000)), limit: 900 },
      })
      void client.invalidateQueries({ queryKey: UPDATES_KEY })
      const failed = outcomes.filter((outcome) => !outcome.ok)
      for (const outcome of failed) toastFailed(`${outcome.name} didn’t update`, outcome.reason ?? undefined)
    },
    onError: toastError,
    onSettled: () => setDoing(''),
  })
  const since = !run.isPending && server?.update?.status === 'running' ? server.update.startedAt : undefined
  useEffect(() => {
    if (!since) return
    const timer = setInterval(() => void client.invalidateQueries({ queryKey: UPDATES_KEY }), 3000)
    return () => clearInterval(timer)
  }, [since, client])
  if (since) return <UpdateCard title="Updating OpenHut…" note="Your agents keep working"><Rider since={since} /></UpdateCard>
  if (!servers.length) return null
  const what = `OpenHut → ${server?.latestBuild ?? 'latest'}`
  if (run.isPending) return <UpdateCard title={doing || 'Updating…'} note="Your agents keep working"><Rider key={doing} /></UpdateCard>
  const failed = server?.update?.status === 'failed' ? server.update.reason ?? 'The last update didn’t finish.' : undefined
  return <UpdateCard hut={<Hut className="size-11 animate-[tilein_.4s_cubic-bezier(.3,1.4,.5,1)]" />} title={failed ? 'Update didn’t finish' : 'Update available'} note={failed ? `${failed} Try again.` : 'Your agents keep working'}>
    <Button type="button" className="w-full justify-center" title={what} aria-label={`Update: ${what}`} onClick={() => run.mutate()}>{failed ? 'Try again' : 'Update'}</Button>
  </UpdateCard>
}

function UpdateCard({ hut, title, note, children }: { hut?: ReactNode; title: string; note: string; children?: ReactNode }) {
  return <section aria-live="polite" className="flex w-full animate-grow flex-col gap-3 rounded-lg border border-hair bg-card p-3">
    <div className="flex items-center gap-3">
      {hut}
      <div className="grid min-w-0 gap-0.5">
        <span className="text-sm font-semibold">{title}</span>
        <span className="text-[13px] text-body">{note}</span>
      </div>
    </div>
    {children}
  </section>
}

// ponytail: servers report no percentage, so the bar eases toward 95% over time; use real progress if the update API ever sends it
function Rider({ since }: { since?: string }) {
  const start = since ? Date.parse(since) : undefined
  const [seconds, setSeconds] = useState(() => start ? Math.max(0, (Date.now() - start) / 1000) : 0)
  useEffect(() => {
    const timer = setInterval(() => setSeconds((each) => start ? Math.max(0, (Date.now() - start) / 1000) : each + 1), 1000)
    return () => clearInterval(timer)
  }, [start])
  const at = Math.max(4, Math.round(95 * (1 - Math.exp(-seconds / 60))))
  return <div className="relative -mt-1 h-10">
    <Meter className="absolute inset-x-0 bottom-1 h-2 rounded-full bg-soft" value={at} aria-label="Update progress" />
    <Hut className="absolute bottom-2 size-[30px] transition-[left] duration-1000 [&>svg]:animate-[hop_1.2s_ease-in-out_infinite]" style={{ left: `calc(${at}% - ${at * 0.3}px)` }} />
  </div>
}
