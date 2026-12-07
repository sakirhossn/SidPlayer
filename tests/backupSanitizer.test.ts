import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { sanitizeBackupPayload, AppStore } from '../src/main/store'

vi.mock('electron', () => ({
  app: {
    getPath: vi.fn(() => os.tmpdir())
  }
}))

describe('Backup Sanitization, Schema Validation & Store Durability', () => {
  let tmpDir: string

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sidplayer-backup-'))
  })

  afterEach(() => {
    vi.restoreAllMocks()
    fs.rmSync(tmpDir, { recursive: true, force: true })
  })

  it('strips __proto__, constructor, and prototype properties recursively', () => {
    const rawMalicious = JSON.parse(
      '{"validProp": 123, "__proto__": {"polluted": true}, "constructor": {"evil": true}, "prototype": {"bad": true}}'
    )
    const sanitized = sanitizeBackupPayload(rawMalicious) as any

    expect(sanitized.validProp).toBe(123)
    expect(Object.prototype.hasOwnProperty.call(sanitized, '__proto__')).toBe(false)
    expect((sanitized as any).polluted).toBeUndefined()
    expect(sanitized.constructor).toBe(Object)
  })

  it('rejects excessively deep JSON payloads', () => {
    let deep: any = { leaf: 1 }
    for (let i = 0; i < 25; i++) {
      deep = { child: deep }
    }
    expect(() => sanitizeBackupPayload(deep)).toThrow(/maximum nesting depth/i)
  })

  it('rejects oversized backup files and invalid video extensions', () => {
    const storePath = path.join(tmpDir, 'store.json')
    const appStore = new AppStore(storePath)

    const fakeBackup = path.join(tmpDir, 'evil.json')
    fs.writeFileSync(
      fakeBackup,
      JSON.stringify({
        schemaVersion: 2,
        videos: {
          bad1: {
            id: 'bad1',
            path: 'C:\\Windows\\System32\\cmd.exe',
            title: 'Not A Video'
          }
        }
      })
    )

    const preview = appStore.previewBackup(fakeBackup)
    expect(preview.valid).toBe(true)
    expect(preview.videoCount).toBe(0) // Non-video path stripped by schema validation

    // Oversized check
    vi.spyOn(fs, 'statSync').mockReturnValueOnce({
      isFile: () => true,
      size: 60 * 1024 * 1024,
      mtimeMs: Date.now()
    } as any)
    const bigRes = appStore.importBackup(fakeBackup, 'merge')
    expect(bigRes.success).toBe(false)
    expect(bigRes.error).toMatch(/50MB/i)
  })

  it('rolls back in-memory state if disk write fails during backup import', () => {
    const storePath = path.join(tmpDir, 'store.json')
    const appStore = new AppStore(storePath)
    const existingVideoPath = path.join(tmpDir, 'existing.mp4')
    fs.writeFileSync(existingVideoPath, 'v1')

    appStore.upsertVideo({
      id: 'orig_1',
      path: existingVideoPath,
      filename: 'existing.mp4',
      title: 'Original Video',
      duration: 10,
      size: 2,
      resolution: '1080p',
      width: 1920,
      height: 1080,
      fps: 24,
      format: 'mp4',
      videoCodec: 'h264',
      audioCodec: 'aac',
      bitrate: 1000,
      dateAdded: 1,
      dateModified: 1,
      lastPlayed: 0,
      playCount: 0,
      resumePosition: 0,
      completed: false,
      isFavorite: false,
      thumbnailUrl: null,
      subtitles: [],
      audioTracks: [],
      isMissing: false,
      folder: tmpDir,
      fingerprint: '2_10'
    })

    const importVideoPath = path.join(tmpDir, 'imported.mp4')
    fs.writeFileSync(importVideoPath, 'v2')
    const backupFile = path.join(tmpDir, 'backup.json')
    fs.writeFileSync(
      backupFile,
      JSON.stringify({
        schemaVersion: 2,
        videos: {
          imp_1: {
            id: 'imp_1',
            path: importVideoPath,
            title: 'Imported Video'
          }
        }
      })
    )

    vi.spyOn(appStore, 'saveImmediateOrThrow').mockImplementationOnce(() => {
      throw new Error('ENOSPC: no space left on device')
    })

    const res = appStore.importBackup(backupFile, 'replace')
    expect(res.success).toBe(false)
    expect(res.error).toMatch(/ENOSPC/i)
    expect(appStore.getVideos()).toHaveLength(1)
    expect(appStore.getVideos()[0].id).toBe('orig_1')
  })

  it('recovers from .bak file if primary store JSON is corrupted', () => {
    const storePath = path.join(tmpDir, 'store.json')
    const s1 = new AppStore(storePath)
    s1.createPlaylist('Saved Playlist')
    s1.saveImmediateOrThrow()

    // Second save refreshes .bak
    s1.createPlaylist('Second Playlist')
    s1.saveImmediateOrThrow()

    // Corrupt primary file
    fs.writeFileSync(storePath, '{corrupted_json_truncated', 'utf-8')

    const s2 = new AppStore(storePath)
    expect(s2.getPlaylists().length).toBeGreaterThanOrEqual(1)
  })
})
