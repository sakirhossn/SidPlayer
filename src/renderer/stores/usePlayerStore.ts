import { useState, useEffect } from 'react'
import {
  VideoItem,
  SubtitleTrack,
  SubtitleCue,
  AudioTrack,
  AspectRatioMode,
  VideoFilters,
  ABRepeat,
  VideoPreferences
} from '../../shared/types'
import { showToast } from './useToastStore'
import { loadLibrary } from './useLibraryStore'
import { getSettingsSnapshot } from './useSettingsStore'

export interface PlayerState {
  currentVideo: VideoItem | null
  activePlayPath: string | null
  streamRevision: number
  playbackMode: 'direct' | 'remux' | 'transcode'
  isPlaying: boolean
  currentTime: number
  duration: number
  bufferedEnd: number
  volume: number
  isMuted: boolean
  playbackRate: number
  isFullscreen: boolean
  isPiP: boolean
  isAlwaysOnTop: boolean
  aspectRatio: AspectRatioMode
  zoom: number
  panX: number
  panY: number
  filters: VideoFilters
  normalizeAudio: boolean
  audioDelay: number // in seconds (0 to 5.0)
  abRepeat: ABRepeat
  subtitles: SubtitleTrack[]
  activeSubtitleId: string | null
  subtitleCues: SubtitleCue[]
  activeCueText: string
  subtitleDelay: number // in seconds
  audioTracks: AudioTrack[]
  activeAudioTrackId: number
  queue: VideoItem[]
  queueIndex: number
  shuffle: boolean
  repeatMode: 'none' | 'one' | 'all'
  showInfoModal: boolean
  resumePrompt: { show: boolean; position: number } | null
  upNextCountdown: number | null
  doubleClickFeedback: { side: 'left' | 'right'; label: string; key: number } | null
  volumeHUD: { show: boolean; volume: number; isMuted: boolean } | null
  filmstripUrls: string[]
  videoElement: HTMLVideoElement | null
}

const initialPlayerState: PlayerState = {
  currentVideo: null,
  activePlayPath: null,
  streamRevision: 0,
  playbackMode: 'direct',
  isPlaying: false,
  currentTime: 0,
  duration: 0,
  bufferedEnd: 0,
  volume: 80,
  isMuted: false,
  playbackRate: 1.0,
  isFullscreen: false,
  isPiP: false,
  isAlwaysOnTop: false,
  aspectRatio: 'original',
  zoom: 1.0,
  panX: 0,
  panY: 0,
  filters: {
    brightness: 100,
    contrast: 100,
    saturation: 100,
    gamma: 100,
    deinterlace: false
  },
  normalizeAudio: false,
  audioDelay: 0,
  abRepeat: {
    start: null,
    end: null,
    enabled: false
  },
  subtitles: [],
  activeSubtitleId: null,
  subtitleCues: [],
  activeCueText: '',
  subtitleDelay: 0,
  audioTracks: [],
  activeAudioTrackId: 0,
  queue: [],
  queueIndex: 0,
  shuffle: false,
  repeatMode: 'none',
  showInfoModal: false,
  resumePrompt: null,
  upNextCountdown: null,
  doubleClickFeedback: null,
  volumeHUD: null,
  filmstripUrls: [],
  videoElement: null
}

let playerState: PlayerState = { ...initialPlayerState }
let playerListeners: Array<(state: PlayerState) => void> = []
let volumeHUDTimeout: NodeJS.Timeout | null = null
let upNextInterval: NodeJS.Timeout | null = null
let activeAudioSwitchSeq = 0

function notify() {
  playerListeners.forEach((l) => l({ ...playerState }))
}

let audioCtx: AudioContext | null = null
let sourceNode: MediaElementAudioSourceNode | null = null
let sourceElementRef: HTMLVideoElement | null = null
let compressorNode: DynamicsCompressorNode | null = null
let delayNode: DelayNode | null = null

export function applyAudioGraph(el: HTMLVideoElement | null, normalize: boolean, delaySeconds: number) {
  if (!el) return
  try {
    const needsGraph = normalize || delaySeconds > 0
    if (!needsGraph && !sourceNode) return

    const AudioCtxClass = window.AudioContext || (window as any).webkitAudioContext
    if (!AudioCtxClass) return

    if (!audioCtx) {
      audioCtx = new AudioCtxClass()
    }
    if (audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {})
    }
    if (!sourceNode || sourceElementRef !== el) {
      sourceNode = audioCtx.createMediaElementSource(el)
      sourceElementRef = el
    }
    if (!delayNode) {
      delayNode = audioCtx.createDelay(5.0)
    }
    delayNode.delayTime.setValueAtTime(Math.max(0, Math.min(5.0, delaySeconds)), audioCtx.currentTime)

    if (!compressorNode) {
      compressorNode = audioCtx.createDynamicsCompressor()
      compressorNode.threshold.setValueAtTime(-24, audioCtx.currentTime)
      compressorNode.knee.setValueAtTime(30, audioCtx.currentTime)
      compressorNode.ratio.setValueAtTime(12, audioCtx.currentTime)
      compressorNode.attack.setValueAtTime(0.003, audioCtx.currentTime)
      compressorNode.release.setValueAtTime(0.25, audioCtx.currentTime)
    }

    sourceNode.disconnect()
    delayNode.disconnect()
    compressorNode.disconnect()

    if (normalize && delaySeconds > 0) {
      sourceNode.connect(delayNode)
      delayNode.connect(compressorNode)
      compressorNode.connect(audioCtx.destination)
    } else if (normalize) {
      sourceNode.connect(compressorNode)
      compressorNode.connect(audioCtx.destination)
    } else if (delaySeconds > 0) {
      sourceNode.connect(delayNode)
      delayNode.connect(audioCtx.destination)
    } else {
      sourceNode.connect(audioCtx.destination)
    }
  } catch (err) {
    console.warn('Audio processing graph error:', err)
  }
}

export function applyAudioNormalization(el: HTMLVideoElement | null, enable: boolean) {
  applyAudioGraph(el, enable, playerState.audioDelay)
}

function syncMediaSession(video: VideoItem | null) {
  if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return
  try {
    if (!video) {
      navigator.mediaSession.metadata = null
      navigator.mediaSession.playbackState = 'none'
      return
    }
    if (typeof MediaMetadata !== 'undefined') {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: video.title,
        artist: 'SidPlayer',
        album: video.folder || 'Local Media'
      })
    }
    navigator.mediaSession.setActionHandler('play', () => {
      const el = playerState.videoElement
      if (el?.paused) togglePlay()
    })
    navigator.mediaSession.setActionHandler('pause', () => {
      const el = playerState.videoElement
      if (el && !el.paused) togglePlay()
    })
    navigator.mediaSession.setActionHandler('previoustrack', () => playPrev())
    navigator.mediaSession.setActionHandler('nexttrack', () => playNext())
    navigator.mediaSession.setActionHandler('seekbackward', (details) => {
      seekRelative(-(details.seekOffset || 10))
    })
    navigator.mediaSession.setActionHandler('seekforward', (details) => {
      seekRelative(details.seekOffset || 10)
    })
    navigator.mediaSession.setActionHandler('seekto', (details) => {
      if (typeof details.seekTime === 'number') seek(details.seekTime)
    })
  } catch {}
}

export function registerVideoElement(el: HTMLVideoElement | null): void {
  playerState.videoElement = el
  if (el) {
    el.volume = playerState.volume / 100
    el.muted = playerState.isMuted
    el.playbackRate = playerState.playbackRate
    if (playerState.normalizeAudio || playerState.audioDelay > 0) {
      applyAudioGraph(el, playerState.normalizeAudio, playerState.audioDelay)
    }
  }
}

export function setActivePlayPath(
  path: string | null,
  mode: 'direct' | 'remux' | 'transcode' = 'direct'
): void {
  playerState.activePlayPath = path
  playerState.playbackMode = mode
  playerState.streamRevision += 1
  notify()
}

function persistVideoPrefs(videoId: string, prefs: VideoPreferences): void {
  if (!window.electronAPI?.db?.updateVideoPreferences) return
  if (playerState.currentVideo && playerState.currentVideo.id === videoId) {
    playerState.currentVideo.preferences = {
      ...(playerState.currentVideo.preferences || {}),
      ...prefs
    }
  }
  window.electronAPI.db.updateVideoPreferences(videoId, prefs).catch(() => {})
}

export async function playVideo(
  video: VideoItem,
  queue: VideoItem[] = [],
  queueIndex = 0
): Promise<void> {
  if (video.isLocked) {
    showToast('Unlock this folder with its PIN before playing.', 'warning')
    return
  }

  if (upNextInterval) {
    clearInterval(upNextInterval)
    upNextInterval = null
  }

  let subs = video.subtitles || []
  if (window.electronAPI && subs.length === 0) {
    try {
      const found = await window.electronAPI.subtitles.getSiblingSubtitles(video.id)
      subs = found || []
    } catch (e) {
      console.warn('Could not auto-detect subtitles:', e)
    }
  }

  const appSettings = getSettingsSnapshot()
  const prefs = video.preferences || {}

  playerState.currentVideo = video
  playerState.activePlayPath = video.path
  playerState.streamRevision += 1
  playerState.playbackMode = 'direct'
  playerState.filmstripUrls = []
  playerState.subtitles = subs
  playerState.activeSubtitleId = null
  playerState.subtitleCues = []
  playerState.activeCueText = ''
  playerState.subtitleDelay = appSettings.subtitles?.defaultDelay ?? 0
  playerState.audioTracks = video.audioTracks || []
  playerState.activeAudioTrackId = video.audioTracks?.[0]?.id ?? 0
  playerState.playbackRate = prefs.playbackRate ?? appSettings.defaultPlaybackRate ?? 1.0
  playerState.aspectRatio = prefs.aspectRatio ?? 'original'
  playerState.audioDelay = prefs.audioDelay ?? 0
  playerState.normalizeAudio = appSettings.normalizeAudio ?? false
  playerState.queue = queue.length > 0 ? queue : [video]
  playerState.queueIndex = queueIndex
  playerState.currentTime = 0
  playerState.duration = video.duration || 0
  playerState.upNextCountdown = null
  playerState.abRepeat = { start: null, end: null, enabled: false }
  playerState.zoom = 1.0
  playerState.panX = 0
  playerState.panY = 0

  if (appSettings.resumePlayback && video.resumePosition && video.resumePosition > 10 && !video.completed) {
    playerState.resumePrompt = { show: true, position: video.resumePosition }
  } else {
    playerState.resumePrompt = null
  }

  syncMediaSession(video)
  notify()

  if (window.electronAPI && video.duration && video.duration > 2) {
    window.electronAPI.media
      .generateFilmstrip(video.id)
      .then((urls) => {
        if (playerState.currentVideo?.id === video.id && urls.length > 0) {
          playerState.filmstripUrls = urls
          notify()
        }
      })
      .catch(() => {})
  }

  // Auto-select subtitle matching per-video or global preferred language
  const prefSubLang = (prefs.preferredSubtitleLanguage || appSettings.preferredSubtitleLanguage || 'en').toLowerCase()
  const matchSub =
    subs.find((s) => s.language?.toLowerCase().startsWith(prefSubLang)) ||
    subs.find((s) => s.language === 'en' || s.language === 'eng') ||
    subs[0]
  if (matchSub) {
    selectSubtitleTrack(matchSub.id)
  }

  if (playerState.videoElement) {
    playerState.videoElement.playbackRate = playerState.playbackRate
    applyAudioGraph(playerState.videoElement, playerState.normalizeAudio, playerState.audioDelay)
    playerState.videoElement.play().catch(() => {})
  }
}

export function resumeFromSavedPosition(): void {
  if (playerState.resumePrompt && playerState.videoElement) {
    const pos = playerState.resumePrompt.position
    playerState.videoElement.currentTime = pos
    playerState.currentTime = pos
    playerState.resumePrompt = null
    notify()
    showToast('Resumed from previous position', 'info')
  }
}

export function dismissResumePrompt(): void {
  playerState.resumePrompt = null
  notify()
}

export function setPlaying(isPlaying: boolean): void {
  if (playerState.isPlaying !== isPlaying) {
    playerState.isPlaying = isPlaying
    if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
      try {
        navigator.mediaSession.playbackState = isPlaying ? 'playing' : 'paused'
      } catch {}
    }
    notify()
  }
}

export function updateTime(currentTime: number, duration?: number, bufferedEnd?: number): void {
  playerState.currentTime = currentTime
  if (duration !== undefined && duration > 0 && !isNaN(duration) && isFinite(duration)) {
    playerState.duration = duration
  }
  if (bufferedEnd !== undefined && !isNaN(bufferedEnd) && isFinite(bufferedEnd)) {
    playerState.bufferedEnd = bufferedEnd
  }
  notify()
}

export function togglePlay(): void {
  const el = playerState.videoElement
  if (!el) return

  if (el.paused) {
    el.play().catch(() => {})
    playerState.isPlaying = true
  } else {
    el.pause()
    playerState.isPlaying = false
  }
  notify()
}

export function seek(seconds: number): void {
  const el = playerState.videoElement
  if (!el) return
  const clamped = Math.max(0, Math.min(seconds, el.duration || playerState.duration))
  el.currentTime = clamped
  playerState.currentTime = clamped
  notify()
}

export function seekRelative(deltaSeconds: number, _isMacro = false): void {
  const el = playerState.videoElement
  if (!el) return
  const newTime = el.currentTime + deltaSeconds
  seek(newTime)

  const side = deltaSeconds < 0 ? 'left' : 'right'
  const label = `${Math.abs(deltaSeconds)}s`
  playerState.doubleClickFeedback = { side, label, key: Date.now() }
  notify()
}

export function stepFrame(forward: boolean): void {
  const el = playerState.videoElement
  if (!el) return

  if (!el.paused) {
    el.pause()
    playerState.isPlaying = false
  }

  const fps = playerState.currentVideo?.fps && playerState.currentVideo.fps > 0
    ? playerState.currentVideo.fps
    : 24
  const frameDuration = 1 / fps
  const target = forward ? el.currentTime + frameDuration : el.currentTime - frameDuration
  seek(target)
  showToast(forward ? 'Frame +1' : 'Frame -1', 'info', 1000)
}

export function setVolume(vol: number): void {
  const el = playerState.videoElement
  const clamped = Math.max(0, Math.min(100, Math.round(vol)))
  playerState.volume = clamped
  playerState.isMuted = clamped === 0

  if (el) {
    el.volume = clamped / 100
    el.muted = playerState.isMuted
  }

  showVolumeHUD(clamped, playerState.isMuted)
  notify()
}

export function toggleMute(): void {
  const el = playerState.videoElement
  playerState.isMuted = !playerState.isMuted
  if (el) {
    el.muted = playerState.isMuted
  }
  showVolumeHUD(playerState.volume, playerState.isMuted)
  notify()
}

function showVolumeHUD(volume: number, isMuted: boolean) {
  if (volumeHUDTimeout) clearTimeout(volumeHUDTimeout)
  playerState.volumeHUD = { show: true, volume, isMuted }
  volumeHUDTimeout = setTimeout(() => {
    playerState.volumeHUD = null
    notify()
  }, 1500)
}

export function setPlaybackRate(rate: number): void {
  const el = playerState.videoElement
  const clamped = Math.max(0.25, Math.min(4.0, rate))
  playerState.playbackRate = clamped
  if (el) {
    el.playbackRate = clamped
  }
  if (playerState.currentVideo) {
    persistVideoPrefs(playerState.currentVideo.id, { playbackRate: clamped })
  }
  notify()
  showToast(`Speed: ${clamped}x`, 'info', 1500)
}

export function stepPlaybackRate(increase: boolean): void {
  const rates = [0.25, 0.5, 0.75, 1.0, 1.25, 1.5, 1.75, 2.0]
  const current = playerState.playbackRate
  let next = 1.0
  if (increase) {
    next = rates.find((r) => r > current) || 2.0
  } else {
    const rev = [...rates].reverse()
    next = rev.find((r) => r < current) || 0.25
  }
  setPlaybackRate(next)
}

export function shuttleRewind(): void {
  const el = playerState.videoElement
  if (!el) return
  seekRelative(-10)
}

export function shuttleFastForward(): void {
  const el = playerState.videoElement
  if (!el) return
  if (playerState.playbackRate === 1.0) {
    setPlaybackRate(2.0)
  } else if (playerState.playbackRate === 2.0) {
    setPlaybackRate(4.0)
  } else {
    setPlaybackRate(1.0)
  }
}

export function toggleFullscreen(): void {
  if (!document.fullscreenElement) {
    document.documentElement.requestFullscreen().catch(() => {})
    playerState.isFullscreen = true
  } else {
    document.exitFullscreen().catch(() => {})
    playerState.isFullscreen = false
  }
  notify()
}

export function togglePiP(): void {
  const el = playerState.videoElement
  if (!el) return

  if (document.pictureInPictureElement) {
    document.exitPictureInPicture().catch(() => {})
    playerState.isPiP = false
  } else if (el.requestPictureInPicture) {
    el.requestPictureInPicture()
      .then(() => {
        playerState.isPiP = true
        notify()
      })
      .catch(() => {
        showToast('Picture-in-Picture not supported for this media', 'warning')
      })
  } else {
    showToast('Picture-in-Picture is not supported in this environment', 'warning')
  }
  notify()
}

export function setAspectRatio(mode: AspectRatioMode): void {
  playerState.aspectRatio = mode
  if (playerState.currentVideo) {
    persistVideoPrefs(playerState.currentVideo.id, { aspectRatio: mode })
  }
  notify()
  showToast(`Aspect ratio: ${mode.toUpperCase()}`, 'info', 1500)
}

export function setZoom(zoom: number): void {
  playerState.zoom = Math.max(0.5, Math.min(2.0, Math.round(zoom * 100) / 100))
  if (playerState.zoom === 1.0) {
    playerState.panX = 0
    playerState.panY = 0
  }
  notify()
}

export function setPan(x: number, y: number): void {
  playerState.panX = x
  playerState.panY = y
  notify()
}

export function resetZoomPan(): void {
  playerState.zoom = 1.0
  playerState.panX = 0
  playerState.panY = 0
  notify()
}

export function setVideoFilters(filters: Partial<VideoFilters>): void {
  playerState.filters = { ...playerState.filters, ...filters }
  notify()
}

export function toggleABRepeatPoint(): void {
  const cur = playerState.currentTime
  const ab = playerState.abRepeat

  if (ab.start === null) {
    playerState.abRepeat = { start: cur, end: null, enabled: true }
    showToast(`A-B Loop: Point A set (${formatSecs(cur)})`, 'info')
  } else if (ab.end === null) {
    if (cur > ab.start) {
      playerState.abRepeat = { start: ab.start, end: cur, enabled: true }
      showToast(`A-B Loop active (${formatSecs(ab.start)} → ${formatSecs(cur)})`, 'success')
    } else {
      playerState.abRepeat = { start: cur, end: null, enabled: true }
      showToast(`Point A updated to ${formatSecs(cur)}`, 'info')
    }
  } else {
    playerState.abRepeat = { start: null, end: null, enabled: false }
    showToast('A-B Loop cleared', 'info')
  }
  notify()
}

function formatSecs(s: number) {
  const m = Math.floor(s / 60)
  const sec = Math.floor(s % 60)
  return `${m}:${sec.toString().padStart(2, '0')}`
}

export function addCustomSubtitleTrack(filePath: string): void {
  const existing = playerState.subtitles.find((s) => s.path === filePath)
  if (existing) {
    selectSubtitleTrack(existing.id)
    return
  }
  const fileName = filePath.split(/[\\/]/).pop() || 'External Subtitle'
  const ext = fileName.split('.').pop()?.toLowerCase()
  const format = (['srt', 'vtt', 'ass', 'ssa'].includes(ext || '') ? ext : 'srt') as SubtitleTrack['format']
  const newTrack: SubtitleTrack = {
    id: `ext_${Date.now()}`,
    label: fileName,
    language: 'und',
    path: filePath,
    format,
    isExternal: true
  }
  playerState.subtitles = [...playerState.subtitles, newTrack]
  notify()
  selectSubtitleTrack(newTrack.id)
}

export async function selectSubtitleTrack(subId: string | null): Promise<void> {
  playerState.activeSubtitleId = subId
  playerState.activeCueText = ''
  playerState.subtitleCues = []

  if (!subId) {
    notify()
    showToast('Subtitles off', 'info')
    return
  }

  const track = playerState.subtitles.find((s) => s.id === subId)
  if (!track || !window.electronAPI) {
    notify()
    return
  }

  try {
    let filePath = track.path
    if (!filePath && track.streamIndex !== undefined && playerState.currentVideo) {
      showToast(`Extracting subtitles: ${track.label}...`, 'info')
      filePath = await window.electronAPI.subtitles.extractEmbeddedSubtitle(
        playerState.currentVideo.id,
        track.streamIndex,
        track.format
      )
      track.path = filePath
    }

    if (filePath) {
      const cues = await window.electronAPI.subtitles.parseSubtitle(filePath)
      playerState.subtitleCues = cues || []
      if (playerState.currentVideo && track.language && track.language !== 'und') {
        persistVideoPrefs(playerState.currentVideo.id, { preferredSubtitleLanguage: track.language })
      }
      showToast(`Subtitles: ${track.label}`, 'info')
    }
  } catch (e: any) {
    console.error('Subtitle error:', e)
    showToast(`Failed to load subtitle: ${e.message || e}`, 'error')
  }

  notify()
}

export async function setAudioTrack(trackId: number): Promise<void> {
  if (!playerState.currentVideo || !window.electronAPI) return
  const targetVideoId = playerState.currentVideo.id
  const track = playerState.audioTracks.find((t) => t.id === trackId)
  if (!track) return

  const prevTrackId = playerState.activeAudioTrackId
  const switchSeq = ++activeAudioSwitchSeq
  playerState.activeAudioTrackId = trackId
  notify()
  showToast(`Switching audio to: ${track.title || track.language.toUpperCase() || `Track ${track.id}`}`, 'info')

  const el = playerState.videoElement
  const savedTime = el?.currentTime || playerState.currentTime
  const wasPlaying = el ? !el.paused : playerState.isPlaying
  const savedVolume = playerState.volume
  const savedMuted = playerState.isMuted
  const savedRate = playerState.playbackRate

  try {
    const audioIdx = track.audioIndex !== undefined ? track.audioIndex : 0
    const newPlayPath = await window.electronAPI.media.switchAudioTrack(targetVideoId, audioIdx)

    // Discard if user switched video or initiated a newer audio track switch
    if (switchSeq !== activeAudioSwitchSeq || playerState.currentVideo?.id !== targetVideoId) {
      return
    }

    playerState.activePlayPath = newPlayPath
    playerState.playbackMode = 'remux'
    playerState.streamRevision += 1
    notify()

    requestAnimationFrame(() => {
      const newEl = playerState.videoElement
      if (!newEl) return
      const handleLoaded = () => {
        newEl.currentTime = savedTime
        newEl.volume = savedVolume / 100
        newEl.muted = savedMuted
        newEl.playbackRate = savedRate
        if (wasPlaying) {
          newEl.play().catch(() => {})
        } else {
          newEl.pause()
        }
        newEl.removeEventListener('loadedmetadata', handleLoaded)
      }
      newEl.addEventListener('loadedmetadata', handleLoaded)
    })

    if (track.language && track.language !== 'und') {
      persistVideoPrefs(targetVideoId, { preferredAudioLanguage: track.language })
    }
    showToast(`Audio: ${track.title || track.language.toUpperCase()}`, 'success')
  } catch (err: any) {
    if (switchSeq === activeAudioSwitchSeq) {
      playerState.activeAudioTrackId = prevTrackId
      notify()
      showToast(`Failed to switch audio track: ${err.message}`, 'error')
    }
  }
}

export function setAudioDelay(delaySeconds: number): void {
  const clamped = Math.max(0, Math.min(5.0, Math.round(delaySeconds * 20) / 20))
  playerState.audioDelay = clamped
  if (playerState.videoElement) {
    applyAudioGraph(playerState.videoElement, playerState.normalizeAudio, clamped)
  }
  if (playerState.currentVideo) {
    persistVideoPrefs(playerState.currentVideo.id, { audioDelay: clamped })
  }
  notify()
}

export function toggleAudioNormalization(): void {
  playerState.normalizeAudio = !playerState.normalizeAudio
  if (playerState.videoElement) {
    applyAudioGraph(playerState.videoElement, playerState.normalizeAudio, playerState.audioDelay)
  }
  notify()
  showToast(`Audio Normalizer: ${playerState.normalizeAudio ? 'ON' : 'OFF'}`, 'info')
}

export async function addBookmarkAtCurrentTime(label?: string): Promise<void> {
  if (!playerState.currentVideo || !window.electronAPI) return
  try {
    const curTime = playerState.videoElement?.currentTime || playerState.currentTime
    const bookmark = await window.electronAPI.db.addBookmark(playerState.currentVideo.id, curTime, label)
    if (!bookmark) {
      showToast('Unable to add bookmark for this item', 'warning')
      return
    }
    if (!playerState.currentVideo.bookmarks) {
      playerState.currentVideo.bookmarks = []
    }
    playerState.currentVideo.bookmarks.push(bookmark)
    notify()
    showToast(`Bookmark added at ${formatSecs(curTime)}`, 'success', 2000)
  } catch (err: any) {
    showToast(`Failed to add bookmark: ${err.message}`, 'error')
  }
}

export async function removeBookmark(bookmarkId: string): Promise<void> {
  if (!playerState.currentVideo || !window.electronAPI) return
  try {
    await window.electronAPI.db.removeBookmark(playerState.currentVideo.id, bookmarkId)
    if (playerState.currentVideo.bookmarks) {
      playerState.currentVideo.bookmarks = playerState.currentVideo.bookmarks.filter((b) => b.id !== bookmarkId)
    }
    notify()
    showToast('Bookmark removed', 'info')
  } catch (err: any) {
    showToast(`Failed to remove bookmark: ${err.message}`, 'error')
  }
}

export async function exportABGif(): Promise<void> {
  const ab = playerState.abRepeat
  if (!playerState.currentVideo || !window.electronAPI || ab.start === null || ab.end === null) {
    showToast('Set A-B points first before exporting GIF', 'warning')
    return
  }

  showToast('Creating GIF from A-B loop...', 'info', 4000)
  try {
    const res = await window.electronAPI.media.captureGifSegment(
      playerState.currentVideo.id,
      ab.start,
      ab.end
    )
    if (res.success && res.filePath) {
      showToast('GIF saved to Pictures/SidPlayer!', 'success', 5000)
    } else {
      showToast(`GIF generation failed: ${res.error}`, 'error')
    }
  } catch (err: any) {
    showToast(`GIF error: ${err.message}`, 'error')
  }
}

export async function toggleAlwaysOnTop(): Promise<void> {
  if (!window.electronAPI) return
  const nextVal = !playerState.isAlwaysOnTop
  const res = await window.electronAPI.window.setAlwaysOnTop(nextVal)
  playerState.isAlwaysOnTop = res
  notify()
  showToast(res ? 'Always on Top: ON' : 'Always on Top: OFF', 'info')
}

export function cycleSubtitles(): void {
  const tracks = playerState.subtitles
  if (tracks.length === 0) {
    showToast('No subtitles available', 'info')
    return
  }

  if (playerState.activeSubtitleId === null) {
    selectSubtitleTrack(tracks[0].id)
  } else {
    const idx = tracks.findIndex((t) => t.id === playerState.activeSubtitleId)
    if (idx === tracks.length - 1) {
      selectSubtitleTrack(null)
    } else {
      selectSubtitleTrack(tracks[idx + 1].id)
    }
  }
}

export function adjustSubtitleDelay(deltaSec: number): void {
  playerState.subtitleDelay = Math.round((playerState.subtitleDelay + deltaSec) * 100) / 100
  notify()
  const sign = playerState.subtitleDelay >= 0 ? '+' : ''
  showToast(`Subtitle sync: ${sign}${playerState.subtitleDelay}s`, 'info', 1500)
}

export async function captureScreenshot(): Promise<void> {
  const el = playerState.videoElement
  if (!el || !playerState.currentVideo || !window.electronAPI) return

  try {
    const canvas = document.createElement('canvas')
    canvas.width = el.videoWidth || 1920
    canvas.height = el.videoHeight || 1080
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    ctx.drawImage(el, 0, 0, canvas.width, canvas.height)
    const dataUrl = canvas.toDataURL('image/png')

    const res = await window.electronAPI.media.saveScreenshot(dataUrl, playerState.currentVideo.title)
    if (res.success) {
      showToast('Screenshot copied to clipboard and saved to Pictures/SidPlayer', 'success', 3500)
    } else {
      showToast(`Screenshot error: ${res.error}`, 'error')
    }
  } catch (err: any) {
    showToast(`Failed to capture screenshot: ${err.message}`, 'error')
  }
}

export function playNext(): void {
  const q = playerState.queue
  if (q.length <= 1) return

  let nextIdx = playerState.queueIndex + 1
  if (playerState.shuffle) {
    nextIdx = Math.floor(Math.random() * q.length)
  } else if (nextIdx >= q.length) {
    if (playerState.repeatMode === 'all') {
      nextIdx = 0
    } else {
      return
    }
  }

  const nextVid = q[nextIdx]
  if (nextVid) {
    playVideo(nextVid, q, nextIdx)
  }
}

export function playPrev(): void {
  const q = playerState.queue
  if (q.length <= 1) return

  let prevIdx = playerState.queueIndex - 1
  if (prevIdx < 0) {
    prevIdx = q.length - 1
  }

  const prevVid = q[prevIdx]
  if (prevVid) {
    playVideo(prevVid, q, prevIdx)
  }
}

export function toggleShuffle(): void {
  playerState.shuffle = !playerState.shuffle
  notify()
  showToast(playerState.shuffle ? 'Shuffle on' : 'Shuffle off', 'info')
}

export function toggleRepeat(): void {
  const modes: Array<'none' | 'one' | 'all'> = ['none', 'all', 'one']
  const curIdx = modes.indexOf(playerState.repeatMode)
  const next = modes[(curIdx + 1) % modes.length]
  playerState.repeatMode = next
  notify()
  showToast(`Repeat: ${next.toUpperCase()}`, 'info')
}

export function toggleInfoModal(): void {
  playerState.showInfoModal = !playerState.showInfoModal
  notify()
}

export function closePlayer(): void {
  activeAudioSwitchSeq += 1
  if (playerState.videoElement) {
    playerState.videoElement.pause()
  }
  playerState.currentVideo = null
  playerState.activePlayPath = null
  playerState.isPlaying = false
  playerState.resumePrompt = null
  playerState.upNextCountdown = null
  syncMediaSession(null)
  notify()
  loadLibrary()
}

export function getPlayerState(): PlayerState {
  return playerState
}

export function usePlayerStore(): PlayerState {
  const [state, setState] = useState<PlayerState>(playerState)

  useEffect(() => {
    playerListeners.push(setState)
    return () => {
      playerListeners = playerListeners.filter((l) => l !== setState)
    }
  }, [])

  return state
}

usePlayerStore.getState = getPlayerState
