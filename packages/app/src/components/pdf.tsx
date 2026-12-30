import { lazy, Suspense } from 'react'

const PdfPages = lazy(() => import('@/components/pdf-pages'))

// A touch browser shows a framed PDF's first page only, and Android's app shows none.
export function Pdf({ src, title }: { src: string; title: string }) {
  if (matchMedia('(pointer: coarse)').matches) return <Suspense><PdfPages src={src} /></Suspense>
  return <iframe title={title} src={src} referrerPolicy="no-referrer" className="block size-full border-0 bg-card" />
}
