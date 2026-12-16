import { useState } from 'react'
import { downloadUrl, type Transfer } from './api'
import { Dialog } from './Help'
import { FileInfo, formatSize } from './FileInfo'
import { Icon } from './Icon'
import { Message } from './Message'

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
          {files.map(file => {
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
