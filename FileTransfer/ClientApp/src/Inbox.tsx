import { useState } from 'react'
import { batchZipUrl, downloadUrl, type Transfer } from './api'
import { Dialog } from './Help'
import { FileInfo, formatSize } from './FileInfo'
import { Icon } from './Icon'
import { Message } from './Message'
import { FilePreview, PreviewButton } from './FilePreview'
import { GlassButton } from './liquid-glass/glass-button'

type InboxProps = {
  files: Transfer[]
  refreshing: boolean
  onRefresh: () => void
  onDelete: (file: Transfer) => Promise<void>
}

const date = new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

function fileCount(count: number) {
  const last = count % 10
  const word = count % 100 >= 11 && count % 100 <= 14 ? 'файлов'
    : last === 1 ? 'файл' : last >= 2 && last <= 4 ? 'файла' : 'файлов'
  return `${count} ${word}`
}

export function Inbox({ files, refreshing, onRefresh, onDelete }: InboxProps) {
  const [confirm, setConfirm] = useState<Transfer | null>(null)
  const [deleting, setDeleting] = useState<string | null>(null)
  const [openBatch, setOpenBatch] = useState<string | null>(null)
  const [previewId, setPreviewId] = useState<string | null>(null)
  const preview = files.find(file => file.id === previewId)
  const groups = new Map<string, Transfer[]>()
  for (const file of files) {
    if (file.batchId) groups.set(file.batchId, [...(groups.get(file.batchId) ?? []), file])
  }
  const shown = new Set<string>()

  async function remove(file: Transfer) {
    setConfirm(null)
    setDeleting(file.id)
    try {
      await onDelete(file)
    } finally {
      setDeleting(null)
    }
  }

  return (
    <section className="inbox" aria-label="Входящие">
      <div className="row">
        <span>{files.length > 0 && `Всего ${formatSize(files.reduce((sum, file) => sum + file.size, 0))}`}</span>
        <button className="refresh" disabled={refreshing} type="button" onClick={onRefresh}
          aria-label="Обновить входящие">
          <Icon name="refresh" size={18} /> Обновить
        </button>
      </div>
      {files.length ? (
        <ul className="files">
          {files.map(file => {
            if (file.batchId) {
              if (shown.has(file.batchId)) return null
              shown.add(file.batchId)
              const batch = groups.get(file.batchId)!
              return (
                <li key={file.batchId}>
                  <span className="file-icon"><Icon name="files" size={23} /></span>
                  <button type="button" className="batch-summary file-info" onClick={() => setOpenBatch(file.batchId!)}>
                    <strong>Пачка файлов · {batch.length}</strong>
                    <span className="details">
                      <span>{formatSize(batch.reduce((sum, item) => sum + item.size, 0))}</span>
                      <time dateTime={file.sentAt}>{date.format(new Date(file.sentAt))}</time>
                      <span>От «{file.senderName}»</span>
                    </span>
                  </button>
                  <button type="button" className="icon-button" aria-label="Открыть пачку файлов"
                    onClick={() => setOpenBatch(file.batchId!)}><Icon name="down" /></button>
                </li>
              )
            }
            const details = (
              <>
                <time dateTime={file.sentAt}>{date.format(new Date(file.sentAt))}</time>
                <span>От «{file.senderName}»</span>
              </>
            )
            const removeButton = (
              <button className="icon-button delete" type="button" disabled={!!deleting}
                title="Удалить" aria-label={file.message ? 'Удалить сообщение' : `Удалить ${file.name}`}
                onClick={() => setConfirm(file)}>
                {deleting === file.id ? <span className="spinner" /> : <Icon name="trash" size={19} />}
              </button>
            )
            return (
              <li key={file.id}>
                {file.message ? (
                  <Message id={file.id} message={file.message} details={details} remove={removeButton} />
                ) : (
                  <>
                    <FileInfo name={file.name} size={file.size}>{details}</FileInfo>
                    <div className="actions">
                      <PreviewButton file={file} onOpen={setPreviewId} />
                      <a className="icon-button download" href={downloadUrl(file.id)} download
                        title="Скачать" aria-label={`Скачать ${file.name}`}>
                        <Icon name="download" />
                      </a>
                      {removeButton}
                    </div>
                  </>
                )}
              </li>
            )
          })}
        </ul>
      ) : (
        <div className="empty">
          <Icon name="inbox" size={50} />
          <h2>Здесь пока пусто</h2>
          <p>Отправь файл, текст или ссылку с другого устройства.</p>
        </div>
      )}
      {openBatch && groups.has(openBatch) && (
        <BatchDialog id={openBatch} files={groups.get(openBatch)!} onClose={() => setOpenBatch(null)}
          onPreview={setPreviewId}
          onDelete={file => { setOpenBatch(null); setConfirm(file) }} />
      )}
      {preview && <FilePreview key={preview.id} file={preview} onClose={() => setPreviewId(null)} />}
      {confirm && (
        <Dialog title={confirm.message ? 'Удалить сообщение?' : 'Удалить файл?'} onClose={() => setConfirm(null)}>
          <p>{confirm.message
            ? `Сообщение «${confirm.message.preview.slice(0, 100)}${confirm.message.preview.length > 100 ? '…' : ''}»`
            : `Файл «${confirm.name}»`} исчезнет с сервера. Восстановить его не получится.</p>
          <div className="dialog-actions">
            <button type="button" className="secondary" onClick={() => setConfirm(null)}>Отмена</button>
            <button type="button" className="primary danger" onClick={() => void remove(confirm)}>Удалить</button>
          </div>
        </Dialog>
      )}
    </section>
  )
}

function BatchDialog({ id, files, onClose, onDelete, onPreview }: {
  id: string; files: Transfer[]; onClose: () => void; onDelete: (file: Transfer) => void
  onPreview: (id: string) => void
}) {
  const [unselected, setUnselected] = useState(() => new Set<string>())
  const chosen = files.filter(file => !unselected.has(file.id))

  function downloadSeparately(items: Transfer[]) {
    for (const file of items) {
      const link = document.createElement('a')
      link.href = downloadUrl(file.id)
      link.download = file.name
      document.body.append(link)
      link.click()
      link.remove()
    }
  }

  return (
    <Dialog title="Пачка файлов" onClose={onClose}>
      <p>{fileCount(files.length)} · {formatSize(files.reduce((sum, file) => sum + file.size, 0))}</p>
      <ul className="batch-files">
        {files.map(file => (
          <li key={file.id}>
            <label className="batch-choice">
              <input type="checkbox" checked={!unselected.has(file.id)} aria-label={`Выбрать ${file.name}`}
                onChange={event => {
                  const checked = event.currentTarget.checked
                  setUnselected(current => {
                    const next = new Set(current)
                    if (checked) next.delete(file.id)
                    else next.add(file.id)
                    return next
                  })
                }} />
              <FileInfo name={file.name} size={file.size} />
            </label>
            <PreviewButton file={file} onOpen={onPreview} />
            <a className="icon-button download" href={downloadUrl(file.id)} download
              title="Скачать" aria-label={`Скачать ${file.name}`}><Icon name="download" /></a>
            <button type="button" className="icon-button delete" aria-label={`Удалить ${file.name}`}
              onClick={() => onDelete(file)}><Icon name="trash" size={19} /></button>
          </li>
        ))}
      </ul>
      <div className="batch-actions">
        <GlassButton type="button" className="batch-action" material="tinted" pull={false} disabled={!chosen.length}
          onClick={() => downloadSeparately(chosen)}>Скачать выбранные ({chosen.length})</GlassButton>
        <GlassButton type="button" className="batch-action" material="tinted" pull={false}
          onClick={() => downloadSeparately(files)}>Скачать все по отдельности</GlassButton>
        <GlassButton asChild className="send-button batch-zip" material="tinted" pull={false}>
          <a href={batchZipUrl(id)} download="peredai.zip">Скачать всю пачку ZIP</a>
        </GlassButton>
      </div>
      <p className="batch-download-hint">Для нескольких скачиваний браузер может запросить разрешение.</p>
    </Dialog>
  )
}
