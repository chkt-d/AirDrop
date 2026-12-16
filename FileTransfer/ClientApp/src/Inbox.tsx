import { useState } from 'react'
import { downloadUrl, type Transfer } from './api'
import { Dialog } from './Help'
import { FileInfo, formatSize } from './FileInfo'
import { Icon } from './Icon'

type InboxProps = {
  files: Transfer[]
  refreshing: boolean
  onRefresh: () => void
  onDelete: (file: Transfer) => Promise<void>
}

const date = new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

export function Inbox({ files, refreshing, onRefresh, onDelete }: InboxProps) {
  const [confirm, setConfirm] = useState<Transfer | null>(null)
  const [deleting, setDeleting] = useState<string | null>(null)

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
          {files.map(file => (
            <li key={file.id}>
              <FileInfo name={file.name} size={file.size}>
                <time dateTime={file.sentAt}>{date.format(new Date(file.sentAt))}</time>
                <span>От «{file.senderName}»</span>
              </FileInfo>
              <div className="actions">
                <a className="icon-button download" href={downloadUrl(file.id)} download
                  title="Скачать" aria-label={`Скачать ${file.name}`}>
                  <Icon name="download" />
                </a>
                <button className="icon-button delete" type="button" disabled={!!deleting}
                  title="Удалить" aria-label={`Удалить ${file.name}`} onClick={() => setConfirm(file)}>
                  {deleting === file.id ? <span className="spinner" /> : <Icon name="trash" size={19} />}
                </button>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <div className="empty">
          <Icon name="inbox" size={50} />
          <h2>Здесь пока пусто</h2>
          <p>Отправь файл с другого устройства. Он появится здесь автоматически.</p>
        </div>
      )}
      {confirm && (
        <Dialog title="Удалить файл?" onClose={() => setConfirm(null)}>
          <p>Файл «{confirm.name}» исчезнет с сервера. Восстановить его не получится.</p>
          <div className="dialog-actions">
            <button type="button" className="secondary" onClick={() => setConfirm(null)}>Отмена</button>
            <button type="button" className="primary" onClick={() => void remove(confirm)}>Удалить</button>
          </div>
        </Dialog>
      )}
    </section>
  )
}
