import { useEffect, useRef, useState } from 'react'
import { AnnotationMode, getDocument, GlobalWorkerOptions, type PDFDocumentProxy, type RenderTask } from 'pdfjs-dist/legacy/build/pdf.mjs'
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'
import { GlassButton } from './liquid-glass/glass-button'
import { Icon } from './Icon'
import { openPdfRanges, pdfRangeSize } from './pdfRanges'

GlobalWorkerOptions.workerSrc = workerUrl

export default function PdfPreview({ url }: { url: string }) {
  const [document, setDocument] = useState<PDFDocumentProxy>()
  const [pageNumber, setPageNumber] = useState(1)
  const [renderedPage, setRenderedPage] = useState(0)
  const [failed, setFailed] = useState(false)
  const canvas = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const controller = new AbortController()
    let loading: ReturnType<typeof getDocument> | undefined
    function stopLoading() {
      controller.abort()
      void loading?.destroy().catch(() => {})
    }
    function fail() {
      if (controller.signal.aborted) return
      setFailed(true)
      stopLoading()
    }
    void (async () => {
      const source = await openPdfRanges(url, controller, fail)
      if (controller.signal.aborted) return
      loading = getDocument({
        ...source, rangeChunkSize: pdfRangeSize, disableStream: true, disableAutoFetch: true, useWasm: false,
      })
      const pdf = await loading.promise
      if (!controller.signal.aborted) setDocument(pdf)
    })().catch(fail)
    return stopLoading
  }, [url])

  useEffect(() => {
    if (!document || !canvas.current) return
    const target = canvas.current
    let active = true
    let render: RenderTask | undefined
    void (async () => {
      const page = await document.getPage(pageNumber)
      if (!active) return
      const original = page.getViewport({ scale: 1 })
      const scale = 1600 / Math.max(original.width, original.height)
      const viewport = page.getViewport({ scale })
      target.width = Math.ceil(viewport.width)
      target.height = Math.ceil(viewport.height)
      render = page.render({ canvas: target, viewport, annotationMode: AnnotationMode.DISABLE })
      await render.promise
      if (active) setRenderedPage(pageNumber)
    })().catch(() => {
      if (active) setFailed(true)
    })
    return () => {
      active = false
      render?.cancel()
    }
  }, [document, pageNumber])

  if (failed) return <p role="alert">PDF не открылся. Его можно скачать.</p>

  return (
    <>
      {renderedPage !== pageNumber && <p role="status">Загружаем страницу {pageNumber}…</p>}
      <div className="preview-page" hidden={renderedPage !== pageNumber}>
        <canvas ref={canvas} aria-label={`Страница ${pageNumber} PDF`} role="img" />
      </div>
      {document && document.numPages > 1 && (
        <div className="preview-pagination">
          <GlassButton className="batch-action preview-arrow" material="tinted" pull={false}
            aria-label="Предыдущая страница" disabled={pageNumber === 1}
            onClick={() => setPageNumber(pageNumber - 1)}><Icon name="down" /></GlassButton>
          <span aria-live="polite">{pageNumber} / {document.numPages}</span>
          <GlassButton className="batch-action preview-arrow next" material="tinted" pull={false}
            aria-label="Следующая страница" disabled={pageNumber === document.numPages}
            onClick={() => setPageNumber(pageNumber + 1)}><Icon name="down" /></GlassButton>
        </div>
      )}
    </>
  )
}
