import { useRef, useState, type DragEvent, type FormEvent } from 'react'
import type { Device } from './api'
import { FileInfo } from './FileInfo'
import { Icon } from './Icon'
import letter from './letter.svg'
import stamp from './stamp.svg'

const maxFileSize = 25 * 1024 * 1024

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
      <div className="letterhead">
        <h1>Подключить<br />устройство</h1>
        <img src={stamp} alt="" width="127" height="104" />
      </div>
      <p className="intro">Передавай файлы между телефоном и&nbsp;компьютером.</p>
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
        <button className="primary" type="submit" disabled={pending}>
          {pending ? <><span className="spinner" /> Подключаем…</> : <><Icon name="link" size={22} /> Подключить</>}
        </button>
      </form>
    </section>
  )
}

type SendFileProps = {
  devices: Device[]
  onSend: (form: FormData, recipientName: string) => Promise<boolean>
}

export function SendFileForm({ devices, onSend }: SendFileProps) {
  const [recipient, setRecipient] = useState('')
  const [pending, setPending] = useState(false)
  const [file, setFile] = useState<File | null>(null)
  const [dragging, setDragging] = useState(false)
  const [error, setError] = useState('')
  const picker = useRef<HTMLInputElement>(null)
  const selected = recipient ? devices.find(device => device.id === recipient)
    : devices.length === 1 ? devices[0] : undefined

  function choose(files: FileList | null) {
    if (!files?.length) return
    const next = files[0]
    if (files.length > 1 || next.size === 0 || next.size > maxFileSize) {
      setFile(null)
      setError(files.length > 1 ? 'Выбери один файл.' : next.size === 0
        ? 'Этот файл пуст. Выбери другой.' : 'Файл слишком большой. Выбери файл до 25 МиБ.')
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

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!selected || !file || pending) return
    const body = new FormData()
    body.set('recipientId', selected.id)
    body.set('file', file)
    setPending(true)
    try {
      if (await onSend(body, selected.name)) setFile(null)
    } finally {
      setPending(false)
    }
  }

  return (
    <form className="send-form" onSubmit={submit}>
      <label className="field">
        Получатель
        <span className="control">
          <Icon name="devices" size={22} />
          <select name="recipientId" value={selected?.id ?? ''} required
            onChange={event => setRecipient(event.currentTarget.value)}
            disabled={pending || !devices.length}>
            <option value="" disabled>{devices.length ? 'Выбери устройство' : 'Нет других устройств'}</option>
            {devices.map(device => <option key={device.id} value={device.id}>{device.name}</option>)}
          </select>
          <Icon name="down" size={18} />
        </span>
      </label>
      {!devices.length && (
        <p className="hint">Открой «Передай» на другом устройстве и подключи его с тем же ключом под другим именем.</p>
      )}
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
            <img src={letter} width="100" height="78" alt="" />
            <strong>{dragging ? 'Отпусти файл' : 'Выбрать файл'}</strong>
            <span><span className="drag-tip">Или перетащи сюда. </span>До 25 МиБ</span>
          </button>
        )}
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      <button className="primary" type="submit" disabled={pending || !selected || !file}>
        {pending ? <><span className="spinner" /> Отправляем…</> : <><Icon name="send" /> Отправить файл</>}
      </button>
    </form>
  )
}
