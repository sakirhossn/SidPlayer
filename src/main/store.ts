import { app } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import {
  VideoItem,
  Playlist,
  WatchHistoryItem,
  AppSettings,
  Bookmark,
  VideoPreferences,
  DEFAULT_KEY_BINDINGS,
  BackupPreview,
  FolderLockActionResult
} from '../shared/types'
import { isSupportedVideoExtension, isSupportedSubtitleExtension } from '../shared/media'
import {
  folderLockManager,
  hashPinScrypt,
  LegacyOrModernLockValue
} from './folderLock'
import {
  canonicalizeExistingDir,
  canonicalizeExistingFile,
  fileAccessRegistry,
  hasUnsafePathSyntax,
  MediaAuthorizationContext,
  normalizeCasePath
} from './security'

const CURRENT_BACKUP_SCHEMA_VERSION = 2
const MAX_BACKUP_BYTES = 50 * 1024 * 1024
const MAX_JSON_DEPTH = 16
const MAX_BACKUP_VIDEOS = 50_000
const MAX_BACKUP_PLAYLISTS = 1_000
const MAX_BACKUP_HISTORY = 5_000

interface PersistedSettings extends Omit<AppSettings, 'folderLocks'> {
  folderLocks: Record<string, LegacyOrModernLockValue>
}

interface StoreSchema {
  schemaVersion?: number
  videos: Record<string, VideoItem>
  playlists: Playlist[]
  history: WatchHistoryItem[]
  settings: PersistedSettings
}

const DEFAULT_SETTINGS: PersistedSettings = {
  theme: 'dark',
  autoplayNext: true,
  resumePlayback: true,
  defaultVolume: 80,
  defaultPlaybackRate: 1.0,
  skipBackwardSeconds: 5,
  skipForwardSeconds: 5,
  hardwareAcceleration: true,
  enableAnimations: true,
  compactMode: false,
  subtitles: {
    fontSize: 22,
    fontFamily: 'Segoe UI, Inter, sans-serif',
    color: '#ffffff',
    backgroundColor: '#000000',
    backgroundOpacity: 0.6,
    position: 'bottom',
    defaultDelay: 0
  },
  watchedFolders: [],
  autoScanWatchedFolders: true,
  keyBindings: { ...DEFAULT_KEY_BINDINGS },
  normalizeAudio: false,
  persistVideoFilters: false,
  preferredAudioLanguage: 'en',
  preferredSubtitleLanguage: 'en',
  autoLockMinutes: 15,
  folderLocks: {},
  autoUpdateCheck: true
}

export function sanitizeBackupPayload<T>(input: T, depth = 0): T {
  if (depth > MAX_JSON_DEPTH) {
    throw new Error('Backup payload exceeds maximum nesting depth')
  }
  if (input === null || typeof input !== 'object') {
    return input
  }

  if (Array.isArray(input)) {
    return input.map((item) => sanitizeBackupPayload(item, depth + 1)) as unknown as T
  }

  const result: Record<string, any> = {}
  for (const [key, value] of Object.entries(input)) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
      continue
    }
    result[key] = sanitizeBackupPayload(value, depth + 1)
  }
  return result as T
}

function safeStr(val: unknown, fallback = '', maxLen = 2048): string {
  if (typeof val !== 'string') return fallback
  const cleaned = val.replace(/\0/g, '')
  return cleaned.length > maxLen ? cleaned.slice(0, maxLen) : cleaned
}

function safeNum(val: unknown, fallback = 0, min = 0, max = Number.MAX_SAFE_INTEGER): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback
  return Math.max(min, Math.min(max, val))
}

function safeBool(val: unknown, fallback = false): boolean {
  return typeof val === 'boolean' ? val : fallback
}

function validateVideoRecord(raw: any): VideoItem | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const id = safeStr(raw.id, '', 128)
  const filePath = safeStr(raw.path, '', 4096)
  if (!id || !filePath || hasUnsafePathSyntax(filePath) || !isSupportedVideoExtension(filePath)) {
    return null
  }

  const existingCanon = canonicalizeExistingFile(filePath)
  const resolvedPath = existingCanon ? existingCanon.canonicalPath : path.resolve(filePath)

  const subtitles = Array.isArray(raw.subtitles)
    ? raw.subtitles
        .slice(0, 64)
        .filter((s: any) => s && typeof s === 'object' && typeof s.id === 'string')
        .map((s: any) => {
          const subPath = typeof s.path === 'string' && !hasUnsafePathSyntax(s.path) && isSupportedSubtitleExtension(s.path)
            ? s.path
            : undefined
          return {
            id: safeStr(s.id, '', 128),
            label: safeStr(s.label, 'Subtitle', 256),
            language: safeStr(s.language, 'und', 32),
            path: subPath,
            streamIndex: typeof s.streamIndex === 'number' && Number.isInteger(s.streamIndex) && s.streamIndex >= 0 ? s.streamIndex : undefined,
            format: (['srt', 'vtt', 'ass', 'ssa'].includes(s.format) ? s.format : 'srt') as 'srt' | 'vtt' | 'ass' | 'ssa',
            isExternal: safeBool(s.isExternal, Boolean(subPath))
          }
        })
    : []

  const audioTracks = Array.isArray(raw.audioTracks)
    ? raw.audioTracks
        .slice(0, 64)
        .filter((t: any) => t && typeof t === 'object' && typeof t.id === 'number')
        .map((t: any, idx: number) => ({
          id: safeNum(t.id, idx, 0, 1024),
          streamIndex: typeof t.streamIndex === 'number' ? safeNum(t.streamIndex, idx, 0, 1024) : undefined,
          audioIndex: typeof t.audioIndex === 'number' ? safeNum(t.audioIndex, idx, 0, 1024) : idx,
          title: safeStr(t.title, `Track ${idx + 1}`, 256),
          language: safeStr(t.language, 'und', 32),
          codec: safeStr(t.codec, 'unknown', 64),
          channels: safeNum(t.channels, 2, 1, 32),
          sampleRate: safeNum(t.sampleRate, 44100, 8000, 384000)
        }))
    : []

  const bookmarks = Array.isArray(raw.bookmarks)
    ? raw.bookmarks
        .slice(0, 500)
        .filter((b: any) => b && typeof b === 'object' && typeof b.id === 'string' && typeof b.time === 'number' && Number.isFinite(b.time))
        .map((b: any) => ({
          id: safeStr(b.id, '', 128),
          time: safeNum(b.time, 0, 0, 86400 * 10),
          title: safeStr(b.title, 'Bookmark', 256),
          createdAt: safeNum(b.createdAt, Date.now())
        }))
    : undefined

  const chapters = Array.isArray(raw.chapters)
    ? raw.chapters
        .slice(0, 500)
        .filter((c: any) => c && typeof c === 'object' && typeof c.startTime === 'number' && Number.isFinite(c.startTime))
        .map((c: any, idx: number) => ({
          id: safeStr(c.id, `ch_${idx}`, 128),
          title: safeStr(c.title, `Chapter ${idx + 1}`, 256),
          startTime: safeNum(c.startTime, 0, 0),
          endTime: safeNum(c.endTime, 0, 0)
        }))
    : undefined

  return {
    id,
    path: resolvedPath,
    filename: safeStr(raw.filename, path.basename(resolvedPath), 512),
    title: safeStr(raw.title, path.parse(resolvedPath).name, 512),
    duration: safeNum(raw.duration, 0, 0),
    size: safeNum(raw.size, existingCanon?.stat.size ?? 0, 0),
    resolution: safeStr(raw.resolution, 'HD', 64),
    width: safeNum(raw.width, 0, 0, 32768),
    height: safeNum(raw.height, 0, 0, 32768),
    fps: safeNum(raw.fps, 24, 0, 1000),
    format: safeStr(raw.format, path.extname(resolvedPath).slice(1), 64),
    videoCodec: safeStr(raw.videoCodec, 'unknown', 64),
    audioCodec: safeStr(raw.audioCodec, 'unknown', 64),
    bitrate: safeNum(raw.bitrate, 0, 0),
    dateAdded: safeNum(raw.dateAdded, Date.now()),
    dateModified: safeNum(raw.dateModified, existingCanon?.stat.mtimeMs ?? 0),
    lastPlayed: safeNum(raw.lastPlayed, 0),
    playCount: safeNum(raw.playCount, 0, 0, 1_000_000),
    resumePosition: safeNum(raw.resumePosition, 0, 0),
    completed: safeBool(raw.completed, false),
    isFavorite: safeBool(raw.isFavorite, false),
    thumbnailUrl: null, // Never import arbitrary media:// URLs from backup; regenerated locally
    subtitles,
    audioTracks,
    chapters,
    bookmarks,
    preferences: raw.preferences && typeof raw.preferences === 'object'
      ? sanitizeVideoPreferences(raw.preferences)
      : undefined,
    isMissing: !existingCanon,
    folder: path.dirname(resolvedPath),
    fingerprint: safeStr(raw.fingerprint, '', 128)
  }
}

function sanitizeVideoPreferences(raw: any): VideoPreferences {
  const prefs: VideoPreferences = {}
  if (typeof raw.playbackRate === 'number' && Number.isFinite(raw.playbackRate)) {
    prefs.playbackRate = Math.max(0.25, Math.min(4.0, raw.playbackRate))
  }
  if (['original', '16:9', '4:3', '21:9', 'fill', 'stretch'].includes(raw.aspectRatio)) {
    prefs.aspectRatio = raw.aspectRatio
  }
  if (typeof raw.audioDelay === 'number' && Number.isFinite(raw.audioDelay)) {
    prefs.audioDelay = Math.max(-5, Math.min(5, raw.audioDelay))
  }
  if (typeof raw.preferredAudioLanguage === 'string') {
    prefs.preferredAudioLanguage = safeStr(raw.preferredAudioLanguage, '', 32)
  }
  if (typeof raw.preferredSubtitleLanguage === 'string') {
    prefs.preferredSubtitleLanguage = safeStr(raw.preferredSubtitleLanguage, '', 32)
  }
  return prefs
}

function sanitizeSettingsPayload(raw: any, base: PersistedSettings): PersistedSettings {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return base
  const theme = ['dark', 'midnight', 'light', 'system'].includes(raw.theme) ? raw.theme : base.theme
  const watchedFolders = Array.isArray(raw.watchedFolders)
    ? raw.watchedFolders
        .slice(0, 100)
        .filter((f: unknown): f is string => typeof f === 'string' && !hasUnsafePathSyntax(f))
        .map((f: string) => canonicalizeExistingDir(f))
        .filter((f: string | null): f is string => f !== null)
    : base.watchedFolders

  const keyBindings: Record<string, string> = { ...DEFAULT_KEY_BINDINGS }
  if (raw.keyBindings && typeof raw.keyBindings === 'object' && !Array.isArray(raw.keyBindings)) {
    for (const [k, v] of Object.entries(raw.keyBindings)) {
      if (k in DEFAULT_KEY_BINDINGS && typeof v === 'string' && v.length > 0 && v.length <= 64) {
        keyBindings[k] = v
      }
    }
  }

  const subsRaw = raw.subtitles && typeof raw.subtitles === 'object' ? raw.subtitles : {}
  const subtitles = {
    fontSize: safeNum(subsRaw.fontSize, base.subtitles.fontSize, 12, 64),
    fontFamily: safeStr(subsRaw.fontFamily, base.subtitles.fontFamily, 128),
    color: /^#[0-9a-fA-F]{6}$/.test(subsRaw.color || '') ? subsRaw.color : base.subtitles.color,
    backgroundColor: /^#[0-9a-fA-F]{6}$/.test(subsRaw.backgroundColor || '') ? subsRaw.backgroundColor : base.subtitles.backgroundColor,
    backgroundOpacity: safeNum(subsRaw.backgroundOpacity, base.subtitles.backgroundOpacity, 0, 1),
    position: (subsRaw.position === 'top' || subsRaw.position === 'bottom' ? subsRaw.position : base.subtitles.position) as 'bottom' | 'top',
    defaultDelay: safeNum(subsRaw.defaultDelay, base.subtitles.defaultDelay, -30, 30)
  }

  return {
    ...base,
    theme,
    autoplayNext: safeBool(raw.autoplayNext, base.autoplayNext),
    resumePlayback: safeBool(raw.resumePlayback, base.resumePlayback),
    defaultVolume: safeNum(raw.defaultVolume, base.defaultVolume, 0, 100),
    defaultPlaybackRate: safeNum(raw.defaultPlaybackRate, base.defaultPlaybackRate, 0.25, 4.0),
    skipBackwardSeconds: safeNum(raw.skipBackwardSeconds, base.skipBackwardSeconds, 1, 120),
    skipForwardSeconds: safeNum(raw.skipForwardSeconds, base.skipForwardSeconds, 1, 120),
    hardwareAcceleration: safeBool(raw.hardwareAcceleration, base.hardwareAcceleration),
    enableAnimations: safeBool(raw.enableAnimations, base.enableAnimations),
    compactMode: safeBool(raw.compactMode, base.compactMode),
    subtitles,
    watchedFolders: Array.from(new Set(watchedFolders)),
    autoScanWatchedFolders: safeBool(raw.autoScanWatchedFolders, base.autoScanWatchedFolders),
    keyBindings,
    normalizeAudio: safeBool(raw.normalizeAudio, base.normalizeAudio),
    persistVideoFilters: safeBool(raw.persistVideoFilters, base.persistVideoFilters),
    preferredAudioLanguage: safeStr(raw.preferredAudioLanguage, base.preferredAudioLanguage || 'en', 32),
    preferredSubtitleLanguage: safeStr(raw.preferredSubtitleLanguage, base.preferredSubtitleLanguage || 'en', 32),
    autoLockMinutes: safeNum(raw.autoLockMinutes, base.autoLockMinutes ?? 15, 0, 240),
    autoUpdateCheck: safeBool(raw.autoUpdateCheck, base.autoUpdateCheck),
    folderLocks: base.folderLocks // Never overwrite folderLocks from unverified settings payload
  }
}

export interface ValidatedBackupData {
  version: number
  videos: Record<string, VideoItem>
  playlists: Playlist[]
  history: WatchHistoryItem[]
  settings: PersistedSettings | null
  includesFolderLocks: boolean
}

export function validateBackupObject(rawObj: unknown, baseSettings: PersistedSettings): ValidatedBackupData {
  if (!rawObj || typeof rawObj !== 'object' || Array.isArray(rawObj)) {
    throw new Error('Invalid SidPlayer backup format')
  }

  const sanitized = sanitizeBackupPayload(rawObj) as Record<string, any>
  if (!sanitized.videos && !sanitized.settings && !sanitized.playlists) {
    throw new Error('Invalid SidPlayer backup format: missing library sections')
  }

  const schemaVersion = typeof sanitized.schemaVersion === 'number' ? sanitized.schemaVersion : 1
  if (!Number.isInteger(schemaVersion) || schemaVersion < 1 || schemaVersion > CURRENT_BACKUP_SCHEMA_VERSION) {
    throw new Error(`Unsupported backup schema version: ${sanitized.schemaVersion}`)
  }

  const videos: Record<string, VideoItem> = {}
  if (sanitized.videos && typeof sanitized.videos === 'object' && !Array.isArray(sanitized.videos)) {
    const entries = Object.entries(sanitized.videos)
    if (entries.length > MAX_BACKUP_VIDEOS) {
      throw new Error(`Backup exceeds maximum supported video count (${MAX_BACKUP_VIDEOS})`)
    }
    for (const [, rawVid] of entries) {
      const valid = validateVideoRecord(rawVid)
      if (valid) {
        videos[valid.id] = valid
      }
    }
  }

  const playlists: Playlist[] = []
  if (Array.isArray(sanitized.playlists)) {
    if (sanitized.playlists.length > MAX_BACKUP_PLAYLISTS) {
      throw new Error(`Backup exceeds maximum supported playlist count (${MAX_BACKUP_PLAYLISTS})`)
    }
    for (const rawPl of sanitized.playlists) {
      if (!rawPl || typeof rawPl !== 'object' || typeof rawPl.id !== 'string' || typeof rawPl.name !== 'string') {
        continue
      }
      const plId = safeStr(rawPl.id, '', 128)
      const plName = safeStr(rawPl.name, '', 256).trim()
      if (!plId || !plName) continue
      const videoIds = Array.isArray(rawPl.videoIds)
        ? rawPl.videoIds
            .slice(0, MAX_BACKUP_VIDEOS)
            .filter((vid: unknown): vid is string => typeof vid === 'string' && vid.length > 0 && vid.length <= 128)
        : []
      playlists.push({
        id: plId,
        name: plName,
        description: typeof rawPl.description === 'string' ? safeStr(rawPl.description, '', 1024) : undefined,
        videoIds,
        createdAt: safeNum(rawPl.createdAt, Date.now()),
        updatedAt: safeNum(rawPl.updatedAt, Date.now())
      })
    }
  }

  const history: WatchHistoryItem[] = []
  if (Array.isArray(sanitized.history)) {
    if (sanitized.history.length > MAX_BACKUP_HISTORY) {
      throw new Error(`Backup exceeds maximum supported history count (${MAX_BACKUP_HISTORY})`)
    }
    for (const rawH of sanitized.history) {
      if (!rawH || typeof rawH !== 'object' || typeof rawH.videoId !== 'string') continue
      const videoId = safeStr(rawH.videoId, '', 128)
      const videoPath = safeStr(rawH.videoPath, '', 4096)
      if (!videoId || hasUnsafePathSyntax(videoPath)) continue
      history.push({
        videoId,
        videoPath,
        title: safeStr(rawH.title, 'Video', 512),
        timestamp: safeNum(rawH.timestamp, Date.now()),
        playbackPosition: safeNum(rawH.playbackPosition, 0, 0),
        duration: safeNum(rawH.duration, 0, 0),
        completedPercentage: safeNum(rawH.completedPercentage, 0, 0, 100)
      })
    }
  }

  const settings = sanitized.settings && typeof sanitized.settings === 'object'
    ? sanitizeSettingsPayload(sanitized.settings, baseSettings)
    : null

  const includesFolderLocks = Boolean(
    sanitized.settings?.folderLocks &&
      typeof sanitized.settings.folderLocks === 'object' &&
      Object.keys(sanitized.settings.folderLocks).length > 0
  )

  return {
    version: schemaVersion,
    videos,
    playlists,
    history,
    settings,
    includesFolderLocks
  }
}

export class AppStore {
  private filePath: string
  private backupFilePath: string
  private data: StoreSchema
  private saveTimeout: NodeJS.Timeout | null = null
  private lastWriteError: string | null = null
  private writeLock = false

  constructor(customFilePath?: string) {
    if (customFilePath) {
      this.filePath = customFilePath
    } else {
      const userDataPath = typeof app !== 'undefined' && app?.getPath ? app.getPath('userData') : process.cwd()
      this.filePath = path.join(userDataPath, 'sidplayer_data.json')
    }
    this.backupFilePath = `${this.filePath}.bak`
    this.data = this.load()
    folderLockManager.setAutoLockMinutes(this.data.settings.autoLockMinutes)
  }

  private tryLoadFromPath(targetPath: string): StoreSchema | null {
    try {
      if (!fs.existsSync(targetPath)) return null
      const stat = fs.statSync(targetPath)
      if (!stat.isFile() || stat.size === 0 || stat.size > MAX_BACKUP_BYTES) return null
      const raw = fs.readFileSync(targetPath, 'utf-8')
      const parsed = sanitizeBackupPayload(JSON.parse(raw))
      if (!parsed || typeof parsed !== 'object') return null

      const folderLocks: Record<string, LegacyOrModernLockValue> = {}
      if (parsed.settings?.folderLocks && typeof parsed.settings.folderLocks === 'object') {
        for (const [k, v] of Object.entries(parsed.settings.folderLocks)) {
          if (typeof k === 'string' && !hasUnsafePathSyntax(k)) {
            if (typeof v === 'string' && v.length > 0) {
              folderLocks[k] = v
            } else if (v && typeof v === 'object' && (v as any).algorithm === 'scrypt') {
              folderLocks[k] = v as any
            }
          }
        }
      }

      const settingsBase: PersistedSettings = {
        ...DEFAULT_SETTINGS,
        folderLocks
      }

      return {
        schemaVersion: CURRENT_BACKUP_SCHEMA_VERSION,
        videos: parsed.videos && typeof parsed.videos === 'object' && !Array.isArray(parsed.videos) ? parsed.videos : {},
        playlists: Array.isArray(parsed.playlists) ? parsed.playlists : [],
        history: Array.isArray(parsed.history) ? parsed.history : [],
        settings: sanitizeSettingsPayload(parsed.settings, settingsBase)
      }
    } catch (err) {
      console.error(`Failed to load store from ${targetPath}:`, err)
      return null
    }
  }

  private load(): StoreSchema {
    const primary = this.tryLoadFromPath(this.filePath)
    if (primary) return primary

    const recovered = this.tryLoadFromPath(this.backupFilePath)
    if (recovered) {
      console.warn('[Store] Primary store unreadable; recovered from last-known-good .bak')
      return recovered
    }

    return {
      schemaVersion: CURRENT_BACKUP_SCHEMA_VERSION,
      videos: {},
      playlists: [],
      history: [],
      settings: { ...DEFAULT_SETTINGS, folderLocks: {} }
    }
  }

  public getLastWriteError(): string | null {
    return this.lastWriteError
  }

  public saveImmediateOrThrow(): void {
    if (this.writeLock) {
      throw new Error('Store write already in progress')
    }
    this.writeLock = true
    const dir = path.dirname(this.filePath)
    const tempPath = `${this.filePath}.tmp_${process.pid}_${crypto.randomUUID()}`

    try {
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true })
      }
      const payload = JSON.stringify({ ...this.data, schemaVersion: CURRENT_BACKUP_SCHEMA_VERSION }, null, 2)
      const fd = fs.openSync(tempPath, 'w', 0o600)
      try {
        fs.writeFileSync(fd, payload, 'utf-8')
        fs.fsyncSync(fd)
      } finally {
        fs.closeSync(fd)
      }

      if (fs.existsSync(this.filePath)) {
        try {
          fs.copyFileSync(this.filePath, this.backupFilePath)
        } catch (bakErr) {
          console.warn('[Store] Failed to refresh .bak before commit:', bakErr)
        }
      }

      fs.renameSync(tempPath, this.filePath)
      this.lastWriteError = null
    } catch (err: any) {
      this.lastWriteError = err?.message || 'Failed to save store to disk'
      try {
        if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath)
      } catch {}
      throw err
    } finally {
      this.writeLock = false
    }
  }

  public saveImmediate(): boolean {
    try {
      this.saveImmediateOrThrow()
      return true
    } catch (err: any) {
      console.error('Failed to save store to disk:', err)
      return false
    }
  }

  public saveDebounced(): void {
    if (this.saveTimeout) {
      clearTimeout(this.saveTimeout)
    }
    this.saveTimeout = setTimeout(() => {
      this.saveTimeout = null
      this.saveImmediate()
    }, 500)
  }

  public flush(): boolean {
    if (this.saveTimeout) {
      clearTimeout(this.saveTimeout)
      this.saveTimeout = null
    }
    return this.saveImmediate()
  }

  public isPathLocked(targetPath: string): boolean {
    return folderLockManager.isPathLocked(targetPath, this.data.settings.folderLocks)
  }

  public getAuthorizationContext(): MediaAuthorizationContext {
    return {
      isPathLocked: (p: string) => this.isPathLocked(p),
      getRegisteredVideos: () => Object.values(this.data.videos),
      getWatchedFolders: () => this.data.settings.watchedFolders || []
    }
  }

  private redactVideoIfLocked(video: VideoItem): VideoItem {
    if (!this.isPathLocked(video.path)) {
      return { ...video, isLocked: false }
    }
    const lockKey = folderLockManager.findMatchingLockKey(video.path, this.data.settings.folderLocks) || video.folder
    return {
      ...video,
      path: '',
      filename: 'Locked video',
      title: 'Locked Folder Video',
      thumbnailUrl: null,
      filmstripUrls: undefined,
      subtitles: [],
      audioTracks: [],
      chapters: undefined,
      bookmarks: undefined,
      folder: lockKey,
      isLocked: true
    }
  }

  // --- Videos ---
  public getVideos(): VideoItem[] {
    return Object.values(this.data.videos)
  }

  public getVideosForRenderer(): VideoItem[] {
    return Object.values(this.data.videos).map((v) => this.redactVideoIfLocked(v))
  }

  public getVideo(id: string): VideoItem | undefined {
    return this.data.videos[id]
  }

  public getVideoForRenderer(id: string): VideoItem | undefined {
    const v = this.data.videos[id]
    return v ? this.redactVideoIfLocked(v) : undefined
  }

  public upsertVideo(video: VideoItem): void {
    const existing = this.data.videos[video.id]
    if (existing) {
      this.data.videos[video.id] = {
        ...video,
        isFavorite: existing.isFavorite,
        resumePosition: existing.resumePosition || video.resumePosition,
        lastPlayed: existing.lastPlayed || video.lastPlayed,
        playCount: existing.playCount || video.playCount,
        completed: existing.completed || video.completed,
        bookmarks: existing.bookmarks || video.bookmarks,
        preferences: existing.preferences || video.preferences
      }
    } else {
      this.data.videos[video.id] = video
    }
    this.saveDebounced()
  }

  public upsertVideos(videos: VideoItem[]): void {
    for (const v of videos) {
      this.upsertVideo(v)
    }
  }

  public removeVideo(id: string): boolean {
    const existing = this.data.videos[id]
    if (existing) {
      fileAccessRegistry.revokeMediaFile(existing.path)
      delete this.data.videos[id]
      for (const p of this.data.playlists) {
        p.videoIds = p.videoIds.filter((vId) => vId !== id)
      }
      this.data.history = this.data.history.filter((h) => h.videoId !== id)
      this.saveDebounced()
      return true
    }
    return false
  }

  public toggleFavorite(id: string): boolean {
    const v = this.data.videos[id]
    if (v && !this.isPathLocked(v.path)) {
      v.isFavorite = !v.isFavorite
      this.saveDebounced()
      return v.isFavorite
    }
    return false
  }

  public updateResumePosition(id: string, position: number, completed = false): void {
    const v = this.data.videos[id]
    if (v && !this.isPathLocked(v.path)) {
      v.resumePosition = Math.max(0, position)
      v.lastPlayed = Date.now()
      v.completed = completed
      if (completed) {
        v.playCount = (v.playCount || 0) + 1
      }
      this.saveDebounced()
    }
  }

  public updateVideoPreferences(id: string, prefs: VideoPreferences): VideoPreferences | null {
    const v = this.data.videos[id]
    if (!v || this.isPathLocked(v.path)) return null
    v.preferences = { ...(v.preferences || {}), ...sanitizeVideoPreferences(prefs) }
    this.saveDebounced()
    return v.preferences
  }

  public checkMissingFiles(): void {
    for (const video of Object.values(this.data.videos)) {
      video.isMissing = !fs.existsSync(video.path)
    }
    this.saveDebounced()
  }

  public relinkMissingFile(id: string, newPath: string): boolean {
    const video = this.data.videos[id]
    if (!video || this.isPathLocked(video.path)) return false
    const canon = canonicalizeExistingFile(newPath)
    if (!canon || !isSupportedVideoExtension(canon.canonicalPath)) return false
    if (this.isPathLocked(canon.canonicalPath)) return false

    fileAccessRegistry.revokeMediaFile(video.path)
    fileAccessRegistry.authorizeMediaFile(canon.canonicalPath)

    video.path = canon.canonicalPath
    video.filename = path.basename(canon.canonicalPath)
    video.title = path.parse(canon.canonicalPath).name
    video.size = canon.stat.size
    video.dateModified = canon.stat.mtimeMs
    video.folder = path.dirname(canon.canonicalPath)
    video.isMissing = false
    this.saveDebounced()
    return true
  }

  // --- History ---
  public getHistory(): WatchHistoryItem[] {
    return this.data.history
  }

  public getHistoryForRenderer(): WatchHistoryItem[] {
    return this.data.history.filter((h) => !this.isPathLocked(h.videoPath))
  }

  public addToHistory(item: WatchHistoryItem): void {
    if (this.isPathLocked(item.videoPath)) return
    this.data.history = this.data.history.filter((h) => h.videoId !== item.videoId)
    this.data.history.unshift(item)
    if (this.data.history.length > 200) {
      this.data.history = this.data.history.slice(0, 200)
    }
    this.saveDebounced()
  }

  public clearHistory(): void {
    this.data.history = []
    this.saveDebounced()
  }

  // --- Playlists ---
  public getPlaylists(): Playlist[] {
    return this.data.playlists
  }

  public getPlaylistsForRenderer(): Playlist[] {
    return this.data.playlists.map((pl) => ({
      ...pl,
      videoIds: pl.videoIds.filter((vid) => {
        const v = this.data.videos[vid]
        return v ? !this.isPathLocked(v.path) : true
      })
    }))
  }

  public createPlaylist(name: string, description?: string): Playlist {
    const playlist: Playlist = {
      id: 'pl_' + Date.now() + '_' + crypto.randomBytes(3).toString('hex'),
      name: name.trim(),
      description: description?.trim() || undefined,
      videoIds: [],
      createdAt: Date.now(),
      updatedAt: Date.now()
    }
    this.data.playlists.push(playlist)
    this.saveDebounced()
    return playlist
  }

  public updatePlaylist(id: string, updates: Partial<Playlist>): Playlist | null {
    const pl = this.data.playlists.find((p) => p.id === id)
    if (!pl) return null
    if (typeof updates.name === 'string' && updates.name.trim()) {
      pl.name = updates.name.trim()
    }
    if (typeof updates.description === 'string') {
      pl.description = updates.description.trim() || undefined
    }
    if (Array.isArray(updates.videoIds)) {
      pl.videoIds = updates.videoIds.filter((vid) => typeof vid === 'string' && Boolean(this.data.videos[vid]))
    }
    pl.updatedAt = Date.now()
    this.saveDebounced()
    return pl
  }

  public deletePlaylist(id: string): boolean {
    const initialLen = this.data.playlists.length
    this.data.playlists = this.data.playlists.filter((p) => p.id !== id)
    if (this.data.playlists.length !== initialLen) {
      this.saveDebounced()
      return true
    }
    return false
  }

  // --- Settings ---
  public getSettings(): AppSettings {
    return this.getSettingsForRenderer()
  }

  public getSettingsForRenderer(): AppSettings {
    const redactedLocks: Record<string, string> = {}
    for (const folder of Object.keys(this.data.settings.folderLocks || {})) {
      redactedLocks[folder] = 'locked'
    }
    return {
      ...this.data.settings,
      folderLocks: redactedLocks
    }
  }

  public getRawWatchedFolders(): string[] {
    return this.data.settings.watchedFolders || []
  }

  public updateSettings(settings: Partial<AppSettings>): AppSettings {
    const merged = sanitizeSettingsPayload(settings, this.data.settings)
    this.data.settings = merged
    folderLockManager.setAutoLockMinutes(merged.autoLockMinutes)
    this.saveDebounced()
    return this.getSettingsForRenderer()
  }

  // --- Bookmarks ---
  public addBookmark(videoId: string, time: number, title?: string): Bookmark | null {
    const video = this.data.videos[videoId]
    if (!video || this.isPathLocked(video.path)) return null
    if (!video.bookmarks) video.bookmarks = []
    const newBookmark: Bookmark = {
      id: `bm_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      time,
      title: title || `Bookmark @ ${Math.floor(time)}s`,
      createdAt: Date.now()
    }
    video.bookmarks.push(newBookmark)
    video.bookmarks.sort((a, b) => a.time - b.time)
    this.saveDebounced()
    return newBookmark
  }

  public removeBookmark(videoId: string, bookmarkId: string): boolean {
    const video = this.data.videos[videoId]
    if (video && !this.isPathLocked(video.path) && video.bookmarks) {
      const prevLen = video.bookmarks.length
      video.bookmarks = video.bookmarks.filter((b) => b.id !== bookmarkId)
      if (video.bookmarks.length !== prevLen) {
        this.saveDebounced()
        return true
      }
    }
    return false
  }

  // --- Folder Locks ---
  public setFolderLock(folderPath: string, newPin: string, currentPin?: string): FolderLockActionResult {
    const formatErr = folderLockManager.validatePinFormat(newPin)
    if (formatErr) {
      return { success: false, error: formatErr }
    }

    const canonDir = canonicalizeExistingDir(folderPath) || path.resolve(folderPath)
    const locks = this.data.settings.folderLocks || {}
    const existingKey = folderLockManager.findMatchingLockKey(canonDir, locks)

    if (existingKey && locks[existingKey]) {
      if (!currentPin) {
        return { success: false, error: 'Current PIN is required to change an existing folder lock.' }
      }
      const check = folderLockManager.unlockFolder(existingKey, currentPin, locks)
      if (!check.success) return check
    }

    const keyToUse = existingKey || canonDir
    this.data.settings.folderLocks[keyToUse] = hashPinScrypt(newPin.trim())
    folderLockManager.lockFolder(keyToUse)
    fileAccessRegistry.revokeFolder(keyToUse)
    this.saveImmediate()
    return { success: true }
  }

  public unlockFolderWithPin(folderPath: string, pin: string): FolderLockActionResult {
    const locks = this.data.settings.folderLocks || {}
    return folderLockManager.unlockFolder(folderPath, pin, locks, (key, upgraded) => {
      this.data.settings.folderLocks[key] = upgraded
      this.saveDebounced()
    })
  }

  public lockFolder(folderPath: string): void {
    folderLockManager.lockFolder(folderPath)
    fileAccessRegistry.revokeFolder(folderPath)
  }

  public lockAllFolders(): void {
    folderLockManager.lockAll()
    for (const folder of Object.keys(this.data.settings.folderLocks || {})) {
      fileAccessRegistry.revokeFolder(folder)
    }
  }

  public getUnlockedFolders(): string[] {
    return folderLockManager.getUnlockedFolders(this.data.settings.folderLocks || {})
  }

  public removeFolderLock(folderPath: string, currentPin: string): FolderLockActionResult {
    const locks = this.data.settings.folderLocks || {}
    const existingKey = folderLockManager.findMatchingLockKey(folderPath, locks) || folderPath
    if (!locks[existingKey]) {
      return { success: false, error: 'Folder is not locked' }
    }

    if (!currentPin) {
      return { success: false, error: 'Current PIN is required to remove a folder lock.' }
    }

    const verify = folderLockManager.unlockFolder(existingKey, currentPin, locks)
    if (!verify.success) return verify

    delete this.data.settings.folderLocks[existingKey]
    folderLockManager.lockFolder(existingKey)
    this.saveImmediate()
    return { success: true }
  }

  // --- Backup & Restore ---
  public exportBackup(targetPath: string, includeSensitiveLocks = false): { success: boolean; error?: string } {
    try {
      const safeSettings: Record<string, any> = { ...this.data.settings }
      if (!includeSensitiveLocks) {
        delete safeSettings.folderLocks
      }

      // Exclude locked folder videos unless unlocked or explicitly requested? Exclude locked video details for privacy
      const exportedVideos: Record<string, VideoItem> = {}
      for (const [id, v] of Object.entries(this.data.videos)) {
        if (!this.isPathLocked(v.path)) {
          exportedVideos[id] = v
        }
      }
      const exportedHistory = this.data.history.filter((h) => !this.isPathLocked(h.videoPath))

      const exportData = {
        schemaVersion: CURRENT_BACKUP_SCHEMA_VERSION,
        exportedAt: new Date().toISOString(),
        videos: exportedVideos,
        playlists: this.data.playlists,
        history: exportedHistory,
        settings: safeSettings
      }

      const payload = JSON.stringify(exportData, null, 2)
      const tempPath = `${targetPath}.tmp_${process.pid}_${crypto.randomUUID()}`
      fs.writeFileSync(tempPath, payload, 'utf-8')
      fs.renameSync(tempPath, targetPath)
      return { success: true }
    } catch (err: any) {
      console.error('Failed to export backup:', err)
      return { success: false, error: err?.message || 'Export failed' }
    }
  }

  public previewBackup(sourcePath: string): BackupPreview {
    try {
      const canon = canonicalizeExistingFile(sourcePath)
      if (!canon) {
        return { valid: false, version: 0, videoCount: 0, playlistCount: 0, historyCount: 0, hasSettings: false, includesFolderLocks: false, error: 'File does not exist' }
      }
      if (canon.stat.size > MAX_BACKUP_BYTES) {
        return { valid: false, version: 0, videoCount: 0, playlistCount: 0, historyCount: 0, hasSettings: false, includesFolderLocks: false, error: 'Backup file exceeds maximum allowed size (50MB)' }
      }
      const raw = fs.readFileSync(canon.canonicalPath, 'utf-8')
      const parsed = JSON.parse(raw)
      const validated = validateBackupObject(parsed, this.data.settings)
      return {
        valid: true,
        version: validated.version,
        videoCount: Object.keys(validated.videos).length,
        playlistCount: validated.playlists.length,
        historyCount: validated.history.length,
        hasSettings: Boolean(validated.settings),
        includesFolderLocks: validated.includesFolderLocks
      }
    } catch (err: any) {
      return {
        valid: false,
        version: 0,
        videoCount: 0,
        playlistCount: 0,
        historyCount: 0,
        hasSettings: false,
        includesFolderLocks: false,
        error: err?.message || 'Invalid backup file'
      }
    }
  }

  public importBackup(sourcePath: string, mode: 'merge' | 'replace' = 'merge'): { success: boolean; count: number; error?: string } {
    try {
      const canon = canonicalizeExistingFile(sourcePath)
      if (!canon) {
        return { success: false, count: 0, error: 'File does not exist' }
      }

      if (canon.stat.size > MAX_BACKUP_BYTES) {
        return { success: false, count: 0, error: 'Backup file exceeds maximum allowed size (50MB)' }
      }

      const raw = fs.readFileSync(canon.canonicalPath, 'utf-8')
      const parsed = JSON.parse(raw)
      const validated = validateBackupObject(parsed, this.data.settings)

      const snapshot: StoreSchema = JSON.parse(JSON.stringify(this.data))

      try {
        if (mode === 'replace') {
          const nextVideoIds = new Set(Object.keys(validated.videos))
          const cleanPlaylists = validated.playlists.map((pl) => ({
            ...pl,
            videoIds: pl.videoIds.filter((vid) => nextVideoIds.has(vid))
          }))
          const cleanHistory = validated.history.filter((h) => nextVideoIds.has(h.videoId))

          this.data = {
            schemaVersion: CURRENT_BACKUP_SCHEMA_VERSION,
            videos: validated.videos,
            playlists: cleanPlaylists,
            history: cleanHistory,
            settings: validated.settings || this.data.settings
          }
        } else {
          for (const [id, vid] of Object.entries(validated.videos)) {
            if (!this.data.videos[id]) {
              this.data.videos[id] = vid
            }
          }

          const allVideoIds = new Set(Object.keys(this.data.videos))
          const existingPlIds = new Set(this.data.playlists.map((p) => p.id))
          for (const pl of validated.playlists) {
            if (!existingPlIds.has(pl.id)) {
              this.data.playlists.push({
                ...pl,
                videoIds: pl.videoIds.filter((vid) => allVideoIds.has(vid))
              })
            }
          }

          const existingHist = new Set(this.data.history.map((h) => `${h.videoId}_${h.timestamp}`))
          for (const h of validated.history) {
            if (allVideoIds.has(h.videoId) && !existingHist.has(`${h.videoId}_${h.timestamp}`)) {
              this.data.history.push(h)
            }
          }

          if (validated.settings) {
            const mergedWatched = Array.from(
              new Set([
                ...(this.data.settings.watchedFolders || []),
                ...(validated.settings.watchedFolders || [])
              ])
            )
            this.data.settings = {
              ...this.data.settings,
              ...validated.settings,
              watchedFolders: mergedWatched,
              folderLocks: this.data.settings.folderLocks
            }
          }
        }

        // Reauthorize existing imported video paths and watched folders
        for (const v of Object.values(this.data.videos)) {
          if (!v.isMissing && !this.isPathLocked(v.path)) {
            fileAccessRegistry.authorizeMediaFile(v.path)
          }
        }
        for (const wf of this.data.settings.watchedFolders || []) {
          fileAccessRegistry.authorizeFolder(wf)
        }

        this.saveImmediateOrThrow()
        return { success: true, count: Object.keys(this.data.videos).length }
      } catch (err: any) {
        this.data = snapshot
        throw err
      }
    } catch (err: any) {
      console.error('Failed to import backup:', err)
      return { success: false, count: 0, error: err?.message || 'Import failed' }
    }
  }
}

let defaultStore: AppStore | null = null

export function getStore(): AppStore {
  if (!defaultStore) {
    defaultStore = new AppStore()
  }
  return defaultStore
}

export const store = new Proxy({} as AppStore, {
  get(_target, prop) {
    const instance = getStore()
    const val = (instance as any)[prop]
    return typeof val === 'function' ? val.bind(instance) : val
  }
})
