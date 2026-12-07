import React, { useRef, useState, useEffect, useCallback } from 'react'
import {
  ArrowLeft,
  Play,
  RotateCcw,
  RotateCw,
  Volume2,
  VolumeX,
  Camera,
  Info,
  AlertTriangle,
  Sparkles,
  RefreshCw
} from 'lucide-react'
import {
  usePlayerStore,
  registerVideoElement,
  togglePlay,
  seek,
  seekRelative,
  stepFrame,
  setVolume,
  toggleMute,
  stepPlaybackRate,
  toggleFullscreen,
  togglePiP,
  toggleABRepeatPoint,
  cycleSubtitles,
  adjustSubtitleDelay,
  captureScreenshot,
  toggleInfoModal,
  playNext,
  playPrev,
  closePlayer,
  resumeFromSavedPosition,
  dismissResumePrompt,
  setZoom,
  setPan,
  getPlayerState,
  setActivePlayPath,
  addBookmarkAtCurrentTime,
  updateTime,
  setPlaying
} from '../../stores/usePlayerStore'
import { Controls } from './Controls'
import { SubtitleOverlay } from './SubtitleOverlay'
import { ContextMenu } from './ContextMenu'
import { VideoInfoModal } from './VideoInfoModal'
import { UpNextOverlay } from './UpNextOverlay'
import { useSettings } from '../../stores/useSettingsStore'
import { formatDuration } from '../../utils/formatters'
import { DEFAULT_KEY_BINDINGS } from '../../../shared/types'

export const VideoPlayer: React.FC = () => {
  const videoRef = useRef<HTMLVideoElement>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const {
    currentVideo,
    activePlayPath,
    streamRevision,
    playbackMode,
    isPlaying,
    duration,
    aspectRatio,
    zoom,
    panX,
    panY,
    filters,
    abRepeat,
    resumePrompt,
    volumeHUD,
    doubleClickFeedback,
    showInfoModal,
    queue,
    queueIndex
  } = usePlayerStore()

  const { settings } = useSettings()

  const [controlsVisible, setControlsVisible] = useState(true)
  const [contextMenuPos, setContextMenuPos] = useState<{ x: number; y: number } | null>(null)
  const [upNextCountdown, setUpNextCountdown] = useState<number | null>(null)
  const [isPanning, setIsPanning] = useState(false)
  const [panStart, setPanStart] = useState<{ x: number; y: number }>({ x: 0, y: 0 })
  const [playError, setPlayError] = useState<string | null>(null)
  const [isPreparing, setIsPreparing] = useState(false)
  const [prepProgress, setPrepProgress] = useState<{ percent: number; status: string } | null>(null)

  const hideControlsTimeout = useRef<NodeJS.Timeout | null>(null)
  const upNextInterval = useRef<NodeJS.Timeout | null>(null)
  const lastSavedResumeBucket = useRef<number>(-1)

  const resetHideTimer = useCallback(() => {
    setControlsVisible(true)
    if (hideControlsTimeout.current) clearTimeout(hideControlsTimeout.current)
    if (isPlaying) {
      hideControlsTimeout.current = setTimeout(() => {
        setControlsVisible(false)
      }, 2500)
    }
  }, [isPlaying])

  useEffect(() => {
    resetHideTimer()
    return () => {
      if (hideControlsTimeout.current) clearTimeout(hideControlsTimeout.current)
    }
  }, [isPlaying, resetHideTimer])

  useEffect(() => {
    if (videoRef.current) {
      registerVideoElement(videoRef.current)
    }
    return () => {
      registerVideoElement(null)
    }
  }, [])

  useEffect(() => {
    if (!currentVideo) {
      setActivePlayPath(null)
      setIsPreparing(false)
      setPrepProgress(null)
      return
    }

    setPlayError(null)
    setUpNextCountdown(null)
    setIsPreparing(false)
    setPrepProgress(null)
    lastSavedResumeBucket.current = -1

    let isMounted = true

    const unbind = window.electronAPI?.media.onPrepareProgress((prog) => {
      if (isMounted && prog.videoId === currentVideo.id) {
        setPrepProgress({ percent: prog.percent, status: prog.status })
      }
    })

    const prepare = async (force = false) => {
      if (!window.electronAPI) {
        setActivePlayPath(currentVideo.path, 'direct')
        return
      }

      setIsPreparing(true)
      try {
        const res = await window.electronAPI.media.preparePlayableMedia(currentVideo.id, force)
        if (!isMounted) return

        if (res.ready) {
          setActivePlayPath(res.playablePath, res.mode || (res.isOptimized ? 'remux' : 'direct'))
          setIsPreparing(false)
          setPrepProgress(null)
        } else {
          setIsPreparing(false)
          setPlayError(res.error || 'Failed to prepare video for playback.')
        }
      } catch (err: any) {
        if (!isMounted) return
        setIsPreparing(false)
        setPlayError(err.message || 'Error initializing media stream.')
      }
    }

    prepare(false)

    return () => {
      isMounted = false
      unbind?.()
      if (currentVideo && window.electronAPI) {
        window.electronAPI.media.cancelTransmux(currentVideo.id).catch(() => {})
      }
    }
  }, [currentVideo?.id])

  const getBufferedEnd = (cur: number) => {
    if (!videoRef.current) return 0
    const buffered = videoRef.current.buffered
    if (!buffered || buffered.length === 0) return 0
    for (let i = 0; i < buffered.length; i++) {
      if (buffered.start(i) <= cur && cur <= buffered.end(i)) {
        return buffered.end(i)
      }
    }
    return buffered.end(buffered.length - 1)
  }

  const handleTimeUpdate = () => {
    if (!videoRef.current) return
    const cur = videoRef.current.currentTime
    const dur = videoRef.current.duration
    const bufEnd = getBufferedEnd(cur)

    updateTime(cur, dur, bufEnd)

    if (abRepeat.enabled && abRepeat.start !== null && abRepeat.end !== null) {
      if (cur >= abRepeat.end) {
        videoRef.current.currentTime = abRepeat.start
        return
      }
    }

    const bucket = Math.floor(cur / 5)
    if (currentVideo && window.electronAPI && bucket !== lastSavedResumeBucket.current && cur >= 2) {
      lastSavedResumeBucket.current = bucket
      const effectiveDur = dur > 0 && Number.isFinite(dur) ? dur : currentVideo.duration
      const isCompleted = effectiveDur > 0 && cur / effectiveDur > 0.95
      window.electronAPI.db.updateResume(currentVideo.id, Math.floor(cur), isCompleted)
      window.electronAPI.window.setProgressBar(effectiveDur > 0 ? cur / effectiveDur : -1)
    }

    if (
      dur > 15 &&
      dur - cur <= 5 &&
      settings.autoplayNext &&
      queue.length > 1 &&
      queueIndex < queue.length - 1 &&
      upNextCountdown === null
    ) {
      startUpNextCountdown()
    }
  }

  const handleProgress = () => {
    if (!videoRef.current) return
    const cur = videoRef.current.currentTime
    const dur = videoRef.current.duration
    const bufEnd = getBufferedEnd(cur)
    updateTime(cur, dur, bufEnd)
  }

  const startUpNextCountdown = () => {
    let count = 5
    setUpNextCountdown(count)
    if (upNextInterval.current) clearInterval(upNextInterval.current)
    upNextInterval.current = setInterval(() => {
      count -= 1
      if (count <= 0) {
        if (upNextInterval.current) clearInterval(upNextInterval.current)
        setUpNextCountdown(null)
        playNext()
      } else {
        setUpNextCountdown(count)
      }
    }, 1000)
  }

  const cancelUpNext = () => {
    if (upNextInterval.current) clearInterval(upNextInterval.current)
    setUpNextCountdown(null)
  }

  const handleVideoEnded = () => {
    setPlaying(false)
    if (currentVideo && window.electronAPI) {
      window.electronAPI.db.updateResume(currentVideo.id, 0, true)
      window.electronAPI.db.addToHistory({
        videoId: currentVideo.id,
        videoPath: currentVideo.path,
        title: currentVideo.title,
        timestamp: Date.now(),
        playbackPosition: Math.round(currentVideo.duration || 0),
        duration: Math.round(currentVideo.duration || 0),
        completedPercentage: 100
      })
      window.electronAPI.window.setProgressBar(-1)
    }
    if (settings.autoplayNext && queue.length > 1 && queueIndex < queue.length - 1) {
      playNext()
    }
  }

  // Keyboard Shortcuts Handler with safe custom binding priority
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes((e.target as HTMLElement).tagName)) return

      resetHideTimer()

      const bindings = { ...DEFAULT_KEY_BINDINGS, ...(settings.keyBindings || {}) }

      const matchesAction = (action: string): boolean => {
        const binding = bindings[action]
        if (!binding) return false
        const parts = binding.split('+')
        const reqCtrl = parts.includes('Ctrl')
        const reqShift = parts.includes('Shift')
        const reqAlt = parts.includes('Alt')
        const mainKey = parts[parts.length - 1]

        if (e.ctrlKey !== reqCtrl || e.shiftKey !== reqShift || e.altKey !== reqAlt) {
          return false
        }
        return e.code === mainKey || e.key.toLowerCase() === mainKey.toLowerCase()
      }

      const isBoundToOtherAction = (key: string, currentAction: string): boolean => {
        if (e.ctrlKey || e.shiftKey || e.altKey) return false
        const normKey = key.toLowerCase()
        const normCode = e.code.toLowerCase()
        for (const [action, binding] of Object.entries(bindings)) {
          if (action === currentAction || !binding) continue
          const parts = binding.split('+')
          if (parts.some((p) => ['Ctrl', 'Shift', 'Alt'].includes(p))) continue
          const mainKey = parts[parts.length - 1].toLowerCase()
          if (mainKey === normKey || mainKey === normCode) {
            return true
          }
        }
        return false
      }

      if (matchesAction('togglePlay') || (!isBoundToOtherAction(e.key, 'togglePlay') && (e.key === ' ' || e.key.toLowerCase() === 'k'))) {
        e.preventDefault()
        togglePlay()
        return
      }

      if (matchesAction('seekBackLarge') || (e.key === 'ArrowLeft' && e.shiftKey)) {
        e.preventDefault()
        seekRelative(-30, true)
        return
      }

      if (matchesAction('seekForwardLarge') || (e.key === 'ArrowRight' && e.shiftKey)) {
        e.preventDefault()
        seekRelative(30, true)
        return
      }

      if (e.key === 'ArrowLeft' && e.ctrlKey) {
        e.preventDefault()
        playPrev()
        return
      }

      if (e.key === 'ArrowRight' && e.ctrlKey) {
        e.preventDefault()
        playNext()
        return
      }

      if (matchesAction('seekBack') || (!isBoundToOtherAction(e.key, 'seekBack') && (e.key === 'ArrowLeft' || e.key.toLowerCase() === 'j'))) {
        e.preventDefault()
        seekRelative(-5)
        return
      }

      if (matchesAction('seekForward') || (!isBoundToOtherAction(e.key, 'seekForward') && (e.key === 'ArrowRight' || e.key.toLowerCase() === 'l'))) {
        e.preventDefault()
        seekRelative(5)
        return
      }

      if (matchesAction('volumeUp') || (!isBoundToOtherAction(e.key, 'volumeUp') && e.key === 'ArrowUp')) {
        e.preventDefault()
        setVolume(getPlayerState().volume + 5)
        return
      }

      if (matchesAction('volumeDown') || (!isBoundToOtherAction(e.key, 'volumeDown') && e.key === 'ArrowDown')) {
        e.preventDefault()
        setVolume(getPlayerState().volume - 5)
        return
      }

      if (matchesAction('toggleMute') || (!isBoundToOtherAction(e.key, 'toggleMute') && e.key.toLowerCase() === 'm')) {
        e.preventDefault()
        toggleMute()
        return
      }

      if (matchesAction('toggleFullscreen') || (!isBoundToOtherAction(e.key, 'toggleFullscreen') && e.key.toLowerCase() === 'f')) {
        e.preventDefault()
        toggleFullscreen()
        return
      }

      if (matchesAction('togglePiP') || (!isBoundToOtherAction(e.key, 'togglePiP') && e.key.toLowerCase() === 'p')) {
        e.preventDefault()
        togglePiP()
        return
      }

      if (matchesAction('captureScreenshot') || (e.altKey && e.key.toLowerCase() === 's')) {
        e.preventDefault()
        captureScreenshot()
        return
      }

      if (matchesAction('cycleSubtitles') || (!isBoundToOtherAction(e.key, 'cycleSubtitles') && e.key.toLowerCase() === 'c')) {
        e.preventDefault()
        cycleSubtitles()
        return
      }

      if (matchesAction('subDelayMinus') || (!isBoundToOtherAction(e.key, 'subDelayMinus') && e.key.toLowerCase() === 'z')) {
        e.preventDefault()
        adjustSubtitleDelay(-0.1)
        return
      }

      if (matchesAction('subDelayPlus') || (!isBoundToOtherAction(e.key, 'subDelayPlus') && e.key.toLowerCase() === 'x')) {
        e.preventDefault()
        adjustSubtitleDelay(0.1)
        return
      }

      if (matchesAction('speedDown') || (!isBoundToOtherAction(e.key, 'speedDown') && e.key === '[')) {
        e.preventDefault()
        stepPlaybackRate(false)
        return
      }

      if (matchesAction('speedUp') || (!isBoundToOtherAction(e.key, 'speedUp') && e.key === ']')) {
        e.preventDefault()
        stepPlaybackRate(true)
        return
      }

      if (matchesAction('prevFrame') || (!isBoundToOtherAction(e.key, 'prevFrame') && e.key === ',')) {
        e.preventDefault()
        stepFrame(false)
        return
      }

      if (matchesAction('nextFrame') || (!isBoundToOtherAction(e.key, 'nextFrame') && e.key === '.')) {
        e.preventDefault()
        stepFrame(true)
        return
      }

      if (matchesAction('toggleABRepeat') || (!isBoundToOtherAction(e.key, 'toggleABRepeat') && e.key.toLowerCase() === 'r')) {
        e.preventDefault()
        toggleABRepeatPoint()
        return
      }

      if (matchesAction('addBookmark') || (!isBoundToOtherAction(e.key, 'addBookmark') && e.key.toLowerCase() === 'b')) {
        e.preventDefault()
        addBookmarkAtCurrentTime()
        return
      }

      if (matchesAction('toggleInfo') || (!isBoundToOtherAction(e.key, 'toggleInfo') && e.key.toLowerCase() === 'i')) {
        e.preventDefault()
        toggleInfoModal()
        return
      }

      if (e.key === 'Home') {
        e.preventDefault()
        seek(0)
        return
      }

      if (e.key === 'End') {
        e.preventDefault()
        seek(duration)
        return
      }

      if (e.key >= '0' && e.key <= '9') {
        e.preventDefault()
        const pct = parseInt(e.key, 10) / 10
        seek((videoRef.current?.duration || duration) * pct)
        return
      }

      if (e.key === 'Escape') {
        e.preventDefault()
        if (isPreparing && currentVideo && window.electronAPI) {
          window.electronAPI.media.cancelTransmux(currentVideo.id).catch(() => {})
          setIsPreparing(false)
          closePlayer()
        } else if (document.fullscreenElement) {
          document.exitFullscreen().catch(() => {})
        } else if (showInfoModal) {
          toggleInfoModal()
        } else {
          closePlayer()
        }
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [resetHideTimer, duration, showInfoModal, settings.keyBindings, isPreparing, currentVideo?.id])

  // Gamepad Controller Support
  useEffect(() => {
    let animId: number
    const lastButtonStates: Record<number, boolean> = {}
    let lastAxisTime = 0

    const pollGamepad = () => {
      const gamepads = navigator.getGamepads ? navigator.getGamepads() : []
      const gp = Array.from(gamepads).find((g) => g !== null)
      if (gp) {
        const now = Date.now()
        if (gp.buttons[0]?.pressed && !lastButtonStates[0]) togglePlay()
        if (gp.buttons[1]?.pressed && !lastButtonStates[1]) closePlayer()
        if (gp.buttons[2]?.pressed && !lastButtonStates[2]) cycleSubtitles()
        if (gp.buttons[3]?.pressed && !lastButtonStates[3]) toggleFullscreen()
        if ((gp.buttons[4]?.pressed && !lastButtonStates[4]) || (gp.buttons[14]?.pressed && !lastButtonStates[14])) seekRelative(-5)
        if ((gp.buttons[5]?.pressed && !lastButtonStates[5]) || (gp.buttons[15]?.pressed && !lastButtonStates[15])) seekRelative(5)
        if (gp.buttons[12]?.pressed && !lastButtonStates[12]) setVolume(getPlayerState().volume + 5)
        if (gp.buttons[13]?.pressed && !lastButtonStates[13]) setVolume(getPlayerState().volume - 5)
        if (gp.buttons[8]?.pressed && !lastButtonStates[8]) captureScreenshot()
        if (gp.buttons[9]?.pressed && !lastButtonStates[9]) toggleInfoModal()

        if (Math.abs(gp.axes[0]) > 0.6 && now - lastAxisTime > 400) {
          seekRelative(gp.axes[0] > 0 ? 10 : -10)
          lastAxisTime = now
        }

        gp.buttons.forEach((b, idx) => {
          lastButtonStates[idx] = b.pressed
        })
      }
      animId = requestAnimationFrame(pollGamepad)
    }

    animId = requestAnimationFrame(pollGamepad)
    return () => cancelAnimationFrame(animId)
  }, [])

  const handleWheel = (e: React.WheelEvent) => {
    if (e.ctrlKey) {
      const delta = e.deltaY < 0 ? 0.05 : -0.05
      setZoom(zoom + delta)
    } else {
      const delta = e.deltaY < 0 ? 5 : -5
      setVolume(getPlayerState().volume + delta)
    }
  }

  const handleDoubleClick = (e: React.MouseEvent<HTMLVideoElement>) => {
    if (!containerRef.current) return
    const rect = containerRef.current.getBoundingClientRect()
    const xRatio = (e.clientX - rect.left) / rect.width

    if (xRatio < 0.35) {
      seekRelative(-10)
    } else if (xRatio > 0.65) {
      seekRelative(10)
    } else {
      toggleFullscreen()
    }
  }

  const handleClick = (e: React.MouseEvent) => {
    if (e.detail === 1) {
      togglePlay()
    }
  }

  const handleContextMenu = (e: React.MouseEvent) => {
    e.preventDefault()
    setContextMenuPos({ x: e.clientX, y: e.clientY })
  }

  const handleMouseDown = (e: React.MouseEvent) => {
    if (zoom > 1.0 && e.button === 0) {
      setIsPanning(true)
      setPanStart({ x: e.clientX - panX, y: e.clientY - panY })
    }
  }

  const handleMouseMove = (e: React.MouseEvent) => {
    resetHideTimer()
    if (isPanning && zoom > 1.0) {
      setPan(e.clientX - panStart.x, e.clientY - panStart.y)
    }
  }

  const handleMouseUp = () => {
    if (isPanning) setIsPanning(false)
  }

  if (!currentVideo) return null

  const getAspectRatioStyle = () => {
    switch (aspectRatio) {
      case '16:9':
        return { aspectRatio: '16/9' }
      case '4:3':
        return { aspectRatio: '4/3' }
      case '21:9':
        return { aspectRatio: '21/9' }
      case 'fill':
        return { width: '100%', height: '100%', objectFit: 'cover' as const }
      case 'stretch':
        return { width: '100%', height: '100%', objectFit: 'fill' as const }
      default:
        return { objectFit: 'contain' as const }
    }
  }

  const handleForceRemux = async () => {
    if (!currentVideo) return
    setIsPreparing(true)
    setPlayError(null)
    try {
      const res = await window.electronAPI?.media.preparePlayableMedia(currentVideo.id, true)
      if (res && res.ready) {
        setActivePlayPath(res.playablePath, res.mode || 'remux')
        setIsPreparing(false)
        setPrepProgress(null)
        return
      }
      setIsPreparing(false)
      setPlayError(res?.error || 'Failed to prepare media for playback.')
    } catch (e: any) {
      console.error('Force remux error:', e)
      setPlayError(e.message || 'Failed to remux media.')
      setIsPreparing(false)
    }
  }

  const handleVideoError = async () => {
    if (!currentVideo) return

    if (playbackMode === 'direct' && activePlayPath === currentVideo.path) {
      await handleForceRemux()
      return
    }

    setPlayError(
      `Unable to play this media file (${currentVideo.format.toUpperCase()} / ${currentVideo.videoCodec}). The video codec may require FFmpeg transcoding or may be unsupported.`
    )
    setIsPreparing(false)
  }

  // Opaque video ID URL prevents exposing raw filesystem paths in DOM attributes
  const streamUrl = activePlayPath
    ? `media://video/${encodeURIComponent(currentVideo.id)}?r=${streamRevision}`
    : ''

  return (
    <div
      ref={containerRef}
      onMouseMove={handleMouseMove}
      onMouseDown={handleMouseDown}
      onMouseUp={handleMouseUp}
      onWheel={handleWheel}
      onContextMenu={handleContextMenu}
      className={`relative w-full h-full bg-black flex items-center justify-center overflow-hidden select-none ${
        !controlsVisible ? 'cursor-none' : ''
      }`}
    >
      <video
        ref={videoRef}
        key={streamUrl}
        src={streamUrl || undefined}
        onClick={handleClick}
        onDoubleClick={handleDoubleClick}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onTimeUpdate={handleTimeUpdate}
        onProgress={handleProgress}
        onEnded={handleVideoEnded}
        onLoadedMetadata={() => {
          if (videoRef.current) {
            registerVideoElement(videoRef.current)
            const dur = videoRef.current.duration
            if (dur && dur > 0 && !isNaN(dur) && isFinite(dur)) {
              updateTime(videoRef.current.currentTime, dur, getBufferedEnd(videoRef.current.currentTime))
            }
            setPlaying(!videoRef.current.paused)
            videoRef.current.play().catch(() => {})
          }
        }}
        onError={handleVideoError}
        style={{
          ...getAspectRatioStyle(),
          transform: `scale(${zoom}) translate(${panX / zoom}px, ${panY / zoom}px)`,
          transition: isPanning ? 'none' : 'transform 0.15s ease',
          filter: `brightness(${filters.brightness}%) contrast(${filters.contrast}%) saturate(${filters.saturation}%)`
        }}
        className="w-full h-full max-h-full max-w-full"
        playsInline
      />

      <SubtitleOverlay />

      {/* Top Bar */}
      <div
        className={`absolute top-0 left-0 right-0 p-4 bg-gradient-to-b from-black/90 via-black/60 to-transparent flex items-center justify-between z-30 transition-opacity duration-300 ${
          controlsVisible ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
      >
        <div className="flex items-center gap-3 min-w-0">
          <button
            onClick={closePlayer}
            aria-label="Back to library"
            className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white transition-all transform hover:-translate-x-0.5"
            title="Back to Library (Esc)"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-white truncate max-w-xl" title={currentVideo.title}>
              {currentVideo.title}
            </h2>
            <p className="text-[11px] text-sid-400 truncate mt-0.5">{currentVideo.folder}</p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {zoom > 1.0 && (
            <div className="px-2 py-1 rounded bg-amber-500/20 border border-amber-500/40 text-amber-300 text-[10px] font-mono">
              Zoom {Math.round(zoom * 100)}% (Drag to Pan)
            </div>
          )}
          <button
            onClick={captureScreenshot}
            aria-label="Capture screenshot"
            className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-emerald-400 hover:text-emerald-300 transition-colors"
            title="Snapshot (Alt+S)"
          >
            <Camera className="w-4 h-4" />
          </button>
          <button
            onClick={toggleInfoModal}
            aria-label="Media diagnostics"
            className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-sid-300 hover:text-white transition-colors"
            title="Media Diagnostics (I)"
          >
            <Info className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Bottom Controls Bar */}
      <div
        className={`absolute bottom-0 left-0 right-0 z-30 transition-opacity duration-300 ${
          controlsVisible ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
      >
        <Controls />
      </div>

      {/* Resume Prompt */}
      {resumePrompt && (
        <div className="absolute top-20 left-1/2 -translate-x-1/2 z-40 bg-sid-900/95 border border-amber-500/40 rounded-2xl p-3.5 shadow-2xl backdrop-blur-md flex items-center gap-4 text-xs animate-scale-in">
          <div className="flex items-center gap-2 text-sid-200">
            <Play className="w-4 h-4 text-amber-400" />
            <span>Resume playback from <strong>{formatDuration(resumePrompt.position)}</strong>?</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={resumeFromSavedPosition}
              className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-zinc-950 font-semibold shadow-md transition-colors cursor-pointer"
            >
              Resume
            </button>
            <button
              onClick={dismissResumePrompt}
              className="px-3 py-1.5 rounded-lg bg-sid-800 hover:bg-sid-700 text-sid-300 font-medium transition-colors cursor-pointer"
            >
              Start Over
            </button>
          </div>
        </div>
      )}

      {/* Seek Feedback */}
      {doubleClickFeedback && (
        <div
          key={doubleClickFeedback.key}
          className={`absolute top-1/2 -translate-y-1/2 pointer-events-none z-30 flex flex-col items-center justify-center p-6 rounded-full bg-black/65 text-white backdrop-blur-sm seek-ripple ${
            doubleClickFeedback.side === 'left' ? 'left-1/4' : 'right-1/4'
          }`}
        >
          {doubleClickFeedback.side === 'left' ? (
            <RotateCcw className="w-8 h-8 text-amber-400" />
          ) : (
            <RotateCw className="w-8 h-8 text-amber-400" />
          )}
          <span className="text-xs font-mono font-bold mt-1">{doubleClickFeedback.label}</span>
        </div>
      )}

      {/* Volume HUD */}
      {volumeHUD && (
        <div className="absolute top-20 right-6 z-40 bg-black/80 border border-white/10 rounded-xl px-4 py-2.5 shadow-2xl backdrop-blur-md flex items-center gap-3 animate-fade-in pointer-events-none">
          {volumeHUD.isMuted || volumeHUD.volume === 0 ? (
            <VolumeX className="w-5 h-5 text-rose-400" />
          ) : (
            <Volume2 className="w-5 h-5 text-amber-400" />
          )}
          <div className="flex flex-col">
            <span className="text-[10px] text-sid-400 uppercase font-semibold">Volume</span>
            <span className="text-xs font-mono font-bold text-white">
              {volumeHUD.isMuted ? 'Muted' : `${volumeHUD.volume}%`}
            </span>
          </div>
        </div>
      )}

      {/* Up Next Overlay */}
      {upNextCountdown !== null && queue[queueIndex + 1] && (
        <UpNextOverlay
          nextVideo={queue[queueIndex + 1]}
          countdown={upNextCountdown}
          onCancel={cancelUpNext}
        />
      )}

      {/* Remux / Transcode Progress Overlay */}
      {isPreparing && (
        <div className="absolute inset-0 bg-sid-950/95 backdrop-blur-md flex flex-col items-center justify-center p-6 text-center z-40 select-none">
          <div className="relative mb-5 flex items-center justify-center">
            <div className="w-16 h-16 rounded-2xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center shadow-lg animate-pulse">
              <Sparkles className="w-8 h-8 text-amber-400" />
            </div>
          </div>
          <h3 className="text-base font-semibold text-white mb-1.5">
            Preparing Media Stream
          </h3>
          <p className="text-xs text-sid-400 max-w-md mb-5 leading-relaxed">
            {prepProgress?.status || 'Analyzing container and audio/video codecs...'}
          </p>

          <div className="w-64 bg-sid-900 border border-white/[0.08] rounded-full h-2.5 overflow-hidden p-0.5 mb-3 shadow-inner">
            <div
              className="bg-gradient-to-r from-amber-600 to-amber-400 h-full rounded-full transition-all duration-300"
              style={{ width: `${prepProgress?.percent || 5}%` }}
            />
          </div>
          <div className="flex items-center gap-4">
            <span className="text-[11px] font-mono text-sid-400">
              {prepProgress?.percent ? `${prepProgress.percent}%` : 'Processing...'}
            </span>
            <button
              onClick={() => {
                window.electronAPI?.media.cancelTransmux(currentVideo.id).catch(() => {})
                setIsPreparing(false)
                closePlayer()
              }}
              className="px-3 py-1 rounded-lg bg-sid-800 hover:bg-sid-700 text-sid-200 text-xs transition-colors"
            >
              Cancel (Esc)
            </button>
          </div>
        </div>
      )}

      {/* Playback Error */}
      {playError && !isPreparing && (
        <div className="absolute inset-0 bg-black/85 flex flex-col items-center justify-center p-6 text-center z-40">
          <AlertTriangle className="w-12 h-12 text-amber-500 mb-3" />
          <h3 className="text-base font-semibold text-white mb-2">Video Playback Issue</h3>
          <p className="text-xs text-sid-400 max-w-md mb-6 leading-relaxed">{playError}</p>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              onClick={() => handleForceRemux()}
              className="flex items-center gap-2 px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-zinc-950 text-xs font-semibold transition-colors shadow-lg"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Convert to Compatible MP4</span>
            </button>
            <button
              onClick={() => window.electronAPI?.dialogs.showItemInFolder(currentVideo.id)}
              className="px-4 py-2 rounded-lg bg-sid-800 hover:bg-sid-700 text-sid-200 text-xs font-medium transition-colors"
            >
              Open in Explorer
            </button>
            <button
              onClick={closePlayer}
              className="px-4 py-2 rounded-lg bg-sid-900 hover:bg-sid-800 border border-white/10 text-white text-xs font-medium transition-colors"
            >
              Back to Library
            </button>
          </div>
        </div>
      )}

      {contextMenuPos && (
        <ContextMenu
          x={contextMenuPos.x}
          y={contextMenuPos.y}
          onClose={() => setContextMenuPos(null)}
        />
      )}

      {showInfoModal && <VideoInfoModal />}
    </div>
  )
}
