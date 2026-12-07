export interface SubtitleCue {
  id?: string
  startTime: number // in seconds
  endTime: number // in seconds
  text: string
}

export interface SubtitleTrack {
  id: string
  label: string
  language: string
  path?: string
  streamIndex?: number
  format: 'srt' | 'vtt' | 'ass' | 'ssa'
  isExternal: boolean
  cues?: SubtitleCue[]
}

export interface AudioTrack {
  id: number
  streamIndex?: number
  audioIndex?: number
  title: string
  language: string
  codec: string
  channels: number
  sampleRate: number
}

export interface ChapterInfo {
  id: string
  title: string
  startTime: number
  endTime: number
}

export interface Bookmark {
  id: string
  time: number
  title: string
  createdAt: number
}

export interface VideoPreferences {
  playbackRate?: number
  aspectRatio?: AspectRatioMode
  audioDelay?: number // in seconds, -5.0 to +5.0
  preferredAudioLanguage?: string
  preferredSubtitleLanguage?: string
}

export interface VideoItem {
  id: string
  path: string
  filename: string
  title: string
  duration: number
  size: number
  resolution: string
  width: number
  height: number
  fps: number
  format: string
  videoCodec: string
  audioCodec: string
  bitrate: number
  dateAdded: number
  dateModified: number
  lastPlayed: number
  playCount: number
  resumePosition: number
  completed: boolean
  isFavorite: boolean
  thumbnailUrl: string | null
  filmstripUrls?: string[]
  subtitles: SubtitleTrack[]
  audioTracks: AudioTrack[]
  chapters?: ChapterInfo[]
  bookmarks?: Bookmark[]
  preferences?: VideoPreferences
  isMissing: boolean
  folder: string
  fingerprint: string
  isLocked?: boolean
  isTransient?: boolean
}

export interface Playlist {
  id: string
  name: string
  description?: string
  videoIds: string[]
  createdAt: number
  updatedAt: number
}

export interface WatchHistoryItem {
  videoId: string
  videoPath: string
  title: string
  timestamp: number
  playbackPosition: number
  duration: number
  completedPercentage: number
}

export interface SubtitleSettings {
  fontSize: number
  fontFamily: string
  color: string
  backgroundColor: string
  backgroundOpacity: number
  position: 'bottom' | 'top'
  defaultDelay: number
}

export const DEFAULT_KEY_BINDINGS: Record<string, string> = {
  togglePlay: 'Space',
  seekBack: 'ArrowLeft',
  seekForward: 'ArrowRight',
  seekBackLarge: 'Shift+ArrowLeft',
  seekForwardLarge: 'Shift+ArrowRight',
  volumeUp: 'ArrowUp',
  volumeDown: 'ArrowDown',
  toggleMute: 'KeyM',
  toggleFullscreen: 'KeyF',
  togglePiP: 'KeyP',
  cycleSubtitles: 'KeyC',
  subDelayMinus: 'KeyZ',
  subDelayPlus: 'KeyX',
  speedDown: 'BracketLeft',
  speedUp: 'BracketRight',
  prevFrame: 'Comma',
  nextFrame: 'Period',
  toggleABRepeat: 'KeyR',
  addBookmark: 'KeyB',
  captureScreenshot: 'KeyS',
  toggleInfo: 'KeyI'
}

export interface AppSettings {
  theme: 'dark' | 'midnight' | 'light' | 'system'
  autoplayNext: boolean
  resumePlayback: boolean
  defaultVolume: number
  defaultPlaybackRate: number
  skipBackwardSeconds: number
  skipForwardSeconds: number
  hardwareAcceleration: boolean
  enableAnimations: boolean
  compactMode: boolean
  subtitles: SubtitleSettings
  watchedFolders: string[]
  autoScanWatchedFolders: boolean
  keyBindings: Record<string, string>
  normalizeAudio: boolean
  persistVideoFilters: boolean
  savedFilters?: VideoFilters
  preferredAudioLanguage?: string
  preferredSubtitleLanguage?: string
  autoLockMinutes?: number
  folderLocks: Record<string, string> // In renderer DTO: folder -> 'locked' (never exposes real hash/salt)
  autoUpdateCheck: boolean
}

export interface ScanProgress {
  current: number
  total: number
  currentFile: string
  phase: 'counting' | 'scanning' | 'thumbnails' | 'done' | 'cancelled'
}

export interface PlaybackStats {
  resolution: string
  frameRate: number
  videoCodec: string
  audioCodec: string
  droppedFrames: number
  bufferAhead: number
  bufferHealth: number
  bitrate: string
  colorspace?: string
}

export interface ABRepeat {
  start: number | null
  end: number | null
  enabled: boolean
}

export type AspectRatioMode = 'original' | '16:9' | '4:3' | '21:9' | 'fill' | 'stretch'

export interface VideoFilters {
  brightness: number // 50 - 150 (default 100)
  contrast: number // 50 - 150 (default 100)
  saturation: number // 0 - 200 (default 100)
  gamma: number // 50 - 150 (default 100)
  deinterlace: boolean
}

export interface ScreenshotResult {
  success: boolean
  filePath?: string
  dataUrl?: string
  error?: string
}

export interface PrepareMediaProgress {
  videoId: string
  percent: number // 0 - 100
  status: string
}

export interface PrepareMediaResult {
  ready: boolean
  playablePath: string
  isOptimized: boolean
  mode?: 'direct' | 'remux' | 'transcode'
  error?: string
}

export interface UpdateInfo {
  version: string
  releaseDate?: string
  releaseNotes?: string | Array<{ version: string; note: string | null }>
  downloadUrl?: string
}

export interface UpdateProgress {
  percent: number
  bytesPerSecond: number
  transferred: number
  total: number
}

export interface UpdateStatus {
  status: 'idle' | 'checking' | 'available' | 'not-available' | 'downloading' | 'downloaded' | 'error'
  currentVersion: string
  isPortable?: boolean
  signedRelease?: boolean
  updateInfo?: UpdateInfo
  progress?: UpdateProgress
  error?: string
}

export interface FfmpegToolStatus {
  available: boolean
  path: string | null
  version: string | null
  provenance: 'bundled' | 'system-dir' | 'path' | 'missing'
  hasLibx264?: boolean
}

export interface MediaDiagnostics {
  appVersion: string
  electronVersion: string
  chromiumVersion: string
  platform: string
  isPackaged: boolean
  isPortable: boolean
  hardwareAccelerationSetting: boolean
  ffmpeg: FfmpegToolStatus
  ffprobe: FfmpegToolStatus
  cache: CacheStats
}

export interface CacheStats {
  totalBytes: number
  fileCount: number
  maxBytes: number
  transmuxBytes: number
  thumbnailBytes: number
  subtitleBytes: number
}

export interface BackupPreview {
  valid: boolean
  version: number
  videoCount: number
  playlistCount: number
  historyCount: number
  hasSettings: boolean
  includesFolderLocks: boolean
  error?: string
}

export interface FolderLockActionResult {
  success: boolean
  lockedOut?: boolean
  retryAfterSeconds?: number
  remainingAttempts?: number
  error?: string
}
