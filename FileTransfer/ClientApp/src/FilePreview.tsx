import { lazy, Suspense, useState } from 'react'
import { downloadUrl, type Transfer } from './api'
import { Dialog } from './Help'
import { Icon } from './Icon'
import { GlassButton } from './liquid-glass/glass-button'

const PdfPreview = lazy(() => import('./PdfPreview'))
const previewable = /\.(avif|bmp|gif|heic|heif|jpe?g|png|tiff?|webp|pdf)$/i

export function PreviewButton({ file, onOpen }: { file: Transfer; onOpen: (id: string) => void }) {
  if (!previewable.test(file.name)) return null
  return (
    <button className="icon-button preview-button" type="button" title="Предпросмотр"
      aria-label={`Предпросмотр ${file.name}`} onClick={() => onOpen(file.id)}>
      <Icon name="eye" />
    </button>
  )
}

export function FilePreview({ file, onClose }: { file: Transfer; onClose: () => void }) {
  const [imageStatus, setImageStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const url = `${downloadUrl(file.id)}/preview`
  return (
    <Dialog title={file.name} onClose={onClose} className="preview-dialog">
      {/\.pdf$/i.test(file.name) ? (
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
        <GlassButton asChild className="batch-action" material="tinted" pull={false} icon={<Icon name="download" />}>
          <a href={downloadUrl(file.id)} download>Скачать файл</a>
        </GlassButton>
      </div>
    </Dialog>
  )
}
