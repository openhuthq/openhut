import { useEffect, useRef, useState } from 'react'
import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { EventBus, PDFLinkService, PDFViewer } from 'pdfjs-dist/legacy/web/pdf_viewer.mjs'
import 'pdfjs-dist/legacy/web/pdf_viewer.css'
import worker from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'
import { File01Icon } from '@hugeicons/core-free-icons'
import { LoadingState } from '@/components/loading-state'

GlobalWorkerOptions.workerSrc = worker

const TOUCHES = ['touchstart', 'touchmove', 'touchend'] as const

export default function PdfPages({ src }: { src: string }) {
  const box = useRef<HTMLDivElement>(null)
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading')
  const [tries, setTries] = useState(0)
  useEffect(() => {
    const container = box.current!
    setState('loading')
    const eventBus = new EventBus()
    const linkService = new PDFLinkService({ eventBus, externalLinkTarget: 2 })
    const viewer = new PDFViewer({ container, eventBus, linkService, removePageBorders: true })
    linkService.setViewer(viewer)
    eventBus.on('pagesinit', () => { viewer.currentScaleValue = 'page-width'; setState('ready') })
    const task = getDocument({ url: src })
    task.promise.then((pdf) => { viewer.setDocument(pdf); linkService.setDocument(pdf) }).catch(() => setState('failed'))
    let apart = 0
    const pinch = (event: TouchEvent) => {
      const [one, two] = event.touches
      if (!one || !two) { apart = 0; return }
      event.preventDefault()
      const now = Math.hypot(one.clientX - two.clientX, one.clientY - two.clientY)
      const { left, top } = container.getBoundingClientRect()
      if (apart) viewer.updateScale({ scaleFactor: now / apart, drawingDelay: 300, origin: [(one.clientX + two.clientX) / 2 - left, (one.clientY + two.clientY) / 2 - top] })
      apart = now
    }
    for (const type of TOUCHES) container.addEventListener(type, pinch, { passive: false })
    return () => {
      for (const type of TOUCHES) container.removeEventListener(type, pinch)
      void task.destroy()
    }
  }, [src, tries])
  return <div className="relative size-full bg-soft">
    <div ref={box} className="absolute inset-0 overflow-auto"><div className="pdfViewer" /></div>
    {state !== 'ready' && <LoadingState icon={File01Icon} failed={state === 'failed'} line={state === 'failed' ? 'Couldn’t open this PDF' : 'Loading the PDF…'} onRetry={() => setTries(tries + 1)} />}
  </div>
}
