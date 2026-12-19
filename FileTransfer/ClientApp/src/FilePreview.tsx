import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { downloadUrl, type Transfer } from './api'
import { Dialog } from './Help'
import { Icon } from './Icon'
import { GlassButton } from './liquid-glass/glass-button'

const PdfPreview = lazy(() => import('./PdfPreview'))
const imageName = /\.(avif|bmp|gif|heic|heif|jpe?g|png|tiff?|webp)$/i
const pdfName = /\.pdf$/i
const appleMobile = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)

export function FileActions({ file, onOpen }: { file: Transfer; onOpen: (id: string) => void }) {
  const image = imageName.test(file.name)
  if (appleMobile && image) {
    return (
      <button className="icon-button preview-button" type="button" title="Сохранить в Фото"
        aria-label={`Сохранить в Фото ${file.name}`} onClick={() => onOpen(file.id)}>
        <Icon name="photo" />
      </button>
    )
  }
  return (
    <>
      {(image || pdfName.test(file.name)) &&
        <button className="icon-button preview-button" type="button" title="Предпросмотр"
          aria-label={`Предпросмотр ${file.name}`} onClick={() => onOpen(file.id)}>
          <Icon name="eye" />
        </button>}
      <a className="icon-button download" href={downloadUrl(file.id)} download
        title="Скачать" aria-label={`Скачать ${file.name}`}><Icon name="download" /></a>
    </>
  )
}

export function FilePreview({ file, onClose }: { file: Transfer; onClose: () => void }) {
  const [imageStatus, setImageStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [preparing, setPreparing] = useState(false)
  const [shareHint, setShareHint] = useState('')
  const request = useRef<AbortController | null>(null)
  const prepared = useRef<File | null>(null)
  const url = `${downloadUrl(file.id)}/preview`
  const photo = appleMobile && imageName.test(file.name)
  const canSharePhoto = photo && !!navigator.share && !!navigator.canShare

  useEffect(() => () => request.current?.abort(), [])

  async function sharePhoto() {
    setShareHint('')
    if (!prepared.current) {
      const controller = new AbortController()
      request.current = controller
      setPreparing(true)
      try {
        const response = await fetch(url, { signal: controller.signal })
        if (!response.ok || !response.headers.get('Content-Type')?.startsWith('image/')) {
          throw new Error('Photo unavailable')
        }
        const blob = await response.blob()
        prepared.current = new File([blob], file.name, { type: blob.type })
      } catch {
        if (!controller.signal.aborted) setShareHint('Не удалось получить фото. Попробуй ещё раз.')
        return
      } finally {
        if (!controller.signal.aborted) setPreparing(false)
      }
    }

    const data = { files: [prepared.current] }
    if (!navigator.canShare(data)) {
      setShareHint('Этот формат нельзя открыть через меню «Поделиться».')
      return
    }
    if (navigator.userActivation?.isActive === false) {
      setShareHint('Фото готово. Нажми «Сохранить в Фото» ещё раз.')
      return
    }
    try {
      await navigator.share(data)
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return
      setShareHint('Не удалось открыть меню «Поделиться». Попробуй ещё раз.')
    }
  }

  return (
    <Dialog title={file.name} onClose={onClose} className={photo ? 'preview-dialog photo-save-dialog' : 'preview-dialog'}>
      {pdfName.test(file.name) ? (
        <Suspense fallback={<p role="status">Открываем PDF…</p>}>
          <PdfPreview url={url} />
        </Suspense>
      ) : (
        <div className="preview-image">
          {imageStatus === 'loading' && <p role="status">Открываем фото…</p>}
          {imageStatus === 'error'
            ? <p role="alert">Фото не открылось. Его можно скачать.</p>
            : <img src={url} alt={file.name} hidden={imageStatus !== 'ready'}
                onLoad={() => setImageStatus('ready')} onError={() => setImageStatus('error')} />}
        </div>
      )}
      <div className="preview-download">
        {canSharePhoto &&
          <GlassButton type="button" className="batch-action" material="tinted" pull={false} icon={<Icon name="photo" />}
            disabled={preparing} onClick={() => void sharePhoto()}>
            {preparing ? 'Готовим фото…' : 'Сохранить в Фото'}
          </GlassButton>}
        {shareHint && <p role="status">{shareHint}</p>}
        {photo && imageStatus === 'ready' &&
          <p>{canSharePhoto
            ? 'В меню iOS выбери «Save Image». Можно также удерживать фото.'
            : 'Удерживай фото и выбери «Save to Photos».'}</p>}
        <GlassButton asChild className="batch-action" material="tinted" pull={false} icon={<Icon name="download" />}>
          <a href={downloadUrl(file.id)} download>{photo ? 'Скачать в «Файлы»' : 'Скачать файл'}</a>
        </GlassButton>
      </div>
    </Dialog>
  )
}
