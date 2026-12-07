import React, { useState } from 'react'
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  RotateCcw,
  RotateCw,
  Volume2,
  Volume1,
  VolumeX,
  Maximize,
  Minimize,
  PictureInPicture,
  Subtitles,
  Layers,
  Repeat,
  Camera,
  Info,
  Plus,
  Headphones,
  Bookmark as BookmarkIcon,
  Pin,
  List
} from 'lucide-react'
import {
  usePlayerStore,
  togglePlay,
  seek,
  seekRelative,
  setVolume,
  toggleMute,
  setPlaybackRate,
  setAspectRatio,
  toggleFullscreen,
  togglePiP,
  toggleABRepeatPoint,
  selectSubtitleTrack,
  addCustomSubtitleTrack,
  adjustSubtitleDelay,
  captureScreenshot,
  toggleInfoModal,
  playNext,
  playPrev,
  setZoom,
  resetZoomPan,
  setAudioTrack,
  setAudioDelay,
  toggleAudioNormalization,
  addBookmarkAtCurrentTime,
  toggleAlwaysOnTop
} from '../../stores/usePlayerStore'
import { SeekBar } from './SeekBar'
import { formatDuration } from '../../utils/formatters'
import { AspectRatioMode } from '@shared/types'

export const Controls: React.FC = () => {
  const {
    currentVideo,
    isPlaying,
    currentTime,
    duration,
    volume,
    isMuted,
    playbackRate,
    isFullscreen,
    aspectRatio,
    zoom,
    abRepeat,
    subtitles,
    activeSubtitleId,
    subtitleDelay,
    audioTracks,
    activeAudioTrackId,
    audioDelay,
    normalizeAudio,
    isAlwaysOnTop,
    queue
  } = usePlayerStore()

  const [showTimeRemaining, setShowTimeRemaining] = useState(false)
  const [speedMenuOpen, setSpeedMenuOpen] = useState(false)
  const [subMenuOpen, setSubMenuOpen] = useState(false)
  const [audioMenuOpen, setAudioMenuOpen] = useState(false)
  const [aspectMenuOpen, setAspectMenuOpen] = useState(false)
  const [zoomMenuOpen, setZoomMenuOpen] = useState(false)
  const [chapterMenuOpen, setChapterMenuOpen] = useState(false)

  const closeAllMenus = () => {
    setSpeedMenuOpen(false)
    setSubMenuOpen(false)
    setAudioMenuOpen(false)
    setAspectMenuOpen(false)
    setZoomMenuOpen(false)
    setChapterMenuOpen(false)
  }

  const hasNext = queue.length > 1
  const hasPrev = queue.length > 1
  const chapters = currentVideo?.chapters || []

  const speedOptions = [0.25, 0.5, 0.75, 1.0, 1.25, 1.5, 1.75, 2.0]
  const aspectOptions: AspectRatioMode[] = ['original', '16:9', '4:3', '21:9', 'fill', 'stretch']

  const handleOpenExternalSubtitle = async () => {
    if (!window.electronAPI) return
    const subPath = await window.electronAPI.dialogs.openSubtitleDialog()
    if (subPath) {
      addCustomSubtitleTrack(subPath)
    }
  }

  return (
    <div
      onClick={(e) => e.stopPropagation()}
      className="w-full bg-gradient-to-t from-black/95 via-black/80 to-transparent pt-8 pb-3 px-3 md:px-4 flex flex-col gap-2 transition-opacity duration-300 z-30 select-none"
    >
      <SeekBar />

      <div className="flex items-center justify-between gap-2 text-xs text-sid-300">
        {/* Left: Playback & Volume & Time */}
        <div className="flex items-center gap-1 md:gap-2 min-w-0">
          <button
            onClick={playPrev}
            disabled={!hasPrev}
            aria-label="Previous video"
            className={`p-1.5 rounded-lg transition-colors ${
              hasPrev ? 'hover:bg-white/10 hover:text-white' : 'opacity-30 cursor-not-allowed'
            }`}
            title="Previous (Ctrl+←)"
          >
            <SkipBack className="w-4 h-4" />
          </button>

          <button
            onClick={() => seekRelative(-5)}
            aria-label="Rewind 5 seconds"
            className="p-1.5 rounded-lg hover:bg-white/10 hover:text-white transition-colors"
            title="Rewind 5s (←)"
          >
            <RotateCcw className="w-4 h-4" />
          </button>

          <button
            onClick={togglePlay}
            aria-label={isPlaying ? 'Pause' : 'Play'}
            className="w-9 h-9 rounded-full bg-amber-500 hover:bg-amber-400 text-zinc-950 flex items-center justify-center shadow-lg transition-all transform hover:scale-105 shrink-0"
            title={isPlaying ? 'Pause (Space)' : 'Play (Space)'}
          >
            {isPlaying ? (
              <Pause className="w-4 h-4 fill-current" />
            ) : (
              <Play className="w-4 h-4 fill-current ml-0.5" />
            )}
          </button>

          <button
            onClick={() => seekRelative(5)}
            aria-label="Forward 5 seconds"
            className="p-1.5 rounded-lg hover:bg-white/10 hover:text-white transition-colors"
            title="Forward 5s (→)"
          >
            <RotateCw className="w-4 h-4" />
          </button>

          <button
            onClick={playNext}
            disabled={!hasNext}
            aria-label="Next video"
            className={`p-1.5 rounded-lg transition-colors ${
              hasNext ? 'hover:bg-white/10 hover:text-white' : 'opacity-30 cursor-not-allowed'
            }`}
            title="Next (Ctrl+→)"
          >
            <SkipForward className="w-4 h-4" />
          </button>

          <div className="flex items-center gap-1.5 group ml-1">
            <button
              onClick={toggleMute}
              aria-label={isMuted ? 'Unmute' : 'Mute'}
              className="p-1.5 rounded-lg hover:bg-white/10 hover:text-white transition-colors"
              title="Mute (M)"
            >
              {isMuted || volume === 0 ? (
                <VolumeX className="w-4 h-4 text-rose-400" />
              ) : volume < 50 ? (
                <Volume1 className="w-4 h-4" />
              ) : (
                <Volume2 className="w-4 h-4" />
              )}
            </button>

            <div className="w-0 group-hover:w-20 overflow-hidden transition-all duration-200 flex items-center">
              <input
                type="range"
                min="0"
                max="100"
                aria-label="Volume"
                value={isMuted ? 0 : volume}
                onChange={(e) => setVolume(Number(e.target.value))}
                className="w-20 h-1 bg-white/20 rounded cursor-pointer accent-amber-500"
              />
            </div>
          </div>

          <div
            onClick={() => setShowTimeRemaining(!showTimeRemaining)}
            className="ml-1 font-mono text-[11px] text-sid-400 hover:text-sid-200 cursor-pointer transition-colors whitespace-nowrap"
            title="Click to toggle remaining time"
          >
            {showTimeRemaining ? (
              <span>-{formatDuration(Math.max(0, duration - currentTime), duration)}</span>
            ) : (
              <span>
                {formatDuration(currentTime, duration)} / {formatDuration(duration, duration)}
              </span>
            )}
          </div>
        </div>

        {/* Right: Chapters, A-B, Subtitles, Audio, Speed, Aspect, Zoom, Bookmark, Snapshot, Stats, Pin, PiP, Fullscreen */}
        <div className="flex items-center gap-1">
          {chapters.length > 0 && (
            <div className="relative">
              <button
                onClick={() => {
                  const next = !chapterMenuOpen
                  closeAllMenus()
                  setChapterMenuOpen(next)
                }}
                aria-label="Chapters"
                className={`p-1.5 rounded-lg transition-colors ${
                  chapterMenuOpen ? 'text-amber-400 bg-white/10' : 'hover:bg-white/10 hover:text-white'
                }`}
                title="Chapters"
              >
                <List className="w-4 h-4" />
              </button>

              {chapterMenuOpen && (
                <div className="absolute right-0 bottom-full mb-2 w-64 max-h-64 overflow-y-auto glass-dropdown rounded-xl p-2 z-50 text-xs shadow-2xl border border-white/10">
                  <div className="px-2 py-1 text-sid-400 font-semibold text-[11px] border-b border-white/[0.06] mb-1">
                    Chapters ({chapters.length})
                  </div>
                  {chapters.map((ch) => {
                    const active = currentTime >= ch.startTime && currentTime < ch.endTime
                    return (
                      <button
                        key={ch.id}
                        onClick={() => {
                          seek(ch.startTime)
                          setChapterMenuOpen(false)
                        }}
                        className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-left transition-colors ${
                          active ? 'bg-amber-500 text-zinc-950 font-semibold' : 'hover:bg-white/10 text-sid-300'
                        }`}
                      >
                        <span className="truncate pr-2">{ch.title}</span>
                        <span className={`font-mono text-[10px] shrink-0 ${active ? 'text-zinc-950' : 'text-sid-400'}`}>
                          {formatDuration(ch.startTime, duration)}
                        </span>
                      </button>
                    )
                  })}
                </div>
              )}
            </div>
          )}

          <button
            onClick={toggleABRepeatPoint}
            aria-label="A-B repeat loop"
            className={`p-1.5 rounded-lg transition-all ${
              abRepeat.enabled
                ? 'bg-amber-500/20 text-amber-400 border border-amber-500/40'
                : 'hover:bg-white/10 hover:text-white'
            }`}
            title="A-B Repeat (R)"
          >
            <Repeat className="w-4 h-4" />
          </button>

          {/* Subtitles Menu */}
          <div className="relative">
            <button
              onClick={() => {
                const next = !subMenuOpen
                closeAllMenus()
                setSubMenuOpen(next)
              }}
              aria-label="Subtitles menu"
              className={`p-1.5 rounded-lg transition-colors ${
                activeSubtitleId ? 'text-amber-400 bg-amber-500/12' : 'hover:bg-white/10 hover:text-white'
              }`}
              title="Subtitles (C)"
            >
              <Subtitles className="w-4 h-4" />
            </button>

            {subMenuOpen && (
              <div className="absolute right-0 bottom-full mb-2 w-60 glass-dropdown rounded-xl p-2 z-50 text-xs shadow-2xl border border-white/10">
                <div className="flex items-center justify-between px-2 py-1 text-sid-400 font-semibold text-[11px] border-b border-white/[0.06] mb-1">
                  <span>Subtitles</span>
                  {activeSubtitleId && (
                    <div className="flex items-center gap-1 font-mono text-[10px]">
                      <button
                        onClick={() => adjustSubtitleDelay(-0.1)}
                        className="px-1 py-0.5 rounded bg-sid-800 hover:bg-sid-700"
                        title="Delay -100ms (Z)"
                      >
                        -0.1s
                      </button>
                      <span className="text-white">{subtitleDelay >= 0 ? `+${subtitleDelay}` : subtitleDelay}s</span>
                      <button
                        onClick={() => adjustSubtitleDelay(0.1)}
                        className="px-1 py-0.5 rounded bg-sid-800 hover:bg-sid-700"
                        title="Delay +100ms (X)"
                      >
                        +0.1s
                      </button>
                    </div>
                  )}
                </div>

                <button
                  onClick={() => {
                    selectSubtitleTrack(null)
                    setSubMenuOpen(false)
                  }}
                  className={`w-full text-left px-2.5 py-1.5 rounded-lg transition-colors ${
                    activeSubtitleId === null ? 'bg-amber-500 text-zinc-950 font-semibold' : 'hover:bg-white/10 text-sid-300'
                  }`}
                >
                  Off
                </button>

                {subtitles.map((track) => (
                  <button
                    key={track.id}
                    onClick={() => {
                      selectSubtitleTrack(track.id)
                      setSubMenuOpen(false)
                    }}
                    className={`w-full text-left px-2.5 py-1.5 rounded-lg truncate transition-colors ${
                      activeSubtitleId === track.id ? 'bg-amber-500 text-zinc-950 font-semibold' : 'hover:bg-white/10 text-sid-300'
                    }`}
                  >
                    {track.label}
                  </button>
                ))}

                <div className="h-px bg-white/[0.08] my-1" />

                <button
                  onClick={() => {
                    handleOpenExternalSubtitle()
                    setSubMenuOpen(false)
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-amber-500/20 text-amber-400 hover:text-amber-300 transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Load Subtitle File...</span>
                </button>
              </div>
            )}
          </div>

          {/* Audio Tracks, Audio Delay & Loudness Normalizer */}
          <div className="relative">
            <button
              onClick={() => {
                const next = !audioMenuOpen
                closeAllMenus()
                setAudioMenuOpen(next)
              }}
              aria-label="Audio tracks and processing"
              className={`p-1.5 rounded-lg hover:bg-white/10 transition-colors ${
                audioMenuOpen ? 'text-amber-400 bg-white/10' : 'text-sid-300 hover:text-white'
              }`}
              title="Audio Tracks, Delay & Loudness"
            >
              <Headphones className="w-4 h-4" />
            </button>

            {audioMenuOpen && (
              <div className="absolute right-0 bottom-full mb-2 w-60 glass-dropdown rounded-xl p-2 z-50 text-xs shadow-2xl border border-white/10">
                <div className="px-2 py-1 text-sid-400 font-semibold text-[11px]">Audio Tracks</div>

                {audioTracks.length === 0 ? (
                  <div className="px-2.5 py-1 text-sid-500 text-[11px]">Default Track</div>
                ) : (
                  audioTracks.map((t) => (
                    <button
                      key={t.id}
                      onClick={() => {
                        setAudioTrack(t.id)
                        setAudioMenuOpen(false)
                      }}
                      className={`w-full text-left px-2.5 py-1.5 rounded-lg truncate transition-colors ${
                        activeAudioTrackId === t.id
                          ? 'bg-amber-500 text-zinc-950 font-semibold'
                          : 'hover:bg-white/10 text-sid-300'
                      }`}
                    >
                      {t.title || `${t.language.toUpperCase()} (${t.codec || 'Audio'})`}
                    </button>
                  ))
                )}

                <div className="h-px bg-white/[0.08] my-1.5" />

                <div className="px-2.5 py-1 space-y-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-sid-400">Audio Delay</span>
                    <span className="font-mono text-amber-400">+{Math.round(audioDelay * 1000)} ms</span>
                  </div>
                  <input
                    type="range"
                    min="0"
                    max="2"
                    step="0.05"
                    value={audioDelay}
                    onChange={(e) => setAudioDelay(parseFloat(e.target.value))}
                    className="w-full h-1 bg-white/20 rounded cursor-pointer accent-amber-500"
                  />
                </div>

                <div className="h-px bg-white/[0.08] my-1.5" />

                <button
                  onClick={() => toggleAudioNormalization()}
                  className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg transition-colors ${
                    normalizeAudio ? 'bg-emerald-600/30 text-emerald-300' : 'hover:bg-white/10 text-sid-300'
                  }`}
                  title="Web Audio DynamicsCompressor to level quiet dialogue and loud peaks"
                >
                  <span className="font-medium">Loudness Compressor</span>
                  <span className="text-[10px] uppercase font-mono px-1.5 py-0.5 rounded bg-white/10">
                    {normalizeAudio ? 'ON' : 'OFF'}
                  </span>
                </button>
              </div>
            )}
          </div>

          {/* Playback Speed */}
          <div className="relative">
            <button
              onClick={() => {
                const next = !speedMenuOpen
                closeAllMenus()
                setSpeedMenuOpen(next)
              }}
              aria-label="Playback speed"
              className="px-2 py-1 rounded-lg hover:bg-white/10 hover:text-white font-mono text-[11px] font-medium transition-colors"
              title="Playback Speed ([ / ])"
            >
              {playbackRate}x
            </button>

            {speedMenuOpen && (
              <div className="absolute right-0 bottom-full mb-2 w-36 glass-dropdown rounded-xl p-1.5 z-50 text-xs shadow-2xl border border-white/10">
                <div className="px-2 py-1 text-sid-400 text-[11px] font-semibold">Speed</div>
                <div className="grid grid-cols-2 gap-1">
                  {speedOptions.map((s) => (
                    <button
                      key={s}
                      onClick={() => {
                        setPlaybackRate(s)
                        setSpeedMenuOpen(false)
                      }}
                      className={`py-1 rounded text-center font-mono text-[11px] transition-colors ${
                        playbackRate === s
                          ? 'bg-amber-500 text-zinc-950 font-semibold'
                          : 'bg-sid-800 text-sid-400 hover:text-white hover:bg-sid-700'
                      }`}
                    >
                      {s}x
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Aspect Ratio */}
          <div className="relative">
            <button
              onClick={() => {
                const next = !aspectMenuOpen
                closeAllMenus()
                setAspectMenuOpen(next)
              }}
              aria-label="Aspect ratio"
              className="p-1.5 rounded-lg hover:bg-white/10 hover:text-white transition-colors"
              title="Aspect Ratio"
            >
              <Layers className="w-4 h-4" />
            </button>

            {aspectMenuOpen && (
              <div className="absolute right-0 bottom-full mb-2 w-36 glass-dropdown rounded-xl p-1.5 z-50 text-xs shadow-2xl border border-white/10">
                <div className="px-2 py-1 text-sid-400 text-[11px] font-semibold">Aspect Ratio</div>
                <div className="flex flex-col gap-0.5">
                  {aspectOptions.map((m) => (
                    <button
                      key={m}
                      onClick={() => {
                        setAspectRatio(m)
                        setAspectMenuOpen(false)
                      }}
                      className={`px-2 py-1 rounded text-left uppercase font-mono text-[11px] transition-colors ${
                        aspectRatio === m
                          ? 'bg-amber-500 text-zinc-950 font-semibold'
                          : 'hover:bg-white/10 text-sid-400 hover:text-white'
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Zoom & Pan */}
          <div className="relative hidden sm:block">
            <button
              onClick={() => {
                const next = !zoomMenuOpen
                closeAllMenus()
                setZoomMenuOpen(next)
              }}
              aria-label="Zoom scale"
              className={`px-2 py-1 rounded-lg hover:bg-white/10 hover:text-white font-mono text-[11px] font-medium transition-colors ${
                zoom !== 1.0 ? 'text-amber-400' : ''
              }`}
              title="Zoom Video (50% - 200%)"
            >
              {Math.round(zoom * 100)}%
            </button>

            {zoomMenuOpen && (
              <div className="absolute right-0 bottom-full mb-2 w-48 glass-dropdown rounded-xl p-2.5 z-50 text-xs shadow-2xl border border-white/10">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-sid-400 font-semibold text-[11px]">Zoom Scale</span>
                  <button onClick={resetZoomPan} className="text-[10px] text-amber-400 hover:underline">
                    Reset
                  </button>
                </div>
                <input
                  type="range"
                  min="0.5"
                  max="2.0"
                  step="0.05"
                  value={zoom}
                  onChange={(e) => setZoom(parseFloat(e.target.value))}
                  className="w-full h-1 bg-white/20 rounded cursor-pointer accent-amber-500"
                />
                <div className="flex justify-between text-[10px] text-sid-500 font-mono mt-1">
                  <span>50%</span>
                  <span>100%</span>
                  <span>200%</span>
                </div>
              </div>
            )}
          </div>

          <button
            onClick={() => addBookmarkAtCurrentTime()}
            aria-label="Add bookmark"
            className="p-1.5 rounded-lg hover:bg-white/10 hover:text-white transition-colors"
            title="Add Bookmark at Current Time (B)"
          >
            <BookmarkIcon className="w-4 h-4 text-amber-400" />
          </button>

          <button
            onClick={captureScreenshot}
            aria-label="Capture screenshot"
            className="p-1.5 rounded-lg hover:bg-white/10 hover:text-white transition-colors hidden sm:inline-flex"
            title="Snapshot (Alt+S)"
          >
            <Camera className="w-4 h-4 text-emerald-400" />
          </button>

          <button
            onClick={toggleInfoModal}
            aria-label="Media diagnostics"
            className="p-1.5 rounded-lg hover:bg-white/10 hover:text-white transition-colors"
            title="Media Diagnostics (I)"
          >
            <Info className="w-4 h-4 text-sid-300" />
          </button>

          <button
            onClick={toggleAlwaysOnTop}
            aria-label="Always on top"
            className={`p-1.5 rounded-lg hover:bg-white/10 transition-colors hidden md:inline-flex ${
              isAlwaysOnTop ? 'text-amber-400 bg-white/10' : 'hover:text-white text-sid-400'
            }`}
            title="Pin / Always on Top"
          >
            <Pin className="w-4 h-4" />
          </button>

          <button
            onClick={togglePiP}
            aria-label="Picture in picture"
            className="p-1.5 rounded-lg hover:bg-white/10 hover:text-white transition-colors hidden sm:inline-flex"
            title="Picture-in-Picture (P)"
          >
            <PictureInPicture className="w-4 h-4 text-sid-300" />
          </button>

          <button
            onClick={toggleFullscreen}
            aria-label="Fullscreen"
            className="p-1.5 rounded-lg hover:bg-white/10 hover:text-white transition-colors ml-0.5"
            title="Fullscreen (F)"
          >
            {isFullscreen ? <Minimize className="w-4 h-4" /> : <Maximize className="w-4 h-4" />}
          </button>
        </div>
      </div>
    </div>
  )
}
