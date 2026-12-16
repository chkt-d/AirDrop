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

export function sendTransfer(token: Session['token'], recipientId: string, payload: Payload) {
  const body = new FormData()
  body.set('recipientId', recipientId)
  if (typeof payload === 'string') body.set('text', payload)
  else body.set('file', payload)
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
