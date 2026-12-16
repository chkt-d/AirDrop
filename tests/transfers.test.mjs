import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import test from 'node:test'

const dll = resolve('.artifacts/test-api/FileTransfer.dll')

async function start(storage) {
  const child = spawn('dotnet', [dll, '--urls', 'http://127.0.0.1:0'], {
    cwd: storage, windowsHide: true, stdio: ['ignore', 'pipe', 'inherit'],
    env: { ...process.env, StoragePath: storage, Logging__LogLevel__Default: 'Information' },
  })
  for await (const line of createInterface({ input: child.stdout })) {
    const url = line.match(/http:\/\/127\.0\.0\.1:\d+/)
    if (!url) continue
    child.stdout.resume()
    return {
      url: url[0],
      async stop() {
        const finished = once(child, 'exit')
        child.kill()
        await finished
      },
    }
  }
  throw new Error('API did not start')
}

test('Transfers preserve legacy files, isolate recipients and keep text after restart', async t => {
  const storage = await mkdtemp(join(tmpdir(), 'peredai-test-'))
  let server
  t.after(async () => {
    await server?.stop()
    await rm(storage, { recursive: true })
  })
  server = await start(storage)

  async function pair(name) {
    const session = await fetch(server.url + '/api/session')
    const { token } = await session.json()
    const headers = { cookie: session.headers.get('set-cookie').split(';')[0] }
    async function post(path, fields, csrf = true) {
      const body = new FormData()
      for (const [field, value] of Object.entries(fields)) body.set(field, value)
      if (csrf) body.set(token.name, token.value)
      return fetch(server.url + '/api/' + path, { method: 'POST', headers, body })
    }
    const key = (await readFile(join(storage, 'pairing-key.txt'), 'utf8')).trim()
    const paired = await post('devices', { name, key })
    assert.equal(paired.status, 204)
    headers.cookie += '; ' + paired.headers.get('set-cookie').split(';')[0]
    const get = path => fetch(server.url + '/api/' + path, { headers })
    const { device } = await (await get('session')).json()
    return { get, post, id: device.id }
  }

  const sender = await pair('Laptop')
  const receiver = await pair('Phone')
  const recipientId = receiver.id
  const send = text => sender.post('transfers', { recipientId, text })
  assert.equal((await send(' \t\n')).status, 400)
  assert.equal((await send('x'.repeat(10001))).status, 400)
  assert.equal((await sender.post('transfers', { recipientId: sender.id, text: 'self' })).status, 400)
  assert.equal((await sender.post('transfers', { recipientId, text: 'test' }, false)).status, 400)
  const file = new File(['ordinary file'], 'message.txt')
  assert.equal((await sender.post('transfers', { recipientId, file, text: 'mixed' })).status, 400)
  assert.equal((await sender.post('transfers', { recipientId, file })).status, 201)
  const text = ('  ' + 'я'.repeat(317) + '📬\n\tcode\n').padEnd(10000, ' ')
  const response = await send(text)
  assert.equal(response.status, 201)
  const { id } = await response.json()
  const path = 'transfers/' + id
  const url = 'https://example.org/a?b=1&c=2#link'
  assert.equal((await send(url)).status, 201)

  await server.stop()
  server = null
  // Metadata written by the original release has no message field.
  const legacy = randomUUID()
  const directory = join(storage, 'transfers', legacy.replaceAll('-', ''))
  await mkdir(directory)
  await writeFile(join(directory, 'content'), 'old')
  await writeFile(join(directory, 'metadata.json'), JSON.stringify({
    Id: legacy, RecipientId: recipientId, Name: 'old.txt', SenderName: 'Laptop',
    Size: 3, SentAt: new Date().toISOString(),
  }))
  server = await start(storage)
  const inbox = await (await receiver.get('inbox')).json()
  assert.equal(inbox.length, 4)
  assert.equal(inbox.filter(item => !item.message).length, 2)
  assert.equal(await (await receiver.get('transfers/' + legacy)).text(), 'old')
  assert(inbox.some(item => item.message?.preview === url && !item.message.truncated))
  const note = inbox.find(item => item.id === id)
  assert.equal(note.size, Buffer.byteLength(text))
  assert.deepEqual(note.message, { preview: text.slice(0, 319), truncated: true })
  assert.equal(await (await receiver.get(path)).text(), text)
  assert.equal((await fetch(server.url + '/api/' + path)).status, 401)
  assert.equal((await sender.get(path)).status, 404)
  assert.equal((await sender.post(path + '/delete', { confirm: 'delete' })).status, 404)
  assert.equal((await receiver.post(path + '/delete', { confirm: 'delete' })).status, 204)
  assert.equal((await receiver.get(path)).status, 404)
})
