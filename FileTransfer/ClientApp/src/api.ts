export type Device = {
  id: string
  name: string
}

export type Session = {
  device: Device | null
  token: { name: string; value: string }
}

export type Transfer = {
  id: string
  name: string
  senderName: string
  size: number
  sentAt: string
  message?: { preview: string; truncated: boolean } | null
  batchId?: string | null
}

export type Payload = File | string

export class ApiError extends Error {
  constructor(public readonly status: number, message: string) {
    super(message)
  }
}

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch(`/api${path}`, options)
  if (!response.ok) {
    const body = await response.json().catch(() => null) as { message?: string } | null
    const message = response.status === 413
      ? 'Файл превышает допустимый размер.'
      : body?.message ?? 'Сервер не смог выполнить запрос. Попробуй ещё раз.'
    throw new ApiError(response.status, message)
  }
  if (response.status === 204) return undefined as T
  return response.json() as Promise<T>
}

function post<T>(path: string, token: Session['token'], body: FormData) {
  body.set(token.name, token.value)
  return request<T>(path, { method: 'POST', body })
}

export const getSession = (signal?: AbortSignal) => request<Session>('/session', { signal })
export const listDevices = (signal: AbortSignal) => request<Device[]>('/devices', { signal })
export const listInbox = (signal: AbortSignal) => request<Transfer[]>('/inbox', { signal })
export const pairDevice = (token: Session['token'], body: FormData) => post<void>('/devices', token, body)
export const downloadUrl = (id: string) => `/api/transfers/${encodeURIComponent(id)}`
export const batchZipUrl = (id: string) => `/api/batches/${encodeURIComponent(id)}/zip`
export const getShortcutAccess = (signal: AbortSignal) =>
  request<{ recipientId: string | null }>('/shortcuts/access', { signal })

export function createShortcutAccess(token: Session['token'], recipientId: string) {
  const body = new FormData()
  body.set('recipientId', recipientId)
  return post<{ key: string }>('/shortcuts/access', token, body)
}

export function revokeShortcutAccess(token: Session['token']) {
  const body = new FormData()
  body.set('confirm', 'revoke')
  return post<void>('/shortcuts/revoke', token, body)
}

const chunkSize = 4 * 1024 * 1024
const activeUploadKeys = new Set<string>()
type UploadStatus = { offset: number; hashes: string[]; complete: boolean }

export async function sendTransfer(token: Session['token'], senderId: string, recipientId: string, payload: Payload,
  onProgress: (progress: number) => void, batchId?: string) {
  if (typeof payload !== 'string') {
    const sample = new Blob([payload.slice(0, 65536), payload.slice(Math.max(0, payload.size - 65536))])
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', await sample.arrayBuffer()))
    const fingerprint = Array.from(digest).map(byte => byte.toString(16).padStart(2, '0')).join('')
    const identity = [senderId, recipientId, payload.name, payload.size]
    const legacy = `peredai-upload:${JSON.stringify(identity)}`
    const prefix = `peredai-upload-v2:${JSON.stringify([...identity, fingerprint])}:`
    const existing = Object.keys(localStorage).filter(key => key.startsWith(prefix) && !activeUploadKeys.has(key)).sort()
    let key = localStorage.getItem(legacy) && !activeUploadKeys.has(legacy) ? legacy : existing[0]
    if (!key) {
      let index = 0
      while (localStorage.getItem(prefix + index) || activeUploadKeys.has(prefix + index)) index++
      key = prefix + index
    }
    activeUploadKeys.add(key)
    try {
      const saved = localStorage.getItem(key)
      const upload: { id: string; batchId?: string } = saved
        ? saved.startsWith('{') ? JSON.parse(saved) as { id: string; batchId?: string } : { id: saved }
        : { id: crypto.randomUUID(), batchId }
      upload.batchId = batchId ?? upload.batchId
      localStorage.setItem(key, JSON.stringify(upload))
      const { id } = upload
      const path = `/uploads/${id}`
      const start = new FormData()
      start.set('recipientId', recipientId)
      start.set('name', payload.name)
      start.set('size', String(payload.size))
      if (upload.batchId) start.set('batchId', upload.batchId)
      const status = await post<UploadStatus>(path, token, start)
      for (let index = 0; index < status.hashes.length; index++) {
        const bytes = await payload.slice(index * chunkSize, Math.min((index + 1) * chunkSize, payload.size)).arrayBuffer()
        const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)))
          .map(byte => byte.toString(16).padStart(2, '0')).join('').toUpperCase()
        if (hash !== status.hashes[index]) {
          localStorage.removeItem(key)
          throw new ApiError(409, 'Файл изменился. Нажми «Отправить файл» ещё раз, чтобы начать заново.')
        }
      }
      if (!status.complete) {
        let offset = status.offset
        onProgress(offset / payload.size)
        while (offset < payload.size) {
          const body = new FormData()
          body.set('offset', String(offset))
          body.set('chunk', payload.slice(offset, offset + chunkSize), 'chunk')
          const result = await post<UploadStatus>(`${path}/chunk`, token, body)
          offset = result.offset
          onProgress(offset / payload.size)
        }
        const finish = new FormData()
        finish.set('confirm', 'complete')
        await post<{ id: string }>(`${path}/complete`, token, finish)
      }
      localStorage.removeItem(key)
      return { id }
    } finally {
      activeUploadKeys.delete(key)
    }
  }
  const body = new FormData()
  body.set('recipientId', recipientId)
  body.set('text', payload)
  return post<{ id: string }>('/transfers', token, body)
}

export async function readMessage(id: string, signal: AbortSignal) {
  const response = await fetch(downloadUrl(id), { signal })
  if (!response.ok) throw new ApiError(response.status, 'Не удалось открыть сообщение. Обнови входящие.')
  return response.text()
}

export function deleteTransfer(token: Session['token'], id: string) {
  const body = new FormData()
  body.set('confirm', 'delete')
  return post<void>(`/transfers/${encodeURIComponent(id)}/delete`, token, body)
}

export function errorMessage(error: unknown) {
  return error instanceof ApiError
    ? error.message
    : 'Не удалось связаться с сервером. Проверь подключение.'
}
