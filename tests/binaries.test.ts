import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { findFfmpeg, findFfprobe, resolveFfmpegBinary, resetBinaryCacheForTesting } from '../src/main/binaries'

vi.mock('electron', () => ({
  app: {
    isPackaged: false
  }
}))

describe('Binary Discovery Security & Provenance', () => {
  let tmpDir: string
  let originalPath: string | undefined

  beforeEach(() => {
    resetBinaryCacheForTesting()
    vi.restoreAllMocks()
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sidplayer-bin-test-'))
    originalPath = process.env.PATH
  })

  afterEach(() => {
    process.env.PATH = originalPath
    fs.rmSync(tmpDir, { recursive: true, force: true })
  })

  it('resolves trusted PATH binary and reports path provenance', () => {
    const exeName = process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg'
    const binDir = path.join(tmpDir, 'trusted-bin')
    fs.mkdirSync(binDir, { recursive: true })
    const fakeBin = path.join(binDir, exeName)
    fs.writeFileSync(fakeBin, 'stub')

    // Put trusted dir on PATH and ensure C:\ffmpeg\bin does not interfere by mocking lstatSync for C:\ffmpeg
    const origLstat = fs.lstatSync.bind(fs)
    vi.spyOn(fs, 'lstatSync').mockImplementation((p: fs.PathLike) => {
      if (String(p).toLowerCase().startsWith('c:\\ffmpeg')) {
        throw new Error('ENOENT')
      }
      if (String(p).toLowerCase().includes('program files\\ffmpeg')) {
        throw new Error('ENOENT')
      }
      return origLstat(p)
    })

    process.env.PATH = binDir
    const resolved = resolveFfmpegBinary()
    expect(resolved).not.toBeNull()
    expect(resolved?.path).toBe(fakeBin)
    expect(resolved?.provenance).toBe('path')
  })

  it('ignores relative CWD entries in PATH and never returns bare command name', () => {
    const origLstat = fs.lstatSync.bind(fs)
    vi.spyOn(fs, 'lstatSync').mockImplementation((p: fs.PathLike) => {
      const s = String(p).toLowerCase()
      if (s.startsWith('c:\\ffmpeg') || s.includes('program files\\ffmpeg')) {
        throw new Error('ENOENT')
      }
      return origLstat(p)
    })

    process.env.PATH = `.${path.delimiter}relative\\dir`
    expect(findFfmpeg()).toBeNull()
    expect(findFfprobe()).toBeNull()
  })
})
