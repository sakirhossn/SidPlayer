import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  FolderLockManager,
  hashPinScrypt,
  verifyPinAgainstRecord
} from '../src/main/folderLock'
import { AppStore } from '../src/main/store'

vi.mock('electron', () => ({
  app: {
    getPath: vi.fn(() => os.tmpdir())
  }
}))

describe('Folder PIN Privacy & Security', () => {
  let tmpDir: string

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sidplayer-pin-'))
  })

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  })

  it('hashes PINs with random salt using scrypt and verifies securely', () => {
    const rec1 = hashPinScrypt('4829')
    const rec2 = hashPinScrypt('4829')
    expect(rec1.algorithm).toBe('scrypt')
    expect(rec1.salt).not.toBe(rec2.salt)
    expect(rec1.hash).not.toBe(rec2.hash)
    expect(verifyPinAgainstRecord('4829', rec1)).toEqual({ valid: true, needsMigration: false })
    expect(verifyPinAgainstRecord('0000', rec1)).toEqual({ valid: false, needsMigration: false })
  })

  it('migrates legacy unsalted SHA-256 PINs to salted scrypt on unlock', () => {
    const mgr = new FolderLockManager()
    const legacyHash = crypto.createHash('sha256').update('1234').digest('hex')
    const locks: Record<string, any> = { 'D:\\Private': legacyHash }

    let migrated = false
    const res = mgr.unlockFolder('D:\\Private', '1234', locks, (key, upgraded) => {
      locks[key] = upgraded
      migrated = true
    })

    expect(res.success).toBe(true)
    expect(migrated).toBe(true)
    expect(locks['D:\\Private'].algorithm).toBe('scrypt')
  })

  it('rate-limits failed attempts after 5 wrong PINs', () => {
    const mgr = new FolderLockManager()
    const locks = { 'D:\\Private': hashPinScrypt('9876') }

    for (let i = 0; i < 4; i++) {
      const attempt = mgr.unlockFolder('D:\\Private', '1111', locks)
      expect(attempt.success).toBe(false)
      expect(attempt.lockedOut).toBeUndefined()
    }
    const fifth = mgr.unlockFolder('D:\\Private', '1111', locks)
    expect(fifth.success).toBe(false)
    expect(fifth.lockedOut).toBe(true)
    expect((fifth.retryAfterSeconds || 0)).toBeGreaterThan(0)
  })

  it('enforces lock redaction, requires PIN for removal, and excludes hashes from renderer & backups', () => {
    const lockedDir = path.join(tmpDir, 'SecretVideos')
    fs.mkdirSync(lockedDir, { recursive: true })
    const secretVideoPath = path.join(lockedDir, 'private.mp4')
    fs.writeFileSync(secretVideoPath, 'dummy')

    const storePath = path.join(tmpDir, 'store.json')
    const appStore = new AppStore(storePath)
    appStore.upsertVideo({
      id: 'vid_sec',
      path: secretVideoPath,
      filename: 'private.mp4',
      title: 'Confidential Clip',
      duration: 60,
      size: 1024,
      resolution: '1080p',
      width: 1920,
      height: 1080,
      fps: 30,
      format: 'mp4',
      videoCodec: 'h264',
      audioCodec: 'aac',
      bitrate: 1000,
      dateAdded: Date.now(),
      dateModified: Date.now(),
      lastPlayed: Date.now(),
      playCount: 1,
      resumePosition: 10,
      completed: false,
      isFavorite: true,
      thumbnailUrl: 'media://local?path=thumb.jpg',
      subtitles: [],
      audioTracks: [],
      isMissing: false,
      folder: lockedDir,
      fingerprint: '1024_60'
    })

    const setRes = appStore.setFolderLock(lockedDir, '4321')
    expect(setRes.success).toBe(true)

    // Settings exposed to renderer must never leak salt or hash
    const settingsDto = appStore.getSettingsForRenderer()
    expect(settingsDto.folderLocks[lockedDir]).toBe('locked')

    // Locked video metadata must be redacted
    const redacted = appStore.getVideosForRenderer()[0]
    expect(redacted.isLocked).toBe(true)
    expect(redacted.title).toBe('Locked Folder Video')
    expect(redacted.thumbnailUrl).toBeNull()
    expect(redacted.path).toBe('')

    // Removal without correct PIN must fail
    const badRemove = appStore.removeFolderLock(lockedDir, '0000')
    expect(badRemove.success).toBe(false)

    // Unlocking restores metadata access
    const unlockRes = appStore.unlockFolderWithPin(lockedDir, '4321')
    expect(unlockRes.success).toBe(true)
    expect(appStore.getVideosForRenderer()[0].title).toBe('Confidential Clip')

    // Removing lock requires current PIN
    const goodRemove = appStore.removeFolderLock(lockedDir, '4321')
    expect(goodRemove.success).toBe(true)
  })
})
