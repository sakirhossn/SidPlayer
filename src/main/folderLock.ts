import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { FolderLockActionResult } from '../shared/types'

export interface StoredFolderLockRecord {
  algorithm: 'scrypt'
  salt: string
  hash: string
  keylen: number
  cost: number
  updatedAt: number
}

export type LegacyOrModernLockValue = string | StoredFolderLockRecord

const SCRYPT_COST = 16384
const SCRYPT_BLOCK_SIZE = 8
const SCRYPT_PARALLELIZATION = 1
const SCRYPT_KEYLEN = 64

const MAX_FAILED_ATTEMPTS = 5
const BASE_LOCKOUT_MS = 30_000
const MAX_LOCKOUT_MS = 5 * 60_000
const DEFAULT_AUTO_LOCK_MINUTES = 15

function normalizePathKey(targetPath: string): string {
  const resolved = path.resolve(targetPath)
  try {
    if (fs.existsSync(resolved)) {
      const real = fs.realpathSync(resolved)
      return process.platform === 'win32' ? real.toLowerCase() : real
    }
  } catch {
    // Fall back to resolved path if realpath fails
  }
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved
}

export function isWithinLockedDirectory(fileOrDirPath: string, lockedDirPath: string): boolean {
  if (!fileOrDirPath || !lockedDirPath) return false
  const target = normalizePathKey(fileOrDirPath)
  const locked = normalizePathKey(lockedDirPath)
  if (target === locked) return true
  const rel = path.relative(locked, target)
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel)
}

export function hashPinScrypt(pin: string, saltHex?: string): StoredFolderLockRecord {
  const salt = saltHex || crypto.randomBytes(16).toString('hex')
  const derived = crypto.scryptSync(pin, salt, SCRYPT_KEYLEN, {
    N: SCRYPT_COST,
    r: SCRYPT_BLOCK_SIZE,
    p: SCRYPT_PARALLELIZATION
  })
  return {
    algorithm: 'scrypt',
    salt,
    hash: derived.toString('hex'),
    keylen: SCRYPT_KEYLEN,
    cost: SCRYPT_COST,
    updatedAt: Date.now()
  }
}

export function verifyPinAgainstRecord(
  pin: string,
  stored: LegacyOrModernLockValue
): { valid: boolean; needsMigration: boolean } {
  if (!pin || typeof pin !== 'string') {
    return { valid: false, needsMigration: false }
  }

  if (typeof stored === 'object' && stored !== null && stored.algorithm === 'scrypt') {
    try {
      const expected = Buffer.from(stored.hash, 'hex')
      const actual = crypto.scryptSync(pin, stored.salt, stored.keylen || SCRYPT_KEYLEN, {
        N: stored.cost || SCRYPT_COST,
        r: SCRYPT_BLOCK_SIZE,
        p: SCRYPT_PARALLELIZATION
      })
      if (expected.length !== actual.length) {
        return { valid: false, needsMigration: false }
      }
      return { valid: crypto.timingSafeEqual(expected, actual), needsMigration: false }
    } catch {
      return { valid: false, needsMigration: false }
    }
  }

  // Legacy migration support: unsalted SHA-256 hex or legacy plaintext PIN
  if (typeof stored === 'string' && stored.length > 0) {
    const legacySha256 = crypto.createHash('sha256').update(pin).digest('hex')
    const storedBuf = Buffer.from(stored, 'utf-8')
    const shaBuf = Buffer.from(legacySha256, 'utf-8')
    if (storedBuf.length === shaBuf.length && crypto.timingSafeEqual(storedBuf, shaBuf)) {
      return { valid: true, needsMigration: true }
    }
    const rawBuf = Buffer.from(pin, 'utf-8')
    if (storedBuf.length === rawBuf.length && crypto.timingSafeEqual(storedBuf, rawBuf)) {
      return { valid: true, needsMigration: true }
    }
  }

  return { valid: false, needsMigration: false }
}

interface AttemptState {
  failures: number
  lockedUntil: number
}

export class FolderLockManager {
  private unlockedAt = new Map<string, number>()
  private attempts = new Map<string, AttemptState>()
  private autoLockMinutes = DEFAULT_AUTO_LOCK_MINUTES

  public setAutoLockMinutes(minutes?: number): void {
    if (typeof minutes === 'number' && Number.isFinite(minutes) && minutes >= 0 && minutes <= 240) {
      this.autoLockMinutes = minutes
    }
  }

  public getAutoLockMinutes(): number {
    return this.autoLockMinutes
  }

  public validatePinFormat(pin: string): string | null {
    if (typeof pin !== 'string') return 'PIN must be a string'
    const trimmed = pin.trim()
    if (trimmed.length < 4 || trimmed.length > 16) {
      return 'PIN must be between 4 and 16 characters'
    }
    return null
  }

  public findMatchingLockKey(
    targetPath: string,
    locks: Record<string, LegacyOrModernLockValue>
  ): string | null {
    if (!targetPath || !locks) return null
    for (const key of Object.keys(locks)) {
      if (isWithinLockedDirectory(targetPath, key)) {
        return key
      }
    }
    return null
  }

  public isFolderUnlocked(folderPath: string): boolean {
    const key = normalizePathKey(folderPath)
    const ts = this.unlockedAt.get(key)
    if (!ts) return false

    if (this.autoLockMinutes > 0) {
      const elapsed = Date.now() - ts
      if (elapsed > this.autoLockMinutes * 60_000) {
        this.unlockedAt.delete(key)
        return false
      }
    }
    return true
  }

  public touchFolderActivity(folderPath: string): void {
    const key = normalizePathKey(folderPath)
    if (this.unlockedAt.has(key)) {
      this.unlockedAt.set(key, Date.now())
    }
  }

  public isPathLocked(
    targetPath: string,
    locks: Record<string, LegacyOrModernLockValue>
  ): boolean {
    const lockKey = this.findMatchingLockKey(targetPath, locks)
    if (!lockKey) return false
    return !this.isFolderUnlocked(lockKey)
  }

  public getUnlockedFolders(locks: Record<string, LegacyOrModernLockValue>): string[] {
    const active: string[] = []
    for (const folder of Object.keys(locks || {})) {
      if (this.isFolderUnlocked(folder)) {
        active.push(folder)
      }
    }
    return active
  }

  public unlockFolder(
    folderPath: string,
    pin: string,
    locks: Record<string, LegacyOrModernLockValue>,
    onMigrate?: (folderKey: string, upgraded: StoredFolderLockRecord) => void
  ): FolderLockActionResult {
    const lockKey = this.findMatchingLockKey(folderPath, locks) || folderPath
    const stored = locks[lockKey]
    if (!stored) {
      return { success: true }
    }

    const attemptKey = normalizePathKey(lockKey)
    const now = Date.now()
    const state = this.attempts.get(attemptKey)

    if (state && state.lockedUntil > now) {
      const retryAfterSeconds = Math.ceil((state.lockedUntil - now) / 1000)
      return {
        success: false,
        lockedOut: true,
        retryAfterSeconds,
        remainingAttempts: 0,
        error: `Too many failed attempts. Try again in ${retryAfterSeconds}s.`
      }
    }

    const { valid, needsMigration } = verifyPinAgainstRecord(pin, stored)
    if (!valid) {
      const failures = (state?.failures || 0) + 1
      let lockedUntil = 0
      if (failures >= MAX_FAILED_ATTEMPTS) {
        const exponent = Math.min(4, failures - MAX_FAILED_ATTEMPTS)
        lockedUntil = now + Math.min(MAX_LOCKOUT_MS, BASE_LOCKOUT_MS * Math.pow(2, exponent))
      }
      this.attempts.set(attemptKey, { failures, lockedUntil })
      if (lockedUntil > now) {
        const retryAfterSeconds = Math.ceil((lockedUntil - now) / 1000)
        return {
          success: false,
          lockedOut: true,
          retryAfterSeconds,
          remainingAttempts: 0,
          error: `Too many failed attempts. Locked for ${retryAfterSeconds}s.`
        }
      }
      return {
        success: false,
        remainingAttempts: Math.max(0, MAX_FAILED_ATTEMPTS - failures),
        error: `Incorrect PIN (${MAX_FAILED_ATTEMPTS - failures} attempts left)`
      }
    }

    this.attempts.delete(attemptKey)
    this.unlockedAt.set(attemptKey, now)

    if (needsMigration && onMigrate) {
      onMigrate(lockKey, hashPinScrypt(pin))
    }

    return { success: true }
  }

  public lockFolder(folderPath: string): void {
    this.unlockedAt.delete(normalizePathKey(folderPath))
  }

  public lockAll(): void {
    this.unlockedAt.clear()
  }

  public resetForTesting(): void {
    this.unlockedAt.clear()
    this.attempts.clear()
    this.autoLockMinutes = DEFAULT_AUTO_LOCK_MINUTES
  }
}

export const folderLockManager = new FolderLockManager()
