import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Film, Play, Heart, Trash2, Lock } from 'lucide-react'
import { VideoItem } from '@shared/types'
import { VideoCard } from './VideoCard'
import { formatDuration, formatFileSize, formatDate } from '../../utils/formatters'
import { playVideo } from '../../stores/usePlayerStore'
import { toggleFavoriteVideo, removeVideoFromLibrary } from '../../stores/useLibraryStore'

interface VideoGridProps {
  videos: VideoItem[]
  viewMode: 'grid' | 'list'
  emptyTitle?: string
  emptyDescription?: string
  onOpenFile?: () => void
  onOpenFolder?: () => void
  onRelink?: (video: VideoItem) => void
}

const VIRTUALIZE_THRESHOLD = 48
const LIST_ROW_HEIGHT = 64
const GRID_ROW_HEIGHT = 248
const GRID_GAP = 16

function getGridColumns(width: number): number {
  if (width >= 1280) return 5
  if (width >= 1024) return 4
  if (width >= 768) return 3
  if (width >= 640) return 2
  return 1
}

export const VideoGrid: React.FC<VideoGridProps> = ({
  videos,
  viewMode,
  emptyTitle = 'No videos found',
  emptyDescription = 'Open a video file or scan a folder to populate your library.',
  onOpenFile,
  onOpenFolder,
  onRelink
}) => {
  const scrollRef = useRef<HTMLDivElement>(null)
  const [scrollTop, setScrollTop] = useState(0)
  const [viewport, setViewport] = useState({ width: 1024, height: 700 })

  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const updateSize = () => {
      setViewport({ width: el.clientWidth || 1024, height: el.clientHeight || 700 })
    }
    updateSize()
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(updateSize)
      ro.observe(el)
      return () => ro.disconnect()
    }
    window.addEventListener('resize', updateSize)
    return () => window.removeEventListener('resize', updateSize)
  }, [videos.length])

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = 0
      setScrollTop(0)
    }
  }, [viewMode])

  const shouldVirtualize = videos.length > VIRTUALIZE_THRESHOLD
  const cols = viewMode === 'list' ? 1 : getGridColumns(viewport.width)
  const rowHeight = viewMode === 'list' ? LIST_ROW_HEIGHT : GRID_ROW_HEIGHT + GRID_GAP
  const totalRows = Math.ceil(videos.length / cols)

  const { startRow, endRow } = useMemo(() => {
    if (!shouldVirtualize) {
      return { startRow: 0, endRow: totalRows }
    }
    const overscan = 2
    const first = Math.max(0, Math.floor(scrollTop / rowHeight) - overscan)
    const visible = Math.ceil(viewport.height / rowHeight) + overscan * 2
    return {
      startRow: first,
      endRow: Math.min(totalRows, first + visible)
    }
  }, [shouldVirtualize, scrollTop, viewport.height, rowHeight, totalRows])

  const visibleVideos = useMemo(() => {
    const startIdx = startRow * cols
    const endIdx = Math.min(videos.length, endRow * cols)
    return videos.slice(startIdx, endIdx).map((video, offset) => ({
      video,
      globalIndex: startIdx + offset
    }))
  }, [videos, startRow, endRow, cols])

  const topSpacer = startRow * rowHeight
  const bottomSpacer = Math.max(0, (totalRows - endRow) * rowHeight)

  if (videos.length === 0) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-12 text-center select-none">
        <div className="w-16 h-16 rounded-2xl bg-sid-900 border border-white/[0.08] flex items-center justify-center text-sid-500 mb-4 shadow-xl">
          <Film className="w-8 h-8 text-amber-500/70" />
        </div>
        <h3 className="text-sm font-semibold text-sid-200 mb-1">{emptyTitle}</h3>
        <p className="text-xs text-sid-500 max-w-sm mb-6 leading-relaxed">{emptyDescription}</p>

        {(onOpenFile || onOpenFolder) && (
          <div className="flex items-center gap-3">
            {onOpenFile && (
              <button
                onClick={onOpenFile}
                className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-zinc-950 font-semibold text-xs shadow-md transition-colors cursor-pointer"
              >
                Open Video
              </button>
            )}
            {onOpenFolder && (
              <button
                onClick={onOpenFolder}
                className="px-4 py-2 rounded-lg bg-sid-850 hover:bg-sid-800 text-sid-200 border border-white/[0.08] font-medium text-xs transition-colors cursor-pointer"
              >
                Scan Folder
              </button>
            )}
          </div>
        )}
      </div>
    )
  }

  if (viewMode === 'list') {
    return (
      <div
        ref={scrollRef}
        onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
        className="flex-1 overflow-y-auto p-4"
      >
        <div
          className="bg-sid-900/60 border border-white/[0.06] rounded-xl overflow-hidden divide-y divide-white/[0.04]"
          style={{ paddingTop: topSpacer, paddingBottom: bottomSpacer }}
        >
          {visibleVideos.map(({ video, globalIndex }) => {
            const progress =
              video.duration > 0 && video.resumePosition > 0
                ? Math.min(100, Math.round((video.resumePosition / video.duration) * 100))
                : 0

            return (
              <div
                key={video.id}
                onClick={() => playVideo(video, videos, globalIndex)}
                className="group flex items-center justify-between p-3 h-16 hover:bg-sid-850 transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <div className="relative w-16 h-10 rounded bg-sid-950 overflow-hidden shrink-0 flex items-center justify-center">
                    {video.isLocked ? (
                      <Lock className="w-4 h-4 text-amber-400" />
                    ) : video.thumbnailUrl && !video.isMissing ? (
                      <img src={video.thumbnailUrl} alt="" className="w-full h-full object-cover" />
                    ) : (
                      <Play className="w-4 h-4 text-sid-600" />
                    )}
                    {progress > 0 && !video.isLocked && (
                      <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-amber-500" style={{ width: `${progress}%` }} />
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    <h4 className="text-xs font-medium text-sid-200 group-hover:text-amber-400 truncate">
                      {video.title}
                    </h4>
                    <p className="text-[11px] text-sid-500 truncate mt-0.5">
                      {video.folder}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-6 text-xs text-sid-400 shrink-0 px-2 font-mono">
                  <span>{formatDuration(video.duration)}</span>
                  <span>{formatFileSize(video.size)}</span>
                  <span className="hidden sm:inline-block text-sid-500">{formatDate(video.dateAdded)}</span>

                  <button
                    onClick={(e) => {
                      e.stopPropagation()
                      toggleFavoriteVideo(video.id)
                    }}
                    aria-label="Toggle favorite"
                    className={`p-1 rounded-full ${
                      video.isFavorite ? 'text-rose-500' : 'text-sid-500 hover:text-sid-300'
                    }`}
                  >
                    <Heart className={`w-3.5 h-3.5 ${video.isFavorite ? 'fill-current' : ''}`} />
                  </button>

                  <button
                    onClick={(e) => {
                      e.stopPropagation()
                      removeVideoFromLibrary(video.id)
                    }}
                    aria-label="Remove from library"
                    className="p-1 rounded-full text-sid-500 hover:text-rose-400"
                    title="Remove from library"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      </div>
    )
  }

  return (
    <div
      ref={scrollRef}
      onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
      className="flex-1 overflow-y-auto p-4"
    >
      <div style={{ paddingTop: topSpacer, paddingBottom: bottomSpacer }}>
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4">
          {visibleVideos.map(({ video, globalIndex }) => (
            <VideoCard
              key={video.id}
              video={video}
              queue={videos}
              queueIndex={globalIndex}
              onRelink={onRelink}
            />
          ))}
        </div>
      </div>
    </div>
  )
}
