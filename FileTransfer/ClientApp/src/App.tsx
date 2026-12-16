import { useCallback, useEffect, useRef, useState } from 'react'
import {
  ApiError, deleteFile, errorMessage, getSession, listDevices, listInbox, pairDevice, sendFile,
  type Device, type Session, type Transfer,
} from './api'
import { Inbox } from './Inbox'
import { InstallButton } from './InstallButton'
import { PairingForm, SendFileForm } from './TransferForms'

export function App() {
  const [session, setSession] = useState<Session | null>(null)
  const [devices, setDevices] = useState<Device[]>([])
  const [files, setFiles] = useState<Transfer[]>([])
  const [notice, setNotice] = useState({ message: 'Подключаемся к серверу…', error: false })
  const refreshRequest = useRef<AbortController | null>(null)
  const device = session?.device

  const report = useCallback((message: string, error = false) => setNotice({ message, error }), [])

  const loadSession = useCallback(async (signal?: AbortSignal) => {
    const nextSession = await getSession(signal)
    if (!signal?.aborted) setSession(nextSession)
  }, [])

  const reportApiError = useCallback(async (error: unknown) => {
    if (error instanceof ApiError && error.status === 401) {
      setDevices([])
      setFiles([])
      setSession(null)
      try {
        await loadSession()
        report('Подключи это устройство, чтобы продолжить.', true)
      } catch (sessionError) {
        report(errorMessage(sessionError), true)
      }
    } else {
      report(errorMessage(error), true)
    }
  }, [loadSession, report])

  const refresh = useCallback(async (showErrors = true) => {
    if (!showErrors && refreshRequest.current) return
    refreshRequest.current?.abort()
    const request = new AbortController()
    refreshRequest.current = request
    try {
      const [nextDevices, nextFiles] = await Promise.all([
        listDevices(request.signal), listInbox(request.signal),
      ])
      if (!request.signal.aborted) {
        setDevices(nextDevices)
        setFiles(nextFiles)
      }
    } catch (error) {
      const signedOut = error instanceof ApiError && error.status === 401
      if (!request.signal.aborted && (showErrors || signedOut)) {
        await reportApiError(error)
      }
    } finally {
      if (refreshRequest.current === request) refreshRequest.current = null
    }
  }, [reportApiError])

  useEffect(() => {
    const request = new AbortController()
    loadSession(request.signal)
      .then(() => { if (!request.signal.aborted) report('') })
      .catch(error => { if (!request.signal.aborted) report(errorMessage(error), true) })
    return () => request.abort()
  }, [loadSession, report])

  useEffect(() => {
    if (!device) return
    function refreshVisible() {
      if (!document.hidden) void refresh(false)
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

  async function pair(body: FormData) {
    if (!session) return
    try {
      await pairDevice(session.token, body)
      await loadSession()
      report('Устройство подключено.')
    } catch (error) {
      await reportApiError(error)
    }
  }

  async function send(body: FormData, recipientName: string) {
    if (!session) return false
    report('Отправляем файл…')
    try {
      await sendFile(session.token, body)
      report(`Файл отправлен на «${recipientName}».`)
      return true
    } catch (error) {
      await reportApiError(error)
      return false
    }
  }

  async function remove(file: Transfer) {
    if (!session) return
    try {
      await deleteFile(session.token, file.id)
      setFiles(current => current.filter(item => item.id !== file.id))
      report('Файл удалён.')
      await refresh()
    } catch (error) {
      await reportApiError(error)
    }
  }

  return (
    <>
      <header className="top">
        <div className="top-inner">
          <a className="brand" href="/">
            <img src="/icon-192.png" width="38" height="38" alt="" />
            Передай
          </a>
          {device && <span className="device">{device.name}</span>}
          <InstallButton />
        </div>
      </header>
      <main>
        <h1>Передача файлов</h1>
        <p className={notice.error ? 'status error' : 'status'} role="status">{notice.message}</p>
        {session && (device ? (
          <div className="workspace">
            <SendFileForm devices={devices} onSend={send} onError={message => report(message, true)} />
            <Inbox files={files} onRefresh={() => void refresh()} onDelete={remove} />
          </div>
        ) : (
          <PairingForm onPair={pair} />
        ))}
        {!session && notice.error && (
          <button type="button" className="secondary" onClick={() => window.location.reload()}>
            Повторить
          </button>
        )}
      </main>
    </>
  )
}
