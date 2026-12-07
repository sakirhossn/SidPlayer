import { app } from 'electron'
import { ChildProcess, execFile, spawn, SpawnOptions } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { FfmpegToolStatus } from '../shared/types'

export type BinaryProvenance = 'bundled' | 'system-dir' | 'path' | 'missing'

export interface ResolvedBinary {
  path: string
  provenance: Exclude<BinaryProvenance, 'missing'>
}

let cachedFfmpeg: ResolvedBinary | null | undefined = undefined
let cachedFfprobe: ResolvedBinary | null | undefined = undefined

const activeChildProcesses = new Set<ChildProcess>()

function isTrustedExecutableFile(candidate: string): boolean {
  if (!candidate || !path.isAbsolute(candidate)) return false
  try {
    const lstat = fs.lstatSync(candidate)
    if (lstat.isSymbolicLink()) {
      const real = fs.realpathSync(candidate)
      const stat = fs.statSync(real)
      return stat.isFile()
    }
    return lstat.isFile()
  } catch {
    return false
  }
}

function getTrustedCandidates(toolName: 'ffmpeg' | 'ffprobe'): Array<{ path: string; provenance: Exclude<BinaryProvenance, 'missing'> }> {
  const exe = process.platform === 'win32' ? `${toolName}.exe` : toolName
  const candidates: Array<{ path: string; provenance: Exclude<BinaryProvenance, 'missing'> }> = []

  // 1. Packaged extraResources in production build
  try {
    if (app && app.isPackaged && process.resourcesPath) {
      candidates.push({ path: path.join(process.resourcesPath, 'bin', exe), provenance: 'bundled' })
      candidates.push({ path: path.join(process.resourcesPath, exe), provenance: 'bundled' })
    }
  } catch {}

  // 2. Trusted standard Windows installation directories (never CWD)
  if (process.platform === 'win32') {
    candidates.push({ path: path.join('C:\\ffmpeg\\bin', exe), provenance: 'system-dir' })
    const programFiles = process.env.ProgramFiles
    if (programFiles && path.isAbsolute(programFiles)) {
      candidates.push({ path: path.join(programFiles, 'ffmpeg', 'bin', exe), provenance: 'system-dir' })
    }
  } else {
    candidates.push({ path: path.join('/usr/bin', exe), provenance: 'system-dir' })
    candidates.push({ path: path.join('/usr/local/bin', exe), provenance: 'system-dir' })
  }

  // 3. Explicit absolute directories on PATH (excluding empty or relative '.' entries to prevent CWD hijacking)
  const rawPath = process.env.PATH || ''
  for (const entry of rawPath.split(path.delimiter)) {
    const trimmed = entry.trim().replace(/^"+|"+$/g, '')
    if (!trimmed || trimmed === '.' || !path.isAbsolute(trimmed)) continue
    candidates.push({ path: path.join(trimmed, exe), provenance: 'path' })
  }

  return candidates
}

export function resolveFfmpegBinary(): ResolvedBinary | null {
  if (cachedFfmpeg !== undefined) {
    if (cachedFfmpeg && isTrustedExecutableFile(cachedFfmpeg.path)) {
      return cachedFfmpeg
    }
    if (cachedFfmpeg === null) {
      return null
    }
  }

  for (const cand of getTrustedCandidates('ffmpeg')) {
    if (isTrustedExecutableFile(cand.path)) {
      cachedFfmpeg = cand
      return cand
    }
  }

  cachedFfmpeg = null
  return null
}

export function resolveFfprobeBinary(): ResolvedBinary | null {
  if (cachedFfprobe !== undefined) {
    if (cachedFfprobe && isTrustedExecutableFile(cachedFfprobe.path)) {
      return cachedFfprobe
    }
    if (cachedFfprobe === null) {
      return null
    }
  }

  for (const cand of getTrustedCandidates('ffprobe')) {
    if (isTrustedExecutableFile(cand.path)) {
      cachedFfprobe = cand
      return cand
    }
  }

  cachedFfprobe = null
  return null
}

export function findFfmpeg(): string | null {
  return resolveFfmpegBinary()?.path ?? null
}

export function findFfprobe(): string | null {
  return resolveFfprobeBinary()?.path ?? null
}

export function requireFfmpeg(): string {
  const bin = findFfmpeg()
  if (!bin) {
    throw new Error(
      'FFmpeg executable was not found in packaged resources, C:\\ffmpeg\\bin, or system PATH. Install FFmpeg to enable conversion, thumbnails, and audio track switching.'
    )
  }
  return bin
}

export function requireFfprobe(): string {
  const bin = findFfprobe()
  if (!bin) {
    throw new Error(
      'FFprobe executable was not found in packaged resources, C:\\ffmpeg\\bin, or system PATH.'
    )
  }
  return bin
}

/**
 * Spawns a trusted media tool without shell interpolation, tracks it for exit cleanup,
 * and ensures stdout/stderr streams do not cause pipe backpressure deadlocks.
 */
export function spawnTrackedMediaProcess(
  executablePath: string,
  args: string[],
  options: Omit<SpawnOptions, 'shell'> = {}
): ChildProcess {
  if (!path.isAbsolute(executablePath)) {
    throw new Error('Refusing to spawn non-absolute media binary path')
  }
  const proc = spawn(executablePath, args, {
    ...options,
    shell: false,
    windowsHide: true
  })
  activeChildProcesses.add(proc)
  const cleanup = () => {
    activeChildProcesses.delete(proc)
  }
  proc.once('close', cleanup)
  proc.once('error', cleanup)
  return proc
}

export function killAllActiveMediaProcesses(): void {
  for (const proc of Array.from(activeChildProcesses)) {
    try {
      if (!proc.killed) {
        proc.kill('SIGKILL')
      }
    } catch {}
    activeChildProcesses.delete(proc)
  }
}

function probeBinaryVersion(binPath: string): Promise<{ version: string | null; hasLibx264: boolean }> {
  return new Promise((resolve) => {
    execFile(binPath, ['-version'], { timeout: 3000, windowsHide: true }, (err, stdout) => {
      if (err || !stdout) {
        resolve({ version: null, hasLibx264: false })
        return
      }
      const firstLine = stdout.split(/\r?\n/)[0]?.trim() || null
      const hasLibx264 = stdout.includes('--enable-libx264')
      resolve({ version: firstLine, hasLibx264 })
    })
  })
}

export async function getFfmpegDiagnostics(): Promise<{ ffmpeg: FfmpegToolStatus; ffprobe: FfmpegToolStatus }> {
  const ff = resolveFfmpegBinary()
  const fp = resolveFfprobeBinary()

  const [ffInfo, fpInfo] = await Promise.all([
    ff ? probeBinaryVersion(ff.path) : Promise.resolve({ version: null, hasLibx264: false }),
    fp ? probeBinaryVersion(fp.path) : Promise.resolve({ version: null, hasLibx264: false })
  ])

  return {
    ffmpeg: {
      available: Boolean(ff && ffInfo.version),
      path: ff?.path ?? null,
      version: ffInfo.version,
      provenance: ff?.provenance ?? 'missing',
      hasLibx264: ffInfo.hasLibx264
    },
    ffprobe: {
      available: Boolean(fp && fpInfo.version),
      path: fp?.path ?? null,
      version: fpInfo.version,
      provenance: fp?.provenance ?? 'missing'
    }
  }
}

export function resetBinaryCacheForTesting(): void {
  cachedFfmpeg = undefined
  cachedFfprobe = undefined
}
