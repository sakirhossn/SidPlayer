import {
  app,
  BrowserWindow,
  ipcMain,
  IpcMainInvokeEvent,
  dialog,
  shell,
  protocol,
  session,
  clipboard,
  ClipboardItem
} from 'electron'
import path from 'node:path'
import fs from 'node:fs'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'
import {
  SUPPORTED_SUBTITLE_EXTENSION_NAMES,
  SUPPORTED_VIDEO_EXTENSION_NAMES,
  isSupportedVideoExtension
} from '../shared/media'
import {
  VideoItem,
  Playlist,
  WatchHistoryItem,
  AppSettings,
  PrepareMediaProgress,
  VideoPreferences,
  MediaDiagnostics
} from '../shared/types'
import { registerMediaProtocol } from './protocol'
import { store } from './store'
import { scanFolder, cancelScan } from './scanner'
import { probeMedia } from './mediaInfo'
import { generateThumbnail, generateFilmstrip } from './thumbnails'
import { detectSiblingSubtitles, parseSubtitleFile, extractEmbeddedSubtitle } from './subtitles'
import {
  preparePlayableMedia,
  cancelTransmux,
  switchAudioTrack,
  captureGifSegment,
  getCacheStats,
  clearMediaCache
} from './transmuxer'
import { folderWatcher } from './watcher'
import {
  initAutoUpdater,
  checkForAppUpdates,
  downloadAppUpdate,
  quitAndInstallAppUpdate,
  getUpdateStatus,
  isPortableBuild
} from './updater'
import {
  registerWindowsContextMenu,
  unregisterWindowsContextMenu,
  isWindowsContextMenuRegistered
} from './shellIntegration'
import { getFfmpegDiagnostics, killAllActiveMediaProcesses } from './binaries'
import { createWebStreamFromNode } from './protocol'
import {
  assertBoolean,
  assertFiniteNumber,
  assertNonEmptyString,
  assertOptionalString,
  canonicalizeExistingDir,
  canonicalizeExistingFile,
  fileAccessRegistry,
  getNormalizedOrigin,
  isApprovedExternalUrl,
  isWithinDirectory,
  normalizeCasePath,
  validateIpcSender
} from './security'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

const APP_ORIGIN = 'app://sidplayer'
const DIST_ROOT = path.resolve(__dirname, '../../dist')
const DIST_INDEX = path.join(DIST_ROOT, 'index.html')

const APP_MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.json': 'application/json; charset=utf-8'
}

const PROD_CSP =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: media:; media-src 'self' media: blob:; connect-src 'self' media:; font-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'none';"
const DEV_CSP =
  "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: media:; media-src 'self' media: blob:; connect-src 'self' media: ws://localhost:5173 http://localhost:5173; font-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'none';"

// Register privileged schemes before app ready (never bypassCSP)
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'app',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true
    }
  },
  {
    scheme: 'media',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true
    }
  }
])

let mainWindow: BrowserWindow | null = null
let pendingLaunchTarget: { kind: 'file' | 'folder'; path: string } | null = null

// Transient in-memory registry for Quick Open / Explorer / dropped videos not persisted to library
const transientVideos = new Map<string, VideoItem>()
const activePlayablePathsByVideoId = new Map<string, string>()

function resolveAuthorizedVideo(videoId: string): VideoItem {
  const id = assertNonEmptyString(videoId, 'videoId', 128)
  const item = store.getVideo(id) || transientVideos.get(id)
  if (!item) {
    throw new Error('Video not found in authorized session')
  }
  if (store.isPathLocked(item.path)) {
    throw new Error('Folder is locked with a PIN. Unlock it first.')
  }
  const canon = canonicalizeExistingFile(item.path)
  if (!canon) {
    throw new Error('Media file is missing or inaccessible')
  }
  return { ...item, path: canon.canonicalPath }
}

function extractLaunchTargetFromArgv(argv: string[]): { kind: 'file' | 'folder'; path: string } | null {
  for (let i = 1; i < argv.length; i++) {
    const arg = argv[i]
    if (!arg || arg.startsWith('--') || arg.startsWith('-')) continue

    const canonFile = canonicalizeExistingFile(arg)
    if (canonFile && isSupportedVideoExtension(canonFile.canonicalPath)) {
      if (!store.isPathLocked(canonFile.canonicalPath)) {
        fileAccessRegistry.authorizeMediaFile(canonFile.canonicalPath)
        return { kind: 'file', path: canonFile.canonicalPath }
      }
      continue
    }

    const canonDir = canonicalizeExistingDir(arg)
    if (canonDir && !store.isPathLocked(canonDir)) {
      fileAccessRegistry.authorizeFolder(canonDir)
      return { kind: 'folder', path: canonDir }
    }
  }
  return null
}

const gotTheLock = app.requestSingleInstanceLock()

if (!gotTheLock) {
  app.quit()
} else {
  app.on('second-instance', (_event, commandLine) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore()
      mainWindow.focus()

      const target = extractLaunchTargetFromArgv(commandLine)
      if (target?.kind === 'file') {
        mainWindow.webContents.send('open-external-file', target.path)
      } else if (target?.kind === 'folder') {
        mainWindow.webContents.send('open-external-folder', target.path)
      }
    }
  })
}

pendingLaunchTarget = extractLaunchTargetFromArgv(process.argv)

function registerAppProtocol(): void {
  protocol.handle('app', async (request) => {
    try {
      const method = (request.method || 'GET').toUpperCase()
      if (method !== 'GET' && method !== 'HEAD') {
        return new Response('Method Not Allowed', { status: 405 })
      }
      const url = new URL(request.url)
      if (getNormalizedOrigin(url) !== APP_ORIGIN) {
        return new Response('Forbidden', { status: 403 })
      }

      let relPath = decodeURIComponent(url.pathname)
      if (relPath === '/' || relPath === '') {
        relPath = '/index.html'
      }

      const candidate = path.resolve(DIST_ROOT, '.' + relPath)
      if (!isWithinDirectory(candidate, DIST_ROOT)) {
        return new Response('Forbidden', { status: 403 })
      }

      const canon = canonicalizeExistingFile(candidate)
      if (!canon) {
        return new Response('Not Found', { status: 404 })
      }

      const ext = path.extname(canon.canonicalPath).toLowerCase()
      const contentType = APP_MIME_TYPES[ext]
      if (!contentType) {
        return new Response('Forbidden', { status: 403 })
      }

      const headers: Record<string, string> = {
        'Content-Type': contentType,
        'Content-Length': canon.stat.size.toString(),
        'Content-Security-Policy': PROD_CSP,
        'X-Content-Type-Options': 'nosniff'
      }

      if (method === 'HEAD') {
        return new Response(null, { status: 200, headers })
      }

      const stream = createWebStreamFromNode(fs.createReadStream(canon.canonicalPath), request.signal)
      return new Response(stream, { status: 200, headers })
    } catch {
      return new Response('Internal Server Error', { status: 500 })
    }
  })
}

function getExpectedAppOrigin(): string {
  const devUrl = process.env.VITE_DEV_SERVER_URL
  if (devUrl) {
    return getNormalizedOrigin(new URL(devUrl))
  }
  return APP_ORIGIN
}

function handleSecure<Args extends any[], Res>(
  channel: string,
  handler: (event: IpcMainInvokeEvent, ...args: Args) => Promise<Res> | Res
): void {
  ipcMain.handle(channel, async (event, ...args: Args) => {
    validateIpcSender(event, {
      getMainWindow: () => mainWindow,
      devServerUrl: process.env.VITE_DEV_SERVER_URL,
      prodAppOrigin: APP_ORIGIN,
      prodIndexPath: DIST_INDEX
    })
    return await handler(event, ...args)
  })
}

function configureSessionSecurity(): void {
  const expectedOrigin = getExpectedAppOrigin()
  const isDev = Boolean(process.env.VITE_DEV_SERVER_URL)

  session.defaultSession.setPermissionRequestHandler((webContents, permission, callback, details) => {
    try {
      const reqUrl = details?.requestingUrl || webContents.getURL()
      const origin = getNormalizedOrigin(new URL(reqUrl))
      const isMain = mainWindow && !mainWindow.isDestroyed() && webContents.id === mainWindow.webContents.id
      if (isMain && origin === expectedOrigin && permission === 'fullscreen') {
        callback(true)
        return
      }
    } catch {}
    callback(false)
  })

  session.defaultSession.setPermissionCheckHandler((_wc, permission, requestingOrigin) => {
    return permission === 'fullscreen' && requestingOrigin === expectedOrigin
  })

  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    try {
      const origin = getNormalizedOrigin(new URL(details.url))
      if (origin === expectedOrigin) {
        const headers = { ...(details.responseHeaders || {}) }
        headers['Content-Security-Policy'] = [isDev ? DEV_CSP : PROD_CSP]
        headers['X-Content-Type-Options'] = ['nosniff']
        callback({ responseHeaders: headers })
        return
      }
    } catch {}
    callback({ responseHeaders: details.responseHeaders })
  })
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 900,
    minHeight: 560,
    frame: false,
    backgroundColor: '#09090b',
    show: false,
    webPreferences: {
      preload: fs.existsSync(path.join(__dirname, '../preload/index.cjs'))
        ? path.join(__dirname, '../preload/index.cjs')
        : path.join(__dirname, '../preload/index.js'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      webviewTag: false
    }
  })

  const expectedOrigin = getExpectedAppOrigin()

  mainWindow.webContents.setWindowOpenHandler((details) => {
    if (isApprovedExternalUrl(details.url)) {
      shell.openExternal(details.url).catch(() => {})
    }
    return { action: 'deny' }
  })

  mainWindow.webContents.on('will-navigate', (event, navigationUrl) => {
    try {
      const parsed = new URL(navigationUrl)
      if (getNormalizedOrigin(parsed) === expectedOrigin) {
        return
      }
    } catch {}
    event.preventDefault()
  })

  mainWindow.webContents.on('will-redirect', (event, redirectUrl) => {
    try {
      const parsed = new URL(redirectUrl)
      if (getNormalizedOrigin(parsed) === expectedOrigin) {
        return
      }
    } catch {}
    event.preventDefault()
  })

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show()
    store.checkMissingFiles()

    if (pendingLaunchTarget) {
      if (pendingLaunchTarget.kind === 'file') {
        mainWindow?.webContents.send('open-external-file', pendingLaunchTarget.path)
      } else {
        mainWindow?.webContents.send('open-external-folder', pendingLaunchTarget.path)
      }
      pendingLaunchTarget = null
    }
  })

  mainWindow.on('maximize', () => {
    mainWindow?.webContents.send('window-maximize-change', true)
  })

  mainWindow.on('unmaximize', () => {
    mainWindow?.webContents.send('window-maximize-change', false)
  })

  if (process.env.VITE_DEV_SERVER_URL) {
    mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL)
  } else {
    mainWindow.loadURL(`${APP_ORIGIN}/index.html`)
  }
}

app.whenReady().then(() => {
  configureSessionSecurity()
  registerAppProtocol()
  registerMediaProtocol((videoId) => {
    const active = activePlayablePathsByVideoId.get(videoId)
    if (active) return active
    const item = store.getVideo(videoId) || transientVideos.get(videoId)
    return item?.path ?? null
  })

  createWindow()

  folderWatcher.setCallback((data) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('library-folder-changed', data)
    }
  })
  try {
    folderWatcher.updateFolders(store.getRawWatchedFolders())
  } catch (e) {
    console.warn('Failed to start folder watchers:', e)
  }

  if (mainWindow) {
    initAutoUpdater(mainWindow)
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow()
    }
  })
})

app.on('before-quit', () => {
  folderWatcher.stopAll()
  killAllActiveMediaProcesses()
  store.flush()
  fileAccessRegistry.clearAll()
  store.lockAllFolders()
})

app.on('window-all-closed', () => {
  folderWatcher.stopAll()
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

// --- App & Diagnostics IPC ---
handleSecure('app-get-version', () => app.getVersion())

handleSecure('app-get-diagnostics', async (): Promise<MediaDiagnostics> => {
  const tools = await getFfmpegDiagnostics()
  const settings = store.getSettings()
  return {
    appVersion: app.getVersion(),
    electronVersion: process.versions.electron || 'unknown',
    chromiumVersion: process.versions.chrome || 'unknown',
    platform: `${process.platform} ${process.arch}`,
    isPackaged: app.isPackaged,
    isPortable: isPortableBuild(),
    hardwareAccelerationSetting: settings.hardwareAcceleration,
    ffmpeg: tools.ffmpeg,
    ffprobe: tools.ffprobe,
    cache: getCacheStats()
  }
})

handleSecure('cache-get-stats', () => getCacheStats())

handleSecure('cache-clear', (_event, scope?: 'all' | 'transmux' | 'thumbnails' | 'subtitles') => {
  const allowedScopes = new Set(['all', 'transmux', 'thumbnails', 'subtitles'])
  const safeScope = scope && allowedScopes.has(scope) ? scope : 'all'
  return clearMediaCache(safeScope)
})

// --- Window IPC ---
handleSecure('window-minimize', () => {
  mainWindow?.minimize()
})

handleSecure('window-maximize', () => {
  if (mainWindow?.isMaximized()) {
    mainWindow.unmaximize()
  } else {
    mainWindow?.maximize()
  }
})

handleSecure('window-close', () => {
  mainWindow?.close()
})

handleSecure('window-is-maximized', () => {
  return mainWindow?.isMaximized() ?? false
})

handleSecure('window-set-progress', (_event, progress: number) => {
  const val = assertFiniteNumber(progress, 'progress', -1, 1)
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.setProgressBar(val)
  }
})

handleSecure('window-set-always-on-top', (_event, flag: boolean) => {
  const next = assertBoolean(flag, 'flag')
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.setAlwaysOnTop(next)
    return mainWindow.isAlwaysOnTop()
  }
  return false
})

handleSecure('window-is-always-on-top', () => {
  return mainWindow && !mainWindow.isDestroyed() ? mainWindow.isAlwaysOnTop() : false
})

// --- Native Drag & Drop Authorization (only called from preload capture handler) ---
handleSecure('drop-authorize-paths', (_event, rawPaths: string[]) => {
  if (!Array.isArray(rawPaths) || rawPaths.length > 50) {
    throw new Error('Invalid dropped path list')
  }
  const files: string[] = []
  const folders: string[] = []

  for (const p of rawPaths) {
    if (typeof p !== 'string' || p.length === 0 || p.length > 4096) continue
    const canonFile = canonicalizeExistingFile(p)
    if (canonFile && isSupportedVideoExtension(canonFile.canonicalPath) && !store.isPathLocked(canonFile.canonicalPath)) {
      fileAccessRegistry.authorizeMediaFile(canonFile.canonicalPath)
      files.push(canonFile.canonicalPath)
      continue
    }
    const canonDir = canonicalizeExistingDir(p)
    if (canonDir && !store.isPathLocked(canonDir)) {
      fileAccessRegistry.authorizeFolder(canonDir)
      folders.push(canonDir)
    }
  }
  return { files, folders }
})

// --- File & Folder Picker IPC ---
handleSecure('dialog-save-file', async (_event, options?: { title?: string; defaultPath?: string; filters?: { name: string; extensions: string[] }[] }) => {
  if (!mainWindow) return null
  const safeTitle = assertOptionalString(options?.title, 'title', 256) || 'Save File'
  const safeDefault = assertOptionalString(options?.defaultPath, 'defaultPath', 1024)
  const res = await dialog.showSaveDialog(mainWindow, {
    title: safeTitle,
    defaultPath: safeDefault ? path.basename(safeDefault) : undefined,
    filters: [{ name: 'JSON Backup', extensions: ['json'] }]
  })
  if (res.canceled || !res.filePath) return null
  return fileAccessRegistry.authorizeSavePath(res.filePath)
})

handleSecure('dialog-open-file', async () => {
  if (!mainWindow) return null
  const res = await dialog.showOpenDialog(mainWindow, {
    title: 'Select Video File',
    properties: ['openFile', 'multiSelections'],
    filters: [
      { name: 'Video Files', extensions: SUPPORTED_VIDEO_EXTENSION_NAMES }
    ]
  })
  if (res.canceled || res.filePaths.length === 0) return null
  const authorized: string[] = []
  for (const fp of res.filePaths) {
    const canon = fileAccessRegistry.authorizeMediaFile(fp)
    if (canon) authorized.push(canon)
  }
  return authorized.length > 0 ? authorized : null
})

handleSecure('dialog-open-folder', async () => {
  if (!mainWindow) return null
  const res = await dialog.showOpenDialog(mainWindow, {
    title: 'Select Folder containing Videos',
    properties: ['openDirectory']
  })
  if (res.canceled || res.filePaths.length === 0) return null
  return fileAccessRegistry.authorizeFolder(res.filePaths[0])
})

handleSecure('dialog-open-subtitle', async () => {
  if (!mainWindow) return null
  const res = await dialog.showOpenDialog(mainWindow, {
    title: 'Select Subtitle File',
    properties: ['openFile'],
    filters: [
      { name: 'Subtitles', extensions: SUPPORTED_SUBTITLE_EXTENSION_NAMES }
    ]
  })
  if (res.canceled || res.filePaths.length === 0) return null
  return fileAccessRegistry.authorizeSubtitleFile(res.filePaths[0])
})

handleSecure('dialog-open-backup', async () => {
  if (!mainWindow) return null
  const res = await dialog.showOpenDialog(mainWindow, {
    title: 'Select SidPlayer Backup File',
    properties: ['openFile'],
    filters: [{ name: 'JSON Backup', extensions: ['json'] }]
  })
  if (res.canceled || res.filePaths.length === 0) return null
  return fileAccessRegistry.authorizeBackupPath(res.filePaths[0])
})

handleSecure('show-item-in-folder', (_event, pathOrId: string) => {
  const input = assertNonEmptyString(pathOrId, 'pathOrId', 4096)
  // Allow resolving by videoId first
  const byId = store.getVideo(input) || transientVideos.get(input)
  if (byId && !store.isPathLocked(byId.path)) {
    const canon = canonicalizeExistingFile(byId.path)
    if (canon) {
      shell.showItemInFolder(canon.canonicalPath)
      return
    }
  }
  // Otherwise require authorized media file or authorized directory
  const ctx = store.getAuthorizationContext()
  const authFile = fileAccessRegistry.resolveAuthorizedProtocolFile(input, ctx)
  if (authFile) {
    shell.showItemInFolder(authFile.canonicalPath)
    return
  }
  const canonDir = canonicalizeExistingDir(input)
  if (canonDir && !store.isPathLocked(canonDir)) {
    const isRegisteredDir = store.getVideos().some((v) => normalizeCasePath(v.folder) === normalizeCasePath(canonDir))
    if (isRegisteredDir || fileAccessRegistry.isFolderAuthorized(canonDir, ctx)) {
      shell.openPath(canonDir).catch(() => {})
    }
  }
})

// --- Process File directly into a VideoItem ---
handleSecure('process-single-file', async (_event, filePath: string, persistToLibrary = true): Promise<VideoItem | null> => {
  try {
    const requested = assertNonEmptyString(filePath, 'filePath', 4096)
    const shouldPersist = assertBoolean(persistToLibrary, 'persistToLibrary')
    const ctx = store.getAuthorizationContext()

    // Must be an authorized media file (picked via dialog, Explorer launch, native drop, or in authorized library/watched folder)
    const authFile = fileAccessRegistry.resolveAuthorizedProtocolFile(requested, ctx)
    if (!authFile || !isSupportedVideoExtension(authFile.canonicalPath)) {
      throw new Error('File path is not authorized or has an unsupported video extension')
    }

    const canonPath = authFile.canonicalPath
    const stat = authFile.stat
    const probe = await probeMedia(canonPath)
    const thumb = await generateThumbnail(canonPath, probe.duration)
    const subtitles = detectSiblingSubtitles(canonPath)

    const id = crypto.createHash('md5').update(canonPath).digest('hex')
    const fingerprint = `${stat.size}_${Math.round(probe.duration)}`
    const existing = store.getVideo(id)

    const item: VideoItem = {
      id,
      path: canonPath,
      filename: path.basename(canonPath),
      title: path.parse(canonPath).name,
      duration: probe.duration,
      size: stat.size,
      resolution: probe.resolution,
      width: probe.width,
      height: probe.height,
      fps: probe.fps,
      format: probe.format,
      videoCodec: probe.videoCodec,
      audioCodec: probe.audioCodec,
      bitrate: probe.bitrate,
      dateAdded: existing?.dateAdded || Date.now(),
      dateModified: stat.mtimeMs,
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
      folder: path.dirname(canonPath),
      fingerprint,
      isTransient: !shouldPersist && !existing
    }

    activePlayablePathsByVideoId.set(item.id, canonPath)

    if (shouldPersist || existing) {
      store.upsertVideo(item)
    } else {
      transientVideos.set(item.id, item)
    }
    return item
  } catch (err) {
    console.error('Error processing single file:', err)
    return null
  }
})

// --- Folder Scanner IPC ---
handleSecure('scan-folder', async (_event, folderPath: string, includeSubfolders: boolean) => {
  const folder = assertNonEmptyString(folderPath, 'folderPath', 4096)
  const recursive = assertBoolean(includeSubfolders, 'includeSubfolders')
  if (!fileAccessRegistry.isFolderAuthorized(folder, store.getAuthorizationContext())) {
    throw new Error('Folder access was not authorized via folder picker or drag-and-drop')
  }
  return await scanFolder(folder, recursive, mainWindow)
})

handleSecure('cancel-scan', () => {
  cancelScan()
})

// --- On-Demand Transmux & Media Preparation IPC ---
handleSecure('prepare-playable-media', async (_event, videoId: string, forceRemux = false, forceTranscode = false) => {
  const video = resolveAuthorizedVideo(videoId)
  const remux = assertBoolean(forceRemux, 'forceRemux')
  const transcode = assertBoolean(forceTranscode, 'forceTranscode')

  const result = await preparePlayableMedia(video, remux, transcode, (progress: PrepareMediaProgress) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('prepare-media-progress', progress)
    }
  })

  if (result.ready) {
    activePlayablePathsByVideoId.set(video.id, result.playablePath)
  }
  return result
})

handleSecure('cancel-transmux', async (_event, videoId: string) => {
  const id = assertNonEmptyString(videoId, 'videoId', 128)
  await cancelTransmux(id)
})

handleSecure('switch-audio-track', async (_event, videoId: string, audioTrackIndex: number) => {
  const video = resolveAuthorizedVideo(videoId)
  const trackIdx = assertFiniteNumber(audioTrackIndex, 'audioTrackIndex', 0, 64)
  const switchedPath = await switchAudioTrack(video, Math.floor(trackIdx))
  activePlayablePathsByVideoId.set(video.id, switchedPath)
  return switchedPath
})

handleSecure('capture-gif-segment', async (_event, videoId: string, startSec: number, endSec: number) => {
  const video = resolveAuthorizedVideo(videoId)
  const start = assertFiniteNumber(startSec, 'startSec', 0, 86400 * 10)
  const end = assertFiniteNumber(endSec, 'endSec', 0, 86400 * 10)
  const res = await captureGifSegment(video.path, start, end)
  if (res.success && res.filePath) {
    fileAccessRegistry.authorizeImageOutputFile(res.filePath)
  }
  return res
})

handleSecure('generate-filmstrip', async (_event, videoId: string) => {
  const video = resolveAuthorizedVideo(videoId)
  return await generateFilmstrip(video.path, video.duration)
})

// --- Subtitles IPC ---
handleSecure('get-sibling-subtitles', (_event, videoId: string) => {
  const video = resolveAuthorizedVideo(videoId)
  const tracks = detectSiblingSubtitles(video.path)
  for (const t of tracks) {
    if (t.path) fileAccessRegistry.authorizeSubtitleFile(t.path)
  }
  return tracks
})

handleSecure('parse-subtitle', (_event, subPath: string) => {
  const input = assertNonEmptyString(subPath, 'subPath', 4096)
  const authorizedPath = fileAccessRegistry.isSubtitlePathAuthorized(input, store.getAuthorizationContext())
  if (!authorizedPath) {
    throw new Error('Subtitle path is not authorized')
  }
  return parseSubtitleFile(authorizedPath)
})

handleSecure('extract-embedded-subtitle', async (_event, videoId: string, streamIndex: number, format?: string) => {
  const video = resolveAuthorizedVideo(videoId)
  const idx = assertFiniteNumber(streamIndex, 'streamIndex', 0, 128)
  const fmt = assertOptionalString(format, 'format', 32)
  const extracted = await extractEmbeddedSubtitle(video.path, Math.floor(idx), fmt)
  fileAccessRegistry.authorizeSubtitleFile(extracted)
  return extracted
})

// --- Screenshot capture & save ---
handleSecure('save-screenshot', async (_event, dataUrl: string, videoTitle: string) => {
  try {
    const rawDataUrl = assertNonEmptyString(dataUrl, 'dataUrl', 35 * 1024 * 1024)
    const rawTitle = assertNonEmptyString(videoTitle, 'videoTitle', 256)

    const match = rawDataUrl.match(/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/)
    if (!match) {
      return { success: false, error: 'Invalid screenshot image payload' }
    }

    const picturesDir = app.getPath('pictures')
    const sidFolder = path.join(picturesDir, 'SidPlayer')
    if (!fs.existsSync(sidFolder)) {
      fs.mkdirSync(sidFolder, { recursive: true })
    }

    const cleanTitle = rawTitle.replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').slice(0, 100) || 'screenshot'
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
    const fileName = `${cleanTitle}_${timestamp}.png`
    const targetFile = path.join(sidFolder, fileName)

    const buffer = Buffer.from(match[2], 'base64')
    if (buffer.length === 0 || buffer.length > 25 * 1024 * 1024) {
      return { success: false, error: 'Screenshot size out of bounds' }
    }

    const tempFile = `${targetFile}.tmp_${process.pid}_${crypto.randomUUID()}`
    fs.writeFileSync(tempFile, buffer)
    fs.renameSync(tempFile, targetFile)
    fileAccessRegistry.authorizeImageOutputFile(targetFile)

    const clipItem = new ClipboardItem({
      'image/png': new Blob([buffer], { type: 'image/png' })
    })
    await clipboard.write([clipItem])

    return { success: true, filePath: targetFile }
  } catch (err: any) {
    console.error('Failed to save screenshot:', err)
    return { success: false, error: err.message }
  }
})

// --- Store IPC ---
handleSecure('db-get-videos', () => store.getVideosForRenderer())

handleSecure('db-get-video', (_event, id: string) => {
  const safeId = assertNonEmptyString(id, 'id', 128)
  return store.getVideoForRenderer(safeId)
})

handleSecure('db-remove-video', (_event, id: string) => {
  const safeId = assertNonEmptyString(id, 'id', 128)
  activePlayablePathsByVideoId.delete(safeId)
  transientVideos.delete(safeId)
  return store.removeVideo(safeId)
})

handleSecure('db-toggle-favorite', (_event, id: string) => {
  const safeId = assertNonEmptyString(id, 'id', 128)
  return store.toggleFavorite(safeId)
})

handleSecure('db-update-resume', (_event, id: string, pos: number, completed = false) => {
  const safeId = assertNonEmptyString(id, 'id', 128)
  const safePos = assertFiniteNumber(pos, 'pos', 0, 86400 * 10)
  const safeComp = assertBoolean(completed, 'completed')
  store.updateResumePosition(safeId, safePos, safeComp)
})

handleSecure('db-update-video-prefs', (_event, id: string, prefs: VideoPreferences) => {
  const safeId = assertNonEmptyString(id, 'id', 128)
  if (!prefs || typeof prefs !== 'object') throw new Error('Invalid video preferences')
  return store.updateVideoPreferences(safeId, prefs)
})

handleSecure('db-relink-file', (_event, id: string, newPath: string) => {
  const safeId = assertNonEmptyString(id, 'id', 128)
  const safePath = assertNonEmptyString(newPath, 'newPath', 4096)
  // Must have been picked via file dialog or dropped
  const auth = fileAccessRegistry.resolveAuthorizedProtocolFile(safePath, store.getAuthorizationContext())
  if (!auth) {
    throw new Error('New file path must be selected through the file picker')
  }
  return store.relinkMissingFile(safeId, auth.canonicalPath)
})

handleSecure('db-check-missing', () => {
  store.checkMissingFiles()
  return store.getVideosForRenderer()
})

handleSecure('db-add-bookmark', (_event, videoId: string, timestamp: number, label?: string) => {
  const safeId = assertNonEmptyString(videoId, 'videoId', 128)
  const safeTime = assertFiniteNumber(timestamp, 'timestamp', 0, 86400 * 10)
  const safeLabel = assertOptionalString(label, 'label', 256)
  return store.addBookmark(safeId, safeTime, safeLabel)
})

handleSecure('db-remove-bookmark', (_event, videoId: string, bookmarkId: string) => {
  const safeId = assertNonEmptyString(videoId, 'videoId', 128)
  const safeBm = assertNonEmptyString(bookmarkId, 'bookmarkId', 128)
  return store.removeBookmark(safeId, safeBm)
})

// --- Folder Locks IPC ---
handleSecure('db-set-folder-lock', (_event, folderPath: string, newPin: string, currentPin?: string) => {
  const folder = assertNonEmptyString(folderPath, 'folderPath', 4096)
  const pin = assertNonEmptyString(newPin, 'newPin', 32)
  const oldPin = assertOptionalString(currentPin, 'currentPin', 32)
  return store.setFolderLock(folder, pin, oldPin)
})

handleSecure('db-unlock-folder', (_event, folderPath: string, pin: string) => {
  const folder = assertNonEmptyString(folderPath, 'folderPath', 4096)
  const p = assertNonEmptyString(pin, 'pin', 32)
  return store.unlockFolderWithPin(folder, p)
})

handleSecure('db-lock-folder', (_event, folderPath: string) => {
  const folder = assertNonEmptyString(folderPath, 'folderPath', 4096)
  store.lockFolder(folder)
})

handleSecure('db-lock-all-folders', () => {
  store.lockAllFolders()
})

handleSecure('db-get-unlocked-folders', () => {
  return store.getUnlockedFolders()
})

handleSecure('db-remove-folder-lock', (_event, folderPath: string, currentPin: string) => {
  const folder = assertNonEmptyString(folderPath, 'folderPath', 4096)
  const pin = assertNonEmptyString(currentPin, 'currentPin', 32)
  return store.removeFolderLock(folder, pin)
})

// --- Backup & Restore IPC ---
handleSecure('db-export-backup', (_event, targetPath: string, includeLocks = false) => {
  const requested = assertNonEmptyString(targetPath, 'targetPath', 4096)
  const safeTarget = fileAccessRegistry.consumeSavePath(requested)
  if (!safeTarget) {
    return { success: false, error: 'Backup destination must be chosen via Save dialog' }
  }
  return store.exportBackup(safeTarget, Boolean(includeLocks))
})

handleSecure('db-preview-backup', (_event, sourcePath: string) => {
  const requested = assertNonEmptyString(sourcePath, 'sourcePath', 4096)
  if (!fileAccessRegistry.isBackupPathAuthorized(requested)) {
    throw new Error('Backup file must be selected via Open Backup dialog')
  }
  return store.previewBackup(requested)
})

handleSecure('db-import-backup', (_event, sourcePath: string, mode: 'merge' | 'replace' = 'merge') => {
  const requested = assertNonEmptyString(sourcePath, 'sourcePath', 4096)
  if (!fileAccessRegistry.isBackupPathAuthorized(requested)) {
    return { success: false, count: 0, error: 'Backup file must be selected via Open Backup dialog' }
  }
  const safeMode = mode === 'replace' ? 'replace' : 'merge'
  return store.importBackup(requested, safeMode)
})

handleSecure('db-get-history', () => store.getHistoryForRenderer())
handleSecure('db-add-history', (_event, item: WatchHistoryItem) => {
  if (!item || typeof item !== 'object') throw new Error('Invalid history item')
  store.addToHistory(item)
})
handleSecure('db-clear-history', () => store.clearHistory())

handleSecure('db-get-playlists', () => store.getPlaylistsForRenderer())
handleSecure('db-create-playlist', (_event, name: string, desc?: string) => {
  const safeName = assertNonEmptyString(name, 'name', 256)
  const safeDesc = assertOptionalString(desc, 'desc', 1024)
  return store.createPlaylist(safeName, safeDesc)
})
handleSecure('db-update-playlist', (_event, id: string, updates: Partial<Playlist>) => {
  const safeId = assertNonEmptyString(id, 'id', 128)
  if (!updates || typeof updates !== 'object') throw new Error('Invalid playlist updates')
  return store.updatePlaylist(safeId, updates)
})
handleSecure('db-delete-playlist', (_event, id: string) => {
  const safeId = assertNonEmptyString(id, 'id', 128)
  return store.deletePlaylist(safeId)
})

handleSecure('db-get-settings', () => store.getSettings())
handleSecure('db-update-settings', (_event, settings: Partial<AppSettings>) => {
  if (!settings || typeof settings !== 'object') throw new Error('Invalid settings payload')
  const updated = store.updateSettings(settings)
  if (settings.watchedFolders !== undefined) {
    folderWatcher.updateFolders(store.getRawWatchedFolders())
  }
  return updated
})

// --- Updater IPC (sender validated!) ---
handleSecure('updater-check-for-updates', () => checkForAppUpdates())
handleSecure('updater-download-update', () => downloadAppUpdate())
handleSecure('updater-quit-and-install', () => quitAndInstallAppUpdate())
handleSecure('updater-get-status', () => getUpdateStatus())

// --- Windows Shell Context Menu & Open With Integration ---
handleSecure('shell-register-context-menu', () => registerWindowsContextMenu())
handleSecure('shell-unregister-context-menu', () => unregisterWindowsContextMenu())
handleSecure('shell-is-context-menu-registered', () => isWindowsContextMenuRegistered())
