import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { parseHttpRange, createWebStreamFromNode } from '../src/main/protocol'
import { FileAccessRegistry, isWithinDirectory, MediaAuthorizationContext } from '../src/main/security'

let mockTempDir = ''
let mockUserDataDir = ''
let mockPicturesDir = ''

vi.mock('electron', () => ({
  app: {
    getPath: vi.fn((name: string) => {
      if (name === 'temp') return mockTempDir
      if (name === 'userData') return mockUserDataDir
      if (name === 'pictures') return mockPicturesDir
      return mockUserDataDir
    })
  },
  protocol: {
    handle: vi.fn()
  }
}))

describe('RFC 7233 HTTP Range Header Parser', () => {
  const fileSize = 1000

  it('parses standard bounded range (bytes=0-499)', () => {
    expect(parseHttpRange('bytes=0-499', fileSize)).toEqual({ start: 0, end: 499 })
  })

  it('parses open-ended range (bytes=500-)', () => {
    expect(parseHttpRange('bytes=500-', fileSize)).toEqual({ start: 500, end: 999 })
  })

  it('parses suffix range (bytes=-200) for last 200 bytes', () => {
    expect(parseHttpRange('bytes=-200', fileSize)).toEqual({ start: 800, end: 999 })
  })

  it('caps suffix range if larger than file size (bytes=-2000)', () => {
    expect(parseHttpRange('bytes=-2000', fileSize)).toEqual({ start: 0, end: 999 })
  })

  it('rejects partial numeric smuggling like bytes=0-10abc or bytes=10px-20', () => {
    expect(parseHttpRange('bytes=0-10abc', fileSize)).toBe('invalid')
    expect(parseHttpRange('bytes=10px-20', fileSize)).toBe('invalid')
    expect(parseHttpRange('bytes=-10abc', fileSize)).toBe('invalid')
  })

  it('rejects multi-range headers cleanly', () => {
    expect(parseHttpRange('bytes=0-10, 20-30', fileSize)).toBe('invalid')
  })

  it('returns invalid if start is beyond file size or start > end', () => {
    expect(parseHttpRange('bytes=1000-', fileSize)).toBe('invalid')
    expect(parseHttpRange('bytes=600-400', fileSize)).toBe('invalid')
    expect(parseHttpRange('bytes=-', fileSize)).toBe('invalid')
    expect(parseHttpRange('bytes=0-10', 0)).toBe('invalid')
  })

  it('returns null if header does not start with bytes=', () => {
    expect(parseHttpRange('none', fileSize)).toBeNull()
    expect(parseHttpRange('', fileSize)).toBeNull()
  })
})

describe('Canonical Containment, Extension Policy & LFI Prevention', () => {
  let rootTmp: string
  let watchedDir: string
  let siblingDir: string
  let outsideSecret: string
  let registry: FileAccessRegistry
  let ctx: MediaAuthorizationContext
  let lockedSet: Set<string>

  beforeEach(() => {
    rootTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sidplayer-proto-'))
    mockTempDir = path.join(rootTmp, 'temp')
    mockUserDataDir = path.join(rootTmp, 'userData')
    mockPicturesDir = path.join(rootTmp, 'pictures')
    watchedDir = path.join(rootTmp, 'Media')
    siblingDir = path.join(rootTmp, 'Media2')

    fs.mkdirSync(path.join(mockTempDir, 'SidPlayer', 'cache'), { recursive: true })
    fs.mkdirSync(path.join(mockUserDataDir, 'thumbnails'), { recursive: true })
    fs.mkdirSync(path.join(mockPicturesDir, 'SidPlayer'), { recursive: true })
    fs.mkdirSync(watchedDir, { recursive: true })
    fs.mkdirSync(siblingDir, { recursive: true })

    outsideSecret = path.join(rootTmp, 'secret.txt')
    fs.writeFileSync(outsideSecret, 'TOP_SECRET')
    fs.writeFileSync(path.join(mockUserDataDir, 'sidplayer_data.json'), '{"pin":"secret"}')
    fs.writeFileSync(path.join(mockUserDataDir, 'thumbnails', 'thumb.jpg'), 'jpg')
    fs.writeFileSync(path.join(mockTempDir, 'SidPlayer', 'cache', 'remux.mp4'), 'mp4')
    fs.writeFileSync(path.join(watchedDir, 'movie.mp4'), 'video')
    fs.writeFileSync(path.join(watchedDir, 'notes.txt'), 'not-media')
    fs.writeFileSync(path.join(siblingDir, 'evil.mp4'), 'sibling')

    registry = new FileAccessRegistry()
    lockedSet = new Set<string>()
    ctx = {
      isPathLocked: (p) => lockedSet.has(p.toLowerCase()),
      getRegisteredVideos: () => [],
      getWatchedFolders: () => [watchedDir]
    }
  })

  afterEach(() => {
    fs.rmSync(rootTmp, { recursive: true, force: true })
  })

  it('blocks sibling prefix bypass (Media2 vs Media)', () => {
    const siblingVideo = path.join(siblingDir, 'evil.mp4')
    expect(isWithinDirectory(siblingVideo, watchedDir)).toBe(false)
    expect(registry.resolveAuthorizedProtocolFile(siblingVideo, ctx)).toBeNull()
  })

  it('blocks arbitrary userData files like sidplayer_data.json while allowing thumbnails', () => {
    const dbFile = path.join(mockUserDataDir, 'sidplayer_data.json')
    const thumbFile = path.join(mockUserDataDir, 'thumbnails', 'thumb.jpg')
    expect(registry.resolveAuthorizedProtocolFile(dbFile, ctx)).toBeNull()
    expect(registry.resolveAuthorizedProtocolFile(thumbFile, ctx)).not.toBeNull()
  })

  it('blocks unsupported file extensions inside watched folders', () => {
    const txtInWatched = path.join(watchedDir, 'notes.txt')
    expect(registry.resolveAuthorizedProtocolFile(txtInWatched, ctx)).toBeNull()
    expect(registry.resolveAuthorizedProtocolFile(path.join(watchedDir, 'movie.mp4'), ctx)).not.toBeNull()
  })

  it('blocks Windows device namespace paths and files in locked folders', () => {
    expect(registry.resolveAuthorizedProtocolFile('\\\\.\\PhysicalDrive0', ctx)).toBeNull()
    const watchedVideo = path.join(watchedDir, 'movie.mp4')
    lockedSet.add(watchedVideo.toLowerCase())
    expect(registry.resolveAuthorizedProtocolFile(watchedVideo, ctx)).toBeNull()
  })

  it('revokes authorized path cleanly on removal', () => {
    const extra = path.join(siblingDir, 'evil.mp4')
    expect(registry.resolveAuthorizedProtocolFile(extra, ctx)).toBeNull()
    registry.authorizeMediaFile(extra)
    expect(registry.resolveAuthorizedProtocolFile(extra, ctx)).not.toBeNull()
    registry.revokeMediaFile(extra)
    expect(registry.resolveAuthorizedProtocolFile(extra, ctx)).toBeNull()
  })

  it('destroys underlying fs.ReadStream immediately when web stream is cancelled', async () => {
    const sample = path.join(watchedDir, 'movie.mp4')
    fs.writeFileSync(sample, Buffer.alloc(1024 * 64, 65))
    const nodeStream = fs.createReadStream(sample, { highWaterMark: 1024 })
    const webStream = createWebStreamFromNode(nodeStream)
    const reader = webStream.getReader()
    await reader.cancel('aborted-by-seek')
    expect(nodeStream.destroyed).toBe(true)
  })
})
