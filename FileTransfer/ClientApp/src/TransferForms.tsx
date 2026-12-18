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
  onSend: (recipient: Device, payload: Payload, onProgress: (progress: number) => void) => Promise<boolean>
}

export function SendForm({ devices, onSend }: SendProps) {
  const [recipient, setRecipient] = useState('')
  const [pending, setPending] = useState(false)
  const [progress, setProgress] = useState(0)
  const [file, setFile] = useState<File | null>(null)
  const [writing, setWriting] = useState(false)
  const [text, setText] = useState('')
  const selected = recipient ? devices.find(device => device.id === recipient)
    : devices.length === 1 ? devices[0] : undefined
  const overLimit = text.length > maxLength
  const ready = writing ? !overLimit && !!text.trim() : !!file
  const link = writing && !overLimit ? webLink(text) : null

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const payload = writing ? text : file
    if (!selected || !ready || !payload || pending) return
    setPending(true)
    setProgress(0)
    try {
      if (await onSend(selected, payload, setProgress)) {
        if (writing) setText('')
        else setFile(null)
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
            onChange={event => setRecipient(event.currentTarget.value)}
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
        ) : <FilePicker file={file} setFile={setFile} pending={pending} />}
      </div>
      <GlassButton className="send-button" type="submit" material="tinted" size="lg" pull={false}
        disabled={pending || !selected || !ready} aria-busy={pending}
        icon={pending ? <span className="spinner" /> : <Icon name="send" />} iconPosition="start">
        {pending ? (writing ? 'Отправляем…' : `Отправляем… ${Math.floor(progress * 100)}%`) : !writing ? 'Отправить файл' : link ? 'Отправить ссылку' : 'Отправить текст'}
      </GlassButton>
      {!pending && file && <p className="hint">Если загрузка прервётся, выбери тот же файл и повтори отправку.</p>}
    </form>
  )
}

type FilePickerProps = {
  file: File | null
  setFile: (value: File | null) => void
  pending: boolean
}

function FilePicker({ file, setFile, pending }: FilePickerProps) {
  const [dragging, setDragging] = useState(false)
  const [error, setError] = useState('')
  const picker = useRef<HTMLInputElement>(null)

  function choose(files: FileList | null) {
    if (!files?.length) return
    const next = files[0]
    if (files.length > 1 || next.size === 0 || next.size > maxFileSize) {
      setFile(null)
      setError(files.length > 1 ? 'Выбери один файл.' : next.size === 0
        ? 'Этот файл пуст. Выбери другой.' : 'Файл слишком большой. Выбери файл до 1 ГиБ.')
      return
    }
    setError('')
    setFile(next)
  }

  function drop(event: DragEvent) {
    event.preventDefault()
    setDragging(false)
    if (!pending) choose(event.dataTransfer.files)
  }

  return (
    <>
      <input ref={picker} type="file" name="file" hidden disabled={pending} onChange={event => {
        choose(event.currentTarget.files)
        event.currentTarget.value = ''
      }} />
      <div className={dragging ? 'dropzone dragging' : 'dropzone'}
        onDragOver={event => {
          event.preventDefault()
          if (!pending && event.dataTransfer.types.includes('Files')) setDragging(true)
        }}
        onDragLeave={() => setDragging(false)} onDrop={drop}>
        {file ? (
          <div className="selection">
            <div className="selected-file">
              <FileInfo name={file.name} size={file.size} />
              <button className="icon-button" aria-label="Убрать файл" type="button" disabled={pending}
                onClick={() => setFile(null)}>
                <Icon name="close" />
              </button>
            </div>
            <button type="button" className="link" disabled={pending} onClick={() => picker.current?.click()}>
              Выбрать другой файл
            </button>
          </div>
        ) : (
          <button className="choose" type="button" onClick={() => picker.current?.click()}>
            <img src={folder} width="104" height="84" alt="" />
            <strong>{dragging ? 'Отпусти файл' : 'Выбрать файл'}</strong>
            <span><span className="drag-tip">Или перетащи сюда · </span>До 1 ГиБ</span>
          </button>
        )}
      </div>
      {error && <p className="error" role="alert">{error}</p>}
    </>
  )
}
