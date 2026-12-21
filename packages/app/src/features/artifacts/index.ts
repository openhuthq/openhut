import { lazyView } from '@/components/error-boundary'

export { ArtifactCardLink, ArtifactName } from './artifact-card'
export { ArtifactPane, ArtifactTabIcon, ArtifactTabLabel, NotesMarkdown } from './artifact-pane'
export const SharePage = lazyView(() => import('./share-page').then((module) => module.SharePage))
