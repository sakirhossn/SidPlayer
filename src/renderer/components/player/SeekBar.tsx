import React, { useRef, useState, useEffect, useMemo } from 'react'
import { formatDuration } from '../../utils/formatters'
import { usePlayerStore, seek } from '../../stores/usePlayerStore'

export const SeekBar: React.FC = () => {
  const { currentTime, duration, bufferedEnd, abRepeat, currentVideo, filmstripUrls } = usePlayerStore()
  const barRef = useRef<HTMLDivElement>(null)
  const [isHovering, setIsHovering] = useState(false)
  const [hoverTime, setHoverTime] = useState(0)
  const [hoverX, setHoverX] = useState(0)
  const [isDragging, setIsDragging] = useState(false)

  const progressPercent = duration > 0 ? (currentTime / duration) * 100 : 0
  const bufferedPercent = duration > 0 ? (bufferedEnd / duration) * 100 : 0

  const hoverChapter = useMemo(() => {
    const chapters = currentVideo?.chapters
    if (!chapters || chapters.length === 0) return null
    for (let i = chapters.length - 1; i >= 0; i--) {
      if (hoverTime >= chapters[i].startTime) {
        return chapters[i].title
      }
    }
    return null
  }, [currentVideo?.chapters, hoverTime])

  const getTimeFromEvent = (e: React.MouseEvent<HTMLDivElement> | MouseEvent): number => {
    if (!barRef.current || duration <= 0) return 0
    const rect = barRef.current.getBoundingClientRect()
    const clickX = Math.max(0, Math.min(e.clientX - rect.left, rect.width))
    return (clickX / rect.width) * duration
  }

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!barRef.current || duration <= 0) return
    const rect = barRef.current.getBoundingClientRect()
    const x = Math.max(0, Math.min(e.clientX - rect.left, rect.width))
    setHoverX(x)
    setHoverTime((x / rect.width) * duration)
  }

  const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    setIsDragging(true)
    const targetTime = getTimeFromEvent(e)
    seek(targetTime)
  }

  useEffect(() => {
    const handleGlobalMouseMove = (e: MouseEvent) => {
      if (isDragging && barRef.current && duration > 0) {
        const rect = barRef.current.getBoundingClientRect()
        const x = Math.max(0, Math.min(e.clientX - rect.left, rect.width))
        setHoverX(x)
        const targetTime = (x / rect.width) * duration
        setHoverTime(targetTime)
        seek(targetTime)
      }
    }

    const handleGlobalMouseUp = () => {
      if (isDragging) {
        setIsDragging(false)
      }
    }

    if (isDragging) {
      window.addEventListener('mousemove', handleGlobalMouseMove)
      window.addEventListener('mouseup', handleGlobalMouseUp)
    }

    return () => {
      window.removeEventListener('mousemove', handleGlobalMouseMove)
      window.removeEventListener('mouseup', handleGlobalMouseUp)
    }
  }, [isDragging, duration])

  const aPercent = abRepeat.start !== null && duration > 0 ? (abRepeat.start / duration) * 100 : null
  const bPercent = abRepeat.end !== null && duration > 0 ? (abRepeat.end / duration) * 100 : null

  return (
    <div
      ref={barRef}
      onMouseEnter={() => setIsHovering(true)}
      onMouseLeave={() => setIsHovering(false)}
      onMouseMove={handleMouseMove}
      onMouseDown={handleMouseDown}
      role="slider"
      aria-label="Seek timeline"
      aria-valuemin={0}
      aria-valuemax={Math.round(duration || 0)}
      aria-valuenow={Math.round(currentTime || 0)}
      className="relative w-full h-4 flex items-center cursor-pointer select-none group"
    >
      <div className="w-full h-1 group-hover:h-2 bg-white/20 rounded-full overflow-hidden transition-all duration-150 relative">
        <div
          className="absolute top-0 bottom-0 left-0 bg-white/30 rounded-full transition-all duration-200"
          style={{ width: `${Math.min(100, bufferedPercent)}%` }}
        />

        {aPercent !== null && bPercent !== null && (
          <div
            className="absolute top-0 bottom-0 bg-amber-400/40 border-l border-r border-amber-400"
            style={{ left: `${aPercent}%`, width: `${bPercent - aPercent}%` }}
          />
        )}

        <div
          className="absolute top-0 bottom-0 left-0 bg-gradient-to-r from-amber-600 to-amber-400 rounded-full"
          style={{ width: `${Math.min(100, progressPercent)}%` }}
        />

        {/* Chapter Notch Markers */}
        {currentVideo?.chapters && duration > 0 && currentVideo.chapters.map((ch) => {
          if (ch.startTime <= 0 || ch.startTime >= duration) return null
          const pct = (ch.startTime / duration) * 100
          return (
            <div
              key={ch.id}
              className="absolute top-0 bottom-0 w-0.5 bg-zinc-950/80 z-10 pointer-events-none"
              style={{ left: `${pct}%` }}
            />
          )
        })}
      </div>

      <div
        className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3.5 h-3.5 rounded-full bg-amber-400 shadow-md shadow-black/60 border-2 border-white opacity-0 group-hover:opacity-100 scale-75 group-hover:scale-100 transition-all pointer-events-none"
        style={{ left: `${Math.min(100, progressPercent)}%` }}
      />

      {aPercent !== null && (
        <div
          className="absolute top-0 bottom-0 w-1 bg-amber-400 z-10 pointer-events-none"
          style={{ left: `${aPercent}%` }}
          title={`Point A: ${formatDuration(abRepeat.start || 0)}`}
        />
      )}

      {bPercent !== null && (
        <div
          className="absolute top-0 bottom-0 w-1 bg-amber-400 z-10 pointer-events-none"
          style={{ left: `${bPercent}%` }}
          title={`Point B: ${formatDuration(abRepeat.end || 0)}`}
        />
      )}

      {currentVideo?.bookmarks && currentVideo.bookmarks.map((b) => {
        const bPct = duration > 0 ? (b.time / duration) * 100 : 0
        return (
          <div
            key={b.id}
            onClick={(e) => {
              e.stopPropagation()
              seek(b.time)
            }}
            className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-2.5 h-2.5 bg-amber-400 rotate-45 border border-black/50 shadow-sm z-20 hover:scale-150 transition-transform cursor-pointer"
            style={{ left: `${Math.min(100, Math.max(0, bPct))}%` }}
            title={`Bookmark: ${b.title || formatDuration(b.time, duration)}`}
          />
        )
      })}

      {(isHovering || isDragging) && duration > 0 && (
        <div
          className="absolute bottom-6 -translate-x-1/2 flex flex-col items-center p-1.5 rounded-lg bg-sid-900/95 border border-white/15 text-white shadow-2xl pointer-events-none z-30"
          style={{ left: `${hoverX}px` }}
        >
          {filmstripUrls.length > 0 && (
            <div className="w-32 h-20 rounded overflow-hidden mb-1 border border-white/10 bg-black flex items-center justify-center">
              <img
                src={
                  filmstripUrls[
                    Math.min(
                      filmstripUrls.length - 1,
                      Math.max(0, Math.floor((hoverTime / duration) * filmstripUrls.length))
                    )
                  ]
                }
                alt="preview"
                className="w-full h-full object-cover"
              />
            </div>
          )}
          {hoverChapter && (
            <span className="text-[10px] text-amber-300 font-medium max-w-[140px] truncate mb-0.5">
              {hoverChapter}
            </span>
          )}
          <span className="text-[11px] font-mono whitespace-nowrap">
            {formatDuration(hoverTime, duration)}
          </span>
        </div>
      )}
    </div>
  )
}
