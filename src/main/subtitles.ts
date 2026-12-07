import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import crypto from 'node:crypto'
import { SubtitleTrack, SubtitleCue } from '../shared/types'
import { SUPPORTED_SUBTITLE_EXTENSIONS } from '../shared/media'
import { requireFfmpeg, spawnTrackedMediaProcess } from './binaries'
import { canonicalizeExistingFile } from './security'

const MAX_SUBTITLE_FILE_BYTES = 15 * 1024 * 1024 // 15 MB cap
const MAX_SUBTITLE_CUES = 50_000
const EXTRACT_TIMEOUT_MS = 30_000

const LANG_MAP: Record<string, string> = {
  en: 'English',
  eng: 'English',
  es: 'Spanish',
  spa: 'Spanish',
  fr: 'French',
  fra: 'French',
  fre: 'French',
  de: 'German',
  deu: 'German',
  ger: 'German',
  hi: 'Hindi',
  hin: 'Hindi',
  bn: 'Bengali',
  ben: 'Bengali',
  ja: 'Japanese',
  jpn: 'Japanese',
  zh: 'Chinese',
  zho: 'Chinese',
  chi: 'Chinese',
  ko: 'Korean',
  kor: 'Korean',
  it: 'Italian',
  ita: 'Italian',
  pt: 'Portuguese',
  por: 'Portuguese',
  ru: 'Russian',
  rus: 'Russian',
  ar: 'Arabic',
  ara: 'Arabic'
}

export function detectSiblingSubtitles(videoPath: string): SubtitleTrack[] {
  try {
    const canon = canonicalizeExistingFile(videoPath)
    if (!canon) return []

    const dir = path.dirname(canon.canonicalPath)
    const baseName = path.parse(canon.canonicalPath).name.toLowerCase()
    const files = fs.readdirSync(dir)
    const tracks: SubtitleTrack[] = []

    for (const file of files) {
      const ext = path.extname(file).toLowerCase()
      if (!SUPPORTED_SUBTITLE_EXTENSIONS.includes(ext as any)) continue

      const fullPath = path.join(dir, file)
      const subCanon = canonicalizeExistingFile(fullPath)
      if (!subCanon) continue

      const subBaseName = path.parse(file).name.toLowerCase()

      if (subBaseName === baseName) {
        tracks.push({
          id: `sub_${tracks.length}_${file}`,
          label: `Default (${ext.slice(1).toUpperCase()})`,
          language: 'und',
          path: subCanon.canonicalPath,
          format: ext.slice(1) as SubtitleTrack['format'],
          isExternal: true
        })
        continue
      }

      if (subBaseName.startsWith(baseName)) {
        const rest = subBaseName.slice(baseName.length).replace(/^[-_.]/, '').trim()
        const langCode = rest.toLowerCase()
        const langName = LANG_MAP[langCode] || rest.toUpperCase() || 'External'

        tracks.push({
          id: `sub_${tracks.length}_${file}`,
          label: `${langName} (${ext.slice(1).toUpperCase()})`,
          language: langCode,
          path: subCanon.canonicalPath,
          format: ext.slice(1) as SubtitleTrack['format'],
          isExternal: true
        })
      }
    }

    return tracks
  } catch (err) {
    console.warn('Error detecting sibling subtitles:', err)
    return []
  }
}

export function parseSrtTimeToSeconds(timeStr: string): number {
  const clean = timeStr.trim().replace(',', '.')
  const parts = clean.split(':')
  if (parts.length === 3) {
    const hours = parseFloat(parts[0]) || 0
    const mins = parseFloat(parts[1]) || 0
    const secs = parseFloat(parts[2]) || 0
    return hours * 3600 + mins * 60 + secs
  } else if (parts.length === 2) {
    const mins = parseFloat(parts[0]) || 0
    const secs = parseFloat(parts[1]) || 0
    return mins * 60 + secs
  }
  return parseFloat(clean) || 0
}

export function parseAssTimeToSeconds(timeStr: string): number {
  const parts = timeStr.trim().split(':')
  if (parts.length === 3) {
    const hours = parseFloat(parts[0]) || 0
    const mins = parseFloat(parts[1]) || 0
    const secs = parseFloat(parts[2]) || 0
    return hours * 3600 + mins * 60 + secs
  }
  return 0
}

export function parseSubtitleFile(filePath: string): SubtitleCue[] {
  try {
    const canon = canonicalizeExistingFile(filePath)
    if (!canon) return []
    if (canon.stat.size > MAX_SUBTITLE_FILE_BYTES) {
      throw new Error('Subtitle file exceeds 15MB size limit')
    }
    const content = fs.readFileSync(canon.canonicalPath, 'utf-8')
    const ext = path.extname(canon.canonicalPath).toLowerCase()

    if (ext === '.ass' || ext === '.ssa') {
      return parseAss(content)
    }
    return parseSrtOrVtt(content)
  } catch (err) {
    console.error('Failed to parse subtitle file:', err)
    return []
  }
}

function stripSubtitleMarkup(raw: string): string {
  // Strip any HTML/XML-style tags and control characters cleanly
  return raw.replace(/<[^>]*>/g, '').replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '').trim()
}

export function parseSrtOrVtt(content: string): SubtitleCue[] {
  const cues: SubtitleCue[] = []
  const lines = content.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n')

  let i = 0
  while (i < lines.length && cues.length < MAX_SUBTITLE_CUES) {
    const line = lines[i].trim()

    if (line.includes('-->')) {
      const parts = line.split('-->')
      if (parts.length >= 2) {
        const start = parseSrtTimeToSeconds(parts[0])
        const endPart = parts[1].trim().split(/\s+/)[0]
        const end = parseSrtTimeToSeconds(endPart)

        i++
        const textLines: string[] = []
        while (i < lines.length && lines[i].trim() !== '') {
          const cleanText = stripSubtitleMarkup(lines[i])
          if (cleanText) textLines.push(cleanText)
          i++
        }

        if (textLines.length > 0 && Number.isFinite(start) && Number.isFinite(end) && end > start) {
          cues.push({
            startTime: start,
            endTime: end,
            text: textLines.join('\n')
          })
        }
      }
    }
    i++
  }

  return cues
}

export function parseAss(content: string): SubtitleCue[] {
  const cues: SubtitleCue[] = []
  const lines = content.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n')

  let inEvents = false
  let formatFields: string[] = []

  for (const rawLine of lines) {
    if (cues.length >= MAX_SUBTITLE_CUES) break
    const line = rawLine.trim()
    if (line.toLowerCase() === '[events]') {
      inEvents = true
      continue
    }
    if (line.startsWith('[') && line.toLowerCase() !== '[events]') {
      inEvents = false
      continue
    }

    if (inEvents) {
      if (line.startsWith('Format:')) {
        formatFields = line.slice(7).split(',').map((f) => f.trim().toLowerCase())
      } else if (line.startsWith('Dialogue:')) {
        const payload = line.slice(9).trim()
        const parts = payload.split(',')

        const startIndex = formatFields.indexOf('start') !== -1 ? formatFields.indexOf('start') : 1
        const endIndex = formatFields.indexOf('end') !== -1 ? formatFields.indexOf('end') : 2
        const textIndex = formatFields.indexOf('text') !== -1 ? formatFields.indexOf('text') : 9

        if (parts.length > textIndex) {
          const start = parseAssTimeToSeconds(parts[startIndex])
          const end = parseAssTimeToSeconds(parts[endIndex])
          let text = parts.slice(textIndex).join(',')
          text = text.replace(/\{[^}]*\}/g, '').replace(/\\N/gi, '\n').replace(/\\h/gi, ' ')
          text = stripSubtitleMarkup(text)

          if (text && Number.isFinite(start) && Number.isFinite(end) && end > start) {
            cues.push({
              startTime: start,
              endTime: end,
              text
            })
          }
        }
      }
    }
  }

  return cues.sort((a, b) => a.startTime - b.startTime)
}

function runSubtitleExtract(ffmpegBin: string, args: string[]): Promise<number | null> {
  return new Promise((resolve, reject) => {
    const proc = spawnTrackedMediaProcess(ffmpegBin, args)
    proc.stdout?.resume()
    proc.stderr?.resume()

    const timer = setTimeout(() => {
      try {
        proc.kill('SIGKILL')
      } catch {}
      reject(new Error('Subtitle extraction timed out'))
    }, EXTRACT_TIMEOUT_MS)

    proc.on('close', (code) => {
      clearTimeout(timer)
      resolve(code)
    })
    proc.on('error', (err) => {
      clearTimeout(timer)
      reject(err)
    })
  })
}

export async function extractEmbeddedSubtitle(
  videoPath: string,
  streamIndex: number,
  format?: string
): Promise<string> {
  const canon = canonicalizeExistingFile(videoPath)
  if (!canon) {
    throw new Error('Video file does not exist or is not accessible')
  }
  if (!Number.isInteger(streamIndex) || streamIndex < 0 || streamIndex > 128) {
    throw new Error('Invalid subtitle stream index')
  }

  const normalizedFormat = (format || '').toLowerCase()
  let ext = 'srt'
  if (normalizedFormat.includes('ass') || normalizedFormat.includes('ssa')) {
    ext = 'ass'
  } else if (normalizedFormat.includes('vtt')) {
    ext = 'vtt'
  }

  const tempDir = path.join(process.env.TEMP || os.tmpdir(), 'SidPlayer', 'subtitles')
  if (!fs.existsSync(tempDir)) {
    fs.mkdirSync(tempDir, { recursive: true })
  }

  const hash = crypto
    .createHash('sha256')
    .update(`${canon.canonicalPath}_${canon.stat.size}_${canon.stat.mtimeMs}_stream_${streamIndex}`)
    .digest('hex')
    .slice(0, 32)
  const outPath = path.join(tempDir, `${hash}_s${streamIndex}.${ext}`)

  if (fs.existsSync(outPath) && fs.statSync(outPath).size > 0) {
    return outPath
  }

  const ffmpegBin = requireFfmpeg()
  const tempOutPath = `${outPath}.tmp_${process.pid}_${crypto.randomUUID()}.${ext}`
  const args = [
    '-protocol_whitelist', 'file,pipe',
    '-y',
    '-i', canon.canonicalPath,
    '-map', `0:${streamIndex}`,
    tempOutPath
  ]

  try {
    const code = await runSubtitleExtract(ffmpegBin, args)
    if (code === 0 && fs.existsSync(tempOutPath) && fs.statSync(tempOutPath).size > 0) {
      fs.renameSync(tempOutPath, outPath)
      return outPath
    }
  } catch {
    // Fall through to SRT conversion fallback
  } finally {
    try {
      if (fs.existsSync(tempOutPath)) fs.unlinkSync(tempOutPath)
    } catch {}
  }

  const fallbackPath = path.join(tempDir, `${hash}_s${streamIndex}.srt`)
  const fallbackTemp = `${fallbackPath}.tmp_${process.pid}_${crypto.randomUUID()}.srt`
  const fallbackArgs = [
    '-protocol_whitelist', 'file,pipe',
    '-y',
    '-i', canon.canonicalPath,
    '-map', `0:${streamIndex}`,
    '-c:s', 'srt',
    fallbackTemp
  ]

  try {
    const code2 = await runSubtitleExtract(ffmpegBin, fallbackArgs)
    if (code2 === 0 && fs.existsSync(fallbackTemp) && fs.statSync(fallbackTemp).size > 0) {
      fs.renameSync(fallbackTemp, fallbackPath)
      return fallbackPath
    }
    throw new Error(`Failed to extract embedded subtitle stream ${streamIndex}: exit code ${code2}`)
  } finally {
    try {
      if (fs.existsSync(fallbackTemp)) fs.unlinkSync(fallbackTemp)
    } catch {}
  }
}
