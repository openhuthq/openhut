import { PageHeader } from '@/components/ui/page-header'
import type { ComponentProps } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Mark } from '@/components/hut'
import { SceneLoading } from '@/components/empty-art'
import { ErrorNote } from '@/components/error-note'
import { KindTile, retryUnlessGone } from '@/features/artifacts/artifact-card'
import { SharedArtifact } from '@/features/artifacts/artifact'
import { NotesMarkdown, Viewer } from '@/features/artifacts/artifact-pane'
import { request, RequestError } from '@/lib/api-client'

export function SharePage({ token, Markdown }: { token: string; Markdown: ComponentProps<typeof NotesMarkdown>['value'] }) {
  const shared = useQuery({ queryKey: ['share', token], queryFn: () => request({ schema: SharedArtifact, path: `/api/shared-artifacts/${encodeURIComponent(token)}` }), retry: retryUnlessGone })
  const gone = shared.error instanceof RequestError && shared.error.status === 404
  const data = shared.data
  return <main className="flex h-dvh flex-col bg-canvas text-ink phone:pl-[env(safe-area-inset-left)] phone:pr-[env(safe-area-inset-right)] phone:pt-[env(safe-area-inset-top)] phone:pb-(--safe-bottom)">
    <title>{data ? `${data.title} · OpenHut` : 'OpenHut'}</title>
    <PageHeader as="h1" className="mb-0 min-h-12 border-b border-hair"
      title={data ? <>
        <KindTile kind={data.kind} title={data.title} small />
        <span className="truncate font-medium">{data.title}</span>
        <span title={data.agentName} className="max-w-[40%] shrink-0 truncate text-caption font-normal text-mute phone:hidden">by {data.agentName}</span>
      </> : <span className="sr-only">OpenHut</span>}
      actions={<a href="https://openhut.dev" target="_blank" rel="noreferrer" className="ml-auto flex shrink-0 items-center gap-1.5 text-caption text-mute no-underline hover:text-ink phone:min-h-11 phone:min-w-11 phone:justify-center" title="Made with OpenHut"><Mark className="size-5" /><span className="max-[400px]:sr-only">Made with OpenHut</span></a>} />
    <div className="relative min-h-0 flex-1 overflow-hidden">
      {data
        ? <NotesMarkdown value={Markdown}><Viewer view={data} /></NotesMarkdown>
        : <div className="grid size-full place-items-center overflow-y-auto p-6 text-center">{shared.isPending && <SceneLoading />}{gone ? <p className="m-0 text-mute">This link doesn’t work anymore. Ask whoever sent it for a new one.</p> : <ErrorNote message={shared.error?.message} />}</div>}
    </div>
  </main>
}
