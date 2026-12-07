import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

let testRoot = ''

vi.mock('electron', () => ({
  app: {
    getPath: vi.fn((name: string) => {
      if (name === 'temp') return path.join(testRoot, 'temp')
      if (name === 'pictures') return path.join(testRoot, 'pictures')
      return path.join(testRoot, 'userData')
    }),
    isPackaged: false
  }
}))

import { findFfmpeg, findFfprobe, resetBinaryCacheForTesting } from '../src/main/binaries'
import { probeMedia } from '../src/main/mediaInfo'
import { switchAudioTrack, captureGifSegment } from '../src/main/transmuxer'
import { extractEmbeddedSubtitle, parseSubtitleFile } from '../src/main/subtitles'
import { VideoItem } from '../src/shared/types'

describe('Real Media Fixtures Integration (FFmpeg / FFprobe)', () => {
  let multiTrackMkv = ''
  let unicodeMkv = ''
  let hasFfmpeg = false

  beforeAll(() => {
    resetBinaryCacheForTesting()
    testRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'sidplayer-media-fix-'))
    fs.mkdirSync(path.join(testRoot, 'temp'), { recursive: true })
    fs.mkdirSync(path.join(testRoot, 'pictures'), { recursive: true })
    fs.mkdirSync(path.join(testRoot, 'userData'), { recursive: true })

    const ffmpeg = findFfmpeg()
    const ffprobe = findFfprobe()
    hasFfmpeg = Boolean(ffmpeg && ffprobe)
    if (!hasFfmpeg || !ffmpeg) return

    const srtFile = path.join(testRoot, 'sample.srt')
    fs.writeFileSync(srtFile, '1\n00:00:00,000 --> 00:00:01,500\nHello SidPlayer\n')

    const ffmeta = path.join(testRoot, 'chapters.txt')
    fs.writeFileSync(
      ffmeta,
      ';FFMETADATA1\n[CHAPTER]\nTIMEBASE=1/1000\nSTART=0\nEND=1000\ntitle=Intro\n[CHAPTER]\nTIMEBASE=1/1000\nSTART=1000\nEND=2000\ntitle=Scene Two\n'
    )

    multiTrackMkv = path.join(testRoot, 'multi_audio.mkv')
    execFileSync(
      ffmpeg,
      [
        '-y',
        '-f', 'lavfi', '-i', 'testsrc=duration=2:size=320x240:rate=24',
        '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2',
        '-f', 'lavfi', '-i', 'sine=frequency=880:duration=2',
        '-i', srtFile,
        '-i', ffmeta,
        '-map_metadata', '4',
        '-map', '0:v:0',
        '-map', '1:a:0',
        '-map', '2:a:0',
        '-map', '3:s:0',
        '-metadata:s:a:0', 'language=eng',
        '-metadata:s:a:0', 'title=English Stereo',
        '-metadata:s:a:1', 'language=jpn',
        '-metadata:s:a:1', 'title=Japanese Stereo',
        '-metadata:s:s:0', 'language=eng',
        '-c:v', 'libx264', '-preset', 'ultrafast',
        '-c:a', 'aac',
        '-c:s', 'srt',
        multiTrackMkv
      ],
      { stdio: 'ignore', timeout: 20000 }
    )

    // Unicode + spaces path test
    const unicodeDir = path.join(testRoot, '日本語 フォルダー')
    fs.mkdirSync(unicodeDir, { recursive: true })
    unicodeMkv = path.join(unicodeDir, 'sample vidéo.mkv')
    fs.copyFileSync(multiTrackMkv, unicodeMkv)
  }, 30000)

  afterAll(() => {
    if (testRoot && fs.existsSync(testRoot)) {
      fs.rmSync(testRoot, { recursive: true, force: true })
    }
  })

  it('probes multi-audio MKV with chapters, embedded subtitles, and Unicode paths', async () => {
    if (!hasFfmpeg) return
    const probe = await probeMedia(unicodeMkv)
    expect(probe.duration).toBeGreaterThan(1.5)
    expect(probe.width).toBe(320)
    expect(probe.height).toBe(240)
    expect(probe.audioTracks.length).toBe(2)
    expect(probe.audioTracks[1].audioIndex).toBe(1)
    expect(probe.audioTracks[1].language).toBe('jpn')
    expect(probe.embeddedSubtitles.length).toBe(1)
    expect(probe.embeddedSubtitles[0].streamIndex).toBeTypeOf('number')
    expect(probe.chapters.length).toBe(2)
    expect(probe.chapters[0].title).toBe('Intro')
    expect(probe.chapters[1].title).toBe('Scene Two')
  })

  it('switches audio track to valid MP4 without corrupting cache or touching original', async () => {
    if (!hasFfmpeg) return
    const origStatBefore = fs.statSync(multiTrackMkv)
    const probe = await probeMedia(multiTrackMkv)
    const video: VideoItem = {
      id: 'mkv_test',
      path: multiTrackMkv,
      filename: 'multi_audio.mkv',
      title: 'multi_audio',
      duration: probe.duration,
      size: origStatBefore.size,
      resolution: probe.resolution,
      width: probe.width,
      height: probe.height,
      fps: probe.fps,
      format: probe.format,
      videoCodec: probe.videoCodec,
      audioCodec: probe.audioCodec,
      bitrate: probe.bitrate,
      dateAdded: Date.now(),
      dateModified: origStatBefore.mtimeMs,
      lastPlayed: 0,
      playCount: 0,
      resumePosition: 0,
      completed: false,
      isFavorite: false,
      thumbnailUrl: null,
      subtitles: probe.embeddedSubtitles,
      audioTracks: probe.audioTracks,
      isMissing: false,
      folder: testRoot,
      fingerprint: `${origStatBefore.size}_2`
    }

    const outMp4 = await switchAudioTrack(video, 1)
    expect(outMp4.endsWith('.mp4')).toBe(true)
    expect(fs.existsSync(outMp4)).toBe(true)
    expect(fs.statSync(outMp4).size).toBeGreaterThan(1024)

    const outProbe = await probeMedia(outMp4)
    expect(outProbe.audioTracks.length).toBe(1)
    expect(fs.statSync(multiTrackMkv).mtimeMs).toBe(origStatBefore.mtimeMs)
  })

  it('extracts and parses embedded subtitle track cleanly', async () => {
    if (!hasFfmpeg) return
    const probe = await probeMedia(multiTrackMkv)
    const streamIdx = probe.embeddedSubtitles[0].streamIndex!
    const extracted = await extractEmbeddedSubtitle(multiTrackMkv, streamIdx, 'srt')
    expect(fs.existsSync(extracted)).toBe(true)
    const cues = parseSubtitleFile(extracted)
    expect(cues.length).toBe(1)
    expect(cues[0].text).toBe('Hello SidPlayer')
  })

  it('exports bounded GIF segment and rejects oversized GIF requests', async () => {
    if (!hasFfmpeg) return
    const bad = await captureGifSegment(multiTrackMkv, 0, 25)
    expect(bad.success).toBe(false)

    const ok = await captureGifSegment(multiTrackMkv, 0, 1.2, path.join(testRoot, 'pictures'))
    expect(ok.success).toBe(true)
    expect(ok.filePath && fs.existsSync(ok.filePath)).toBe(true)
  })
})
