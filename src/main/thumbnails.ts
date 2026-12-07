import { app } from 'electron'
import { execFile } from 'node:child_process'
import path from 'node:path'
import fs from 'node:fs'
import crypto from 'node:crypto'
import { findFfmpeg } from './binaries'
import { canonicalizeExistingFile } from './security'

const MAX_CONCURRENT_THUMB_JOBS = 2
let activeThumbJobs = 0
const thumbWaitQueue: Array<() => void> = []

async function withThumbSemaphore<T>(fn: () => Promise<T>): Promise<T> {
  if (activeThumbJobs >= MAX_CONCURRENT_THUMB_JOBS) {
    await new Promise<void>((resolve) => thumbWaitQueue.push(resolve))
  }
  activeThumbJobs++
  try {
    return await fn()
  } finally {
    activeThumbJobs--
    const next = thumbWaitQueue.shift()
    if (next) next()
  }
}

function runFfmpegExec(ffmpegBin: string, args: string[], timeoutMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    execFile(ffmpegBin, args, { timeout: timeoutMs, windowsHide: true }, (err) => {
      resolve(!err)
    })
  })
}

export async function generateThumbnail(filePath: string, duration = 0): Promise<string | null> {
  try {
    const ffmpegBin = findFfmpeg()
    const canon = canonicalizeExistingFile(filePath)
    if (!ffmpegBin || !canon) return null

    const userData = app.getPath('userData')
    const thumbDir = path.join(userData, 'thumbnails')
    if (!fs.existsSync(thumbDir)) {
      fs.mkdirSync(thumbDir, { recursive: true })
    }

    const hash = crypto.createHash('md5').update(canon.canonicalPath).digest('hex')
    const thumbPath = path.join(thumbDir, `${hash}.jpg`)

    if (fs.existsSync(thumbPath) && fs.statSync(thumbPath).size > 0) {
      return `media://local?path=${encodeURIComponent(thumbPath)}`
    }

    return await withThumbSemaphore(async () => {
      let seekTime = 5
      if (duration > 20) {
        seekTime = Math.min(Math.floor(duration * 0.1), 120)
      }

      const tempPath = `${thumbPath}.tmp_${process.pid}_${crypto.randomUUID()}.jpg`
      const args = [
        '-protocol_whitelist', 'file,pipe',
        '-ss', seekTime.toString(),
        '-i', canon.canonicalPath,
        '-vframes', '1',
        '-vf', 'scale=480:-1',
        '-q:v', '3',
        '-f', 'image2',
        '-y',
        tempPath
      ]

      let ok = await runFfmpegExec(ffmpegBin, args, 10000)
      if (!ok || !fs.existsSync(tempPath)) {
        const fallbackArgs = [
          '-protocol_whitelist', 'file,pipe',
          '-ss', '00:00:01',
          '-i', canon.canonicalPath,
          '-vframes', '1',
          '-vf', 'scale=480:-1',
          '-q:v', '3',
          '-f', 'image2',
          '-y',
          tempPath
        ]
        ok = await runFfmpegExec(ffmpegBin, fallbackArgs, 5000)
      }

      if (ok && fs.existsSync(tempPath) && fs.statSync(tempPath).size > 0) {
        fs.renameSync(tempPath, thumbPath)
        return `media://local?path=${encodeURIComponent(thumbPath)}`
      }

      try {
        if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath)
      } catch {}
      return null
    })
  } catch (err) {
    console.error('Thumbnail generation error:', err)
    return null
  }
}

export async function generateFilmstrip(
  filePath: string,
  duration: number,
  count = 10
): Promise<string[]> {
  try {
    if (!duration || duration <= 2) return []
    const ffmpegBin = findFfmpeg()
    const canon = canonicalizeExistingFile(filePath)
    if (!ffmpegBin || !canon) return []

    const safeCount = Math.min(20, Math.max(1, Math.floor(count)))
    const userData = app.getPath('userData')
    const hash = crypto.createHash('md5').update(canon.canonicalPath).digest('hex')
    const stripDir = path.join(userData, 'thumbnails', 'filmstrip', hash)
    if (!fs.existsSync(stripDir)) {
      fs.mkdirSync(stripDir, { recursive: true })
    }

    const results: string[] = []
    const step = duration / (safeCount + 1)

    for (let i = 1; i <= safeCount; i++) {
      const seekSec = Math.round(step * i)
      const framePath = path.join(stripDir, `frame_${i}.jpg`)

      if (fs.existsSync(framePath) && fs.statSync(framePath).size > 0) {
        results.push(`media://local?path=${encodeURIComponent(framePath)}`)
        continue
      }

      const generated = await withThumbSemaphore(async () => {
        const tempPath = `${framePath}.tmp_${process.pid}_${crypto.randomUUID()}.jpg`
        const ok = await runFfmpegExec(
          ffmpegBin,
          [
            '-protocol_whitelist', 'file,pipe',
            '-ss', seekSec.toString(),
            '-i', canon.canonicalPath,
            '-vframes', '1',
            '-vf', 'scale=240:-1',
            '-q:v', '4',
            '-f', 'image2',
            '-y',
            tempPath
          ],
          6000
        )
        if (ok && fs.existsSync(tempPath) && fs.statSync(tempPath).size > 0) {
          fs.renameSync(tempPath, framePath)
          return `media://local?path=${encodeURIComponent(framePath)}`
        }
        try {
          if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath)
        } catch {}
        return null
      })

      if (generated) {
        results.push(generated)
      }
    }

    return results
  } catch (err) {
    console.warn('Failed to generate filmstrip:', err)
    return []
  }
}
