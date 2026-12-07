import path from 'node:path'

/**
 * Canonical list of supported video file extensions (lowercase, with leading dot).
 * Used across scanner, watcher, CLI/Explorer launch parsing, dialogs, and shell registration.
 */
export const SUPPORTED_VIDEO_EXTENSIONS = [
  '.mp4',
  '.mkv',
  '.webm',
  '.avi',
  '.mov',
  '.wmv',
  '.flv',
  '.m4v',
  '.ts',
  '.mpg',
  '.mpeg',
  '.3gp',
  '.m2ts',
  '.vob'
] as const

export const SUPPORTED_VIDEO_EXTENSION_NAMES = SUPPORTED_VIDEO_EXTENSIONS.map((ext) => ext.slice(1))

export const VIDEO_EXTENSION_SET = new Set<string>(SUPPORTED_VIDEO_EXTENSIONS)

export const SUPPORTED_SUBTITLE_EXTENSIONS = ['.srt', '.vtt', '.ass', '.ssa'] as const
export const SUPPORTED_SUBTITLE_EXTENSION_NAMES = SUPPORTED_SUBTITLE_EXTENSIONS.map((ext) => ext.slice(1))
export const SUBTITLE_EXTENSION_SET = new Set<string>(SUPPORTED_SUBTITLE_EXTENSIONS)

export const SUPPORTED_IMAGE_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.webp', '.gif'] as const
export const IMAGE_EXTENSION_SET = new Set<string>(SUPPORTED_IMAGE_EXTENSIONS)

export const SUPPORTED_CACHE_MEDIA_EXTENSIONS = ['.mp4', '.m4v', '.webm'] as const
export const CACHE_MEDIA_EXTENSION_SET = new Set<string>(SUPPORTED_CACHE_MEDIA_EXTENSIONS)

export function getLowerExtension(filePath: string): string {
  return path.extname(filePath).toLowerCase()
}

export function isSupportedVideoExtension(filePath: string): boolean {
  return VIDEO_EXTENSION_SET.has(getLowerExtension(filePath))
}

export function isSupportedSubtitleExtension(filePath: string): boolean {
  return SUBTITLE_EXTENSION_SET.has(getLowerExtension(filePath))
}

export function isSupportedImageExtension(filePath: string): boolean {
  return IMAGE_EXTENSION_SET.has(getLowerExtension(filePath))
}

export function isSupportedMediaProtocolExtension(filePath: string): boolean {
  const ext = getLowerExtension(filePath)
  return (
    VIDEO_EXTENSION_SET.has(ext) ||
    SUBTITLE_EXTENSION_SET.has(ext) ||
    IMAGE_EXTENSION_SET.has(ext)
  )
}
