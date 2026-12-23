import { useCallback, useEffect, useRef, useState } from 'react'
import {
  ApiError, deleteTransfer, errorMessage, getSession, listDevices, listInbox, pairDevice, sendTransfer,
  type Device, type Payload, type Session, type Transfer,
} from './api'
import { Icon } from './Icon'
import { GlassTabs } from './liquid-glass/glass-tabs'
import './liquid-glass/controls.css'
import { Inbox } from './Inbox'
import { Help, InstallButton } from './Help'
import { ThemeButton } from './ThemeButton'
import { ShortcutSetup } from './ShortcutSetup'
import { PairingForm, SendForm } from './TransferForms'
import { webLink } from './webLink'

type Mailbox = { devices: Device[]; files: Transfer[] }
type Notice = { message: string; kind: 'sent' | 'deleted' | 'error' }

export function App() {
  const [session, setSession] = useState<Session | null>(null)
  const [mailbox, setMailbox] = useState<Mailbox | null>(null)
  const [notice, setNotice] = useState<Notice | null>(null)
  const [syncError, setSyncError] = useState('')
  const [refreshing, setRefreshing] = useState(false)
  const [help, setHelp] = useState<'key' | 'guide' | 'shortcut' | null>(null)
  const refreshRequest = useRef<AbortController | null>(null)
  const device = session?.device

  const loadSession = useCallback(async (signal?: AbortSignal) => {
    const nextSession = await getSession(signal)
    if (!signal?.aborted) setSession(nextSession)
  }, [])

  const reportApiError = useCallback(async (error: unknown) => {
    if (error instanceof ApiError && error.status === 401) {
      refreshRequest.current?.abort()
      setMailbox(null)
      setSyncError('')
      setSession(null)
      try {
        await loadSession()
        setNotice({ message: 'Подключи это устройство заново.', kind: 'error' })
      } catch (sessionError) {
        setNotice({ message: errorMessage(sessionError), kind: 'error' })
      }
    } else {
      setNotice({ message: errorMessage(error), kind: 'error' })
    }
  }, [loadSession])

  const refresh = useCallback(async (manual = false) => {
    if (!manual && refreshRequest.current) return
    refreshRequest.current?.abort()
    const request = new AbortController()
    refreshRequest.current = request
    if (manual) setRefreshing(true)
    try {
      const [devices, files] = await Promise.all([listDevices(request.signal), listInbox(request.signal)])
      if (request.signal.aborted) return
      setSyncError('')
      setMailbox(previous => {
        if (previous && previous.files.length === files.length && previous.devices.length === devices.length &&
          files.every((file, i) => file.id === previous.files[i].id && file.batchId === previous.files[i].batchId) &&
          devices.every((item, i) => item.id === previous.devices[i].id && item.name === previous.devices[i].name)
        ) return previous
        return { devices, files }
      })
    } catch (error) {
      if (request.signal.aborted) return
      if (error instanceof ApiError && error.status === 401) await reportApiError(error)
      else setSyncError(errorMessage(error))
    } finally {
      if (refreshRequest.current === request) {
        refreshRequest.current = null
        setRefreshing(false)
      }
    }
  }, [reportApiError])

  useEffect(() => {
    const request = new AbortController()
    loadSession(request.signal).catch(error => {
      if (!request.signal.aborted) void reportApiError(error)
    })
    return () => request.abort()
  }, [loadSession, reportApiError])

  useEffect(() => {
    if (!device) return
    function refreshVisible() {
      if (!document.hidden) void refresh()
    }
    void refresh()
    const interval = window.setInterval(refreshVisible, 5000)
    document.addEventListener('visibilitychange', refreshVisible)
    return () => {
      window.clearInterval(interval)
      document.removeEventListener('visibilitychange', refreshVisible)
      refreshRequest.current?.abort()
      refreshRequest.current = null
    }
  }, [device, refresh])

  useEffect(() => {
    if (!notice || notice.kind === 'error') return
    const timeout = window.setTimeout(() => setNotice(null), 4200)
    return () => window.clearTimeout(timeout)
  }, [notice])

  async function pair(body: FormData) {
    if (!session) return
    setNotice(null)
    try {
      await pairDevice(session.token, body)
      await loadSession()
    } catch (error) {
      await reportApiError(error)
    }
  }

  async function send(recipient: Device, payload: Payload, onProgress: (progress: number) => void, batchId?: string): Promise<string | null> {
    if (!session?.device) return 'Подключи это устройство заново.'
    setNotice(null)
    try {
      await sendTransfer(session.token, session.device.id, recipient.id, payload, onProgress, batchId)
      if (typeof payload === 'string') {
        const sent = webLink(payload) ? 'Ссылка отправлена' : 'Текст отправлен'
        setNotice({ message: `${sent} на «${recipient.name}».`, kind: 'sent' })
      }
      return null
    } catch (error) {
      if (typeof payload === 'string' || (error instanceof ApiError && error.status === 401)) await reportApiError(error)
      return errorMessage(error)
    }
  }

  async function remove(file: Transfer) {
    if (!session) return
    setNotice(null)
    try {
      await deleteTransfer(session.token, file.id)
      setMailbox(current => current && { ...current, files: current.files.filter(item => item.id !== file.id) })
      setNotice({ message: file.message ? 'Сообщение удалено.' : 'Файл удалён.', kind: 'deleted' })
      await refresh(true)
    } catch (error) {
      await reportApiError(error)
    }
  }

  return (
    <>
      <header className="top">
        <a className="brand" href="/">
          <img src="/mark.svg" width="39" height="39" alt="" />
          Передай
        </a>
        {device && (
          <span className="device" title={device.name}>
            <span className={syncError ? 'signal offline' : 'signal'} />
            <span>{device.name}</span>
          </span>
        )}
        <InstallButton />
        <ThemeButton />
        <button className="help" type="button" onClick={() => setHelp('guide')} aria-label="Помощь">
          <Icon name="help" size={21} /><span>Помощь</span>
        </button>
      </header>
      <main>
        <div className="sheet">
          {device ? (
            <Workspace key={device.id} mailbox={mailbox} syncError={syncError}
              refreshing={refreshing} onRefresh={() => void refresh(true)} onSend={send} onDelete={remove} />
          ) : session ? (
            <PairingForm onPair={pair} onHelp={() => setHelp('key')} error={notice?.message} />
          ) : (
            <div className="connecting" role="status">
              {notice ? (
                <>
                  <Icon name="warn" size={36} />
                  <p>{notice.message}</p>
                  <button className="primary" type="button" onClick={() => window.location.reload()}>Повторить</button>
                </>
              ) : <><span className="spinner" /> Подключаемся…</>}
            </div>
          )}
        </div>
        {device && notice && (
          <div className={`toast is-${notice.kind}`} role={notice.kind === 'error' ? 'alert' : 'status'}>
            <Icon name={notice.kind === 'error' ? 'warn' : 'check'} />
            <span>{notice.message}</span>
            <button type="button" className="icon-button" aria-label="Закрыть сообщение" onClick={() => setNotice(null)}>
              <Icon name="close" size={18} />
            </button>
          </div>
        )}
      </main>
      {help === 'shortcut' && device && session && mailbox && (
        <ShortcutSetup token={session.token} devices={mailbox.devices} onClose={() => setHelp(null)} />
      )}
      {(help === 'key' || help === 'guide') && <Help topic={help} onClose={() => setHelp(null)}
        onShortcut={device && mailbox ? () => setHelp('shortcut') : undefined} />}
    </>
  )
}

type WorkspaceProps = {
  mailbox: Mailbox | null
  syncError: string
  refreshing: boolean
  onRefresh: () => void
  onSend: (recipient: Device, payload: Payload, onProgress: (progress: number) => void, batchId?: string) => Promise<string | null>
  onDelete: (file: Transfer) => Promise<void>
}

function Workspace({ mailbox, syncError, refreshing, onRefresh, onSend, onDelete }: WorkspaceProps) {
  const [incoming, setIncoming] = useState(false)
  return (
    <section className="workspace" aria-label="Передача между устройствами">
      <GlassTabs
        aria-label="Разделы"
        className="views"
        size="lg"
        highlightClassName="view-lens"
        value={incoming ? 'inbox' : 'send'}
        onValueChange={value => setIncoming(value === 'inbox')}
        options={[
          { value: 'send', label: 'Отправить', icon: <Icon name="send" /> },
          {
            value: 'inbox', icon: <Icon name="inbox" />,
            label: <>Входящие{mailbox && mailbox.files.length > 0 &&
              <span className="count">{mailbox.files.length}</span>}</>,
          },
        ]}
      />
      {syncError && <p className="error" role="alert">{syncError}</p>}
      {mailbox ? (
        <div className="transfer-panes">
          <div className="send-pane" inert={incoming}>
            <SendForm devices={mailbox.devices} onSend={onSend} />
          </div>
          {incoming && (
            <Inbox files={mailbox.files} refreshing={refreshing} onRefresh={onRefresh} onDelete={onDelete} />
          )}
        </div>
      ) : (
        <div className="connecting" role="status">
          {syncError
            ? <button className="secondary" type="button" onClick={onRefresh}>Повторить</button>
            : <><span className="spinner" /> Загружаем устройства…</>}
        </div>
      )}
    </section>
  )
}
