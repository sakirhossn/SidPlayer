import { app } from 'electron'
import { ChildProcess } from 'node:child_process'
import path from 'node:path'
import fs from 'node:fs'
import os from 'node:os'
import crypto from 'node:crypto'
import { VideoItem, PrepareMediaResult, PrepareMediaProgress, CacheStats } from '../shared/types'
export { findFfmpeg } from './binaries'
import { requireFfmpeg, spawnTrackedMediaProcess } from './binaries'
import { canonicalizeExistingFile } from './security'

const DEFAULT_MAX_CACHE_BYTES = 2 * 1024 * 1024 * 1024 // 2 GB
const MAX_STDERR_CHARS = 32_768
const REMUX_TIMEOUT_MS = 10 * 60_000
const TRANSCODE_TIMEOUT_MS = 60 * 60_000
const AUDIO_SWITCH_TIMEOUT_MS = 10 * 60_000
const GIF_TIMEOUT_MS = 90_000
const MAX_GIF_DURATION_SEC = 15

export function isDirectlyPlayable(video: VideoItem): boolean {
  const ext = path.extname(video.path).toLowerCase()
  const format = (video.format || '').toLowerCase()
  const videoCodec = (video.videoCodec || '').toLowerCase()
  const audioCodec = (video.audioCodec || '').toLowerCase()

  if (
    format.includes('mpegts') ||
    ext === '.ts' ||
    ext === '.m2ts' ||
    ext === '.mts' ||
    format.includes('avi') ||
    ext === '.avi' ||
    format.includes('flv') ||
    ext === '.flv' ||
    format.includes('asf') ||
    ext === '.wmv' ||
    ext === '.wma' ||
    ext === '.vob' ||
    ext === '.3gp'
  ) {
    return false
  }

  const unsupportedAudio = ['ac3', 'eac3', 'dts', 'truehd', 'wma', 'wmav2', 'mlp']
  if (unsupportedAudio.some((a) => audioCodec.includes(a))) {
    return false
  }

  const unsupportedVideo = ['mpeg2video', 'mpeg1video', 'wmv3', 'vc1', 'msmpeg4', 'dvvideo', 'rv40']
  if (unsupportedVideo.some((v) => videoCodec.includes(v))) {
    return false
  }

  return true
}

function getCacheDir(): string {
  const tempBase = typeof app !== 'undefined' && app?.getPath ? app.getPath('temp') : os.tmpdir()
  const dir = path.join(tempBase, 'SidPlayer', 'cache')
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true })
  }
  return dir
}

function getThumbDir(): string {
  const userData = typeof app !== 'undefined' && app?.getPath ? app.getPath('userData') : process.cwd()
  return path.join(userData, 'thumbnails')
}

function getSubCacheDir(): string {
  const tempBase = typeof app !== 'undefined' && app?.getPath ? app.getPath('temp') : os.tmpdir()
  return path.join(tempBase, 'SidPlayer', 'subtitles')
}

function getDirStats(dirPath: string): { bytes: number; count: number } {
  if (!fs.existsSync(dirPath)) return { bytes: 0, count: 0 }
  let bytes = 0
  let count = 0
  const walk = (d: string) => {
    let entries: fs.Dirent[]
    try {
      entries = fs.readdirSync(d, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      const full = path.join(d, entry.name)
      try {
        if (entry.isDirectory()) {
          walk(full)
        } else if (entry.isFile()) {
          bytes += fs.statSync(full).size
          count++
        }
      } catch {}
    }
  }
  walk(dirPath)
  return { bytes, count }
}

export function getCacheStats(): CacheStats {
  const transmux = getDirStats(getCacheDir())
  const thumbs = getDirStats(getThumbDir())
  const subs = getDirStats(getSubCacheDir())
  return {
    totalBytes: transmux.bytes + thumbs.bytes + subs.bytes,
    fileCount: transmux.count + thumbs.count + subs.count,
    maxBytes: DEFAULT_MAX_CACHE_BYTES,
    transmuxBytes: transmux.bytes,
    thumbnailBytes: thumbs.bytes,
    subtitleBytes: subs.bytes
  }
}

export function clearMediaCache(scope: 'all' | 'transmux' | 'thumbnails' | 'subtitles' = 'all'): CacheStats {
  const dirs: string[] = []
  if (scope === 'all' || scope === 'transmux') dirs.push(getCacheDir())
  if (scope === 'all' || scope === 'thumbnails') dirs.push(getThumbDir())
  if (scope === 'all' || scope === 'subtitles') dirs.push(getSubCacheDir())

  for (const dir of dirs) {
    if (!fs.existsSync(dir)) continue
    const walkDelete = (d: string) => {
      let entries: fs.Dirent[]
      try {
        entries = fs.readdirSync(d, { withFileTypes: true })
      } catch {
        return
      }
      for (const entry of entries) {
        const full = path.join(d, entry.name)
        if (activeTempFiles.has(full)) continue
        try {
          if (entry.isDirectory()) {
            walkDelete(full)
            try {
              fs.rmdirSync(full)
            } catch {}
          } else if (entry.isFile()) {
            fs.unlinkSync(full)
          }
        } catch {}
      }
    }
    walkDelete(dir)
  }

  return getCacheStats()
}

export function enforceCacheQuota(maxBytes = DEFAULT_MAX_CACHE_BYTES): void {
  const cacheDir = getCacheDir()
  if (!fs.existsSync(cacheDir)) return

  const files: Array<{ path: string; size: number; atimeMs: number }> = []
  let total = 0

  try {
    for (const entry of fs.readdirSync(cacheDir, { withFileTypes: true })) {
      if (!entry.isFile()) continue
      const full = path.join(cacheDir, entry.name)
      if (activeTempFiles.has(full)) continue
      try {
        const stat = fs.statSync(full)
        // Remove orphaned temp files older than 1 hour
        if (entry.name.includes('.tmp_') && Date.now() - stat.mtimeMs > 3_600_000) {
          fs.unlinkSync(full)
          continue
        }
        total += stat.size
        files.push({ path: full, size: stat.size, atimeMs: stat.atimeMs || stat.mtimeMs })
      } catch {}
    }
  } catch {
    return
  }

  if (total <= maxBytes) return

  const targetBytes = Math.floor(maxBytes * 0.85)
  files.sort((a, b) => a.atimeMs - b.atimeMs)

  for (const f of files) {
    if (total <= targetBytes) break
    try {
      fs.unlinkSync(f.path)
      total -= f.size
    } catch {}
  }
}

const activeTransmuxProcesses = new Map<string, ChildProcess>()
const inFlightPrepareJobs = new Map<string, Promise<PrepareMediaResult>>()
const inFlightAudioJobs = new Map<string, Promise<string>>()
const activeTempFiles = new Set<string>()

export async function cancelTransmux(videoId: string): Promise<void> {
  const proc = activeTransmuxProcesses.get(videoId)
  if (!proc) return
  activeTransmuxProcesses.delete(videoId)

  await new Promise<void>((resolve) => {
    let settled = false
    const done = () => {
      if (!settled) {
        settled = true
        resolve()
      }
    }
    proc.once('close', done)
    proc.once('error', done)
    try {
      if (!proc.killed) {
        proc.kill('SIGKILL')
      } else {
        done()
      }
    } catch {
      done()
    }
    setTimeout(done, 1500)
  })
}

function appendBoundedStderr(buf: string, chunk: string): string {
  const next = buf + chunk
  return next.length > MAX_STDERR_CHARS ? next.slice(-MAX_STDERR_CHARS) : next
}

function cleanupFileQuietly(filePath: string): void {
  activeTempFiles.delete(filePath)
  try {
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath)
  } catch {}
}

function promoteAtomicTempFile(tempPath: string, targetPath: string): void {
  if (!fs.existsSync(tempPath) || fs.statSync(tempPath).size <= 1024) {
    throw new Error('FFmpeg produced an empty or invalid output file')
  }
  const stagedBackup = `${targetPath}.old_${process.pid}_${crypto.randomUUID()}`
  const hadExisting = fs.existsSync(targetPath)
  try {
    if (hadExisting) {
      fs.renameSync(targetPath, stagedBackup)
    }
    fs.renameSync(tempPath, targetPath)
    if (hadExisting && fs.existsSync(stagedBackup)) {
      fs.unlinkSync(stagedBackup)
    }
  } catch (err) {
    if (hadExisting && !fs.existsSync(targetPath) && fs.existsSync(stagedBackup)) {
      try {
        fs.renameSync(stagedBackup, targetPath)
      } catch {}
    }
    throw err
  }
}

export function buildAudioSwitchArgs(
  inputPath: string,
  audioTrackIndex: number,
  outputPath: string,
  transcodeToAac: boolean
): string[] {
  const args = [
    '-protocol_whitelist', 'file,pipe',
    '-y',
    '-i', inputPath,
    '-map', '0:v:0?',
    '-map', `0:a:${audioTrackIndex}`,
    '-c:v', 'copy'
  ]
  if (transcodeToAac) {
    args.push('-c:a', 'aac', '-b:a', '192k')
  } else {
    args.push('-c:a', 'copy')
  }
  args.push('-f', 'mp4', '-movflags', '+faststart', outputPath)
  return args
}

export async function preparePlayableMedia(
  video: VideoItem,
  forceRemux = false,
  forceTranscode = false,
  onProgress?: (progress: PrepareMediaProgress) => void
): Promise<PrepareMediaResult> {
  const canon = canonicalizeExistingFile(video.path)
  if (!canon) {
    return {
      ready: false,
      playablePath: video.path,
      isOptimized: false,
      error: 'Media file does not exist or is not accessible.'
    }
  }

  const cacheDir = getCacheDir()
  const statSize = canon.stat.size
  const statMtime = canon.stat.mtimeMs

  const videoCodec = (video.videoCodec || '').toLowerCase()
  const audioCodec = (video.audioCodec || '').toLowerCase()
  const format = (video.format || '').toLowerCase()
  const ext = path.extname(canon.canonicalPath).toLowerCase()
  const isMpegTs = format.includes('mpegts') || ext === '.ts' || ext === '.m2ts'
  const isHEVC = videoCodec.includes('hevc') || videoCodec.includes('h265')

  const copyableVideoCodecs = ['h264', 'avc1', 'hevc', 'h265', 'vp9', 'av1']
  const canCopyVideo = copyableVideoCodecs.some((c) => videoCodec.includes(c))
  const shouldTranscodeVideo = forceTranscode || (forceRemux && isHEVC) || !canCopyVideo

  const cacheKey = crypto
    .createHash('sha256')
    .update(`${canon.canonicalPath}_${statSize}_${statMtime}_${shouldTranscodeVideo ? 'h264' : 'copy'}`)
    .digest('hex')
    .slice(0, 32)
  const cachedFilePath = path.join(cacheDir, `${cacheKey}.mp4`)

  if (!forceRemux && !forceTranscode && fs.existsSync(cachedFilePath)) {
    const cachedStat = fs.statSync(cachedFilePath)
    if (cachedStat.size > 1024) {
      return {
        ready: true,
        playablePath: cachedFilePath,
        isOptimized: true,
        mode: shouldTranscodeVideo ? 'transcode' : 'remux'
      }
    }
  }

  if (!forceRemux && !forceTranscode && isDirectlyPlayable(video)) {
    return {
      ready: true,
      playablePath: canon.canonicalPath,
      isOptimized: false,
      mode: 'direct'
    }
  }

  const existingJob = inFlightPrepareJobs.get(cacheKey)
  if (existingJob && !forceRemux && !forceTranscode) {
    return existingJob
  }

  const jobPromise = (async (): Promise<PrepareMediaResult> => {
    await cancelTransmux(video.id)

    let ffmpegPath: string
    try {
      ffmpegPath = requireFfmpeg()
    } catch (err: any) {
      return {
        ready: false,
        playablePath: canon.canonicalPath,
        isOptimized: false,
        error: err.message
      }
    }

    const tempFilePath = path.join(cacheDir, `${cacheKey}.tmp_${process.pid}_${crypto.randomUUID()}.mp4`)
    activeTempFiles.add(tempFilePath)

    const is4K = (video.width && video.width >= 3840) || (video.height && video.height >= 2160)
    const args: string[] = ['-protocol_whitelist', 'file,pipe', '-y', '-i', canon.canonicalPath]

    if (!shouldTranscodeVideo && canCopyVideo) {
      args.push('-c:v', 'copy')
    } else {
      args.push('-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20')
    }

    const copyableAudioCodecs = ['aac', 'mp3', 'opus', 'flac']
    const canCopyAudio = copyableAudioCodecs.some((a) => audioCodec.includes(a))

    if (canCopyAudio) {
      if (isMpegTs && audioCodec.includes('aac')) {
        args.push('-c:a', 'copy', '-bsf:a', 'aac_adtstoasc')
      } else {
        args.push('-c:a', 'copy')
      }
    } else {
      args.push('-c:a', 'aac', '-b:a', '192k')
    }

    args.push('-f', 'mp4', '-movflags', '+faststart', tempFilePath)

    const initialStatus = shouldTranscodeVideo
      ? is4K
        ? 'Transcoding 4K video to H.264 (may take time and temporary disk space)...'
        : 'Transcoding video to H.264...'
      : 'Remuxing container to MP4 for playback...'

    onProgress?.({
      videoId: video.id,
      percent: 0,
      status: initialStatus
    })

    return await new Promise<PrepareMediaResult>((resolve) => {
      const proc = spawnTrackedMediaProcess(ffmpegPath, args)
      activeTransmuxProcesses.set(video.id, proc)
      proc.stdout?.resume()

      let stderrBuffer = ''
      let timedOut = false
      const timeoutMs = shouldTranscodeVideo ? TRANSCODE_TIMEOUT_MS : REMUX_TIMEOUT_MS
      const timer = setTimeout(() => {
        timedOut = true
        try {
          proc.kill('SIGKILL')
        } catch {}
      }, timeoutMs)

      proc.stderr?.on('data', (data: Buffer) => {
        const text = data.toString()
        stderrBuffer = appendBoundedStderr(stderrBuffer, text)

        const match = text.match(/time=(\d{2}):(\d{2}):(\d{2}\.\d+)/)
        if (match && video.duration > 0) {
          const hours = parseFloat(match[1])
          const minutes = parseFloat(match[2])
          const seconds = parseFloat(match[3])
          const currentSecs = hours * 3600 + minutes * 60 + seconds
          const pct = Math.min(99, Math.max(1, Math.round((currentSecs / video.duration) * 100)))

          const statusMsg = shouldTranscodeVideo
            ? is4K
              ? `Transcoding 4K video to H.264 (${pct}%)...`
              : `Transcoding video (${pct}%)...`
            : `Remuxing ${format.toUpperCase() || 'video'} to MP4 (${pct}%)...`

          onProgress?.({
            videoId: video.id,
            percent: pct,
            status: statusMsg
          })
        }
      })

      proc.on('error', (err) => {
        clearTimeout(timer)
        activeTransmuxProcesses.delete(video.id)
        cleanupFileQuietly(tempFilePath)
        resolve({
          ready: false,
          playablePath: canon.canonicalPath,
          isOptimized: false,
          error: err.message
        })
      })

      proc.on('close', (code) => {
        clearTimeout(timer)
        activeTransmuxProcesses.delete(video.id)

        if (!timedOut && code === 0) {
          try {
            promoteAtomicTempFile(tempFilePath, cachedFilePath)
            activeTempFiles.delete(tempFilePath)
            enforceCacheQuota()

            onProgress?.({
              videoId: video.id,
              percent: 100,
              status: 'Ready'
            })

            resolve({
              ready: true,
              playablePath: cachedFilePath,
              isOptimized: true,
              mode: shouldTranscodeVideo ? 'transcode' : 'remux'
            })
            return
          } catch (err: any) {
            cleanupFileQuietly(tempFilePath)
            resolve({
              ready: false,
              playablePath: canon.canonicalPath,
              isOptimized: false,
              error: err.message
            })
            return
          }
        }

        cleanupFileQuietly(tempFilePath)
        resolve({
          ready: false,
          playablePath: canon.canonicalPath,
          isOptimized: false,
          error: timedOut
            ? 'Media preparation timed out'
            : `Process exited with code ${code}: ${stderrBuffer.slice(-300)}`
        })
      })
    })
  })()

  inFlightPrepareJobs.set(cacheKey, jobPromise)
  try {
    return await jobPromise
  } finally {
    inFlightPrepareJobs.delete(cacheKey)
  }
}

function runFfmpegJob(
  ffmpegPath: string,
  args: string[],
  timeoutMs: number,
  jobKey?: string
): Promise<{ code: number | null; stderr: string; timedOut: boolean }> {
  return new Promise((resolve, reject) => {
    const proc = spawnTrackedMediaProcess(ffmpegPath, args)
    if (jobKey) {
      activeTransmuxProcesses.set(jobKey, proc)
    }
    proc.stdout?.resume()

    let stderr = ''
    let timedOut = false
    const timer = setTimeout(() => {
      timedOut = true
      try {
        proc.kill('SIGKILL')
      } catch {}
    }, timeoutMs)

    proc.stderr?.on('data', (chunk: Buffer) => {
      stderr = appendBoundedStderr(stderr, chunk.toString())
    })

    proc.on('close', (code) => {
      clearTimeout(timer)
      if (jobKey) activeTransmuxProcesses.delete(jobKey)
      resolve({ code, stderr, timedOut })
    })

    proc.on('error', (err) => {
      clearTimeout(timer)
      if (jobKey) activeTransmuxProcesses.delete(jobKey)
      reject(err)
    })
  })
}

export async function switchAudioTrack(video: VideoItem, audioTrackIndex: number): Promise<string> {
  if (!Number.isInteger(audioTrackIndex) || audioTrackIndex < 0 || audioTrackIndex > 64) {
    throw new Error('Invalid audio track index')
  }

  const canon = canonicalizeExistingFile(video.path)
  if (!canon) {
    throw new Error('Media file does not exist or is not accessible')
  }

  const cacheDir = getCacheDir()
  const cacheKey = crypto
    .createHash('sha256')
    .update(`${canon.canonicalPath}_${canon.stat.size}_${canon.stat.mtimeMs}_a${audioTrackIndex}_mp4`)
    .digest('hex')
    .slice(0, 32)
  const cachedPath = path.join(cacheDir, `${cacheKey}.mp4`)

  if (fs.existsSync(cachedPath) && fs.statSync(cachedPath).size > 1024) {
    return cachedPath
  }

  const existing = inFlightAudioJobs.get(cacheKey)
  if (existing) {
    return existing
  }

  const job = (async (): Promise<string> => {
    const ffmpegPath = requireFfmpeg()
    const processKey = `audio_${video.id}`
    await cancelTransmux(processKey)

    const tempCopyPath = `${cachedPath}.tmp_${process.pid}_${crypto.randomUUID()}.mp4`
    activeTempFiles.add(tempCopyPath)

    try {
      const copyArgs = buildAudioSwitchArgs(canon.canonicalPath, audioTrackIndex, tempCopyPath, false)
      const res1 = await runFfmpegJob(ffmpegPath, copyArgs, AUDIO_SWITCH_TIMEOUT_MS, processKey)
      if (!res1.timedOut && res1.code === 0 && fs.existsSync(tempCopyPath) && fs.statSync(tempCopyPath).size > 1024) {
        promoteAtomicTempFile(tempCopyPath, cachedPath)
        activeTempFiles.delete(tempCopyPath)
        enforceCacheQuota()
        return cachedPath
      }
    } finally {
      cleanupFileQuietly(tempCopyPath)
    }

    const tempAacPath = `${cachedPath}.tmp_${process.pid}_${crypto.randomUUID()}.mp4`
    activeTempFiles.add(tempAacPath)

    try {
      const fallbackArgs = buildAudioSwitchArgs(canon.canonicalPath, audioTrackIndex, tempAacPath, true)
      const res2 = await runFfmpegJob(ffmpegPath, fallbackArgs, AUDIO_SWITCH_TIMEOUT_MS, processKey)
      if (!res2.timedOut && res2.code === 0 && fs.existsSync(tempAacPath) && fs.statSync(tempAacPath).size > 1024) {
        promoteAtomicTempFile(tempAacPath, cachedPath)
        activeTempFiles.delete(tempAacPath)
        enforceCacheQuota()
        return cachedPath
      }
      throw new Error(
        res2.timedOut
          ? 'Audio track switch timed out'
          : `Failed to switch audio track (code ${res2.code}): ${res2.stderr.slice(-240)}`
      )
    } finally {
      cleanupFileQuietly(tempAacPath)
    }
  })()

  inFlightAudioJobs.set(cacheKey, job)
  try {
    return await job
  } finally {
    inFlightAudioJobs.delete(cacheKey)
  }
}

export async function captureGifSegment(
  videoPath: string,
  startSec: number,
  endSec: number,
  targetDir?: string
): Promise<{ success: boolean; filePath?: string; error?: string }> {
  let tempOutPath = ''
  try {
    if (!Number.isFinite(startSec) || !Number.isFinite(endSec) || startSec < 0 || endSec <= startSec) {
      return { success: false, error: 'Invalid A-B segment timestamps' }
    }
    const duration = endSec - startSec
    if (duration > MAX_GIF_DURATION_SEC) {
      return {
        success: false,
        error: `GIF segment exceeds maximum duration of ${MAX_GIF_DURATION_SEC}s (selected ${duration.toFixed(1)}s)`
      }
    }

    const canon = canonicalizeExistingFile(videoPath)
    if (!canon) {
      return { success: false, error: 'Source video file not found' }
    }

    const ffmpegPath = requireFfmpeg()
    const destDir = targetDir || path.join(app.getPath('pictures'), 'SidPlayer')
    if (!fs.existsSync(destDir)) {
      fs.mkdirSync(destDir, { recursive: true })
    }

    const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
    const outPath = path.join(destDir, `segment_${timestamp}.gif`)
    tempOutPath = path.join(destDir, `segment_${timestamp}.tmp_${process.pid}_${crypto.randomUUID()}.gif`)
    activeTempFiles.add(tempOutPath)

    const args = [
      '-protocol_whitelist', 'file,pipe',
      '-y',
      '-ss', startSec.toFixed(3),
      '-t', Math.max(0.5, duration).toFixed(3),
      '-i', canon.canonicalPath,
      '-vf', 'fps=15,scale=480:-1:flags=lanczos,split[s0][s1];[s0]palettegen[p];[s1][p]paletteuse',
      '-f', 'gif',
      tempOutPath
    ]

    const res = await runFfmpegJob(ffmpegPath, args, GIF_TIMEOUT_MS)
    if (!res.timedOut && res.code === 0 && fs.existsSync(tempOutPath) && fs.statSync(tempOutPath).size > 0) {
      fs.renameSync(tempOutPath, outPath)
      activeTempFiles.delete(tempOutPath)
      return { success: true, filePath: outPath }
    }
    cleanupFileQuietly(tempOutPath)
    return {
      success: false,
      error: res.timedOut ? 'GIF export timed out' : `GIF export failed with code ${res.code}`
    }
  } catch (err: any) {
    if (tempOutPath) cleanupFileQuietly(tempOutPath)
    return { success: false, error: err.message }
  }
}
