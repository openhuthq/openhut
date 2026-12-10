import { createFileRoute, notFound } from '@tanstack/react-router'
import { DocsLayout } from 'fumadocs-ui/layouts/docs'
import { DocsBody, DocsDescription, DocsPage, DocsTitle } from 'fumadocs-ui/layouts/docs/page'
import { use } from 'react'
import { docs, source } from '@/lib/source'
import { baseOptions } from '@/lib/layout.shared'
import { useMDXComponents } from '@/components/mdx'
import { PageIcon } from '@/components/icons'

export const Route = createFileRoute('/$')({
  component: Page,
  loader: async ({ params }) => {
    const page = source.getPage(params._splat?.split('/').filter(Boolean) ?? [])
    if (!page) throw notFound()
    await docs.getPage(page.path)?.preload()
    return { path: page.path, url: page.url, title: page.data.title, description: page.data.description ?? '', icon: typeof page.data.icon === 'string' ? page.data.icon : null }
  },
  head: ({ loaderData }) => {
    if (!loaderData) return {}
    const title = `${loaderData.title} · OpenHut docs`
    const url = `https://openhut.dev/docs${loaderData.url === '/' ? '' : loaderData.url}/`
    return {
      meta: [
        { title },
        { name: 'description', content: loaderData.description },
        { property: 'og:title', content: title },
        { property: 'og:description', content: loaderData.description },
        { property: 'og:url', content: url },
        { name: 'twitter:title', content: title },
        { name: 'twitter:description', content: loaderData.description },
      ],
      links: [{ rel: 'canonical', href: url }],
    }
  },
})

function Page() {
  const { path, icon } = Route.useLoaderData()
  const page = docs.getPage(path)
  if (!page) throw notFound()
  const { toc } = use(page.load())
  const MDX = page.body
  return (
    <DocsLayout {...baseOptions()} tree={source.getPageTree()}>
      <DocsPage toc={toc}>
        <div className="title">
          {icon && <PageIcon icon={icon} size={52} />}
          <DocsTitle>{page.title}</DocsTitle>
        </div>
        <DocsDescription>{page.description}</DocsDescription>
        <DocsBody>
          <MDX components={useMDXComponents()} />
        </DocsBody>
      </DocsPage>
    </DocsLayout>
  )
}
