import React from 'react'
import { Play, Clock, Film, FolderPlus, FilePlus, ChevronRight, Zap } from 'lucide-react'
import { useLibraryStore, setActiveTab } from '../../stores/useLibraryStore'
import { playVideo } from '../../stores/usePlayerStore'
import { VideoCard } from '../library/VideoCard'
import { getGreeting, formatDuration } from '../../utils/formatters'

interface HomeViewProps {
  onOpenFile: () => void
  onQuickOpen: () => void
  onOpenFolder: () => void
}

export const HomeView: React.FC<HomeViewProps> = ({ onOpenFile, onQuickOpen, onOpenFolder }) => {
  const { videos } = useLibraryStore()
  const greeting = getGreeting()

  const continueWatchingVideos = videos
    .filter((v) => !v.isLocked && v.resumePosition > 10 && !v.completed)
    .sort((a, b) => (b.lastPlayed || 0) - (a.lastPlayed || 0))

  const recentlyAddedVideos = [...videos]
    .sort((a, b) => b.dateAdded - a.dateAdded)
    .slice(0, 10)

  return (
    <div className="flex-1 overflow-y-auto p-5 md:p-6 space-y-7 select-none">
      {/* Hero Header */}
      <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4 pb-4 border-b border-white/[0.06]">
        <div>
          <div className="flex items-center gap-2 text-amber-400 text-[11px] font-semibold uppercase tracking-wider mb-1">
            <Film className="w-3.5 h-3.5" />
            <span>SidPlayer Local Cinema</span>
          </div>
          <h1 className="text-2xl font-bold text-white tracking-tight">{greeting}</h1>
          <p className="text-xs text-sid-400 mt-1">
            {videos.length === 0
              ? 'Open a video file directly or scan a local folder to build your offline library.'
              : `${videos.length} videos indexed locally`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={onOpenFile}
            className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-zinc-950 font-semibold text-xs shadow-md shadow-amber-900/25 transition-colors cursor-pointer"
          >
            <FilePlus className="w-4 h-4" />
            <span>Open Video</span>
          </button>
          <button
            onClick={onQuickOpen}
            className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-sid-900 hover:bg-sid-850 text-sid-200 border border-white/[0.08] hover:border-amber-500/30 font-medium text-xs transition-colors cursor-pointer"
            title="Play a video file immediately without adding it to your library"
          >
            <Zap className="w-4 h-4 text-amber-400" />
            <span>Quick Play</span>
          </button>
          <button
            onClick={onOpenFolder}
            className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-sid-900 hover:bg-sid-850 text-sid-200 border border-white/[0.08] hover:border-white/20 font-medium text-xs transition-colors cursor-pointer"
          >
            <FolderPlus className="w-4 h-4 text-amber-400" />
            <span>Scan Folder</span>
          </button>
        </div>
      </div>

      {/* Continue Watching */}
      {continueWatchingVideos.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-amber-400" />
              <h2 className="text-sm font-semibold text-white">Continue Watching</h2>
            </div>
            <button
              onClick={() => setActiveTab('continue-watching')}
              className="text-xs text-amber-400 hover:underline flex items-center gap-1"
            >
              <span>View all ({continueWatchingVideos.length})</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            {continueWatchingVideos.slice(0, 4).map((video) => {
              const progressPercent =
                video.duration > 0
                  ? Math.min(100, Math.round((video.resumePosition / video.duration) * 100))
                  : 0

              return (
                <div
                  key={video.id}
                  onClick={() => playVideo(video)}
                  className="group relative flex flex-col bg-sid-900 border border-white/[0.07] hover:border-amber-500/40 rounded-xl overflow-hidden cursor-pointer transition-all duration-200 hover:shadow-xl hover:shadow-black/50 hover:-translate-y-0.5"
                >
                  <div className="relative aspect-video w-full bg-sid-950 flex items-center justify-center overflow-hidden">
                    {video.thumbnailUrl ? (
                      <img
                        src={video.thumbnailUrl}
                        alt=""
                        className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                      />
                    ) : (
                      <Play className="w-8 h-8 text-sid-600" />
                    )}

                    <div className="absolute inset-0 bg-black/45 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                      <div className="w-10 h-10 rounded-full bg-amber-500 text-zinc-950 flex items-center justify-center shadow-lg">
                        <Play className="w-4 h-4 fill-current ml-0.5" />
                      </div>
                    </div>

                    <div className="absolute bottom-2 right-2 px-1.5 py-0.5 rounded bg-black/80 text-white text-[10px] font-mono">
                      {formatDuration(video.duration)}
                    </div>

                    <div className="absolute bottom-0 left-0 right-0 h-1 bg-white/15">
                      <div className="h-full bg-amber-500" style={{ width: `${progressPercent}%` }} />
                    </div>
                  </div>

                  <div className="p-3">
                    <h4 className="text-xs font-semibold text-sid-100 group-hover:text-amber-400 truncate transition-colors">
                      {video.title}
                    </h4>
                    <div className="flex items-center justify-between mt-1 text-[11px] text-sid-400">
                      <span>Watched {formatDuration(video.resumePosition)}</span>
                      <span className="text-amber-400 font-medium">{progressPercent}%</span>
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        </section>
      )}

      {/* Recently Added */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-white">Recently Added</h2>
          {videos.length > 10 && (
            <button
              onClick={() => setActiveTab('videos')}
              className="text-xs text-amber-400 hover:underline flex items-center gap-1"
            >
              <span>View all ({videos.length})</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {recentlyAddedVideos.length > 0 ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4">
            {recentlyAddedVideos.map((video, idx) => (
              <VideoCard
                key={video.id}
                video={video}
                queue={recentlyAddedVideos}
                queueIndex={idx}
              />
            ))}
          </div>
        ) : (
          <div className="p-10 text-center bg-sid-900/40 rounded-2xl border border-white/[0.05]">
            <p className="text-xs text-sid-400 mb-4">No videos in your library yet.</p>
            <div className="flex items-center justify-center gap-2.5">
              <button
                onClick={onQuickOpen}
                className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-zinc-950 text-xs font-semibold shadow-md transition-colors cursor-pointer"
              >
                Quick Play a Video
              </button>
              <button
                onClick={onOpenFolder}
                className="px-4 py-2 rounded-lg bg-sid-850 hover:bg-sid-800 text-sid-200 border border-white/[0.08] text-xs font-medium transition-colors cursor-pointer"
              >
                Scan a Folder
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  )
}
