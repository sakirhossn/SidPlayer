import React, { useState, useEffect } from 'react'
import { X, Info, HardDrive, Cpu, Volume2, Film, Bookmark as BookmarkIcon, Trash2, List } from 'lucide-react'
import { usePlayerStore, toggleInfoModal, seek, removeBookmark } from '../../stores/usePlayerStore'
import { formatDuration, formatFileSize, formatBitrate } from '../../utils/formatters'
import { MediaDiagnostics } from '../../../shared/types'

export const VideoInfoModal: React.FC = () => {
  const { currentVideo, videoElement, currentTime, bufferedEnd, playbackRate, playbackMode } = usePlayerStore()
  const [droppedFrames, setDroppedFrames] = useState(0)
  const [totalFrames, setTotalFrames] = useState(0)
  const [diagnostics, setDiagnostics] = useState<MediaDiagnostics | null>(null)

  useEffect(() => {
    window.electronAPI?.app?.getDiagnostics().then(setDiagnostics).catch(() => {})
    const interval = setInterval(() => {
      if (videoElement && (videoElement as any).getVideoPlaybackQuality) {
        const quality = (videoElement as any).getVideoPlaybackQuality()
        setDroppedFrames(quality.droppedVideoFrames || 0)
        setTotalFrames(quality.totalVideoFrames || 0)
      }
    }, 1000)

    return () => clearInterval(interval)
  }, [videoElement])

  if (!currentVideo) return null

  const bufferAhead = Math.max(0, Math.round((bufferedEnd - currentTime) * 10) / 10)

  return (
    <div
      onClick={toggleInfoModal}
      className="fixed inset-0 bg-black/65 backdrop-blur-sm z-50 flex items-center justify-center p-4 animate-fade-in"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl bg-sid-900 border border-white/10 rounded-2xl shadow-2xl overflow-hidden p-6 text-xs text-sid-300 select-none animate-scale-in"
      >
        <div className="flex items-center justify-between pb-4 border-b border-white/[0.08] mb-4">
          <div className="flex items-center gap-2">
            <Info className="w-4 h-4 text-amber-400" />
            <span className="text-sm font-semibold text-white">Media Technical Diagnostics</span>
          </div>
          <button
            onClick={toggleInfoModal}
            aria-label="Close media diagnostics"
            className="p-1 rounded-lg text-sid-400 hover:text-white hover:bg-white/10 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-4 max-h-[70vh] overflow-y-auto pr-1">
          <div className="bg-sid-950/60 p-3 rounded-xl border border-white/[0.05]">
            <div className="flex items-center gap-2 text-sid-200 font-medium mb-2">
              <HardDrive className="w-3.5 h-3.5 text-amber-400" />
              <span>File Details</span>
            </div>
            <div className="grid grid-cols-2 gap-2 text-[11px]">
              <div>
                <span className="text-sid-500">Name: </span>
                <span className="text-white truncate block font-mono">{currentVideo.filename}</span>
              </div>
              <div>
                <span className="text-sid-500">Container: </span>
                <span className="text-white uppercase font-mono">{currentVideo.format}</span>
              </div>
              <div>
                <span className="text-sid-500">Size: </span>
                <span className="text-white font-mono">{formatFileSize(currentVideo.size)}</span>
              </div>
              <div>
                <span className="text-sid-500">Duration: </span>
                <span className="text-white font-mono">{formatDuration(currentVideo.duration)}</span>
              </div>
              <div className="col-span-2 truncate">
                <span className="text-sid-500">Path: </span>
                <span className="text-sid-400 truncate block font-mono">{currentVideo.path}</span>
              </div>
            </div>
          </div>

          <div className="bg-sid-950/60 p-3 rounded-xl border border-white/[0.05]">
            <div className="flex items-center gap-2 text-sid-200 font-medium mb-2">
              <Film className="w-3.5 h-3.5 text-amber-400" />
              <span>Video Stream</span>
            </div>
            <div className="grid grid-cols-2 gap-2 text-[11px]">
              <div>
                <span className="text-sid-500">Resolution: </span>
                <span className="text-white font-mono">{currentVideo.width} × {currentVideo.height}</span>
              </div>
              <div>
                <span className="text-sid-500">Codec: </span>
                <span className="text-white uppercase font-mono">{currentVideo.videoCodec}</span>
              </div>
              <div>
                <span className="text-sid-500">Frame Rate: </span>
                <span className="text-white font-mono">{currentVideo.fps} FPS</span>
              </div>
              <div>
                <span className="text-sid-500">Bitrate: </span>
                <span className="text-white font-mono">{formatBitrate(currentVideo.bitrate)}</span>
              </div>
            </div>
          </div>

          <div className="bg-sid-950/60 p-3 rounded-xl border border-white/[0.05]">
            <div className="flex items-center gap-2 text-sid-200 font-medium mb-2">
              <Volume2 className="w-3.5 h-3.5 text-emerald-400" />
              <span>Audio Stream</span>
            </div>
            <div className="grid grid-cols-2 gap-2 text-[11px]">
              <div>
                <span className="text-sid-500">Codec: </span>
                <span className="text-white uppercase font-mono">{currentVideo.audioCodec}</span>
              </div>
              <div>
                <span className="text-sid-500">Channels: </span>
                <span className="text-white font-mono">
                  {currentVideo.audioTracks?.[0]?.channels ? `${currentVideo.audioTracks[0].channels} Channels` : 'Stereo'}
                </span>
              </div>
              <div>
                <span className="text-sid-500">Sample Rate: </span>
                <span className="text-white font-mono">
                  {currentVideo.audioTracks?.[0]?.sampleRate ? `${currentVideo.audioTracks[0].sampleRate} Hz` : '44.1 kHz'}
                </span>
              </div>
              <div>
                <span className="text-sid-500">Tracks: </span>
                <span className="text-white font-mono">{currentVideo.audioTracks?.length || 1} available</span>
              </div>
            </div>
          </div>

          <div className="bg-sid-950/60 p-3 rounded-xl border border-white/[0.05]">
            <div className="flex items-center gap-2 text-sid-200 font-medium mb-2">
              <Cpu className="w-3.5 h-3.5 text-amber-400" />
              <span>Real-Time Engine Diagnostics</span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-[11px]">
              <div>
                <span className="text-sid-500">Pipeline: </span>
                <span className="text-amber-400 font-mono uppercase">{playbackMode}</span>
              </div>
              <div>
                <span className="text-sid-500">Buffer Ahead: </span>
                <span className="text-emerald-400 font-mono font-semibold">{bufferAhead}s</span>
              </div>
              <div>
                <span className="text-sid-500">Dropped Frames: </span>
                <span className="text-white font-mono">{droppedFrames} / {totalFrames}</span>
              </div>
              <div>
                <span className="text-sid-500">Speed: </span>
                <span className="text-white font-mono">{playbackRate}x</span>
              </div>
              <div>
                <span className="text-sid-500">FFmpeg: </span>
                <span className={`font-mono ${diagnostics?.ffmpeg.available ? 'text-emerald-400' : 'text-rose-400'}`}>
                  {diagnostics ? (diagnostics.ffmpeg.available ? diagnostics.ffmpeg.provenance : 'missing') : '...'}
                </span>
              </div>
              <div>
                <span className="text-sid-500">FFprobe: </span>
                <span className={`font-mono ${diagnostics?.ffprobe.available ? 'text-emerald-400' : 'text-rose-400'}`}>
                  {diagnostics ? (diagnostics.ffprobe.available ? diagnostics.ffprobe.provenance : 'missing') : '...'}
                </span>
              </div>
            </div>
          </div>

          {currentVideo.chapters && currentVideo.chapters.length > 0 && (
            <div className="bg-sid-950/60 p-3 rounded-xl border border-white/[0.05]">
              <div className="flex items-center gap-2 text-sid-200 font-medium mb-2">
                <List className="w-3.5 h-3.5 text-amber-400" />
                <span>Chapters ({currentVideo.chapters.length})</span>
              </div>
              <div className="space-y-1 max-h-36 overflow-y-auto">
                {currentVideo.chapters.map((ch) => (
                  <button
                    key={ch.id}
                    onClick={() => {
                      seek(ch.startTime)
                      toggleInfoModal()
                    }}
                    className="w-full flex items-center justify-between p-2 rounded-lg bg-white/[0.03] hover:bg-amber-500/15 text-left transition-colors"
                  >
                    <span className="text-white truncate">{ch.title}</span>
                    <span className="font-mono text-amber-400 text-[10px] shrink-0 ml-2">
                      {formatDuration(ch.startTime, currentVideo.duration)}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="bg-sid-950/60 p-3 rounded-xl border border-white/[0.05]">
            <div className="flex items-center gap-2 text-sid-200 font-medium mb-2">
              <BookmarkIcon className="w-3.5 h-3.5 text-amber-400" />
              <span>Bookmarks ({currentVideo.bookmarks?.length || 0})</span>
            </div>
            {(!currentVideo.bookmarks || currentVideo.bookmarks.length === 0) ? (
              <p className="text-[11px] text-sid-500 italic">No bookmarks saved yet. Press 'B' during playback to bookmark.</p>
            ) : (
              <div className="space-y-1.5 max-h-40 overflow-y-auto">
                {currentVideo.bookmarks.map((bm) => (
                  <div
                    key={bm.id}
                    className="flex items-center justify-between p-2 rounded-lg bg-white/[0.03] hover:bg-white/[0.06] transition-colors"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-mono text-amber-400 font-semibold">{formatDuration(bm.time, currentVideo.duration)}</span>
                      <span className="text-white truncate">{bm.title || 'Timestamp Bookmark'}</span>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        onClick={() => {
                          seek(bm.time)
                          toggleInfoModal()
                        }}
                        className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-400 hover:bg-amber-500 hover:text-zinc-950 font-medium transition-colors"
                      >
                        Jump
                      </button>
                      <button
                        onClick={() => removeBookmark(bm.id)}
                        aria-label="Delete bookmark"
                        className="p-1 rounded text-rose-400 hover:bg-rose-500/20 transition-colors"
                        title="Delete Bookmark"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="pt-4 mt-4 border-t border-white/[0.08] flex items-center justify-between text-[11px] text-sid-500">
          <span>Press <kbd className="bg-sid-800 text-sid-300 px-1 py-0.5 rounded font-mono">I</kbd> or <kbd className="bg-sid-800 text-sid-300 px-1 py-0.5 rounded font-mono">Esc</kbd> to close</span>
          <button
            onClick={toggleInfoModal}
            className="px-3 py-1 rounded-lg bg-amber-500 hover:bg-amber-400 text-zinc-950 font-semibold transition-colors"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  )
}
