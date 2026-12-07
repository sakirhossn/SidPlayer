import { app, BrowserWindow, IpcMainInvokeEvent } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  CACHE_MEDIA_EXTENSION_SET,
  IMAGE_EXTENSION_SET,
  SUBTITLE_EXTENSION_SET,
  VIDEO_EXTENSION_SET,
  isSupportedImageExtension,
  isSupportedMediaProtocolExtension,
  isSupportedSubtitleExtension,
  isSupportedVideoExtension
} from '../shared/media'

const MAX_PATH_LENGTH = 4096
const MAX_STRING_LENGTH = 2048

const APPROVED_EXTERNAL_PREFIXES = [
  'https://github.com/sakirhossn/SidPlayer',
  'https://ffmpeg.org/download.html',
  'https://www.ffmpeg.org/legal.html'
]

export function getNormalizedOrigin(parsed: URL): string {
  if (parsed.protocol === 'app:' || parsed.protocol === 'media:') {
    return parsed.host ? `${parsed.protocol}//${parsed.host}` : 'null'
  }
  return parsed.origin
}

export function isApprovedExternalUrl(rawUrl: string): boolean {
  if (!rawUrl || typeof rawUrl !== 'string' || rawUrl.length > MAX_PATH_LENGTH) {
    return false
  }
  try {
    const parsed = new URL(rawUrl)
    if (parsed.protocol !== 'https:') return false
    const href = parsed.href
    return APPROVED_EXTERNAL_PREFIXES.some((prefix) => href === prefix || href.startsWith(`${prefix}/`) || href.startsWith(`${prefix}#`))
  } catch {
    return false
  }
}

export function hasUnsafePathSyntax(targetPath: string): boolean {
  if (!targetPath || typeof targetPath !== 'string') return true
  if (targetPath.length > MAX_PATH_LENGTH) return true
  if (targetPath.includes('\0')) return true
  // Reject Windows device namespace paths (\\.\, \\?\)
  if (/^\\\\[.?]\\/.test(targetPath)) return true
  return false
}

export function normalizeCasePath(p: string): string {
  const resolved = path.resolve(p)
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved
}

export interface CanonicalFileResult {
  canonicalPath: string
  stat: fs.Stats
}

/**
 * Resolves a candidate file path to its real canonical path on disk,
 * verifying it is an existing regular file (not a directory, FIFO, device, or broken link).
 */
export function canonicalizeExistingFile(targetPath: string): CanonicalFileResult | null {
  if (hasUnsafePathSyntax(targetPath)) return null
  try {
    const resolved = path.resolve(targetPath)
    const lstat = fs.lstatSync(resolved)
    const realPath = lstat.isSymbolicLink() ? fs.realpathSync(resolved) : fs.realpathSync(resolved)
    const stat = fs.statSync(realPath)
    if (!stat.isFile()) return null
    return { canonicalPath: realPath, stat }
  } catch {
    return null
  }
}

/**
 * Resolves a candidate directory path to its real canonical path on disk.
 */
export function canonicalizeExistingDir(dirPath: string): string | null {
  if (hasUnsafePathSyntax(dirPath)) return null
  try {
    const resolved = path.resolve(dirPath)
    const realPath = fs.realpathSync(resolved)
    const stat = fs.statSync(realPath)
    if (!stat.isDirectory()) return null
    return realPath
  } catch {
    return null
  }
}

/**
 * Boundary-aware directory containment check on canonical real paths.
 * Prevents sibling-prefix bypasses (e.g. D:\Media2 vs D:\Media) and junction/symlink escapes.
 */
export function isWithinDirectory(candidatePath: string, rootDir: string, allowEqual = false): boolean {
  if (hasUnsafePathSyntax(candidatePath) || hasUnsafePathSyntax(rootDir)) return false
  try {
    const canonicalRoot = canonicalizeExistingDir(rootDir)
    if (!canonicalRoot) return false

    let canonicalCandidate: string
    if (fs.existsSync(candidatePath)) {
      canonicalCandidate = fs.realpathSync(path.resolve(candidatePath))
    } else {
      const parent = path.dirname(path.resolve(candidatePath))
      const canonicalParent = canonicalizeExistingDir(parent)
      if (!canonicalParent) return false
      canonicalCandidate = path.join(canonicalParent, path.basename(candidatePath))
    }

    const rootCmp = normalizeCasePath(canonicalRoot)
    const candCmp = normalizeCasePath(canonicalCandidate)
    if (candCmp === rootCmp) return allowEqual

    const rel = path.relative(rootCmp, candCmp)
    return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel)
  } catch {
    return false
  }
}

export interface MediaAuthorizationContext {
  isPathLocked: (targetPath: string) => boolean
  getRegisteredVideos: () => Array<{ path: string; subtitles?: Array<{ path?: string }> }>
  getWatchedFolders: () => string[]
}

export class FileAccessRegistry {
  private authorizedMediaFiles = new Set<string>()
  private authorizedSubtitleFiles = new Set<string>()
  private authorizedFolders = new Set<string>()
  private authorizedSavePaths = new Set<string>()
  private authorizedBackupPaths = new Set<string>()

  public authorizeMediaFile(targetPath: string): string | null {
    const canon = canonicalizeExistingFile(targetPath)
    if (!canon || !isSupportedVideoExtension(canon.canonicalPath)) return null
    this.authorizedMediaFiles.add(normalizeCasePath(canon.canonicalPath))
    return canon.canonicalPath
  }

  public authorizeSubtitleFile(targetPath: string): string | null {
    const canon = canonicalizeExistingFile(targetPath)
    if (!canon || !isSupportedSubtitleExtension(canon.canonicalPath)) return null
    this.authorizedSubtitleFiles.add(normalizeCasePath(canon.canonicalPath))
    return canon.canonicalPath
  }

  public authorizeImageOutputFile(targetPath: string): string | null {
    const canon = canonicalizeExistingFile(targetPath)
    if (!canon || !isSupportedImageExtension(canon.canonicalPath)) return null
    this.authorizedMediaFiles.add(normalizeCasePath(canon.canonicalPath))
    return canon.canonicalPath
  }

  public authorizeFolder(folderPath: string): string | null {
    const canon = canonicalizeExistingDir(folderPath)
    if (!canon) return null
    this.authorizedFolders.add(normalizeCasePath(canon))
    return canon
  }

  public authorizeSavePath(targetPath: string): string | null {
    if (hasUnsafePathSyntax(targetPath)) return null
    const resolved = path.resolve(targetPath)
    const parent = canonicalizeExistingDir(path.dirname(resolved))
    if (!parent) return null
    const safeTarget = path.join(parent, path.basename(resolved))
    this.authorizedSavePaths.add(normalizeCasePath(safeTarget))
    return safeTarget
  }

  public consumeSavePath(targetPath: string): string | null {
    if (hasUnsafePathSyntax(targetPath)) return null
    const resolved = path.resolve(targetPath)
    const parent = canonicalizeExistingDir(path.dirname(resolved))
    if (!parent) return null
    const safeTarget = path.join(parent, path.basename(resolved))
    const key = normalizeCasePath(safeTarget)
    if (!this.authorizedSavePaths.has(key)) return null
    this.authorizedSavePaths.delete(key)
    return safeTarget
  }

  public authorizeBackupPath(sourcePath: string): string | null {
    const canon = canonicalizeExistingFile(sourcePath)
    if (!canon || path.extname(canon.canonicalPath).toLowerCase() !== '.json') return null
    this.authorizedBackupPaths.add(normalizeCasePath(canon.canonicalPath))
    return canon.canonicalPath
  }

  public isBackupPathAuthorized(sourcePath: string): boolean {
    const canon = canonicalizeExistingFile(sourcePath)
    if (!canon || path.extname(canon.canonicalPath).toLowerCase() !== '.json') return false
    return this.authorizedBackupPaths.has(normalizeCasePath(canon.canonicalPath))
  }

  public revokeMediaFile(targetPath: string): void {
    if (!targetPath) return
    try {
      this.authorizedMediaFiles.delete(normalizeCasePath(targetPath))
      const canon = canonicalizeExistingFile(targetPath)
      if (canon) {
        this.authorizedMediaFiles.delete(normalizeCasePath(canon.canonicalPath))
      }
    } catch {}
  }

  public revokeFolder(folderPath: string): void {
    if (!folderPath) return
    try {
      const folderNorm = normalizeCasePath(folderPath)
      this.authorizedFolders.delete(folderNorm)
      for (const fileKey of Array.from(this.authorizedMediaFiles)) {
        if (isWithinDirectory(fileKey, folderPath)) {
          this.authorizedMediaFiles.delete(fileKey)
        }
      }
      for (const subKey of Array.from(this.authorizedSubtitleFiles)) {
        if (isWithinDirectory(subKey, folderPath)) {
          this.authorizedSubtitleFiles.delete(subKey)
        }
      }
    } catch {}
  }

  public clearAll(): void {
    this.authorizedMediaFiles.clear()
    this.authorizedSubtitleFiles.clear()
    this.authorizedFolders.clear()
    this.authorizedSavePaths.clear()
    this.authorizedBackupPaths.clear()
  }

  public isFolderAuthorized(folderPath: string, ctx: MediaAuthorizationContext): boolean {
    const canon = canonicalizeExistingDir(folderPath)
    if (!canon) return false
    if (ctx.isPathLocked(canon)) return false
    const key = normalizeCasePath(canon)
    if (this.authorizedFolders.has(key)) return true
    for (const watched of ctx.getWatchedFolders()) {
      if (isWithinDirectory(canon, watched, true)) {
        return true
      }
    }
    return false
  }

  public isSubtitlePathAuthorized(subPath: string, ctx: MediaAuthorizationContext): string | null {
    const canon = canonicalizeExistingFile(subPath)
    if (!canon || !isSupportedSubtitleExtension(canon.canonicalPath)) return null
    if (ctx.isPathLocked(canon.canonicalPath)) return null

    const key = normalizeCasePath(canon.canonicalPath)
    if (this.authorizedSubtitleFiles.has(key)) return canon.canonicalPath

    // Allow extracted subtitle cache directory
    try {
      const subCacheDir = path.join(app.getPath('temp'), 'SidPlayer', 'subtitles')
      if (isWithinDirectory(canon.canonicalPath, subCacheDir)) {
        return canon.canonicalPath
      }
    } catch {}

    // Allow subtitles registered on unlocked videos
    for (const v of ctx.getRegisteredVideos()) {
      if (ctx.isPathLocked(v.path)) continue
      if (v.subtitles) {
        for (const sub of v.subtitles) {
          if (sub.path) {
            const subCanon = canonicalizeExistingFile(sub.path)
            if (subCanon && normalizeCasePath(subCanon.canonicalPath) === key) {
              return canon.canonicalPath
            }
          }
        }
      }
      // Also allow sibling subtitles in the same directory as an unlocked/authorized video
      if (path.dirname(normalizeCasePath(v.path)) === path.dirname(key)) {
        return canon.canonicalPath
      }
    }

    // Allow sibling subtitles of explicitly authorized session media files
    for (const mediaPath of this.authorizedMediaFiles) {
      if (!ctx.isPathLocked(mediaPath) && path.dirname(mediaPath) === path.dirname(key)) {
        return canon.canonicalPath
      }
    }

    return null
  }

  /**
   * Resolves and verifies whether a file is authorized to be served via media://.
   * Enforces canonical regular-file checks, scoped directory boundaries, allowed extensions,
   * and main-process folder lock privacy rules.
   */
  public resolveAuthorizedProtocolFile(
    targetPath: string,
    ctx: MediaAuthorizationContext
  ): CanonicalFileResult | null {
    const canon = canonicalizeExistingFile(targetPath)
    if (!canon) return null

    const filePath = canon.canonicalPath
    if (!isSupportedMediaProtocolExtension(filePath)) return null
    if (ctx.isPathLocked(filePath)) return null

    const ext = path.extname(filePath).toLowerCase()
    const key = normalizeCasePath(filePath)

    // 1. Scoped app-owned cache/output directories (never entire userData)
    try {
      const tempCacheDir = path.join(app.getPath('temp'), 'SidPlayer', 'cache')
      if (CACHE_MEDIA_EXTENSION_SET.has(ext) && isWithinDirectory(filePath, tempCacheDir)) {
        return canon
      }
    } catch {}

    try {
      const tempSubDir = path.join(app.getPath('temp'), 'SidPlayer', 'subtitles')
      if (SUBTITLE_EXTENSION_SET.has(ext) && isWithinDirectory(filePath, tempSubDir)) {
        return canon
      }
    } catch {}

    try {
      const thumbDir = path.join(app.getPath('userData'), 'thumbnails')
      if (IMAGE_EXTENSION_SET.has(ext) && isWithinDirectory(filePath, thumbDir)) {
        return canon
      }
    } catch {}

    try {
      const picDir = path.join(app.getPath('pictures'), 'SidPlayer')
      if (IMAGE_EXTENSION_SET.has(ext) && isWithinDirectory(filePath, picDir)) {
        return canon
      }
    } catch {}

    // 2. Explicit grants from user dialogs, Explorer launch, or trusted native drop
    if (VIDEO_EXTENSION_SET.has(ext) && this.authorizedMediaFiles.has(key)) {
      return canon
    }
    if (SUBTITLE_EXTENSION_SET.has(ext) && this.authorizedSubtitleFiles.has(key)) {
      return canon
    }

    // 3. Registered videos & subtitles in store (only if unlocked)
    for (const v of ctx.getRegisteredVideos()) {
      if (ctx.isPathLocked(v.path)) continue
      const vCanon = canonicalizeExistingFile(v.path)
      if (VIDEO_EXTENSION_SET.has(ext) && vCanon && normalizeCasePath(vCanon.canonicalPath) === key) {
        return canon
      }
      if (SUBTITLE_EXTENSION_SET.has(ext) && v.subtitles) {
        for (const sub of v.subtitles) {
          if (sub.path) {
            const sCanon = canonicalizeExistingFile(sub.path)
            if (sCanon && normalizeCasePath(sCanon.canonicalPath) === key) {
              return canon
            }
          }
        }
      }
    }

    // 4. Watched folders (only video/subtitle files strictly within canonical realpath directory)
    if (VIDEO_EXTENSION_SET.has(ext) || SUBTITLE_EXTENSION_SET.has(ext)) {
      for (const folder of ctx.getWatchedFolders()) {
        if (!ctx.isPathLocked(folder) && isWithinDirectory(filePath, folder)) {
          return canon
        }
      }
    }

    return null
  }
}

export const fileAccessRegistry = new FileAccessRegistry()

// --- Runtime IPC Validation ---

export function assertNonEmptyString(val: unknown, name: string, maxLen = MAX_STRING_LENGTH): string {
  if (typeof val !== 'string' || val.trim().length === 0 || val.length > maxLen || val.includes('\0')) {
    throw new Error(`Invalid ${name}`)
  }
  return val
}

export function assertOptionalString(val: unknown, name: string, maxLen = MAX_STRING_LENGTH): string | undefined {
  if (val === undefined || val === null) return undefined
  if (typeof val !== 'string' || val.length > maxLen || val.includes('\0')) {
    throw new Error(`Invalid ${name}`)
  }
  return val
}

export function assertFiniteNumber(val: unknown, name: string, min = -Infinity, max = Infinity): number {
  if (typeof val !== 'number' || !Number.isFinite(val) || val < min || val > max) {
    throw new Error(`Invalid ${name}`)
  }
  return val
}

export function assertBoolean(val: unknown, name: string): boolean {
  if (typeof val !== 'boolean') {
    throw new Error(`Invalid ${name}`)
  }
  return val
}

export interface SenderValidationOptions {
  getMainWindow: () => BrowserWindow | null
  devServerUrl?: string
  prodAppOrigin: string
  prodIndexPath?: string
}

export function validateIpcSender(event: IpcMainInvokeEvent, opts: SenderValidationOptions): void {
  const win = opts.getMainWindow()
  if (!win || win.isDestroyed()) {
    throw new Error('IPC rejected: no active application window')
  }
  if (!event.sender || event.sender.isDestroyed() || event.sender.id !== win.webContents.id) {
    throw new Error('IPC rejected: untrusted sender webContents')
  }
  if (!event.senderFrame || event.senderFrame !== win.webContents.mainFrame) {
    throw new Error('IPC rejected: non-main-frame caller')
  }

  const frameUrl = event.senderFrame.url
  if (!frameUrl) {
    throw new Error('IPC rejected: missing sender frame URL')
  }

  let parsed: URL
  try {
    parsed = new URL(frameUrl)
  } catch {
    throw new Error('IPC rejected: malformed sender frame URL')
  }

  const actualOrigin = getNormalizedOrigin(parsed)

  if (opts.devServerUrl) {
    const devOrigin = getNormalizedOrigin(new URL(opts.devServerUrl))
    if (actualOrigin !== devOrigin) {
      throw new Error(`IPC rejected: unexpected dev origin ${actualOrigin}`)
    }
    return
  }

  if (actualOrigin === opts.prodAppOrigin) {
    return
  }

  if (opts.prodIndexPath && parsed.protocol === 'file:') {
    const actualPath = normalizeCasePath(fileURLToPath(parsed))
    const expectedPath = normalizeCasePath(opts.prodIndexPath)
    if (actualPath === expectedPath) {
      return
    }
  }

  throw new Error(`IPC rejected: unauthorized origin ${frameUrl}`)
}
