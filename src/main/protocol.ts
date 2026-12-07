import { protocol } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import { store } from './store'
import { fileAccessRegistry } from './security'

const MIME_TYPES: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.webm': 'video/webm',
  '.mkv': 'video/x-matroska',
  '.mov': 'video/quicktime',
  '.avi': 'video/x-msvideo',
  '.wmv': 'video/x-ms-wmv',
  '.mpg': 'video/mpeg',
  '.mpeg': 'video/mpeg',
  '.ts': 'video/mp2t',
  '.m2ts': 'video/mp2t',
  '.flv': 'video/x-flv',
  '.3gp': 'video/3gpp',
  '.vob': 'video/mpeg',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.srt': 'text/plain; charset=utf-8',
  '.vtt': 'text/vtt; charset=utf-8',
  '.ass': 'text/plain; charset=utf-8',
  '.ssa': 'text/plain; charset=utf-8'
}

export interface RangeSpec {
  start: number
  end: number
}

const STRICT_DIGITS_RE = /^\d+$/

function parseStrictSafeInt(str: string): number | null {
  if (!STRICT_DIGITS_RE.test(str)) return null
  const val = Number(str)
  if (!Number.isSafeInteger(val) || val < 0) return null
  return val
}

/**
 * Strict RFC 7233 compliant HTTP Range parser.
 * Supports single prefix ranges (bytes=0-499), open-ended ranges (bytes=500-),
 * and suffix ranges (bytes=-500). Rejects partial numbers (e.g. "10abc"),
 * unsafe integers, and multi-range specs with 'invalid'.
 */
export function parseHttpRange(rangeHeader: string, fileSize: number): RangeSpec | 'invalid' | null {
  if (!rangeHeader || typeof rangeHeader !== 'string') {
    return null
  }
  const trimmed = rangeHeader.trim()
  if (!trimmed.toLowerCase().startsWith('bytes=')) {
    return null
  }

  const spec = trimmed.slice(6).trim()
  if (!spec || spec.includes(',')) {
    return 'invalid'
  }

  const dashIndex = spec.indexOf('-')
  if (dashIndex === -1) return 'invalid'

  const startStr = spec.slice(0, dashIndex).trim()
  const endStr = spec.slice(dashIndex + 1).trim()

  if (startStr === '' && endStr === '') {
    return 'invalid'
  }

  if (!Number.isSafeInteger(fileSize) || fileSize <= 0) {
    return 'invalid'
  }

  // Suffix range: bytes=-500 (meaning last 500 bytes)
  if (startStr === '') {
    const suffixLength = parseStrictSafeInt(endStr)
    if (suffixLength === null || suffixLength <= 0) return 'invalid'
    const actualSuffix = Math.min(suffixLength, fileSize)
    return {
      start: fileSize - actualSuffix,
      end: fileSize - 1
    }
  }

  const start = parseStrictSafeInt(startStr)
  if (start === null || start >= fileSize) return 'invalid'

  // Open-ended range: bytes=1000-
  if (endStr === '') {
    return {
      start,
      end: fileSize - 1
    }
  }

  // Explicit bounded range: bytes=0-499
  const end = parseStrictSafeInt(endStr)
  if (end === null || end < start) return 'invalid'

  return {
    start,
    end: Math.min(end, fileSize - 1)
  }
}

export function authorizeMediaPath(targetPath: string): void {
  fileAccessRegistry.authorizeMediaFile(targetPath)
}

export function isPathAuthorized(targetPath: string): boolean {
  return fileAccessRegistry.resolveAuthorizedProtocolFile(targetPath, store.getAuthorizationContext()) !== null
}

/**
 * Wraps a Node fs.ReadStream into a backpressure-aware Web ReadableStream
 * that pauses when downstream buffers fill and destroys the underlying FD
 * immediately on stream cancel or request abort.
 */
export function createWebStreamFromNode(
  nodeStream: fs.ReadStream,
  abortSignal?: AbortSignal
): ReadableStream<Uint8Array> {
  let closed = false

  const destroyStream = () => {
    if (!closed) {
      closed = true
      if (!nodeStream.destroyed) {
        nodeStream.destroy()
      }
    }
  }

  return new ReadableStream<Uint8Array>({
    start(controller) {
      const onAbort = () => {
        destroyStream()
        try {
          controller.close()
        } catch {}
      }

      if (abortSignal) {
        if (abortSignal.aborted) {
          onAbort()
          return
        }
        abortSignal.addEventListener('abort', onAbort, { once: true })
      }

      nodeStream.on('data', (chunk: Buffer | string) => {
        if (closed) return
        try {
          const bytes = typeof chunk === 'string' ? Buffer.from(chunk) : chunk
          controller.enqueue(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength))
          if (controller.desiredSize !== null && controller.desiredSize <= 0) {
            nodeStream.pause()
          }
        } catch {
          destroyStream()
        }
      })

      nodeStream.on('end', () => {
        closed = true
        abortSignal?.removeEventListener('abort', onAbort)
        try {
          controller.close()
        } catch {}
      })

      nodeStream.on('error', (err) => {
        closed = true
        abortSignal?.removeEventListener('abort', onAbort)
        try {
          controller.error(err)
        } catch {}
      })
    },
    pull() {
      if (!closed && nodeStream.isPaused()) {
        nodeStream.resume()
      }
    },
    cancel() {
      destroyStream()
    }
  })
}

export function registerMediaProtocol(getPlayablePathByVideoId?: (videoId: string) => string | null): void {
  protocol.handle('media', async (request) => {
    try {
      const method = (request.method || 'GET').toUpperCase()
      if (method !== 'GET' && method !== 'HEAD') {
        return new Response('Method Not Allowed', {
          status: 405,
          headers: { Allow: 'GET, HEAD' }
        })
      }

      const url = new URL(request.url)
      let targetPath: string | null = null

      // Support opaque video ID URLs: media://video/<videoId>
      if (url.hostname === 'video') {
        const videoId = decodeURIComponent(url.pathname.replace(/^\/+/, ''))
        if (videoId && getPlayablePathByVideoId) {
          targetPath = getPlayablePathByVideoId(videoId)
        } else if (videoId) {
          const v = store.getVideo(videoId)
          targetPath = v?.path ?? null
        }
      } else {
        targetPath = url.searchParams.get('path')
        if (!targetPath) {
          let p = decodeURIComponent(url.pathname)
          if (process.platform === 'win32' && p.startsWith('/')) {
            p = p.slice(1)
          }
          targetPath = p
        }
      }

      if (!targetPath) {
        return new Response('File Not Found', { status: 404 })
      }

      const authResult = fileAccessRegistry.resolveAuthorizedProtocolFile(
        targetPath,
        store.getAuthorizationContext()
      )

      if (!authResult) {
        console.warn('[Security] Blocked unauthorized media:// request')
        return new Response('Forbidden: Access to requested path is not authorized', { status: 403 })
      }

      const { canonicalPath, stat } = authResult
      const fileSize = stat.size
      const ext = path.extname(canonicalPath).toLowerCase()
      const contentType = MIME_TYPES[ext] || 'application/octet-stream'

      if (fileSize === 0) {
        return new Response(method === 'HEAD' ? null : new Uint8Array(0), {
          status: 200,
          headers: {
            'Content-Length': '0',
            'Content-Type': contentType,
            'Accept-Ranges': 'bytes',
            'X-Content-Type-Options': 'nosniff'
          }
        })
      }

      const rangeHeader = request.headers.get('range')

      if (rangeHeader) {
        const range = parseHttpRange(rangeHeader, fileSize)

        if (range === 'invalid') {
          return new Response(method === 'HEAD' ? null : 'Requested Range Not Satisfiable', {
            status: 416,
            headers: {
              'Content-Range': `bytes */${fileSize}`,
              'Accept-Ranges': 'bytes',
              'X-Content-Type-Options': 'nosniff'
            }
          })
        }

        if (range) {
          const { start, end } = range
          const chunkSize = end - start + 1

          if (method === 'HEAD') {
            return new Response(null, {
              status: 206,
              headers: {
                'Content-Range': `bytes ${start}-${end}/${fileSize}`,
                'Accept-Ranges': 'bytes',
                'Content-Length': chunkSize.toString(),
                'Content-Type': contentType,
                'X-Content-Type-Options': 'nosniff'
              }
            })
          }

          const nodeStream = fs.createReadStream(canonicalPath, { start, end })
          const webStream = createWebStreamFromNode(nodeStream, request.signal)

          return new Response(webStream, {
            status: 206,
            headers: {
              'Content-Range': `bytes ${start}-${end}/${fileSize}`,
              'Accept-Ranges': 'bytes',
              'Content-Length': chunkSize.toString(),
              'Content-Type': contentType,
              'X-Content-Type-Options': 'nosniff'
            }
          })
        }
      }

      if (method === 'HEAD') {
        return new Response(null, {
          status: 200,
          headers: {
            'Content-Length': fileSize.toString(),
            'Content-Type': contentType,
            'Accept-Ranges': 'bytes',
            'X-Content-Type-Options': 'nosniff'
          }
        })
      }

      const nodeStream = fs.createReadStream(canonicalPath)
      const webStream = createWebStreamFromNode(nodeStream, request.signal)

      return new Response(webStream, {
        status: 200,
        headers: {
          'Content-Length': fileSize.toString(),
          'Content-Type': contentType,
          'Accept-Ranges': 'bytes',
          'X-Content-Type-Options': 'nosniff'
        }
      })
    } catch (err: any) {
      console.error('Media protocol error:', err)
      return new Response('Internal Server Error', { status: 500 })
    }
  })
}
