import React, { useState, useEffect } from 'react'
import {
  Sliders,
  Subtitles,
  Keyboard,
  HardDrive,
  Monitor,
  Check,
  RotateCcw,
  Sparkles,
  Download,
  Upload,
  Eye,
  Clock,
  FolderPlus,
  Trash2,
  AlertCircle,
  ArrowUpCircle,
  RefreshCw,
  ExternalLink,
  MousePointer,
  Lock,
  Cpu,
  ShieldAlert
} from 'lucide-react'
import { useSettings } from '../../stores/useSettingsStore'
import { useLibraryStore, loadLibrary, lockAllFoldersInMain } from '../../stores/useLibraryStore'
import { showToast } from '../../stores/useToastStore'
import { DEFAULT_KEY_BINDINGS, UpdateStatus, MediaDiagnostics, BackupPreview } from '../../../shared/types'
import { formatFileSize } from '../../utils/formatters'

const ACTION_LABELS: Record<string, { label: string; category: string }> = {
  togglePlay: { label: 'Play / Pause', category: 'Playback' },
  seekBack: { label: 'Seek Backward (5s)', category: 'Navigation' },
  seekForward: { label: 'Seek Forward (5s)', category: 'Navigation' },
  seekBackLarge: { label: 'Large Seek Backward (30s)', category: 'Navigation' },
  seekForwardLarge: { label: 'Large Seek Forward (30s)', category: 'Navigation' },
  volumeUp: { label: 'Increase Volume', category: 'Audio' },
  volumeDown: { label: 'Decrease Volume', category: 'Audio' },
  toggleMute: { label: 'Toggle Mute', category: 'Audio' },
  toggleFullscreen: { label: 'Toggle Fullscreen', category: 'Display' },
  togglePiP: { label: 'Picture-in-Picture', category: 'Display' },
  cycleSubtitles: { label: 'Cycle Subtitles', category: 'Subtitles' },
  subDelayMinus: { label: 'Subtitle Sync -100ms', category: 'Subtitles' },
  subDelayPlus: { label: 'Subtitle Sync +100ms', category: 'Subtitles' },
  speedDown: { label: 'Decrease Speed', category: 'Playback' },
  speedUp: { label: 'Increase Speed', category: 'Playback' },
  prevFrame: { label: 'Previous Frame', category: 'Precision' },
  nextFrame: { label: 'Next Frame', category: 'Precision' },
  toggleABRepeat: { label: 'A-B Loop Step', category: 'Looping' },
  addBookmark: { label: 'Add Bookmark', category: 'Bookmarks' },
  captureScreenshot: { label: 'Capture Screenshot', category: 'Media' },
  toggleInfo: { label: 'Media Diagnostics', category: 'Diagnostics' }
}

export const SettingsView: React.FC = () => {
  const { settings, updateSettings } = useSettings()
  const { videos, unlockedFolders } = useLibraryStore()
  const [activeTab, setActiveTab] = useState<'general' | 'playback' | 'subtitles' | 'shortcuts' | 'storage'>('general')

  const [recordingAction, setRecordingAction] = useState<string | null>(null)
  const [conflictWarning, setConflictWarning] = useState<string | null>(null)
  const [watchStats, setWatchStats] = useState<{ totalWatched: number; completedCount: number; totalHours: number }>({
    totalWatched: 0,
    completedCount: 0,
    totalHours: 0
  })

  const [updateStatus, setUpdateStatus] = useState<UpdateStatus>({
    status: 'idle',
    currentVersion: '2.0.1'
  })

  const [diagnostics, setDiagnostics] = useState<MediaDiagnostics | null>(null)
  const [isShellRegistered, setIsShellRegistered] = useState<boolean | null>(null)
  const [isUpdatingShell, setIsUpdatingShell] = useState(false)
  const [backupPreviewState, setBackupPreviewState] = useState<{ path: string; preview: BackupPreview } | null>(null)

  const refreshDiagnostics = async () => {
    if (window.electronAPI?.app?.getDiagnostics) {
      try {
        const d = await window.electronAPI.app.getDiagnostics()
        setDiagnostics(d)
      } catch {}
    }
  }

  useEffect(() => {
    if (window.electronAPI) {
      refreshDiagnostics()

      if (window.electronAPI.shellIntegration) {
        window.electronAPI.shellIntegration.isRegistered().then(setIsShellRegistered).catch(() => {})
      }

      window.electronAPI.db.getHistory().then((history) => {
        const totalWatched = history.length
        const completedCount = history.filter((h) => h.completedPercentage >= 90).length
        const totalSeconds = history.reduce((acc, h) => acc + (h.duration || 0), 0)
        setWatchStats({
          totalWatched,
          completedCount,
          totalHours: Math.round((totalSeconds / 3600) * 10) / 10
        })
      }).catch(() => {})

      if (window.electronAPI.updater) {
        window.electronAPI.updater.getStatus().then((s) => {
          if (s) setUpdateStatus(s)
        }).catch(() => {})

        const unbindUpdater = window.electronAPI.updater.onStatusChange((s) => {
          setUpdateStatus(s)
        })
        return () => {
          unbindUpdater?.()
        }
      }
    }
  }, [])

  const handleCheckForUpdates = async () => {
    if (!window.electronAPI?.updater) return
    try {
      const res = await window.electronAPI.updater.checkForUpdates()
      setUpdateStatus(res)
      if (res.status === 'not-available') {
        showToast('You are running the latest version of SidPlayer.', 'success')
      } else if (res.status === 'available') {
        showToast(`Update v${res.updateInfo?.version} available on GitHub.`, 'info')
      } else if (res.status === 'error') {
        showToast(res.error || 'Could not reach GitHub Releases.', 'error')
      }
    } catch (err: any) {
      showToast(`Failed to check updates: ${err.message}`, 'error')
    }
  }

  const handleDownloadUpdate = async () => {
    if (!window.electronAPI?.updater) return
    try {
      const res = await window.electronAPI.updater.downloadUpdate()
      if (res.openedBrowser) {
        showToast('Opened official GitHub release page in browser.', 'info')
      }
    } catch (err: any) {
      showToast(`Download failed: ${err.message}`, 'error')
    }
  }

  const handleQuitAndInstall = () => {
    window.electronAPI?.updater?.quitAndInstall()
  }

  const handleToggleShellIntegration = async () => {
    if (!window.electronAPI?.shellIntegration) return
    setIsUpdatingShell(true)
    try {
      if (isShellRegistered) {
        const res = await window.electronAPI.shellIntegration.unregister()
        if (res.success) {
          setIsShellRegistered(false)
          showToast('Removed SidPlayer from Windows Explorer context menu', 'info')
        } else {
          showToast(`Failed: ${res.error}`, 'error')
        }
      } else {
        const res = await window.electronAPI.shellIntegration.register()
        if (res.success) {
          setIsShellRegistered(true)
          showToast('SidPlayer added to "Open with" & right-click menu', 'success')
        } else {
          showToast(`Failed: ${res.error}`, 'error')
        }
      }
    } catch (err: any) {
      showToast(err.message || 'Error updating Windows integration', 'error')
    } finally {
      setIsUpdatingShell(false)
    }
  }

  useEffect(() => {
    if (!recordingAction) return

    const handleRecordKey = (e: KeyboardEvent) => {
      e.preventDefault()
      e.stopPropagation()

      if (e.key === 'Escape') {
        setRecordingAction(null)
        setConflictWarning(null)
        return
      }

      if (['Control', 'Alt', 'Shift', 'Meta'].includes(e.key)) return

      const parts: string[] = []
      if (e.ctrlKey) parts.push('Ctrl')
      if (e.shiftKey) parts.push('Shift')
      if (e.altKey) parts.push('Alt')
      parts.push(e.code)
      const combo = parts.join('+')

      const currentBindings = { ...DEFAULT_KEY_BINDINGS, ...(settings.keyBindings || {}) }
      const conflict = Object.entries(currentBindings).find(
        ([act, bind]: [string, string]) => act !== recordingAction && bind.toLowerCase() === combo.toLowerCase()
      )

      if (conflict) {
        const conflictName = ACTION_LABELS[conflict[0]]?.label || conflict[0]
        setConflictWarning(`"${combo}" was previously bound to "${conflictName}". Reassigned to ${ACTION_LABELS[recordingAction]?.label || recordingAction}.`)
      } else {
        setConflictWarning(null)
      }

      updateSettings({
        keyBindings: {
          ...currentBindings,
          [recordingAction]: combo
        }
      })
      setRecordingAction(null)
      showToast(`Shortcut updated: ${combo}`, 'success', 2000)
    }

    window.addEventListener('keydown', handleRecordKey)
    return () => window.removeEventListener('keydown', handleRecordKey)
  }, [recordingAction, settings.keyBindings])

  const themes: Array<{ id: 'dark' | 'midnight' | 'light'; label: string; bg: string }> = [
    { id: 'dark', label: 'Dark Charcoal', bg: 'bg-[#09090b]' },
    { id: 'midnight', label: 'Midnight OLED', bg: 'bg-[#000000]' },
    { id: 'light', label: 'Classic Light', bg: 'bg-[#f4f4f5]' }
  ]

  const handleResetShortcuts = () => {
    updateSettings({ keyBindings: { ...DEFAULT_KEY_BINDINGS } })
    setConflictWarning(null)
    setRecordingAction(null)
    showToast('All keyboard shortcuts reset to defaults', 'info')
  }

  const handleAddWatchedFolder = async () => {
    if (!window.electronAPI) return
    const folder = await window.electronAPI.dialogs.openFolderDialog()
    if (folder) {
      const current = settings.watchedFolders || []
      if (!current.includes(folder)) {
        updateSettings({ watchedFolders: [...current, folder] })
        showToast(`Watching folder for changes: ${folder}`, 'success')
      }
    }
  }

  const handleRemoveWatchedFolder = (folder: string) => {
    const current = settings.watchedFolders || []
    updateSettings({ watchedFolders: current.filter((f) => f !== folder) })
    showToast('Removed folder from live watch', 'info')
  }

  const handleExportBackup = async () => {
    if (!window.electronAPI) return
    const timestamp = new Date().toISOString().slice(0, 10)
    const target = await window.electronAPI.dialogs.saveFileDialog({
      title: 'Export SidPlayer Library Backup',
      defaultPath: `sidplayer_backup_${timestamp}.json`,
      filters: [{ name: 'JSON Backup', extensions: ['json'] }]
    })
    if (target) {
      const res = await window.electronAPI.db.exportBackup(target, false)
      if (res.success) {
        showToast('Library backup exported (PIN credentials excluded for safety)', 'success')
      } else {
        showToast(`Export error: ${res.error}`, 'error')
      }
    }
  }

  const handleSelectBackupForPreview = async () => {
    if (!window.electronAPI) return
    const filePath = await window.electronAPI.dialogs.openBackupDialog()
    if (!filePath) return
    try {
      const preview = await window.electronAPI.db.previewBackup(filePath)
      if (!preview.valid) {
        showToast(`Invalid backup: ${preview.error}`, 'error')
        return
      }
      setBackupPreviewState({ path: filePath, preview })
    } catch (err: any) {
      showToast(err?.message || 'Could not inspect backup file', 'error')
    }
  }

  const handleConfirmImportBackup = async (mode: 'merge' | 'replace') => {
    if (!backupPreviewState || !window.electronAPI) return
    const res = await window.electronAPI.db.importBackup(backupPreviewState.path, mode)
    setBackupPreviewState(null)
    if (res.success) {
      await loadLibrary()
      showToast(`Library restored (${mode}): ${res.count || 0} videos`, 'success')
    } else {
      showToast(`Import error: ${res.error}`, 'error')
    }
  }

  const handleClearCache = async () => {
    if (!window.electronAPI?.app?.clearCache) return
    try {
      await window.electronAPI.app.clearCache('all')
      await refreshDiagnostics()
      showToast('Media, thumbnail, and subtitle caches cleared', 'success')
    } catch (err: any) {
      showToast(`Failed to clear cache: ${err.message}`, 'error')
    }
  }

  const handleResetLibrary = async () => {
    if (!window.electronAPI) return
    const all = await window.electronAPI.db.getVideos()
    for (const v of all) {
      await window.electronAPI.db.removeVideo(v.id)
    }
    await loadLibrary()
    showToast('Library reset: All video records removed (files untouched on disk)', 'info')
  }

  return (
    <div className="flex-1 overflow-y-auto p-6 max-w-5xl mx-auto space-y-6 select-none">
      <div className="pb-4 border-b border-white/[0.06]">
        <h1 className="text-xl font-bold text-white">Settings</h1>
        <p className="text-xs text-sid-400 mt-0.5">Configure playback engine, privacy, subtitles, shortcuts, and storage</p>
      </div>

      <div className="flex items-center gap-1 bg-sid-900 p-1 rounded-xl border border-white/[0.06] overflow-x-auto">
        {[
          { id: 'general', label: 'General & Diagnostics', icon: Monitor },
          { id: 'playback', label: 'Playback & Audio', icon: Sliders },
          { id: 'subtitles', label: 'Subtitles Styling', icon: Subtitles },
          { id: 'shortcuts', label: 'Keyboard Shortcuts', icon: Keyboard },
          { id: 'storage', label: 'Storage, Privacy & Backups', icon: HardDrive }
        ].map((tab) => {
          const Icon = tab.icon
          const isActive = activeTab === tab.id
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id as any)}
              className={`flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
                isActive
                  ? 'bg-amber-500 text-zinc-950 font-semibold shadow-sm'
                  : 'text-sid-400 hover:text-sid-200 hover:bg-white/[0.04]'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span>{tab.label}</span>
            </button>
          )
        })}
      </div>

      {/* Tab 1: General & Diagnostics */}
      {activeTab === 'general' && (
        <div className="space-y-6">
          <div className="bg-sid-900/60 border border-white/[0.06] rounded-xl p-5 space-y-4">
            <h3 className="text-sm font-semibold text-white">Interface Theme</h3>
            <p className="text-xs text-sid-400">Choose your preferred visual styling and color depth.</p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
              {themes.map((t) => (
                <button
                  key={t.id}
                  onClick={() => updateSettings({ theme: t.id })}
                  className={`flex items-center justify-between p-3.5 rounded-xl border transition-colors ${
                    settings.theme === t.id
                      ? 'border-amber-500 bg-amber-500/10 text-white'
                      : 'border-white/[0.08] bg-sid-950/60 text-sid-300 hover:border-white/20 hover:bg-sid-950'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <div className={`w-6 h-6 rounded-full border border-white/20 ${t.bg}`} />
                    <span className="text-xs font-medium">{t.label}</span>
                  </div>
                  {settings.theme === t.id && <Check className="w-4 h-4 text-amber-400" />}
                </button>
              ))}
            </div>
          </div>

          <div className="bg-sid-900/60 border border-white/[0.06] rounded-xl p-5 space-y-4 divide-y divide-white/[0.05]">
            <div className="flex items-center justify-between pt-1">
              <div>
                <h4 className="text-xs font-semibold text-white">Interface Animations</h4>
                <p className="text-[11px] text-sid-400 mt-0.5">Smooth transitions and ripple effects during seeking</p>
              </div>
              <input
                type="checkbox"
                checked={settings.enableAnimations}
                onChange={(e) => updateSettings({ enableAnimations: e.target.checked })}
                className="w-4 h-4 accent-amber-500 rounded cursor-pointer"
              />
            </div>

            {/* Engine & FFmpeg Diagnostics */}
            <div className="pt-4 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Cpu className="w-4 h-4 text-amber-400" />
                  <h4 className="text-xs font-semibold text-white">Media Engine & FFmpeg Diagnostics</h4>
                </div>
                <button
                  onClick={refreshDiagnostics}
                  className="text-[11px] text-amber-400 hover:underline flex items-center gap-1"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>Refresh</span>
                </button>
              </div>

              {diagnostics ? (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-[11px]">
                  <div className="p-3 rounded-lg bg-sid-950/70 border border-white/[0.05] space-y-1">
                    <div className="flex justify-between">
                      <span className="text-sid-400">FFmpeg Status:</span>
                      <span className={`font-mono font-semibold ${diagnostics.ffmpeg.available ? 'text-emerald-400' : 'text-rose-400'}`}>
                        {diagnostics.ffmpeg.available ? `Available (${diagnostics.ffmpeg.provenance})` : 'Not Found'}
                      </span>
                    </div>
                    <div className="text-sid-500 font-mono truncate" title={diagnostics.ffmpeg.path || ''}>
                      {diagnostics.ffmpeg.path || 'Install FFmpeg in C:\\ffmpeg\\bin or system PATH'}
                    </div>
                    <div className="text-sid-400">
                      H.264 Fallback (libx264):{' '}
                      <span className="font-mono text-white">{diagnostics.ffmpeg.hasLibx264 ? 'Supported' : 'Unknown/Unavailable'}</span>
                    </div>
                  </div>

                  <div className="p-3 rounded-lg bg-sid-950/70 border border-white/[0.05] space-y-1">
                    <div className="flex justify-between">
                      <span className="text-sid-400">FFprobe Status:</span>
                      <span className={`font-mono font-semibold ${diagnostics.ffprobe.available ? 'text-emerald-400' : 'text-rose-400'}`}>
                        {diagnostics.ffprobe.available ? `Available (${diagnostics.ffprobe.provenance})` : 'Not Found'}
                      </span>
                    </div>
                    <div className="text-sid-500 font-mono truncate" title={diagnostics.ffprobe.path || ''}>
                      {diagnostics.ffprobe.path || 'Install FFprobe alongside FFmpeg'}
                    </div>
                    <div className="text-sid-400">
                      Runtime: <span className="font-mono text-white">Electron {diagnostics.electronVersion} / Chromium {diagnostics.chromiumVersion}</span>
                    </div>
                  </div>
                </div>
              ) : (
                <p className="text-[11px] text-sid-500">Checking media tooling status...</p>
              )}
              <p className="text-[11px] text-sid-500">
                Hardware video decoding depends on your Windows GPU, drivers, and Chromium codec support.
              </p>
            </div>
          </div>

          {/* Windows Explorer Integration */}
          <div className="bg-sid-900/60 border border-white/[0.06] rounded-xl p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                  <MousePointer className="w-4 h-4 text-amber-400" />
                  <span>Windows Explorer Integration</span>
                  {isShellRegistered !== null && (
                    <span
                      className={`text-[10px] px-2 py-0.5 rounded-full font-mono ${
                        isShellRegistered
                          ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30'
                          : 'bg-white/10 text-sid-400'
                      }`}
                    >
                      {isShellRegistered ? 'Active in Context Menu' : 'Not Registered'}
                    </span>
                  )}
                </h3>
                <p className="text-xs text-sid-400 mt-0.5">
                  Add SidPlayer to Windows Explorer's <strong>"Open with &gt;"</strong> submenu and right-click <strong>"Play with SidPlayer"</strong> menu.
                </p>
              </div>

              <button
                onClick={handleToggleShellIntegration}
                disabled={isUpdatingShell}
                className={`flex items-center justify-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors shadow-sm disabled:opacity-50 ${
                  isShellRegistered
                    ? 'bg-sid-800 hover:bg-rose-900/60 text-sid-300 hover:text-rose-200 border border-white/10'
                    : 'bg-amber-500 hover:bg-amber-400 text-zinc-950 font-semibold'
                }`}
              >
                {isUpdatingShell ? (
                  <span>Applying...</span>
                ) : isShellRegistered ? (
                  <span>Remove from Explorer</span>
                ) : (
                  <span>Add to "Open with" Menu</span>
                )}
              </button>
            </div>

            <p className="text-[11px] text-sid-500 leading-relaxed pt-2 border-t border-white/[0.05]">
              Registers HKCU per-user viewer associations without administrator privileges and never overrides your existing default player.
            </p>
          </div>

          {/* Software Updates */}
          <div className="bg-sid-900/60 border border-white/[0.06] rounded-xl p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                  <ArrowUpCircle className="w-4 h-4 text-amber-400" />
                  <span>Software Updates</span>
                  <span className="text-[10px] bg-amber-500/15 text-amber-400 px-2 py-0.5 rounded-full font-mono">
                    v{updateStatus.currentVersion}
                  </span>
                  {updateStatus.isPortable && (
                    <span className="text-[10px] bg-sid-800 text-sid-300 px-2 py-0.5 rounded-full font-mono">
                      Portable
                    </span>
                  )}
                </h3>
                <p className="text-xs text-sid-400 mt-0.5">
                  {updateStatus.isPortable
                    ? 'Portable builds check GitHub Releases manually and open the release page in your browser.'
                    : 'Check for new releases on GitHub.'}
                </p>
              </div>

              <button
                onClick={handleCheckForUpdates}
                disabled={updateStatus.status === 'checking' || updateStatus.status === 'downloading'}
                className="flex items-center justify-center gap-2 px-3.5 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-zinc-950 text-xs font-semibold transition-colors"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${updateStatus.status === 'checking' ? 'animate-spin' : ''}`} />
                <span>{updateStatus.status === 'checking' ? 'Checking GitHub...' : 'Check for Updates'}</span>
              </button>
            </div>

            <div className="flex items-center justify-between pt-2 border-t border-white/[0.05]">
              <div>
                <h4 className="text-xs font-semibold text-white">Check for Updates on Startup</h4>
                <p className="text-[11px] text-sid-400 mt-0.5">
                  Contacts api.github.com on launch to check for newer releases
                </p>
              </div>
              <input
                type="checkbox"
                checked={settings.autoUpdateCheck !== false}
                onChange={(e) => updateSettings({ autoUpdateCheck: e.target.checked })}
                className="w-4 h-4 accent-amber-500 rounded cursor-pointer"
              />
            </div>

            <div className="p-2.5 rounded-lg bg-sid-950/70 border border-white/[0.05] text-[11px] text-sid-400 flex items-start gap-2">
              <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <span>
                Community builds without an Authenticode code-signing certificate are unsigned. Always verify published SHA-256 checksums on GitHub Releases before installing updates.
              </span>
            </div>

            {updateStatus.status === 'available' && updateStatus.updateInfo && (
              <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/30 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-amber-400" />
                    <span className="text-xs font-bold text-white">
                      New Release Available: v{updateStatus.updateInfo.version}
                    </span>
                  </div>
                  {updateStatus.updateInfo.downloadUrl && (
                    <a
                      href={updateStatus.updateInfo.downloadUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="text-[11px] text-amber-400 hover:underline flex items-center gap-1"
                    >
                      <span>View on GitHub</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                </div>

                {updateStatus.updateInfo.releaseNotes && (
                  <div className="p-2.5 rounded-lg bg-black/40 text-[11px] text-sid-300 max-h-32 overflow-y-auto whitespace-pre-wrap font-mono">
                    {typeof updateStatus.updateInfo.releaseNotes === 'string'
                      ? updateStatus.updateInfo.releaseNotes
                      : JSON.stringify(updateStatus.updateInfo.releaseNotes, null, 2)}
                  </div>
                )}

                <div className="flex items-center gap-3 pt-1">
                  <button
                    onClick={handleDownloadUpdate}
                    className="flex items-center gap-2 px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium transition-colors"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>{updateStatus.isPortable ? 'Open GitHub Release Page' : 'Download Update'}</span>
                  </button>
                </div>
              </div>
            )}

            {updateStatus.status === 'downloading' && (
              <div className="p-4 rounded-xl bg-sid-950/80 border border-white/[0.08] space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-white font-medium">Downloading update from GitHub...</span>
                  <span className="text-amber-400 font-mono font-bold">
                    {updateStatus.progress?.percent || 0}%
                  </span>
                </div>
                <div className="w-full h-2 rounded-full bg-sid-800 overflow-hidden">
                  <div
                    className="h-full bg-amber-500 transition-all duration-300"
                    style={{ width: `${updateStatus.progress?.percent || 0}%` }}
                  />
                </div>
              </div>
            )}

            {updateStatus.status === 'downloaded' && (
              <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-between">
                <div>
                  <div className="flex items-center gap-2 text-emerald-400 font-bold text-xs">
                    <Check className="w-4 h-4" />
                    <span>Update Ready to Install</span>
                  </div>
                  <p className="text-[11px] text-sid-300 mt-0.5">
                    SidPlayer will close and launch the installer.
                  </p>
                </div>
                <button
                  onClick={handleQuitAndInstall}
                  className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition-colors"
                >
                  Restart & Install Now
                </button>
              </div>
            )}

            {updateStatus.status === 'not-available' && (
              <p className="text-[11px] text-emerald-400 flex items-center gap-1.5 pt-1">
                <Check className="w-3.5 h-3.5" />
                <span>You are running the latest version (v{updateStatus.currentVersion}).</span>
              </p>
            )}

            {updateStatus.status === 'error' && (
              <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/20 flex items-center justify-between text-[11px] text-rose-300">
                <span>Update check failed: {updateStatus.error || 'Network unavailable'}</span>
                <a
                  href="https://github.com/sakirhossn/SidPlayer/releases"
                  target="_blank"
                  rel="noreferrer"
                  className="underline hover:text-rose-200 ml-2 shrink-0"
                >
                  Open Releases on GitHub
                </a>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Tab 2: Playback & Audio */}
      {activeTab === 'playback' && (
        <div className="bg-sid-900/60 border border-white/[0.06] rounded-xl p-5 space-y-4 divide-y divide-white/[0.05]">
          <div className="flex items-center justify-between pt-1">
            <div>
              <h4 className="text-xs font-semibold text-white">Autoplay Next Video</h4>
              <p className="text-[11px] text-sid-400 mt-0.5">
                Automatically start the next video with a 5-second countdown
              </p>
            </div>
            <input
              type="checkbox"
              checked={settings.autoplayNext}
              onChange={(e) => updateSettings({ autoplayNext: e.target.checked })}
              className="w-4 h-4 accent-amber-500 rounded cursor-pointer"
            />
          </div>

          <div className="flex items-center justify-between pt-4">
            <div>
              <h4 className="text-xs font-semibold text-white">Resume Playback Position</h4>
              <p className="text-[11px] text-sid-400 mt-0.5">
                Prompt to resume from where you left off when reopening videos
              </p>
            </div>
            <input
              type="checkbox"
              checked={settings.resumePlayback}
              onChange={(e) => updateSettings({ resumePlayback: e.target.checked })}
              className="w-4 h-4 accent-amber-500 rounded cursor-pointer"
            />
          </div>

          <div className="flex items-center justify-between pt-4">
            <div>
              <h4 className="text-xs font-semibold text-white">Default Playback Rate</h4>
              <p className="text-[11px] text-sid-400 mt-0.5">Starting playback speed for new videos</p>
            </div>
            <select
              value={settings.defaultPlaybackRate}
              onChange={(e) => updateSettings({ defaultPlaybackRate: parseFloat(e.target.value) })}
              className="h-8 px-3 bg-sid-950 border border-white/[0.08] rounded-lg text-xs text-sid-200"
            >
              {[0.5, 0.75, 1.0, 1.25, 1.5, 2.0].map((r) => (
                <option key={r} value={r}>
                  {r}x
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center justify-between pt-4">
            <div>
              <h4 className="text-xs font-semibold text-white">Default Volume</h4>
              <p className="text-[11px] text-sid-400 mt-0.5">Startup audio volume level: {settings.defaultVolume}%</p>
            </div>
            <input
              type="range"
              min="0"
              max="100"
              value={settings.defaultVolume}
              onChange={(e) => updateSettings({ defaultVolume: parseInt(e.target.value, 10) })}
              className="w-32 accent-amber-500 cursor-pointer"
            />
          </div>

          <div className="flex items-center justify-between pt-4">
            <div>
              <h4 className="text-xs font-semibold text-white">Preferred Subtitle Language</h4>
              <p className="text-[11px] text-sid-400 mt-0.5">Automatically select matching subtitle track when opening a video</p>
            </div>
            <select
              value={settings.preferredSubtitleLanguage || 'en'}
              onChange={(e) => updateSettings({ preferredSubtitleLanguage: e.target.value })}
              className="h-8 px-3 bg-sid-950 border border-white/[0.08] rounded-lg text-xs text-sid-200"
            >
              <option value="en">English (en)</option>
              <option value="es">Spanish (es)</option>
              <option value="fr">French (fr)</option>
              <option value="de">German (de)</option>
              <option value="ja">Japanese (ja)</option>
              <option value="hi">Hindi (hi)</option>
              <option value="bn">Bengali (bn)</option>
            </select>
          </div>

          <div className="flex items-center justify-between pt-4">
            <div>
              <h4 className="text-xs font-semibold text-white">Audio Dynamics Compressor</h4>
              <p className="text-[11px] text-sid-400 mt-0.5">
                Compresses dynamic range in real time using Web Audio API
              </p>
            </div>
            <input
              type="checkbox"
              checked={settings.normalizeAudio}
              onChange={(e) => updateSettings({ normalizeAudio: e.target.checked })}
              className="w-4 h-4 accent-amber-500 rounded cursor-pointer"
            />
          </div>
        </div>
      )}

      {/* Tab 3: Subtitles */}
      {activeTab === 'subtitles' && (
        <div className="space-y-6">
          <div className="bg-sid-900/60 border border-white/[0.06] rounded-xl p-5 space-y-4">
            <h3 className="text-sm font-semibold text-white">Live Subtitle Preview</h3>
            <div className="relative aspect-video max-h-52 w-full bg-sid-950 rounded-xl overflow-hidden flex items-center justify-center border border-white/[0.05]">
              <div
                className="px-4 py-2 rounded-lg text-center"
                style={{
                  fontSize: `${settings.subtitles.fontSize}px`,
                  fontFamily: settings.subtitles.fontFamily,
                  color: settings.subtitles.color,
                  backgroundColor: `rgba(0, 0, 0, ${settings.subtitles.backgroundOpacity})`,
                  textShadow: '0 2px 4px rgba(0,0,0,0.85)'
                }}
              >
                SidPlayer - Subtitle Rendering Preview
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
              <div>
                <label className="block text-[11px] font-medium text-sid-400 mb-1">
                  Font Size ({settings.subtitles.fontSize}px)
                </label>
                <input
                  type="range"
                  min="16"
                  max="36"
                  value={settings.subtitles.fontSize}
                  onChange={(e) =>
                    updateSettings({
                      subtitles: { ...settings.subtitles, fontSize: parseInt(e.target.value, 10) }
                    })
                  }
                  className="w-full accent-amber-500 cursor-pointer"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-sid-400 mb-1">
                  Background Box Opacity ({Math.round(settings.subtitles.backgroundOpacity * 100)}%)
                </label>
                <input
                  type="range"
                  min="0"
                  max="1"
                  step="0.05"
                  value={settings.subtitles.backgroundOpacity}
                  onChange={(e) =>
                    updateSettings({
                      subtitles: { ...settings.subtitles, backgroundOpacity: parseFloat(e.target.value) }
                    })
                  }
                  className="w-full accent-amber-500 cursor-pointer"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-sid-400 mb-1">Text Color</label>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={settings.subtitles.color}
                    onChange={(e) =>
                      updateSettings({
                        subtitles: { ...settings.subtitles, color: e.target.value }
                      })
                    }
                    className="w-8 h-8 rounded bg-transparent cursor-pointer border border-white/10"
                  />
                  <span className="text-xs font-mono text-sid-300">{settings.subtitles.color}</span>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-sid-400 mb-1">On-Screen Position</label>
                <select
                  value={settings.subtitles.position}
                  onChange={(e) =>
                    updateSettings({
                      subtitles: { ...settings.subtitles, position: e.target.value as any }
                    })
                  }
                  className="h-8 px-3 bg-sid-950 border border-white/[0.08] rounded-lg text-xs text-sid-200"
                >
                  <option value="bottom">Bottom of Screen</option>
                  <option value="top">Top of Screen</option>
                </select>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Tab 4: Keyboard Shortcuts */}
      {activeTab === 'shortcuts' && (
        <div className="bg-sid-900/60 border border-white/[0.06] rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between pb-2 border-b border-white/[0.06]">
            <div>
              <h3 className="text-sm font-semibold text-white">Keyboard Shortcuts & Key Rebinding</h3>
              <p className="text-xs text-sid-400 mt-0.5">Click any key badge to rebind.</p>
            </div>
            <button
              onClick={handleResetShortcuts}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sid-800 hover:bg-sid-700 text-sid-300 hover:text-white text-xs font-medium border border-white/[0.08] transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset to Defaults</span>
            </button>
          </div>

          {conflictWarning && (
            <div className="flex items-center gap-2 p-3 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-300 text-xs animate-fade-in">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{conflictWarning}</span>
            </div>
          )}

          {recordingAction && (
            <div className="p-3.5 rounded-xl bg-amber-500/15 border border-amber-500/40 text-amber-200 text-xs flex items-center justify-between animate-pulse">
              <span>
                Recording shortcut for <strong className="text-white">{ACTION_LABELS[recordingAction]?.label || recordingAction}</strong>. Press key combination (Esc to cancel)...
              </span>
              <button onClick={() => setRecordingAction(null)} className="text-[11px] underline text-amber-300 hover:text-white">
                Cancel
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 max-h-[60vh] overflow-y-auto pr-1">
            {Object.keys(ACTION_LABELS).map((actionKey) => {
              const meta = ACTION_LABELS[actionKey]
              const currentBindings = { ...DEFAULT_KEY_BINDINGS, ...(settings.keyBindings || {}) }
              const boundKey = currentBindings[actionKey] || DEFAULT_KEY_BINDINGS[actionKey] || 'Unassigned'
              const isRecordingThis = recordingAction === actionKey

              return (
                <div
                  key={actionKey}
                  className={`flex items-center justify-between p-2.5 rounded-lg transition-colors border ${
                    isRecordingThis
                      ? 'bg-amber-500/15 border-amber-500'
                      : 'bg-sid-950/60 border-white/[0.05] hover:border-white/10'
                  }`}
                >
                  <div className="min-w-0 pr-2">
                    <span className="text-xs text-sid-200 font-medium block truncate">{meta.label}</span>
                    <span className="text-[10px] text-sid-500 uppercase font-semibold">{meta.category}</span>
                  </div>
                  <button
                    onClick={() => {
                      setConflictWarning(null)
                      setRecordingAction(isRecordingThis ? null : actionKey)
                    }}
                    className={`px-2.5 py-1 rounded font-mono text-[11px] font-semibold transition-colors border ${
                      isRecordingThis
                        ? 'bg-amber-500 text-zinc-950 border-amber-400 animate-pulse'
                        : 'bg-sid-800 text-amber-400 hover:text-white hover:bg-sid-700 border-white/[0.08]'
                    }`}
                    title="Click to reassign key"
                  >
                    {isRecordingThis ? 'Press Key...' : boundKey}
                  </button>
                </div>
              )
            })}
          </div>
        </div>
      )}

      {/* Tab 5: Storage, Privacy & Backups */}
      {activeTab === 'storage' && (
        <div className="bg-sid-900/60 border border-white/[0.06] rounded-xl p-5 space-y-6">
          <div>
            <h3 className="text-sm font-semibold text-white mb-1">Storage, Watch Stats, Privacy & Cache</h3>
            <p className="text-xs text-sid-400">Manage offline database backups, folder PIN lock policy, watched folders, and media caches</p>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="p-3.5 rounded-xl bg-sid-950/60 border border-white/[0.05]">
              <div className="flex items-center gap-1.5 text-[11px] text-sid-500 uppercase font-semibold">
                <HardDrive className="w-3.5 h-3.5 text-amber-400" />
                <span>Indexed Videos</span>
              </div>
              <p className="text-lg font-bold text-white mt-1 font-mono">{videos.length}</p>
            </div>
            <div className="p-3.5 rounded-xl bg-sid-950/60 border border-white/[0.05]">
              <div className="flex items-center gap-1.5 text-[11px] text-sid-500 uppercase font-semibold">
                <Eye className="w-3.5 h-3.5 text-emerald-400" />
                <span>Watched Videos</span>
              </div>
              <p className="text-lg font-bold text-white mt-1 font-mono">{watchStats.totalWatched}</p>
            </div>
            <div className="p-3.5 rounded-xl bg-sid-950/60 border border-white/[0.05]">
              <div className="flex items-center gap-1.5 text-[11px] text-sid-500 uppercase font-semibold">
                <Check className="w-3.5 h-3.5 text-amber-400" />
                <span>Completed</span>
              </div>
              <p className="text-lg font-bold text-white mt-1 font-mono">{watchStats.completedCount}</p>
            </div>
            <div className="p-3.5 rounded-xl bg-sid-950/60 border border-white/[0.05]">
              <div className="flex items-center gap-1.5 text-[11px] text-sid-500 uppercase font-semibold">
                <Clock className="w-3.5 h-3.5 text-amber-400" />
                <span>Time Watched</span>
              </div>
              <p className="text-lg font-bold text-white mt-1 font-mono">{watchStats.totalHours} hrs</p>
            </div>
          </div>

          {/* Folder PIN Privacy Policy */}
          <div className="pt-4 border-t border-white/[0.06] space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h4 className="text-xs font-semibold text-white flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5 text-amber-400" />
                  <span>Folder PIN Privacy & Auto-Lock</span>
                </h4>
                <p className="text-[11px] text-sid-400 mt-0.5">
                  Locks hide thumbnails, metadata, and playback inside SidPlayer. Does not encrypt files on disk or restrict Windows Explorer.
                </p>
              </div>
              {unlockedFolders.length > 0 && (
                <button
                  onClick={async () => {
                    await lockAllFoldersInMain()
                    showToast('All locked folders re-locked', 'info')
                  }}
                  className="px-3 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500 text-amber-400 hover:text-zinc-950 text-xs font-semibold transition-colors"
                >
                  Lock All ({unlockedFolders.length})
                </button>
              )}
            </div>

            <div className="flex items-center justify-between">
              <span className="text-xs text-sid-300">Auto-lock unlocked folders after inactivity</span>
              <select
                value={settings.autoLockMinutes ?? 15}
                onChange={(e) => updateSettings({ autoLockMinutes: parseInt(e.target.value, 10) })}
                className="h-8 px-3 bg-sid-950 border border-white/[0.08] rounded-lg text-xs text-sid-200"
              >
                <option value={5}>5 minutes</option>
                <option value={15}>15 minutes</option>
                <option value={30}>30 minutes</option>
                <option value={60}>1 hour</option>
                <option value={0}>Session only (until quit)</option>
              </select>
            </div>
          </div>

          {/* Watched Folders */}
          <div className="pt-4 border-t border-white/[0.06] space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h4 className="text-xs font-semibold text-white">Live Folder Watchers</h4>
                <p className="text-[11px] text-sid-400 mt-0.5">
                  Monitor these folders in the background for file changes.
                </p>
              </div>
              <button
                onClick={handleAddWatchedFolder}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-zinc-950 text-xs font-semibold transition-colors"
              >
                <FolderPlus className="w-3.5 h-3.5" />
                <span>Add Folder to Watch</span>
              </button>
            </div>

            {(!settings.watchedFolders || settings.watchedFolders.length === 0) ? (
              <div className="p-3 rounded-xl bg-sid-950/40 border border-white/[0.05] text-[11px] text-sid-500 italic">
                No folders currently monitored.
              </div>
            ) : (
              <div className="space-y-2 max-h-36 overflow-y-auto">
                {settings.watchedFolders.map((folder) => (
                  <div
                    key={folder}
                    className="flex items-center justify-between p-2.5 rounded-lg bg-sid-950/60 border border-white/[0.05]"
                  >
                    <span className="text-xs font-mono text-sid-300 truncate max-w-md" title={folder}>
                      {folder}
                    </span>
                    <button
                      onClick={() => handleRemoveWatchedFolder(folder)}
                      aria-label="Remove watched folder"
                      className="p-1 rounded text-rose-400 hover:bg-rose-500/20 transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Backups */}
          <div className="pt-4 border-t border-white/[0.06] space-y-3">
            <h4 className="text-xs font-semibold text-white">Library Portability & Backups</h4>
            <p className="text-[11px] text-sid-400">
              Export unlocked library records to JSON (PIN credentials are excluded by default), or inspect a backup before restoring.
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                onClick={handleExportBackup}
                className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-sid-800 hover:bg-sid-700 text-sid-200 text-xs font-medium border border-white/[0.08] transition-colors"
              >
                <Download className="w-3.5 h-3.5 text-amber-400" />
                <span>Export Library Backup (JSON)</span>
              </button>
              <button
                onClick={handleSelectBackupForPreview}
                className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-sid-800 hover:bg-sid-700 text-sid-200 text-xs font-medium border border-white/[0.08] transition-colors"
              >
                <Upload className="w-3.5 h-3.5 text-emerald-400" />
                <span>Restore Backup File...</span>
              </button>
            </div>
          </div>

          {/* Cache & Reset */}
          <div className="pt-4 border-t border-white/[0.06] space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h4 className="text-xs font-semibold text-white">Clear Media & Thumbnail Cache</h4>
                <p className="text-[11px] text-sid-400">
                  {diagnostics
                    ? `Using ${formatFileSize(diagnostics.cache.totalBytes)} across ${diagnostics.cache.fileCount} cached files (Remux: ${formatFileSize(diagnostics.cache.transmuxBytes)}, Thumbs: ${formatFileSize(diagnostics.cache.thumbnailBytes)})`
                    : 'Removes cached remuxed streams, thumbnails, and extracted subtitles'}
                </p>
              </div>
              <button
                onClick={handleClearCache}
                className="px-3 py-1.5 rounded-lg bg-sid-800 hover:bg-sid-700 text-sid-200 text-xs font-medium transition-colors"
              >
                Clear Cache
              </button>
            </div>

            <div className="flex items-center justify-between pt-3">
              <div>
                <h4 className="text-xs font-semibold text-rose-400">Reset Video Library</h4>
                <p className="text-[11px] text-sid-400">
                  Clears all indexed records from SidPlayer database (your actual video files are never deleted)
                </p>
              </div>
              <button
                onClick={handleResetLibrary}
                className="px-3 py-1.5 rounded-lg bg-rose-600/20 hover:bg-rose-600 text-rose-300 hover:text-white text-xs font-medium border border-rose-500/30 transition-colors"
              >
                Reset Library
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Backup Preview Confirmation Modal */}
      {backupPreviewState && (
        <div
          onClick={() => setBackupPreviewState(null)}
          className="fixed inset-0 bg-black/70 backdrop-blur-sm z-50 flex items-center justify-center p-4 animate-fade-in"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-sid-900 border border-white/10 rounded-2xl shadow-2xl p-6 text-xs text-sid-300 space-y-4 animate-scale-in"
          >
            <h3 className="text-sm font-semibold text-white">Preview Backup Import</h3>
            <div className="p-3 rounded-xl bg-sid-950 border border-white/[0.05] space-y-1.5 font-mono text-[11px]">
              <div className="flex justify-between">
                <span className="text-sid-400">Schema Version:</span>
                <span className="text-white">v{backupPreviewState.preview.version}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-sid-400">Videos:</span>
                <span className="text-amber-400">{backupPreviewState.preview.videoCount}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-sid-400">Playlists:</span>
                <span className="text-white">{backupPreviewState.preview.playlistCount}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-sid-400">History entries:</span>
                <span className="text-white">{backupPreviewState.preview.historyCount}</span>
              </div>
            </div>
            <p className="text-[11px] text-sid-400">
              Choose <strong>Merge</strong> to add missing items without overwriting your current library, or <strong>Replace</strong> to swap your library with this backup.
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                onClick={() => setBackupPreviewState(null)}
                className="px-3 py-1.5 rounded-lg bg-sid-800 hover:bg-sid-700 text-sid-300 font-medium"
              >
                Cancel
              </button>
              <button
                onClick={() => handleConfirmImportBackup('merge')}
                className="px-3.5 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-zinc-950 font-semibold"
              >
                Merge into Library
              </button>
              <button
                onClick={() => handleConfirmImportBackup('replace')}
                className="px-3.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-semibold"
              >
                Replace Library
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
