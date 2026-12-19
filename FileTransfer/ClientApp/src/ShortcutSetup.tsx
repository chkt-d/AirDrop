import { useEffect, useState } from 'react'
import {
  createShortcutAccess, errorMessage, getShortcutAccess, revokeShortcutAccess, type Device, type Session,
} from './api'
import { Dialog } from './Help'
import { GlassButton } from './liquid-glass/glass-button'

export function ShortcutSetup({ token, devices, onClose }: {
  token: Session['token']; devices: Device[]; onClose: () => void
}) {
  const [access, setAccess] = useState<string | null>()
  const [recipient, setRecipient] = useState(devices.length === 1 ? devices[0].id : '')
  const [key, setKey] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [copied, setCopied] = useState('')
  const url = new URL('/api/shortcuts/send', window.location.origin).href
  const batchUrl = new URL('/api/shortcuts/batch', window.location.origin).href

  useEffect(() => {
    const request = new AbortController()
    getShortcutAccess(request.signal).then(result => {
      setAccess(result.recipientId)
      if (result.recipientId) setRecipient(result.recipientId)
    }).catch(error => {
      if (!request.signal.aborted) setError(errorMessage(error))
    })
    return () => request.abort()
  }, [])

  async function changeAccess(revoke: boolean) {
    setBusy(true)
    setError('')
    setCopied('')
    try {
      if (revoke) {
        await revokeShortcutAccess(token)
        setKey('')
        setAccess(null)
      } else {
        const result = await createShortcutAccess(token, recipient)
        setKey(result.key)
        setAccess(recipient)
      }
    } catch (error) {
      setError(errorMessage(error))
    } finally {
      setBusy(false)
    }
  }

  async function copy(value: string, label: string) {
    setError('')
    try {
      await navigator.clipboard.writeText(value)
      setCopied(label)
    } catch {
      setError('Не удалось скопировать. Выдели и скопируй значение вручную.')
    }
  }

  return (
    <Dialog title="Поделиться с iPhone" className="shortcut-dialog" onClose={onClose}>
      <p>Настрой команду один раз на iPhone. Она будет отправлять файлы выбранному устройству.</p>
      {access && <p role="status">Команда подключена к «{devices.find(device => device.id === access)?.name ?? 'Получателю'}».</p>}
      {devices.length ? (
        <form className="shortcut-settings" onSubmit={event => {
          event.preventDefault()
          void changeAccess(false)
        }}>
          <label className="field">
            Получатель
            <span className="control">
              <select value={recipient} onChange={event => setRecipient(event.target.value)} required disabled={busy}>
                <option value="" disabled>Выбрать устройство</option>
                {devices.map(device => <option key={device.id} value={device.id}>{device.name}</option>)}
              </select>
            </span>
          </label>
          <GlassButton type="submit" className="send-button" material="tinted" pull={false}
            disabled={busy || !recipient || access === undefined}>
            {access ? 'Выпустить новый ключ' : 'Создать ключ'}
          </GlassButton>
          {access && <p>Новый ключ заменит текущий в настройках «Передай». Обнови его и в самой команде.</p>}
          {access && <button className="link" type="button" disabled={busy}
            onClick={() => void changeAccess(true)}>Отключить команду</button>}
        </form>
      ) : <p>Сначала подключи устройство, на которое хочешь отправлять файлы.</p>}
      {error && <p role="alert">{error}</p>}
      {key && (
        <div className="shortcut-settings">
          <label className="field">Адрес отправки<span className="control"><input value={url} readOnly /></span></label>
          <GlassButton className="batch-action" material="tinted" pull={false} onClick={() => copy(url, 'Адрес скопирован')}>
            Скопировать адрес
          </GlassButton>
          <label className="field">Ключ команды<span className="control"><input value={key} readOnly autoComplete="off" /></span></label>
          <GlassButton className="batch-action" material="tinted" pull={false} onClick={() => copy(key, 'Ключ скопирован')}>
            Скопировать ключ
          </GlassButton>
          {copied && <span role="status">{copied}</span>}
        </div>
      )}
      <details className="shortcut-instructions" open={!!key || undefined}>
        <summary>Как настроить команду</summary>
        <ol>
          <li>В приложении «Команды» создай команду «Передай». В её настройках включи показ в меню «Поделиться» и выбери входные типы «Файлы» и «Изображения».</li>
          <li>Добавь «Повторить для каждого» и подставь «Входные данные команды».</li>
          <li>Внутри повтора добавь «Получить содержимое URL». Вставь адрес отправки и выбери метод <code>POST</code>.</li>
          <li>В заголовках добавь <code>X-Peredai-Shortcut</code> и вставь ключ. Для тела запроса выбери «Форма», добавь поле <code>file</code> типа «Файл» и подставь «Элемент повтора».</li>
          <li>В «Фото» или «Файлах» выбери нужные файлы и нажми «Поделиться» → «Передай».</li>
        </ol>
      </details>
      <details className="shortcut-instructions">
        <summary>Одна пачка на запуск команды</summary>
        <ol>
          <li>Перед блоком <strong>Repeat with Each</strong> добавь ещё одно действие <strong>Get Contents of URL</strong>.
            Вставь адрес <code>{batchUrl}</code>, выбери <code>POST</code> и добавь заголовок <code>X-Peredai-Shortcut</code> с тем же ключом.</li>
          <li>Внутри повтора, в запросе отправки файла, под <strong>Request Body → Form</strong> добавь поле <code>batchId</code> типа <strong>Text</strong>.</li>
          <li>В значении <code>batchId</code> нажми <strong>Select Variable</strong> и выбери <strong>Contents of URL</strong> у запроса <code>/batch</code>, который стоит перед повтором. Поле <code>file</code> по-прежнему получает <strong>Repeat Item</strong>.</li>
        </ol>
        <p>Старая команда продолжит работать. Файлы без пачки объединяются, если пришли от одного устройства одному получателю в течение минуты.</p>
        <GlassButton className="batch-action" material="tinted" pull={false} onClick={() => copy(batchUrl, 'Адрес создания пачки скопирован')}>
          Скопировать адрес создания пачки
        </GlassButton>
        {copied === 'Адрес создания пачки скопирован' && <span role="status">{copied}</span>}
      </details>
    </Dialog>
  )
}
