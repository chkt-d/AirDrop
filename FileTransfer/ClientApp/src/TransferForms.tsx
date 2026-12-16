import { useState, type FormEvent } from 'react'
import type { Device } from './api'

const maxFileSize = 25 * 1024 * 1024

type PairingProps = {
  onPair: (form: FormData) => Promise<void>
}

export function PairingForm({ onPair }: PairingProps) {
  const [pending, setPending] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setPending(true)
    try {
      await onPair(new FormData(event.currentTarget))
    } finally {
      setPending(false)
    }
  }

  return (
    <section id="pairing" className="card">
      <h2>Подключить устройство</h2>
      <p>Придумай имя для этого браузера. Ключ подключения находится на сервере.</p>
      <form onSubmit={submit}>
        <label>
          Имя устройства
          <input name="name" placeholder="Например, iPhone" maxLength={40} required />
        </label>
        <label>
          Ключ подключения
          <input type="password" name="key" autoCapitalize="off" spellCheck={false} required />
        </label>
        <button type="submit" disabled={pending}>Подключить</button>
      </form>
    </section>
  )
}

type SendFileProps = {
  devices: Device[]
  onSend: (form: FormData, recipientName: string) => Promise<boolean>
  onError: (message: string) => void
}

export function SendFileForm({ devices, onSend, onError }: SendFileProps) {
  const [recipient, setRecipient] = useState('')
  const [pending, setPending] = useState(false)
  const selected = devices.find(device => device.id === recipient)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const body = new FormData(form)
    const file = body.get('file')
    if (!selected) return

    if (!(file instanceof File) || file.size === 0 || file.size > maxFileSize) {
      onError('Выбери непустой файл размером до 25 МиБ.')
      return
    }

    setPending(true)
    try {
      if (await onSend(body, selected.name)) {
        const fileInput = form.elements.namedItem('file')
        if (fileInput instanceof HTMLInputElement) fileInput.value = ''
      }
    } finally {
      setPending(false)
    }
  }

  return (
    <section className="card">
      <h2>Отправить</h2>
      <form onSubmit={submit}>
        <label>
          Получатель
          <select
            name="recipientId"
            value={selected?.id ?? ''}
            onChange={event => setRecipient(event.currentTarget.value)}
            disabled={pending || devices.length === 0}
            required
          >
            <option value="">Выбери устройство</option>
            {devices.map(device => <option key={device.id} value={device.id}>{device.name}</option>)}
          </select>
        </label>
        <label>
          Файл до 25 МиБ
          <input name="file" type="file" disabled={pending} required />
        </label>
        <button type="submit" disabled={pending || !selected}>Отправить файл</button>
      </form>
      {devices.length === 0 && (
        <p className="hint">Открой сайт на другом устройстве и подключи его тем же ключом.</p>
      )}
    </section>
  )
}
