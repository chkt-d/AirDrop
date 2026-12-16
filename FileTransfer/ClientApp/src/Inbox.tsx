import { useState } from 'react'
import { downloadUrl, type Transfer } from './api'

type InboxProps = {
  files: Transfer[]
  onRefresh: () => void
  onDelete: (file: Transfer) => Promise<void>
}

export function Inbox({ files, onRefresh, onDelete }: InboxProps) {
  return (
    <section className="card">
      <div className="section-head">
        <h2>Входящие</h2>
        <button className="secondary" type="button" onClick={onRefresh}>Обновить</button>
      </div>
      {files.length ? (
        <ul className="inbox">
          {files.map(file => <InboxFile key={file.id} file={file} onDelete={onDelete} />)}
        </ul>
      ) : (
        <p className="hint">Когда на это устройство отправят файл, он появится здесь.</p>
      )}
    </section>
  )
}

function InboxFile({ file, onDelete }: Pick<InboxProps, 'onDelete'> & { file: Transfer }) {
  const [deleting, setDeleting] = useState(false)
  const size = file.size < 1024 * 1024
    ? `${Math.max(1, Math.round(file.size / 1024))} КиБ`
    : `${(file.size / (1024 * 1024)).toLocaleString('ru', { maximumFractionDigits: 1 })} МиБ`

  async function remove() {
    if (!window.confirm(`Удалить «${file.name}» с сервера?`)) return
    setDeleting(true)
    try {
      await onDelete(file)
    } finally {
      setDeleting(false)
    }
  }

  return (
    <li>
      <strong>{file.name}</strong>
      <span className="details">
        От {file.senderName} · {size} · {new Date(file.sentAt).toLocaleString('ru')}
      </span>
      <div className="file-actions">
        <a className="download" href={downloadUrl(file.id)}>Скачать</a>
        <button className="secondary" type="button" disabled={deleting} onClick={() => void remove()}>
          Удалить
        </button>
      </div>
    </li>
  )
}
