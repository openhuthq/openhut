import { lazyView } from '@/components/error-boundary'

export { ArtifactCardLink, ArtifactName, artifactQuery } from './artifact-card'
export { ArtifactPane, NotesMarkdown, RunningApp } from './artifact-pane'
export const SharePage = lazyView(() => import('./share-page').then((module) => module.SharePage))
