import { execFile } from 'node:child_process'
import path from 'node:path'
import { AudioTrack, ChapterInfo, SubtitleTrack } from '../shared/types'
import { findFfprobe } from './binaries'
import { canonicalizeExistingFile } from './security'

export interface ProbeResult {
  duration: number
  width: number
  height: number
  fps: number
  resolution: string
  format: string
  videoCodec: string
  audioCodec: string
  bitrate: number
  audioTracks: AudioTrack[]
  embeddedSubtitles: SubtitleTrack[]
  chapters: ChapterInfo[]
  colorInfo?: string
}

function fallbackProbe(filePath: string): ProbeResult {
  const ext = path.extname(filePath).replace('.', '').toLowerCase()
  return {
    duration: 0,
    width: 1920,
    height: 1080,
    fps: 24,
    resolution: '1920x1080',
    format: ext,
    videoCodec: 'unknown',
    audioCodec: 'unknown',
    bitrate: 0,
    audioTracks: [],
    embeddedSubtitles: [],
    chapters: []
  }
}

export function probeMedia(filePath: string): Promise<ProbeResult> {
  return new Promise((resolve) => {
    const ffprobeBin = findFfprobe()
    const canon = canonicalizeExistingFile(filePath)
    if (!ffprobeBin || !canon) {
      return resolve(fallbackProbe(filePath))
    }

    const args = [
      '-protocol_whitelist', 'file,pipe',
      '-v', 'quiet',
      '-print_format', 'json',
      '-show_format',
      '-show_streams',
      '-show_chapters',
      canon.canonicalPath
    ]

    execFile(ffprobeBin, args, { maxBuffer: 10 * 1024 * 1024, timeout: 15000, windowsHide: true }, (err, stdout) => {
      if (err || !stdout) {
        return resolve(fallbackProbe(filePath))
      }

      try {
        const data = JSON.parse(stdout)
        const format = data.format || {}
        const streams: any[] = Array.isArray(data.streams) ? data.streams : []
        const rawChapters: any[] = Array.isArray(data.chapters) ? data.chapters : []

        const duration = parseFloat(format.duration || '0') || 0
        const bitrate = parseInt(format.bit_rate || '0', 10) || 0
        const formatName = (format.format_name || path.extname(filePath).replace('.', '')).split(',')[0]

        const videoStream = streams.find((s) => s.codec_type === 'video')
        let width = 0
        let height = 0
        let fps = 24
        let videoCodec = 'unknown'
        let colorInfo: string | undefined = undefined

        if (videoStream) {
          width = videoStream.width || 0
          height = videoStream.height || 0
          videoCodec = videoStream.codec_name || 'unknown'

          const frameRateExpr = videoStream.avg_frame_rate && videoStream.avg_frame_rate !== '0/0'
            ? videoStream.avg_frame_rate
            : videoStream.r_frame_rate

          if (frameRateExpr) {
            const [num, den] = String(frameRateExpr).split('/').map(Number)
            if (den && den > 0 && Number.isFinite(num / den)) {
              fps = Math.round((num / den) * 100) / 100
            }
          }

          if (videoStream.color_transfer || videoStream.color_space) {
            colorInfo = `${videoStream.color_space || 'BT.709'} (${videoStream.color_transfer || 'SDR'})`
          }
        }

        const audioTracks: AudioTrack[] = streams
          .filter((s) => s.codec_type === 'audio')
          .map((s, idx) => ({
            id: s.index ?? idx,
            streamIndex: s.index ?? idx,
            audioIndex: idx,
            title: s.tags?.title || s.tags?.language || `Track ${idx + 1}`,
            language: s.tags?.language || 'und',
            codec: s.codec_name || 'unknown',
            channels: s.channels || 2,
            sampleRate: parseInt(s.sample_rate || '44100', 10)
          }))

        const audioCodec = audioTracks[0]?.codec || 'unknown'

        const embeddedSubtitles: SubtitleTrack[] = streams
          .filter((s) => s.codec_type === 'subtitle')
          .map((s, idx) => ({
            id: `embedded_${s.index ?? idx}`,
            streamIndex: s.index ?? idx,
            label: s.tags?.title || (s.tags?.language ? `Subtitle (${s.tags.language})` : `Subtitle ${idx + 1}`),
            language: s.tags?.language || 'und',
            format: (s.codec_name === 'ass' || s.codec_name === 'ssa' ? 'ass' : 'srt') as 'srt' | 'vtt' | 'ass' | 'ssa',
            isExternal: false
          }))

        const chapters: ChapterInfo[] = rawChapters
          .map((ch, idx) => {
            const startTime = parseFloat(ch.start_time ?? '0')
            const endTime = parseFloat(ch.end_time ?? '0')
            if (!Number.isFinite(startTime) || startTime < 0) return null
            return {
              id: `ch_${ch.id ?? idx}`,
              title: (ch.tags?.title && String(ch.tags.title).trim()) || `Chapter ${idx + 1}`,
              startTime,
              endTime: Number.isFinite(endTime) && endTime > startTime ? endTime : duration
            }
          })
          .filter((c): c is ChapterInfo => c !== null)

        const resolution = width && height ? `${width}x${height}` : 'HD'

        resolve({
          duration,
          width,
          height,
          fps,
          resolution,
          format: formatName,
          videoCodec,
          audioCodec,
          bitrate,
          audioTracks,
          embeddedSubtitles,
          chapters,
          colorInfo
        })
      } catch (parseErr) {
        console.warn('ffprobe parse error:', parseErr)
        resolve(fallbackProbe(filePath))
      }
    })
  })
}
