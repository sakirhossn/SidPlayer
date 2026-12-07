import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

let mockTemp = ''
let mockUserData = ''

vi.mock('electron', () => ({
  app: {
    getPath: vi.fn((name: string) => (name === 'temp' ? mockTemp : mockUserData)),
    isPackaged: false
  }
}))

import {
  isDirectlyPlayable,
  buildAudioSwitchArgs,
  getCacheStats,
  clearMediaCache,
  enforceCacheQuota
} from '../src/main/transmuxer'
import { VideoItem } from '../src/shared/types'

describe('Transmuxer, Audio Switch Command & Cache Management', () => {
  const baseVideo: VideoItem = {
    id: '1',
    path: 'C:\\Videos\\sample.mp4',
    filename: 'sample.mp4',
    title: 'sample',
    duration: 100,
    size: 1000,
    resolution: '1080p',
    width: 1920,
    height: 1080,
    fps: 30,
    format: 'mp4',
    videoCodec: 'h264',
    audioCodec: 'aac',
    bitrate: 500000,
    dateAdded: Date.now(),
    dateModified: Date.now(),
    lastPlayed: 0,
    playCount: 0,
    resumePosition: 0,
    completed: false,
    isFavorite: false,
    thumbnailUrl: null,
    subtitles: [],
    audioTracks: [],
    isMissing: false,
    folder: 'C:\\Videos',
    fingerprint: '1000_100'
  }

  let rootTmp: string

  beforeEach(() => {
    rootTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sidplayer-transmux-'))
    mockTemp = path.join(rootTmp, 'temp')
    mockUserData = path.join(rootTmp, 'userData')
    fs.mkdirSync(path.join(mockTemp, 'SidPlayer', 'cache'), { recursive: true })
    fs.mkdirSync(path.join(mockUserData, 'thumbnails'), { recursive: true })
  })

  afterEach(() => {
    fs.rmSync(rootTmp, { recursive: true, force: true })
  })

  it('identifies directly playable vs transmux/transcode containers and codecs', () => {
    expect(isDirectlyPlayable(baseVideo)).toBe(true)
    expect(isDirectlyPlayable({ ...baseVideo, format: 'mpegts' })).toBe(false)
    expect(isDirectlyPlayable({ ...baseVideo, path: 'C:\\Videos\\lecture.ts' })).toBe(false)
    expect(isDirectlyPlayable({ ...baseVideo, format: 'avi', path: 'C:\\Videos\\old.avi' })).toBe(false)
    expect(isDirectlyPlayable({ ...baseVideo, audioCodec: 'ac3' })).toBe(false)
    expect(isDirectlyPlayable({ ...baseVideo, videoCodec: 'wmv3' })).toBe(false)
  })

  it('builds audio-switch FFmpeg command with explicit -f mp4, .mp4 output, and protocol whitelist', () => {
    const copyArgs = buildAudioSwitchArgs('D:\\Videos\\movie.mkv', 1, 'C:\\temp\\out.tmp.mp4', false)
    expect(copyArgs).toContain('-protocol_whitelist')
    expect(copyArgs).toContain('file,pipe')
    expect(copyArgs).toContain('-f')
    expect(copyArgs).toContain('mp4')
    expect(copyArgs).toContain('0:a:1')
    expect(copyArgs[copyArgs.length - 1].endsWith('.mp4')).toBe(true)

    const aacArgs = buildAudioSwitchArgs('D:\\Videos\\movie.mkv', 2, 'C:\\temp\\out.tmp.mp4', true)
    expect(aacArgs).toContain('aac')
    expect(aacArgs).toContain('0:a:2')
    expect(aacArgs).toContain('-f')
    expect(aacArgs).toContain('mp4')
  })

  it('evicts oldest cached files when exceeding quota and clears cache accurately', () => {
    const cacheDir = path.join(mockTemp, 'SidPlayer', 'cache')
    const f1 = path.join(cacheDir, 'old.mp4')
    const f2 = path.join(cacheDir, 'new.mp4')

    fs.writeFileSync(f1, Buffer.alloc(6000, 1))
    const oldTime = new Date(Date.now() - 60_000)
    fs.utimesSync(f1, oldTime, oldTime)

    fs.writeFileSync(f2, Buffer.alloc(6000, 2))

    expect(getCacheStats().transmuxBytes).toBe(12000)
    enforceCacheQuota(8000)
    expect(fs.existsSync(f1)).toBe(false)
    expect(fs.existsSync(f2)).toBe(true)

    const cleared = clearMediaCache('all')
    expect(cleared.totalBytes).toBe(0)
    expect(cleared.fileCount).toBe(0)
  })
})
