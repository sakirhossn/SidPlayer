import { contextBridge, ipcRenderer, webUtils } from 'electron'
import {
  VideoItem,
  Playlist,
  WatchHistoryItem,
  AppSettings,
  ScanProgress,
  SubtitleTrack,
  SubtitleCue,
  PrepareMediaResult,
  PrepareMediaProgress,
  Bookmark,
  UpdateStatus,
  MediaDiagnostics,
  CacheStats,
  BackupPreview,
  FolderLockActionResult,
  VideoPreferences
} from '../shared/types'

let nativeDropHandler: ((data: { files: string[]; folders: string[] }) => void) | null = null

if (typeof window !== 'undefined') {
  window.addEventListener(
    'drop',
    async (event: DragEvent) => {
      if (!event.isTrusted) return
      const files = event.dataTransfer?.files
      if (!files || files.length === 0) return

      const rawPaths: string[] = []
      for (let i = 0; i < files.length; i++) {
        try {
          const p = webUtils.getPathForFile(files[i])
          if (p) rawPaths.push(p)
        } catch {
          // Ignore non-disk File objects
        }
      }

      if (rawPaths.length === 0) return
      try {
        const verified: { files: string[]; folders: string[] } = await ipcRenderer.invoke(
          'drop-authorize-paths',
          rawPaths
        )
        if (nativeDropHandler && (verified.files.length > 0 || verified.folders.length > 0)) {
          nativeDropHandler(verified)
        }
      } catch {
        // Drop authorization failed
      }
    },
    true
  )
}

export const electronAPI = {
  app: {
    getVersion: (): Promise<string> => ipcRenderer.invoke('app-get-version'),
    getDiagnostics: (): Promise<MediaDiagnostics> => ipcRenderer.invoke('app-get-diagnostics'),
    getCacheStats: (): Promise<CacheStats> => ipcRenderer.invoke('cache-get-stats'),
    clearCache: (scope?: 'all' | 'transmux' | 'thumbnails' | 'subtitles'): Promise<CacheStats> =>
      ipcRenderer.invoke('cache-clear', scope)
  },
  window: {
    minimize: () => ipcRenderer.invoke('window-minimize'),
    maximize: () => ipcRenderer.invoke('window-maximize'),
    close: () => ipcRenderer.invoke('window-close'),
    isMaximized: (): Promise<boolean> => ipcRenderer.invoke('window-is-maximized'),
    setProgressBar: (progress: number) => ipcRenderer.invoke('window-set-progress', progress),
    setAlwaysOnTop: (flag: boolean): Promise<boolean> => ipcRenderer.invoke('window-set-always-on-top', flag),
    isAlwaysOnTop: (): Promise<boolean> => ipcRenderer.invoke('window-is-always-on-top'),
    onMaximizeChange: (callback: (isMax: boolean) => void) => {
      const listener = (_: unknown, val: boolean) => callback(val)
      ipcRenderer.on('window-maximize-change', listener)
      return () => {
        ipcRenderer.removeListener('window-maximize-change', listener)
      }
    },
    onOpenExternalFile: (callback: (filePath: string) => void) => {
      const listener = (_: unknown, filePath: string) => callback(filePath)
      ipcRenderer.on('open-external-file', listener)
      return () => {
        ipcRenderer.removeListener('open-external-file', listener)
      }
    },
    onOpenExternalFolder: (callback: (folderPath: string) => void) => {
      const listener = (_: unknown, folderPath: string) => callback(folderPath)
      ipcRenderer.on('open-external-folder', listener)
      return () => {
        ipcRenderer.removeListener('open-external-folder', listener)
      }
    },
    onNativeDrop: (callback: (data: { files: string[]; folders: string[] }) => void) => {
      nativeDropHandler = callback
      return () => {
        if (nativeDropHandler === callback) {
          nativeDropHandler = null
        }
      }
    }
  },
  dialogs: {
    openFileDialog: (): Promise<string[] | null> => ipcRenderer.invoke('dialog-open-file'),
    openFolderDialog: (): Promise<string | null> => ipcRenderer.invoke('dialog-open-folder'),
    openSubtitleDialog: (): Promise<string | null> => ipcRenderer.invoke('dialog-open-subtitle'),
    openBackupDialog: (): Promise<string | null> => ipcRenderer.invoke('dialog-open-backup'),
    saveFileDialog: (options?: {
      title?: string
      defaultPath?: string
      filters?: { name: string; extensions: string[] }[]
    }): Promise<string | null> => ipcRenderer.invoke('dialog-save-file', options),
    showItemInFolder: (pathOrId: string) => ipcRenderer.invoke('show-item-in-folder', pathOrId)
  },
  scanner: {
    scanFolder: (folderPath: string, includeSubfolders: boolean): Promise<VideoItem[]> =>
      ipcRenderer.invoke('scan-folder', folderPath, includeSubfolders),
    cancelScan: () => ipcRenderer.invoke('cancel-scan'),
    onScanProgress: (callback: (progress: ScanProgress) => void) => {
      const listener = (_: unknown, p: ScanProgress) => callback(p)
      ipcRenderer.on('scan-progress', listener)
      return () => {
        ipcRenderer.removeListener('scan-progress', listener)
      }
    }
  },
  watcher: {
    onFolderChange: (callback: (data: { folder: string; eventType: string; filename: string }) => void) => {
      const listener = (_: unknown, data: { folder: string; eventType: string; filename: string }) => callback(data)
      ipcRenderer.on('library-folder-changed', listener)
      return () => {
        ipcRenderer.removeListener('library-folder-changed', listener)
      }
    }
  },
  media: {
    processSingleFile: (filePath: string, persistToLibrary = true): Promise<VideoItem | null> =>
      ipcRenderer.invoke('process-single-file', filePath, persistToLibrary),
    saveScreenshot: (dataUrl: string, videoTitle: string) =>
      ipcRenderer.invoke('save-screenshot', dataUrl, videoTitle),
    preparePlayableMedia: (
      videoId: string,
      forceRemux = false,
      forceTranscode = false
    ): Promise<PrepareMediaResult> =>
      ipcRenderer.invoke('prepare-playable-media', videoId, forceRemux, forceTranscode),
    cancelTransmux: (videoId: string): Promise<void> =>
      ipcRenderer.invoke('cancel-transmux', videoId),
    switchAudioTrack: (videoId: string, audioTrackIndex: number): Promise<string> =>
      ipcRenderer.invoke('switch-audio-track', videoId, audioTrackIndex),
    captureGifSegment: (
      videoId: string,
      startSec: number,
      endSec: number
    ): Promise<{ success: boolean; filePath?: string; error?: string }> =>
      ipcRenderer.invoke('capture-gif-segment', videoId, startSec, endSec),
    generateFilmstrip: (videoId: string): Promise<string[]> =>
      ipcRenderer.invoke('generate-filmstrip', videoId),
    onPrepareProgress: (callback: (progress: PrepareMediaProgress) => void) => {
      const listener = (_: unknown, p: PrepareMediaProgress) => callback(p)
      ipcRenderer.on('prepare-media-progress', listener)
      return () => {
        ipcRenderer.removeListener('prepare-media-progress', listener)
      }
    }
  },
  subtitles: {
    getSiblingSubtitles: (videoId: string): Promise<SubtitleTrack[]> =>
      ipcRenderer.invoke('get-sibling-subtitles', videoId),
    parseSubtitle: (subPath: string): Promise<SubtitleCue[]> =>
      ipcRenderer.invoke('parse-subtitle', subPath),
    extractEmbeddedSubtitle: (videoId: string, streamIndex: number, format?: string): Promise<string> =>
      ipcRenderer.invoke('extract-embedded-subtitle', videoId, streamIndex, format)
  },
  db: {
    getVideos: (): Promise<VideoItem[]> => ipcRenderer.invoke('db-get-videos'),
    getVideo: (id: string): Promise<VideoItem | undefined> => ipcRenderer.invoke('db-get-video', id),
    removeVideo: (id: string): Promise<boolean> => ipcRenderer.invoke('db-remove-video', id),
    toggleFavorite: (id: string): Promise<boolean> => ipcRenderer.invoke('db-toggle-favorite', id),
    updateResume: (id: string, pos: number, completed = false): Promise<void> =>
      ipcRenderer.invoke('db-update-resume', id, pos, completed),
    updateVideoPreferences: (id: string, prefs: VideoPreferences): Promise<VideoPreferences | null> =>
      ipcRenderer.invoke('db-update-video-prefs', id, prefs),
    relinkFile: (id: string, newPath: string): Promise<boolean> =>
      ipcRenderer.invoke('db-relink-file', id, newPath),
    checkMissing: (): Promise<VideoItem[]> => ipcRenderer.invoke('db-check-missing'),
    addBookmark: (videoId: string, timestamp: number, label?: string): Promise<Bookmark | null> =>
      ipcRenderer.invoke('db-add-bookmark', videoId, timestamp, label),
    removeBookmark: (videoId: string, bookmarkId: string): Promise<boolean> =>
      ipcRenderer.invoke('db-remove-bookmark', videoId, bookmarkId),
    setFolderLock: (folderPath: string, newPin: string, currentPin?: string): Promise<FolderLockActionResult> =>
      ipcRenderer.invoke('db-set-folder-lock', folderPath, newPin, currentPin),
    unlockFolder: (folderPath: string, pin: string): Promise<FolderLockActionResult> =>
      ipcRenderer.invoke('db-unlock-folder', folderPath, pin),
    lockFolder: (folderPath: string): Promise<void> =>
      ipcRenderer.invoke('db-lock-folder', folderPath),
    lockAllFolders: (): Promise<void> => ipcRenderer.invoke('db-lock-all-folders'),
    getUnlockedFolders: (): Promise<string[]> => ipcRenderer.invoke('db-get-unlocked-folders'),
    removeFolderLock: (folderPath: string, currentPin: string): Promise<FolderLockActionResult> =>
      ipcRenderer.invoke('db-remove-folder-lock', folderPath, currentPin),
    exportBackup: (targetPath: string, includeLocks = false): Promise<{ success: boolean; error?: string }> =>
      ipcRenderer.invoke('db-export-backup', targetPath, includeLocks),
    previewBackup: (sourcePath: string): Promise<BackupPreview> =>
      ipcRenderer.invoke('db-preview-backup', sourcePath),
    importBackup: (sourcePath: string, mode: 'merge' | 'replace' = 'merge'): Promise<{ success: boolean; count?: number; error?: string }> =>
      ipcRenderer.invoke('db-import-backup', sourcePath, mode),
    getHistory: (): Promise<WatchHistoryItem[]> => ipcRenderer.invoke('db-get-history'),
    addToHistory: (item: WatchHistoryItem): Promise<void> => ipcRenderer.invoke('db-add-history', item),
    clearHistory: (): Promise<void> => ipcRenderer.invoke('db-clear-history'),
    getPlaylists: (): Promise<Playlist[]> => ipcRenderer.invoke('db-get-playlists'),
    createPlaylist: (name: string, desc?: string): Promise<Playlist> =>
      ipcRenderer.invoke('db-create-playlist', name, desc),
    updatePlaylist: (id: string, updates: Partial<Playlist>): Promise<Playlist | null> =>
      ipcRenderer.invoke('db-update-playlist', id, updates),
    deletePlaylist: (id: string): Promise<boolean> => ipcRenderer.invoke('db-delete-playlist', id),
    getSettings: (): Promise<AppSettings> => ipcRenderer.invoke('db-get-settings'),
    updateSettings: (settings: Partial<AppSettings>): Promise<AppSettings> =>
      ipcRenderer.invoke('db-update-settings', settings)
  },
  updater: {
    checkForUpdates: (): Promise<UpdateStatus> => ipcRenderer.invoke('updater-check-for-updates'),
    downloadUpdate: (): Promise<{ success: boolean; error?: string; openedBrowser?: boolean }> =>
      ipcRenderer.invoke('updater-download-update'),
    quitAndInstall: (): Promise<void> => ipcRenderer.invoke('updater-quit-and-install'),
    getStatus: (): Promise<UpdateStatus> => ipcRenderer.invoke('updater-get-status'),
    onStatusChange: (callback: (status: UpdateStatus) => void) => {
      const listener = (_: unknown, status: UpdateStatus) => callback(status)
      ipcRenderer.on('updater-status-changed', listener)
      return () => {
        ipcRenderer.removeListener('updater-status-changed', listener)
      }
    }
  },
  shellIntegration: {
    register: (): Promise<{ success: boolean; error?: string }> =>
      ipcRenderer.invoke('shell-register-context-menu'),
    unregister: (): Promise<{ success: boolean; error?: string }> =>
      ipcRenderer.invoke('shell-unregister-context-menu'),
    isRegistered: (): Promise<boolean> =>
      ipcRenderer.invoke('shell-is-context-menu-registered')
  }
}

contextBridge.exposeInMainWorld('electronAPI', electronAPI)

export type ElectronAPI = typeof electronAPI
