import { useEffect, useState, type ReactNode } from 'react'
import { errorMessage, readMessage, type Transfer } from './api'
import { Dialog } from './Help'
import { Icon } from './Icon'
import { webLink } from './webLink'

type MessageProps = {
  id: string
  message: NonNullable<Transfer['message']>
  details: ReactNode
  remove: ReactNode
}

export function Message({ id, message, details, remove }: MessageProps) {
  const [open, setOpen] = useState(false)
  const [manualCopy, setManualCopy] = useState(false)
  const { preview, truncated } = message
  const link = truncated ? null : webLink(preview)
  const label = link ? 'Скопировать ссылку' : 'Скопировать текст'

  function show(manual = false) {
    setManualCopy(manual)
    setOpen(true)
  }

  return (
    <>
      <span className={link ? 'file-icon url' : 'file-icon note'}>
        <Icon name={link ? 'link' : 'text'} size={22} />
      </span>
      <div className="file-info">
        {link ? (
          <a className="message-preview url-preview" href={link.href} dir="ltr"
            title={link.href} target="_blank" rel="noopener noreferrer">
            <Icon name="external" size={15} />{link.href}
          </a>
        ) : (
          <button type="button" className="message-preview" onClick={() => show()}
            title="Прочитать текст" aria-haspopup="dialog" dir="auto">
            {preview.trim() || 'Текст'}{truncated && '…'}
          </button>
        )}
        <div className="details">{details}</div>
      </div>
      <div className="actions">
        {truncated ? (
          <button type="button" className="icon-button download" onClick={() => show()}
            title="Открыть целиком" aria-label="Открыть целиком" aria-haspopup="dialog">
            <Icon name="expand" />
          </button>
        ) : (
          <CopyButton text={preview} label={label} onFailure={() => show(true)} compact />
        )}
        {remove}
      </div>
      {open && (
        <ReadMessage id={id} initialText={truncated ? null : preview} manualCopy={manualCopy}
          onClose={() => setOpen(false)} />
      )}
    </>
  )
}

type ReadProps = { id: string; initialText: string | null; manualCopy: boolean; onClose: () => void }

function ReadMessage({ id, initialText, manualCopy, onClose }: ReadProps) {
  const [text, setText] = useState(initialText)
  const [manual, setManual] = useState(manualCopy)
  const [error, setError] = useState('')
  const link = text ? webLink(text) : null

  useEffect(() => {
    if (initialText !== null) return
    const request = new AbortController()
    readMessage(id, request.signal).then(result => {
      if (!request.signal.aborted) setText(result)
    }).catch(reason => {
      if (!request.signal.aborted) setError(errorMessage(reason))
    })
    return () => request.abort()
  }, [id, initialText])

  return (
    <Dialog title={link ? 'Ссылка' : 'Текст'} onClose={onClose}>
      {error ? <p role="alert">{error}</p> : text === null ? <p role="status">Загружаем…</p> : (
        <>
          <pre className="message-full" dir="auto" tabIndex={0}>{text}</pre>
          {manual && <p role="alert">Браузер не разрешил копирование. Выдели текст и скопируй вручную.</p>}
          <div className="dialog-actions">
            {link && <a className="secondary open-url" href={link.href} target="_blank" rel="noopener noreferrer">Открыть</a>}
            <CopyButton text={text} label="Скопировать" onFailure={() => setManual(true)} />
          </div>
        </>
      )}
    </Dialog>
  )
}

type CopyProps = { text: string; label: string; compact?: boolean; onFailure: () => void }

function CopyButton({ text, label, compact, onFailure }: CopyProps) {
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const timer = window.setTimeout(() => setCopied(false), 2000)
    return () => window.clearTimeout(timer)
  }, [copied])

  async function copy() {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
    } catch {
      onFailure()
    }
  }

  const caption = copied ? 'Скопировано' : label
  return (
    <button className={compact ? 'icon-button download' : 'primary'} type="button"
      onClick={copy} title={caption} aria-label={caption} aria-live="polite">
      <Icon name={copied ? 'check' : 'copy'} />
      {!compact && caption}
    </button>
  )
}
