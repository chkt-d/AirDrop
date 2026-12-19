import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { appendFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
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

  const uploadId = randomUUID()
  const uploadPath = 'uploads/' + uploadId
  const first = Buffer.alloc(4 * 1024 * 1024, 97)
  const last = Buffer.from('last chunk')
  const batchId = randomUUID()
  const originalFields = { recipientId, name: 'large.bin', size: String(first.length + last.length) }
  const fields = { ...originalFields, batchId }
  assert.equal((await sender.post(uploadPath, fields, false)).status, 400)
  assert.equal((await sender.post(uploadPath, originalFields)).status, 200)
  assert.equal((await receiver.post(uploadPath, { ...fields, recipientId: sender.id })).status, 409)
  assert.equal((await sender.post(uploadPath + '/chunk', {
    offset: '0', chunk: new File([first], 'chunk'),
  })).status, 200)
  assert.equal((await sender.post(uploadPath + '/chunk', {
    offset: '0', chunk: new File([first], 'chunk'),
  })).status, 409)
  await server.stop()
  await appendFile(join(storage, 'uploads', uploadId.replaceAll('-', ''), 'content'), 'interrupted')
  server = await start(storage)
  const resumed = await (await sender.post(uploadPath, fields)).json()
  assert.equal(resumed.offset, first.length)
  assert.deepEqual(resumed.hashes, [createHash('sha256').update(first).digest('hex').toUpperCase()])
  assert.equal((await sender.post(uploadPath + '/complete', { confirm: 'complete' })).status, 409)
  assert.equal((await sender.post(uploadPath + '/chunk', {
    offset: String(first.length), chunk: new File([last], 'chunk'),
  })).status, 200)
  assert.equal((await sender.post(uploadPath + '/complete', { confirm: 'complete' })).status, 200)
  assert.equal((await sender.post(uploadPath + '/complete', { confirm: 'complete' })).status, 200)
  assert.equal((await (await sender.post(uploadPath, { ...fields, batchId: randomUUID() })).json()).complete, true)
  const firstInBatch = (await (await receiver.get('inbox')).json()).filter(item => item.batchId === batchId)
  assert.deepEqual(firstInBatch.map(item => item.id), [uploadId])
  assert.deepEqual(Buffer.from(await (await receiver.get('transfers/' + uploadId)).arrayBuffer()), Buffer.concat([first, last]))
  const anotherId = randomUUID()
  const anotherPath = 'uploads/' + anotherId
  assert.equal((await sender.post(anotherPath, { ...fields, size: '4' })).status, 200)
  assert.equal((await sender.post(anotherPath + '/chunk', { offset: '0', chunk: new File(['test'], 'chunk') })).status, 200)
  assert.equal((await sender.post(anotherPath + '/complete', { confirm: 'complete' })).status, 200)
  await server.stop()
  server = await start(storage)
  const batchFiles = (await (await receiver.get('inbox')).json()).filter(item => item.batchId === batchId)
  assert.equal(batchFiles.length, 2)
  assert.equal((await fetch(server.url + '/api/batches/' + batchId + '/zip')).status, 401)
  assert.equal((await sender.get('batches/' + batchId + '/zip')).status, 404)
  const zip = await receiver.get('batches/' + batchId + '/zip')
  assert.equal(zip.status, 200)
  const zipPath = join(storage, 'result.zip')
  await writeFile(zipPath, Buffer.from(await zip.arrayBuffer()))
  execFileSync('python', ['-c', `import sys, zipfile
with zipfile.ZipFile(sys.argv[1]) as archive:
    assert set(archive.namelist()) == {'large.bin', 'large (2).bin'}
    assert archive.read('large.bin') == b'a' * (4 * 1024 * 1024) + b'last chunk'
    assert archive.read('large (2).bin') == b'test'`, zipPath])
  assert.equal((await sender.post('uploads/' + randomUUID(), { ...fields, size: String(1024 ** 3 + 1) })).status, 400)
  for (let index = 0; index < 9; index++) {
    assert.equal((await sender.post('uploads/' + randomUUID(), { ...fields, size: String(1024 ** 3) })).status, 200)
  }
  assert.equal((await sender.post('uploads/' + randomUUID(), { ...fields, size: String(1024 ** 3) })).status, 507)

  const ordinary = inbox.find(item => item.name === file.name && !item.message)
  assert.equal((await receiver.post('transfers/' + ordinary.id + '/delete', { confirm: 'delete' })).status, 204)
  assert.equal((await sender.post('shortcuts/access', { recipientId }, false)).status, 400)
  assert.equal((await sender.post('shortcuts/access', { recipientId: sender.id })).status, 400)
  const { key } = await (await sender.post('shortcuts/access', { recipientId })).json()
  await server.stop()
  server = await start(storage)
  assert.deepEqual(await (await sender.get('shortcuts/access')).json(), { recipientId })
  const headers = { 'X-Peredai-Shortcut': key }
  assert.equal((await fetch(server.url + '/api/inbox', { headers })).status, 401)
  const body = new FormData()
  body.set('file', new File(['from iPhone'], 'shortcut.txt'))
  body.set('recipientId', sender.id)
  const shortcutSend = options => fetch(server.url + '/api/shortcuts/send', { method: 'POST', body, ...options })
  assert.equal((await shortcutSend()).status, 401)
  const sent = await shortcutSend({ headers })
  assert.equal(sent.status, 201)
  const { id: shortcutId } = await sent.json()
  assert.equal(await (await receiver.get('transfers/' + shortcutId)).text(), 'from iPhone')
  assert.equal((await sender.get('transfers/' + shortcutId)).status, 404)

  const inboxFile = async id => (await (await receiver.get('inbox')).json()).find(item => item.id === id)
  assert.equal((await inboxFile(shortcutId)).batchId, null)
  const { id: nearbyId } = await (await shortcutSend({ headers })).json()
  assert.equal((await inboxFile(shortcutId)).batchId, (await inboxFile(nearbyId)).batchId)
  assert.ok((await inboxFile(shortcutId)).batchId)
  assert.equal((await receiver.get('batches/' + (await inboxFile(shortcutId)).batchId + '/zip')).status, 200)

  const makeBatch = headers => fetch(server.url + '/api/shortcuts/batch', { method: 'POST', headers })
  assert.equal((await makeBatch()).status, 401)
  const batchResponse = await makeBatch(headers)
  assert.equal(batchResponse.status, 200)
  const runId = await batchResponse.text()
  const photoBody = new FormData()
  const photo = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jf2sAAAAASUVORK5CYII=', 'base64')
  photoBody.set('file', new File([photo], 'photo.png'))
  photoBody.set('batchId', 'invalid')
  assert.equal((await shortcutSend({ headers, body: photoBody })).status, 400)
  photoBody.set('batchId', runId)
  const firstPhoto = await shortcutSend({ headers, body: photoBody })
  assert.equal(firstPhoto.status, 201)
  const { id: photoId } = await firstPhoto.json()
  const photoBatch = (await inboxFile(photoId)).batchId
  assert.ok(photoBatch)
  assert.notEqual(photoBatch, (await inboxFile(shortcutId)).batchId)

  await server.stop()
  server = null
  const earlier = new Date(Date.now() - 61_000).toISOString()
  for (const id of [shortcutId, nearbyId, photoId]) {
    const metadataPath = join(storage, 'transfers', id.replaceAll('-', ''), 'metadata.json')
    const metadata = JSON.parse(await readFile(metadataPath, 'utf8'))
    metadata.SentAt = earlier
    if (metadata.AutoBatchStartedAt) metadata.AutoBatchStartedAt = earlier
    await writeFile(metadataPath, JSON.stringify(metadata))
  }
  server = await start(storage)
  const { id: laterId } = await (await shortcutSend({ headers })).json()
  assert.equal((await inboxFile(laterId)).batchId, null)
  const { id: laterPhotoId } = await (await shortcutSend({ headers, body: photoBody })).json()
  assert.equal((await inboxFile(laterPhotoId)).batchId, photoBatch)
  photoBody.set('batchId', await (await makeBatch(headers)).text())
  const { id: otherRunId } = await (await shortcutSend({ headers, body: photoBody })).json()
  assert.notEqual((await inboxFile(otherRunId)).batchId, photoBatch)
  const thirdSender = await pair('Other phone')
  const otherKey = await (await thirdSender.post('shortcuts/access', { recipientId })).json()
  photoBody.set('batchId', runId)
  const otherHeaders = { 'X-Peredai-Shortcut': otherKey.key }
  const { id: otherSenderId } = await (await shortcutSend({ headers: otherHeaders, body: photoBody })).json()
  assert.notEqual((await inboxFile(otherSenderId)).batchId, photoBatch)
  const { id: otherNearbyId } = await (await shortcutSend({ headers: otherHeaders })).json()
  assert.equal((await inboxFile(otherNearbyId)).batchId, null)
  const download = await receiver.get('transfers/' + photoId)
  assert.equal(download.headers.get('content-type'), 'image/png')
  assert.match(download.headers.get('content-disposition'), /^attachment;.*photo\.png/)
  assert.deepEqual(Buffer.from(await download.arrayBuffer()), photo)
  assert.equal((await receiver.get('transfers/' + photoId + '/preview')).headers.get('content-type'), 'image/png')

  assert.equal((await sender.post('shortcuts/revoke', { confirm: 'revoke' })).status, 204)
  assert.equal((await shortcutSend({ headers })).status, 401)
})
