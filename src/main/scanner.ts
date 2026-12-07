import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { BrowserWindow } from 'electron'
import { VideoItem, ScanProgress } from '../shared/types'
import { isSupportedVideoExtension } from '../shared/media'
import { probeMedia } from './mediaInfo'
import { generateThumbnail } from './thumbnails'
import { detectSiblingSubtitles } from './subtitles'
import { store } from './store'
import { canonicalizeExistingDir, canonicalizeExistingFile, isWithinDirectory, normalizeCasePath } from './security'

let cancelScanFlag = false

export function cancelScan(): void {
  cancelScanFlag = true
}

export async function scanFolder(
  folderPath: string,
  includeSubfolders: boolean,
  window?: BrowserWindow | null
): Promise<VideoItem[]> {
  cancelScanFlag = false

  const canonicalRootOrNull = canonicalizeExistingDir(folderPath)
  if (!canonicalRootOrNull) {
    throw new Error('Selected folder does not exist or is not accessible')
  }
  const canonicalRoot: string = canonicalRootOrNull

  if (store.isPathLocked(canonicalRoot)) {
    throw new Error('This folder is locked with a PIN. Unlock it before scanning.')
  }

  const emitProgress = (progress: ScanProgress) => {
    if (window && !window.isDestroyed()) {
      window.webContents.send('scan-progress', progress)
    }
  }

  emitProgress({ current: 0, total: 0, currentFile: canonicalRoot, phase: 'counting' })

  const filePaths: string[] = []
  const visitedDirs = new Set<string>()
  const MAX_SCANNED_FILES = 25_000

  function walk(dir: string) {
    if (cancelScanFlag || filePaths.length >= MAX_SCANNED_FILES) return
    const realDir = canonicalizeExistingDir(dir)
    if (!realDir) return
    const dirKey = normalizeCasePath(realDir)
    if (visitedDirs.has(dirKey)) return // Symlink/junction loop guard
    if (!isWithinDirectory(realDir, canonicalRoot, true)) return // Escape guard
    if (store.isPathLocked(realDir)) return

    visitedDirs.add(dirKey)

    try {
      const entries = fs.readdirSync(realDir, { withFileTypes: true })
      for (const entry of entries) {
        if (cancelScanFlag || filePaths.length >= MAX_SCANNED_FILES) return
        const fullPath = path.join(realDir, entry.name)
        if (entry.isDirectory()) {
          if (includeSubfolders) {
            walk(fullPath)
          }
        } else if (entry.isSymbolicLink()) {
          const linkedDir = canonicalizeExistingDir(fullPath)
          if (linkedDir) {
            if (includeSubfolders) walk(linkedDir)
          } else {
            const linkedFile = canonicalizeExistingFile(fullPath)
            if (
              linkedFile &&
              isSupportedVideoExtension(linkedFile.canonicalPath) &&
              isWithinDirectory(linkedFile.canonicalPath, canonicalRoot) &&
              !store.isPathLocked(linkedFile.canonicalPath)
            ) {
              filePaths.push(linkedFile.canonicalPath)
            }
          }
        } else if (entry.isFile()) {
          if (isSupportedVideoExtension(fullPath)) {
            filePaths.push(fullPath)
          }
        }
      }
    } catch (err) {
      console.warn(`Error reading dir ${realDir}:`, err)
    }
  }

  walk(canonicalRoot)

  if (cancelScanFlag) {
    emitProgress({ current: 0, total: filePaths.length, currentFile: '', phase: 'cancelled' })
    return []
  }

  const total = filePaths.length
  emitProgress({ current: 0, total, currentFile: '', phase: 'scanning' })

  const existingVideos = store.getVideos()
  const existingMap = new Map<string, VideoItem>()
  for (const v of existingVideos) {
    existingMap.set(normalizeCasePath(v.path), v)
  }

  const results: VideoItem[] = []

  for (let i = 0; i < total; i++) {
    if (cancelScanFlag) {
      emitProgress({ current: i, total, currentFile: filePaths[i], phase: 'cancelled' })
      break
    }

    const filePath = filePaths[i]
    emitProgress({ current: i + 1, total, currentFile: filePath, phase: 'scanning' })

    try {
      const canon = canonicalizeExistingFile(filePath)
      if (!canon) continue

      const existing = existingMap.get(normalizeCasePath(canon.canonicalPath))
      if (
        existing &&
        existing.size === canon.stat.size &&
        existing.dateModified === canon.stat.mtimeMs &&
        !existing.isMissing
      ) {
        results.push(existing)
        continue
      }

      const probe = await probeMedia(canon.canonicalPath)
      const thumb = await generateThumbnail(canon.canonicalPath, probe.duration)
      const subtitles = detectSiblingSubtitles(canon.canonicalPath)

      const id = crypto.createHash('md5').update(canon.canonicalPath).digest('hex')
      const fingerprint = `${canon.stat.size}_${Math.round(probe.duration)}`

      const videoItem: VideoItem = {
        id,
        path: canon.canonicalPath,
        filename: path.basename(canon.canonicalPath),
        title: path.parse(canon.canonicalPath).name,
        duration: probe.duration,
        size: canon.stat.size,
        resolution: probe.resolution,
        width: probe.width,
        height: probe.height,
        fps: probe.fps,
        format: probe.format,
        videoCodec: probe.videoCodec,
        audioCodec: probe.audioCodec,
        bitrate: probe.bitrate,
        dateAdded: existing?.dateAdded || Date.now(),
        dateModified: canon.stat.mtimeMs,
        lastPlayed: existing?.lastPlayed || 0,
        playCount: existing?.playCount || 0,
        resumePosition: existing?.resumePosition || 0,
        completed: existing?.completed || false,
        isFavorite: existing?.isFavorite || false,
        thumbnailUrl: thumb,
        subtitles: [...probe.embeddedSubtitles, ...subtitles],
        audioTracks: probe.audioTracks,
        chapters: probe.chapters,
        bookmarks: existing?.bookmarks,
        preferences: existing?.preferences,
        isMissing: false,
        folder: path.dirname(canon.canonicalPath),
        fingerprint
      }

      results.push(videoItem)
      store.upsertVideo(videoItem)
    } catch (fileErr) {
      console.error(`Error processing file ${filePath}:`, fileErr)
    }
  }

  emitProgress({ current: total, total, currentFile: '', phase: 'done' })
  return results
}
