import React, { useState, useEffect } from 'react'
import { TitleBar } from './components/layout/TitleBar'
import { Sidebar } from './components/layout/Sidebar'
import { HomeView } from './components/views/HomeView'
import { LibraryView } from './components/views/LibraryView'
import { FolderTree } from './components/library/FolderTree'
import { PlaylistsView } from './components/views/PlaylistsView'
import { FavoritesView } from './components/views/FavoritesView'
import { HistoryView } from './components/views/HistoryView'
import { SettingsView } from './components/views/SettingsView'
import { VideoPlayer } from './components/player/VideoPlayer'
import { CommandPalette } from './components/common/CommandPalette'
import { DragDropOverlay } from './components/common/DragDropOverlay'
import { ToastContainer } from './components/common/ToastContainer'
import { ScanPromptModal } from './components/common/ScanPromptModal'
import { ScanProgressModal } from './components/common/ScanProgressModal'
import { AboutModal } from './components/common/AboutModal'
import { RelinkModal } from './components/common/RelinkModal'

import {
  useLibraryStore,
  loadLibrary,
  openScanModal,
  updateScanProgress
} from './stores/useLibraryStore'
import { usePlayerStore, playVideo } from './stores/usePlayerStore'
import { initSettings, getSettingsSnapshot } from './stores/useSettingsStore'
import { VideoItem } from '../shared/types'
import { showToast } from './stores/useToastStore'

export const App: React.FC = () => {
  const { activeTab, videos } = useLibraryStore()
  const { currentVideo } = usePlayerStore()

  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false)
  const [aboutModalOpen, setAboutModalOpen] = useState(false)
  const [relinkVideoCandidate, setRelinkVideoCandidate] = useState<VideoItem | null>(null)
  const [isDragging, setIsDragging] = useState(false)

  useEffect(() => {
    initSettings().then(() => {
      if (getSettingsSnapshot().autoUpdateCheck !== false) {
        setTimeout(() => {
          window.electronAPI?.updater?.checkForUpdates().catch(() => {})
        }, 4000)
      }
    })
    loadLibrary()

    if (window.electronAPI) {
      const unbindFile = window.electronAPI.window.onOpenExternalFile(async (filePath) => {
        try {
          const item = await window.electronAPI.media.processSingleFile(filePath, false)
          if (item) {
            playVideo(item)
          }
        } catch (err) {
          console.error('Failed to open external file:', err)
        }
      })

      const unbindFolder = window.electronAPI.window.onOpenExternalFolder?.((folderPath) => {
        openScanModal(folderPath)
      })

      const unbindNativeDrop = window.electronAPI.window.onNativeDrop?.(async (data) => {
        if (data.files.length > 0) {
          const item = await window.electronAPI.media.processSingleFile(data.files[0], true)
          if (item) {
            playVideo(item)
            loadLibrary()
            return
          }
        }
        if (data.folders.length > 0) {
          openScanModal(data.folders[0])
        }
      })

      const unbindScanProgress = window.electronAPI.scanner?.onScanProgress((progress) => {
        updateScanProgress(progress)
      })

      const unbindWatcher = window.electronAPI.watcher?.onFolderChange((data) => {
        showToast(`Watched folder updated: ${data.filename}`, 'info', 2500)
        loadLibrary()
      })

      const unbindUpdater = window.electronAPI.updater?.onStatusChange((status) => {
        if (status.status === 'available' && status.updateInfo) {
          showToast(`Update v${status.updateInfo.version} available on GitHub. Open Settings to review.`, 'info', 6000)
        } else if (status.status === 'downloaded') {
          showToast('Update downloaded. Ready to install from Settings.', 'success', 6000)
        }
      })

      return () => {
        unbindFile?.()
        unbindFolder?.()
        unbindNativeDrop?.()
        unbindScanProgress?.()
        unbindWatcher?.()
        unbindUpdater?.()
      }
    }
  }, [])

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setCommandPaletteOpen((prev) => !prev)
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [])

  // Visual drag-and-drop overlay (actual file path authorization is handled securely in preload)
  useEffect(() => {
    let dragCounter = 0

    const handleDragEnter = (e: DragEvent) => {
      e.preventDefault()
      dragCounter++
      if (e.dataTransfer?.items && e.dataTransfer.items.length > 0) {
        setIsDragging(true)
      }
    }

    const handleDragLeave = (e: DragEvent) => {
      e.preventDefault()
      dragCounter--
      if (dragCounter <= 0) {
        setIsDragging(false)
        dragCounter = 0
      }
    }

    const handleDragOver = (e: DragEvent) => {
      e.preventDefault()
    }

    const handleDrop = (e: DragEvent) => {
      e.preventDefault()
      dragCounter = 0
      setIsDragging(false)
    }

    window.addEventListener('dragenter', handleDragEnter)
    window.addEventListener('dragleave', handleDragLeave)
    window.addEventListener('dragover', handleDragOver)
    window.addEventListener('drop', handleDrop)

    return () => {
      window.removeEventListener('dragenter', handleDragEnter)
      window.removeEventListener('dragleave', handleDragLeave)
      window.removeEventListener('dragover', handleDragOver)
      window.removeEventListener('drop', handleDrop)
    }
  }, [])

  const handleOpenFile = async (persistToLibrary = true) => {
    if (!window.electronAPI) return
    const paths = await window.electronAPI.dialogs.openFileDialog()
    if (paths && paths.length > 0) {
      const item = await window.electronAPI.media.processSingleFile(paths[0], persistToLibrary)
      if (item) {
        playVideo(item)
        if (persistToLibrary) loadLibrary()
      } else {
        showToast('Could not open selected video file.', 'error')
      }
    }
  }

  const handleOpenFolder = async () => {
    if (!window.electronAPI) return
    const folderPath = await window.electronAPI.dialogs.openFolderDialog()
    if (folderPath) {
      openScanModal(folderPath)
    }
  }

  return (
    <div className="w-screen h-screen flex flex-col bg-sid-950 text-sid-100 overflow-hidden select-none">
      <TitleBar onOpenCommandPalette={() => setCommandPaletteOpen(true)} />

      {currentVideo ? (
        <div className="flex-1 w-full h-full overflow-hidden">
          <VideoPlayer />
        </div>
      ) : (
        <div className="flex-1 flex overflow-hidden">
          <Sidebar
            onOpenFile={() => handleOpenFile(true)}
            onQuickOpen={() => handleOpenFile(false)}
            onOpenFolder={handleOpenFolder}
            onOpenAbout={() => setAboutModalOpen(true)}
          />

          <main className="flex-1 flex flex-col overflow-hidden bg-sid-950">
            {activeTab === 'home' && (
              <HomeView
                onOpenFile={() => handleOpenFile(true)}
                onQuickOpen={() => handleOpenFile(false)}
                onOpenFolder={handleOpenFolder}
              />
            )}
            {activeTab === 'videos' && (
              <LibraryView
                onOpenFile={() => handleOpenFile(true)}
                onOpenFolder={handleOpenFolder}
                onRelink={(v) => setRelinkVideoCandidate(v)}
              />
            )}
            {activeTab === 'folders' && <FolderTree videos={videos} />}
            {activeTab === 'playlists' && <PlaylistsView />}
            {activeTab === 'favorites' && (
              <FavoritesView onRelink={(v) => setRelinkVideoCandidate(v)} />
            )}
            {activeTab === 'history' && <HistoryView />}
            {activeTab === 'continue-watching' && (
              <LibraryView
                onOpenFile={() => handleOpenFile(true)}
                onOpenFolder={handleOpenFolder}
                onRelink={(v) => setRelinkVideoCandidate(v)}
              />
            )}
            {activeTab === 'settings' && <SettingsView />}
          </main>
        </div>
      )}

      <CommandPalette
        isOpen={commandPaletteOpen}
        onClose={() => setCommandPaletteOpen(false)}
        onOpenFile={() => handleOpenFile(true)}
        onQuickOpen={() => handleOpenFile(false)}
        onOpenFolder={handleOpenFolder}
      />

      <DragDropOverlay isDragging={isDragging} />
      <ScanPromptModal />
      <ScanProgressModal />
      <AboutModal isOpen={aboutModalOpen} onClose={() => setAboutModalOpen(false)} />
      <RelinkModal
        video={relinkVideoCandidate}
        onClose={() => setRelinkVideoCandidate(null)}
      />

      <ToastContainer />
    </div>
  )
}
