import React, { useState } from 'react'
import {
  Play,
  Heart,
  MoreVertical,
  Trash2,
  ListPlus,
  AlertTriangle,
  FileQuestion,
  ExternalLink,
  Lock,
  Unlock,
  X
} from 'lucide-react'
import { VideoItem } from '@shared/types'
import { formatDuration, formatFileSize } from '../../utils/formatters'
import { playVideo } from '../../stores/usePlayerStore'
import {
  toggleFavoriteVideo,
  removeVideoFromLibrary,
  useLibraryStore,
  addVideoToPlaylist,
  unlockFolderWithPin,
  lockFolderInMain,
  loadLibrary
} from '../../stores/useLibraryStore'
import { useSettings } from '../../stores/useSettingsStore'
import { showToast } from '../../stores/useToastStore'

interface VideoCardProps {
  video: VideoItem
  queue?: VideoItem[]
  queueIndex?: number
  onRelink?: (video: VideoItem) => void
}

export const VideoCard: React.FC<VideoCardProps> = ({ video, queue = [], queueIndex = 0, onRelink }) => {
  const [menuOpen, setMenuOpen] = useState(false)
  const [playlistMenuOpen, setPlaylistMenuOpen] = useState(false)
  const [pinModalOpen, setPinModalOpen] = useState(false)
  const [setLockModalOpen, setSetLockModalOpen] = useState(false)
  const [removeLockModalOpen, setRemoveLockModalOpen] = useState(false)
  const [pinInput, setPinInput] = useState('')
  const [pinErrorMsg, setPinErrorMsg] = useState<string | null>(null)
  const [submittingPin, setSubmittingPin] = useState(false)

  const { playlists, unlockedFolders } = useLibraryStore()
  const { settings, refreshSettings } = useSettings()

  const hasFolderLock = Boolean(settings.folderLocks?.[video.folder]) || Boolean(video.isLocked)
  const isLocked = Boolean(video.isLocked) || (hasFolderLock && !unlockedFolders.includes(video.folder))

  const progressPercent =
    video.duration > 0 && video.resumePosition > 0
      ? Math.min(100, Math.round((video.resumePosition / video.duration) * 100))
      : 0

  const handlePlay = (e: React.MouseEvent) => {
    e.stopPropagation()
    if (isLocked) {
      setPinInput('')
      setPinErrorMsg(null)
      setPinModalOpen(true)
      return
    }
    playVideo(video, queue, queueIndex)
  }

  const handleToggleFav = (e: React.MouseEvent) => {
    e.stopPropagation()
    if (isLocked) return
    toggleFavoriteVideo(video.id)
  }

  const handleShowInFolder = (e: React.MouseEvent) => {
    e.stopPropagation()
    setMenuOpen(false)
    window.electronAPI?.dialogs.showItemInFolder(video.id)
  }

  const handleRemove = (e: React.MouseEvent) => {
    e.stopPropagation()
    setMenuOpen(false)
    removeVideoFromLibrary(video.id)
  }

  return (
    <div
      onClick={handlePlay}
      className={`group relative flex flex-col bg-sid-900/85 hover:bg-sid-850 rounded-xl border transition-all duration-200 cursor-pointer overflow-hidden ${
        video.isMissing
          ? 'border-amber-500/40 opacity-75'
          : isLocked
          ? 'border-amber-500/30 hover:border-amber-500/55'
          : 'border-white/[0.06] hover:border-amber-500/35 hover:shadow-xl hover:shadow-black/50 hover:-translate-y-0.5'
      }`}
    >
      {/* Thumbnail Container */}
      <div className="relative aspect-video w-full bg-sid-950 overflow-hidden flex items-center justify-center">
        {!isLocked && video.thumbnailUrl && !video.isMissing ? (
          <img
            src={video.thumbnailUrl}
            alt={video.title}
            className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
            loading="lazy"
            onError={(e) => {
              e.currentTarget.style.display = 'none'
            }}
          />
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-sid-900 to-sid-950 text-sid-600">
            {video.isMissing ? (
              <AlertTriangle className="w-10 h-10 text-amber-500/80 mb-1" />
            ) : (
              <Play className="w-10 h-10 text-sid-600 group-hover:text-amber-400 transition-colors" />
            )}
          </div>
        )}

        {isLocked && (
          <div className="absolute inset-0 bg-black/70 backdrop-blur-sm flex flex-col items-center justify-center gap-1.5 z-10">
            <div className="w-10 h-10 rounded-full bg-amber-500/15 border border-amber-500/35 flex items-center justify-center text-amber-400 shadow-lg">
              <Lock className="w-5 h-5" />
            </div>
            <span className="text-[11px] font-semibold text-white tracking-wide">Folder Locked</span>
            <span className="text-[10px] text-sid-400">Click to enter PIN</span>
          </div>
        )}

        {!isLocked && (
          <div className="absolute inset-0 bg-black/45 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity duration-200">
            <div className="w-11 h-11 rounded-full bg-amber-500 text-zinc-950 flex items-center justify-center shadow-lg transform scale-90 group-hover:scale-100 transition-transform">
              <Play className="w-5 h-5 fill-current ml-0.5" />
            </div>
          </div>
        )}

        {!isLocked && (
          <button
            onClick={handleToggleFav}
            aria-label={video.isFavorite ? 'Remove favorite' : 'Add to favorites'}
            className={`absolute top-2 right-2 p-1.5 rounded-full transition-all ${
              video.isFavorite
                ? 'bg-rose-500 text-white shadow-md'
                : 'bg-black/60 text-white/70 hover:text-white hover:bg-black/80 opacity-0 group-hover:opacity-100'
            }`}
            title={video.isFavorite ? 'Remove Favorite' : 'Add to Favorites'}
          >
            <Heart className={`w-3.5 h-3.5 ${video.isFavorite ? 'fill-current' : ''}`} />
          </button>
        )}

        {video.isMissing && !isLocked && (
          <div className="absolute top-2 left-2 px-2 py-0.5 rounded bg-amber-500/90 text-zinc-950 font-semibold text-[10px] flex items-center gap-1 shadow">
            <AlertTriangle className="w-3 h-3" />
            <span>Missing</span>
          </div>
        )}

        {video.width > 0 && !isLocked && (
          <div className="absolute bottom-2 left-2 px-1.5 py-0.5 rounded bg-black/75 text-sid-300 text-[10px] font-mono font-medium backdrop-blur-xs">
            {video.width >= 3800 ? '4K' : video.width >= 1900 ? '1080p' : video.width >= 1200 ? '720p' : 'SD'}
          </div>
        )}

        {video.duration > 0 && !isLocked && (
          <div className="absolute bottom-2 right-2 px-1.5 py-0.5 rounded bg-black/80 text-white text-[10px] font-mono font-medium backdrop-blur-xs">
            {formatDuration(video.duration)}
          </div>
        )}

        {progressPercent > 0 && !isLocked && (
          <div className="absolute bottom-0 left-0 right-0 h-1 bg-white/15">
            <div
              className={`h-full ${video.completed ? 'bg-emerald-500' : 'bg-amber-500'}`}
              style={{ width: `${progressPercent}%` }}
            />
          </div>
        )}
      </div>

      {/* Info Section */}
      <div className="p-3 flex items-start justify-between gap-2">
        <div className="flex-1 min-w-0">
          <h4
            className="text-xs font-semibold text-sid-200 group-hover:text-amber-400 transition-colors line-clamp-2 leading-relaxed"
            title={isLocked ? 'Locked Folder Video' : video.title}
          >
            {isLocked ? 'Locked Video' : video.title}
          </h4>
          <div className="flex items-center gap-2 mt-1.5 text-[11px] text-sid-400 font-medium">
            <span>{isLocked ? 'PIN Protected' : formatFileSize(video.size)}</span>
            {!isLocked && (
              <>
                <span>•</span>
                <span className="uppercase text-[10px] text-sid-400">{video.format}</span>
              </>
            )}
            {progressPercent > 0 && !video.completed && !isLocked && (
              <>
                <span>•</span>
                <span className="text-amber-400 text-[10px]">{progressPercent}%</span>
              </>
            )}
          </div>
        </div>

        <div className="relative">
          <button
            onClick={(e) => {
              e.stopPropagation()
              setMenuOpen(!menuOpen)
              setPlaylistMenuOpen(false)
            }}
            aria-label="Video options"
            className="p-1 rounded-lg text-sid-400 hover:text-white hover:bg-white/[0.08] transition-colors"
            title="Options"
          >
            <MoreVertical className="w-4 h-4" />
          </button>

          {menuOpen && (
            <div
              onClick={(e) => e.stopPropagation()}
              className="absolute right-0 bottom-full mb-1 w-52 rounded-lg glass-dropdown p-1 z-40 text-xs shadow-xl border border-white/10"
            >
              {!isLocked && (
                <button
                  onClick={handleShowInFolder}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded text-sid-300 hover:text-white hover:bg-amber-500/20 text-left transition-colors"
                >
                  <ExternalLink className="w-3.5 h-3.5 text-amber-400" />
                  <span>Show in Explorer</span>
                </button>
              )}

              {!isLocked && playlists.length > 0 && (
                <div className="relative">
                  <button
                    onClick={() => setPlaylistMenuOpen(!playlistMenuOpen)}
                    className="w-full flex items-center justify-between px-2.5 py-1.5 rounded text-sid-300 hover:text-white hover:bg-amber-500/20 text-left transition-colors"
                  >
                    <div className="flex items-center gap-2">
                      <ListPlus className="w-3.5 h-3.5 text-amber-400" />
                      <span>Add to Playlist</span>
                    </div>
                  </button>

                  {playlistMenuOpen && (
                    <div className="pl-4 pr-1 py-1 flex flex-col gap-0.5 border-l border-white/10 my-0.5">
                      {playlists.map((pl) => (
                        <button
                          key={pl.id}
                          onClick={() => {
                            addVideoToPlaylist(pl.id, video.id)
                            setMenuOpen(false)
                          }}
                          className="w-full text-left truncate px-2 py-1 rounded text-sid-400 hover:text-white hover:bg-white/10 text-[11px]"
                        >
                          {pl.name}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {!isLocked && video.isMissing && onRelink && (
                <button
                  onClick={() => {
                    setMenuOpen(false)
                    onRelink(video)
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded text-amber-300 hover:bg-amber-500/20 text-left transition-colors"
                >
                  <FileQuestion className="w-3.5 h-3.5" />
                  <span>Locate File...</span>
                </button>
              )}

              <div className="h-px bg-white/[0.08] my-1" />

              {hasFolderLock ? (
                <>
                  {!isLocked && (
                    <button
                      onClick={async (e) => {
                        e.stopPropagation()
                        setMenuOpen(false)
                        await lockFolderInMain(video.folder)
                        showToast('Folder locked', 'info')
                      }}
                      className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded text-sid-300 hover:text-white hover:bg-white/10 text-left transition-colors"
                    >
                      <Lock className="w-3.5 h-3.5 text-amber-400" />
                      <span>Lock Folder Now</span>
                    </button>
                  )}
                  <button
                    onClick={(e) => {
                      e.stopPropagation()
                      setMenuOpen(false)
                      setPinInput('')
                      setPinErrorMsg(null)
                      setRemoveLockModalOpen(true)
                    }}
                    className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded text-amber-300 hover:bg-amber-500/20 text-left transition-colors"
                  >
                    <Unlock className="w-3.5 h-3.5" />
                    <span>Remove Folder Lock...</span>
                  </button>
                </>
              ) : (
                <button
                  onClick={(e) => {
                    e.stopPropagation()
                    setMenuOpen(false)
                    setPinInput('')
                    setPinErrorMsg(null)
                    setSetLockModalOpen(true)
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded text-sid-300 hover:text-white hover:bg-white/10 text-left transition-colors"
                >
                  <Lock className="w-3.5 h-3.5 text-amber-400" />
                  <span>Lock Folder with PIN...</span>
                </button>
              )}

              <div className="h-px bg-white/[0.08] my-1" />

              <button
                onClick={handleRemove}
                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded text-rose-400 hover:text-rose-300 hover:bg-rose-600/20 text-left transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Remove from Library</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Unlock Folder PIN Modal */}
      {pinModalOpen && (
        <div
          onClick={(e) => {
            e.stopPropagation()
            setPinModalOpen(false)
            setPinInput('')
            setPinErrorMsg(null)
          }}
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 animate-fade-in"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xs bg-sid-900 border border-white/10 rounded-2xl p-5 shadow-2xl space-y-4 animate-scale-in"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-white font-semibold text-sm">
                <Lock className="w-4 h-4 text-amber-400" />
                <span>Unlock Folder</span>
              </div>
              <button
                onClick={() => {
                  setPinModalOpen(false)
                  setPinInput('')
                  setPinErrorMsg(null)
                }}
                aria-label="Close unlock dialog"
                className="p-1 rounded text-sid-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-sid-400">
              Enter your PIN to access videos in <strong className="text-white">{video.folder.split(/[\\/]/).pop()}</strong>.
            </p>

            <form
              onSubmit={async (e) => {
                e.preventDefault()
                if (!pinInput || submittingPin) return
                setSubmittingPin(true)
                try {
                  const res = await unlockFolderWithPin(video.folder, pinInput)
                  if (res.success) {
                    setPinModalOpen(false)
                    setPinInput('')
                    setPinErrorMsg(null)
                    showToast('Folder unlocked for this session', 'success')
                  } else {
                    setPinErrorMsg(res.error || 'Incorrect PIN')
                  }
                } finally {
                  setSubmittingPin(false)
                }
              }}
              className="space-y-3"
            >
              <input
                type="password"
                maxLength={16}
                autoFocus
                value={pinInput}
                onChange={(e) => {
                  setPinInput(e.target.value)
                  setPinErrorMsg(null)
                }}
                placeholder="Enter PIN..."
                className={`w-full text-center tracking-widest text-lg font-mono px-3 py-2 rounded-xl bg-sid-950 border ${
                  pinErrorMsg ? 'border-rose-500 text-rose-400' : 'border-white/10 text-white'
                } focus:outline-none focus:border-amber-500`}
              />

              {pinErrorMsg && (
                <p className="text-[11px] text-rose-400 text-center font-medium">{pinErrorMsg}</p>
              )}

              <button
                type="submit"
                disabled={submittingPin}
                className="w-full py-2 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-zinc-950 font-semibold text-xs transition-colors"
              >
                {submittingPin ? 'Verifying...' : 'Unlock Folder'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Set Folder Lock Modal */}
      {setLockModalOpen && (
        <div
          onClick={(e) => {
            e.stopPropagation()
            setSetLockModalOpen(false)
            setPinInput('')
            setPinErrorMsg(null)
          }}
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 animate-fade-in"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xs bg-sid-900 border border-white/10 rounded-2xl p-5 shadow-2xl space-y-4 animate-scale-in"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-white font-semibold text-sm">
                <Lock className="w-4 h-4 text-amber-400" />
                <span>Lock Folder</span>
              </div>
              <button
                onClick={() => {
                  setSetLockModalOpen(false)
                  setPinInput('')
                }}
                aria-label="Close set lock dialog"
                className="p-1 rounded text-sid-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-sid-400">
              Create a 4–16 character PIN to hide <strong className="text-white">{video.folder.split(/[\\/]/).pop()}</strong> inside SidPlayer.
            </p>
            <p className="text-[10px] text-sid-500 leading-relaxed bg-sid-950/70 p-2 rounded-lg border border-white/[0.05]">
              Note: Convenience privacy lock only. Files on disk are not encrypted and remain visible in Windows Explorer.
            </p>

            <form
              onSubmit={async (e) => {
                e.preventDefault()
                if (pinInput.trim().length < 4) {
                  setPinErrorMsg('PIN must be at least 4 characters')
                  return
                }
                if (!window.electronAPI) return
                setSubmittingPin(true)
                try {
                  const res = await window.electronAPI.db.setFolderLock(video.folder, pinInput.trim())
                  if (res.success) {
                    await refreshSettings()
                    await loadLibrary()
                    setSetLockModalOpen(false)
                    setPinInput('')
                    showToast('Folder locked with PIN', 'success')
                  } else {
                    setPinErrorMsg(res.error || 'Failed to set lock')
                  }
                } finally {
                  setSubmittingPin(false)
                }
              }}
              className="space-y-3"
            >
              <input
                type="password"
                maxLength={16}
                autoFocus
                value={pinInput}
                onChange={(e) => {
                  setPinInput(e.target.value)
                  setPinErrorMsg(null)
                }}
                placeholder="Set 4+ char PIN..."
                className="w-full text-center tracking-widest text-lg font-mono px-3 py-2 rounded-xl bg-sid-950 border border-white/10 text-white focus:outline-none focus:border-amber-500"
              />

              {pinErrorMsg && (
                <p className="text-[11px] text-rose-400 text-center font-medium">{pinErrorMsg}</p>
              )}

              <button
                type="submit"
                disabled={submittingPin}
                className="w-full py-2 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-zinc-950 font-semibold text-xs transition-colors"
              >
                {submittingPin ? 'Saving...' : 'Set Lock'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Remove Folder Lock Modal (Requires existing PIN verification) */}
      {removeLockModalOpen && (
        <div
          onClick={(e) => {
            e.stopPropagation()
            setRemoveLockModalOpen(false)
            setPinInput('')
            setPinErrorMsg(null)
          }}
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 animate-fade-in"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xs bg-sid-900 border border-white/10 rounded-2xl p-5 shadow-2xl space-y-4 animate-scale-in"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-white font-semibold text-sm">
                <Unlock className="w-4 h-4 text-amber-400" />
                <span>Remove Folder Lock</span>
              </div>
              <button
                onClick={() => {
                  setRemoveLockModalOpen(false)
                  setPinInput('')
                }}
                aria-label="Close remove lock dialog"
                className="p-1 rounded text-sid-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-sid-400">
              Verify the current PIN to remove the lock from <strong className="text-white">{video.folder.split(/[\\/]/).pop()}</strong>.
            </p>

            <form
              onSubmit={async (e) => {
                e.preventDefault()
                if (!pinInput || !window.electronAPI) return
                setSubmittingPin(true)
                try {
                  const res = await window.electronAPI.db.removeFolderLock(video.folder, pinInput)
                  if (res.success) {
                    await refreshSettings()
                    await loadLibrary()
                    setRemoveLockModalOpen(false)
                    setPinInput('')
                    showToast('Folder lock removed', 'info')
                  } else {
                    setPinErrorMsg(res.error || 'Incorrect PIN')
                  }
                } finally {
                  setSubmittingPin(false)
                }
              }}
              className="space-y-3"
            >
              <input
                type="password"
                maxLength={16}
                autoFocus
                value={pinInput}
                onChange={(e) => {
                  setPinInput(e.target.value)
                  setPinErrorMsg(null)
                }}
                placeholder="Current PIN..."
                className={`w-full text-center tracking-widest text-lg font-mono px-3 py-2 rounded-xl bg-sid-950 border ${
                  pinErrorMsg ? 'border-rose-500 text-rose-400' : 'border-white/10 text-white'
                } focus:outline-none focus:border-amber-500`}
              />

              {pinErrorMsg && (
                <p className="text-[11px] text-rose-400 text-center font-medium">{pinErrorMsg}</p>
              )}

              <button
                type="submit"
                disabled={submittingPin}
                className="w-full py-2 rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white font-semibold text-xs transition-colors"
              >
                {submittingPin ? 'Verifying...' : 'Remove Lock'}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
