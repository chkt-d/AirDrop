import { PDFDataRangeTransport } from 'pdfjs-dist/legacy/build/pdf.mjs'

export const pdfRangeSize = 64 * 1024

function requestRange(url: string, begin: number, end: number, signal: AbortSignal) {
  return fetch(url, { signal, headers: { Range: `bytes=${begin}-${end - 1}` } })
}

async function readRange(response: Response, begin: number, end: number, expectedLength?: number) {
  const match = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(response.headers.get('Content-Range') ?? '')
  const length = Number(match?.[3])
  const rangeEnd = Math.min(end, length)
  if (response.status !== 206 || !match || Number(match[1]) !== begin ||
      Number(match[2]) !== rangeEnd - 1 || !Number.isSafeInteger(length) || rangeEnd <= begin ||
      (expectedLength !== undefined && expectedLength !== length)) {
    await response.body?.cancel()
    throw new Error('Invalid PDF byte range')
  }
  const bytes = new Uint8Array(await response.arrayBuffer())
  if (bytes.length !== rangeEnd - begin) throw new Error('Incomplete PDF byte range')
  return { bytes, length }
}

export async function openPdfRanges(url: string, controller: AbortController, onError: () => void) {
  const { signal } = controller
  const response = await requestRange(url, 0, pdfRangeSize, signal)
  // A server without Range support may return the whole document.
  if (response.status === 200) return { data: new Uint8Array(await response.arrayBuffer()) }
  const { bytes, length } = await readRange(response, 0, pdfRangeSize)
  if (bytes.length === length) return { data: bytes }

  class PdfRanges extends PDFDataRangeTransport {
    override requestDataRange(begin: number, end: number) {
      void requestRange(url, begin, end, signal)
        .then(response => readRange(response, begin, end, length))
        .then(({ bytes }) => {
          if (!signal.aborted) this.onDataRange(begin, bytes)
        })
        .catch(() => {
          if (!signal.aborted) onError()
        })
    }

    override abort() {
      controller.abort()
    }
  }

  return { range: new PdfRanges(length, bytes, true) }
}
