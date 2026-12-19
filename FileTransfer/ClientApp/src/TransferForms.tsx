import { useRef, useState, type DragEvent, type FormEvent } from 'react'
import { webLink } from './webLink'
import type { Device, Payload } from './api'
import { FileInfo } from './FileInfo'
import { Icon } from './Icon'
import { GlassButton } from './liquid-glass/glass-button'
import folder from './folder.svg'

const maxFileSize = 1024 * 1024 * 1024

type PairingProps = {
  onPair: (form: FormData) => Promise<void>
  onHelp: () => void
  error?: string
}

export function PairingForm({ onPair, onHelp, error }: PairingProps) {
  const [pending, setPending] = useState(false)
  const [visible, setVisible] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending) return
    setPending(true)
    try {
      await onPair(new FormData(event.currentTarget))
    } finally {
      setPending(false)
    }
  }

  return (
    <section className="pairing">
      <div className="beacon" aria-hidden="true"><img src="/mark.svg" alt="" width="82" height="82" /></div>
      <h1>Подключить устройство</h1>
      <p className="intro">Передавай файлы, текст и ссылки между своими устройствами.</p>
      <form className="pair-form" onSubmit={submit}>
        <label className="field">
          Имя устройства
          <span className="control">
            <Icon name="devices" size={22} />
            <input name="name" autoComplete="off" placeholder="Например, iPhone" maxLength={40} required />
          </span>
        </label>
        <div className="field">
          <div className="row">
            <label htmlFor="key">Ключ подключения</label>
            <button type="button" className="link" onClick={onHelp}>Где взять?</button>
          </div>
          <div className="control">
            <Icon name="key" size={21} />
            <input id="key" name="key" type={visible ? 'text' : 'password'} placeholder="Введи ключ"
              autoCapitalize="off" autoCorrect="off" spellCheck={false} autoComplete="off" required />
            <button className="icon-button" type="button" onClick={() => setVisible(!visible)}
              aria-label={visible ? 'Скрыть ключ' : 'Показать ключ'}>
              <Icon name={visible ? 'hidden' : 'eye'} />
            </button>
          </div>
        </div>
        {error && <p className="error" role="alert">{error}</p>}
        <GlassButton className="send-button" type="submit" material="tinted" size="lg" pull={false}
          disabled={pending} aria-busy={pending} iconPosition="start"
          icon={pending ? <span className="spinner" /> : <Icon name="link" />}>
          {pending ? 'Подключаем…' : 'Подключить'}
        </GlassButton>
      </form>
    </section>
  )
}

const maxLength = 10000

type SendProps = {
  devices: Device[]
  onSend: (recipient: Device, payload: Payload, onProgress: (progress: number) => void, batchId?: string) => Promise<string | null>
}

type SelectedFile = {
  id: string
  file: File
  status: 'ready' | 'sending' | 'sent' | 'error'
  progress: number
  error?: string
  batchId?: string
}

export function SendForm({ devices, onSend }: SendProps) {
  const [recipient, setRecipient] = useState('')
  const [pending, setPending] = useState(false)
  const [files, setFiles] = useState<SelectedFile[]>([])
  const [writing, setWriting] = useState(false)
  const [text, setText] = useState('')
  const selected = recipient ? devices.find(device => device.id === recipient)
    : devices.length === 1 ? devices[0] : undefined
  const overLimit = text.length > maxLength
  const ready = writing ? !overLimit && !!text.trim() : files.some(item => item.status !== 'sent')
  const link = writing && !overLimit ? webLink(text) : null

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!selected || !ready || pending) return
    setPending(true)
    try {
      if (writing) {
        if (await onSend(selected, text, () => {}) === null) setText('')
      } else {
        const remaining = files.filter(item => item.status !== 'sent')
        const newBatchId = remaining.length > 1 ? crypto.randomUUID() : undefined
        const queue = remaining.map(item => ({ ...item, batchId: item.batchId ?? newBatchId }))
        const batchByFile = new Map(queue.map(item => [item.id, item.batchId]))
        setFiles(current => current.map(item => batchByFile.has(item.id)
          ? { ...item, batchId: batchByFile.get(item.id) }
          : item))
        let next = 0
        async function sendNext() {
          while (next < queue.length) {
            const item = queue[next++]
            const update = (changes: Partial<SelectedFile>) => setFiles(current =>
              current.map(entry => entry.id === item.id ? { ...entry, ...changes } : entry))
            update({ status: 'sending', error: undefined })
            try {
              const error = await onSend(selected!, item.file, progress => update({ progress }), item.batchId)
              update(error ? { status: 'error', error } : { status: 'sent', progress: 1 })
            } catch {
              update({ status: 'error', error: 'Не удалось отправить файл. Попробуй ещё раз.' })
            }
          }
        }
        await Promise.all(Array.from({ length: Math.min(3, queue.length) }, () => sendNext()))
        setFiles(current => current.every(item => item.status === 'sent') ? [] : current)
      }
    } finally {
      setPending(false)
    }
  }

  return (
    <form className="send-form" onSubmit={submit}>
      <label className="recipient control">
          <span className="recipient-icon">
          <Icon name="devices" size={22} />
          </span>
          <span>Получатель</span>
          <select name="recipientId" value={selected?.id ?? ''} required
            onChange={event => {
              setRecipient(event.currentTarget.value)
              setFiles(current => current.map(item => ({ ...item, status: 'ready', progress: 0, error: undefined, batchId: undefined })))
            }}
            disabled={pending || !devices.length}>
            <option value="" disabled>{devices.length ? 'Выбери устройство' : 'Нет других устройств'}</option>
            {devices.map(device => <option key={device.id} value={device.id}>{device.name}</option>)}
          </select>
          <Icon name="down" size={18} />
      </label>
      {!devices.length && (
        <p className="hint">Открой «Передай» на другом устройстве и подключи его с тем же ключом под другим именем.</p>
      )}
      <div>
        <div className="formats" role="group" aria-label="Что отправить">
          <button type="button" aria-pressed={!writing} disabled={pending} onClick={() => setWriting(false)}>
            <Icon name="file" size={18} /> Файл
          </button>
          <button type="button" aria-pressed={writing} disabled={pending} onClick={() => setWriting(true)}>
            <Icon name="text" size={18} /> Текст или ссылка
          </button>
        </div>
        {writing ? (
          <div className="composer">
            <textarea aria-label="Текст или ссылка" placeholder="Напиши заметку, вставь код или ссылку…"
              spellCheck={false} autoCorrect="off" autoCapitalize="off" dir="auto" disabled={pending}
              aria-invalid={overLimit} aria-describedby="length" value={text}
              onChange={event => setText(event.currentTarget.value)} />
            <div className="row">
              {link && <span className="domain" dir="ltr"><Icon name="link" size={16} />{link.hostname}</span>}
              <span id="length" className={overLimit ? 'over-limit' : undefined}>
                {overLimit ? 'Сократи текст на ' + (text.length - maxLength) : `${text.length} / 10 000`}
              </span>
            </div>
          </div>
        ) : <FilePicker files={files} setFiles={setFiles} pending={pending} />}
      </div>
      <GlassButton className="send-button" type="submit" material="tinted" size="lg" pull={false}
        disabled={pending || !selected || !ready} aria-busy={pending}
        icon={pending ? <span className="spinner" /> : <Icon name="send" />} iconPosition="start">
        {pending ? 'Отправляем…' : !writing ? (files.some(item => item.status === 'error') ? 'Повторить отправку' : files.length > 1 ? 'Отправить файлы' : 'Отправить файл') : link ? 'Отправить ссылку' : 'Отправить текст'}
      </GlassButton>
      {!pending && files.some(item => item.status === 'error') && <p className="hint">Успешно отправленные файлы не будут отправлены повторно.</p>}
    </form>
  )
}

type FilePickerProps = {
  files: SelectedFile[]
  setFiles: React.Dispatch<React.SetStateAction<SelectedFile[]>>
  pending: boolean
}

function FilePicker({ files, setFiles, pending }: FilePickerProps) {
  const [dragging, setDragging] = useState(false)
  const [error, setError] = useState('')
  const picker = useRef<HTMLInputElement>(null)

  function choose(list: FileList | null) {
    if (!list?.length) return
    const chosen = Array.from(list)
    const accepted = chosen.filter(file => file.size > 0 && file.size <= maxFileSize)
    setError(accepted.length === chosen.length ? '' : 'Некоторые файлы не добавлены. Выбери непустые файлы размером до 1 ГиБ.')
    setFiles(current => {
      const updated = [...current]
      for (const file of accepted) {
        updated.push({ id: crypto.randomUUID(), file, status: 'ready', progress: 0 })
      }
      return updated
    })
  }

  function drop(event: DragEvent) {
    event.preventDefault()
    setDragging(false)
    if (!pending) choose(event.dataTransfer.files)
  }

  return (
    <>
      <input ref={picker} type="file" name="file" multiple hidden disabled={pending} onChange={event => {
        choose(event.currentTarget.files)
        event.currentTarget.value = ''
      }} />
      <div className={dragging ? 'dropzone dragging' : 'dropzone'}
        onDragOver={event => {
          event.preventDefault()
          if (!pending && event.dataTransfer.types.includes('Files')) setDragging(true)
        }}
        onDragLeave={() => setDragging(false)} onDrop={drop}>
        {files.length ? (
          <div className="selection">
            <ul className="selected-files">
              {files.map(item => (
                <li key={item.id}>
                  <div className="selected-file">
                    <FileInfo name={item.file.name} size={item.file.size}>
                      <span className={item.status === 'error' ? 'upload-error' : ''}>
                        {item.status === 'sending' ? `Отправляем ${Math.floor(item.progress * 100)}%`
                          : item.status === 'sent' ? 'Отправлен' : item.status === 'error' ? item.error : 'Готов к отправке'}
                      </span>
                    </FileInfo>
                    <button className="icon-button" aria-label={`Убрать ${item.file.name}`} type="button" disabled={pending}
                      onClick={() => setFiles(current => current.filter(entry => entry.id !== item.id))}>
                      <Icon name="close" />
                    </button>
                  </div>
                  {item.status === 'sending' && <progress aria-label={`Загрузка ${item.file.name}`} max={1} value={item.progress} />}
                </li>
              ))}
            </ul>
            <button type="button" className="link" disabled={pending} onClick={() => picker.current?.click()}>
              Добавить файлы
            </button>
          </div>
        ) : (
          <button className="choose" type="button" onClick={() => picker.current?.click()}>
            <img src={folder} width="104" height="84" alt="" />
            <strong>{dragging ? 'Отпусти файлы' : 'Выбрать файлы'}</strong>
            <span><span className="drag-tip">Или перетащи сюда · </span>До 1 ГиБ на файл</span>
          </button>
        )}
      </div>
      {error && <p className="error" role="alert">{error}</p>}
    </>
  )
}
