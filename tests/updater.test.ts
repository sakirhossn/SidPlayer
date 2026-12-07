import { describe, it, expect, afterEach } from 'vitest'
import { compareSemver, isPortableBuild } from '../src/main/updater'

describe('Updater Semver & Portable Detection', () => {
  const originalPortableDir = process.env.PORTABLE_EXECUTABLE_DIR

  afterEach(() => {
    if (originalPortableDir === undefined) {
      delete process.env.PORTABLE_EXECUTABLE_DIR
    } else {
      process.env.PORTABLE_EXECUTABLE_DIR = originalPortableDir
    }
  })

  it('compares semantic versions accurately including pre-releases', () => {
    expect(compareSemver('2.0.1', '2.1.0')).toBe(true)
    expect(compareSemver('v2.0.1', 'v2.0.2')).toBe(true)
    expect(compareSemver('2.1.0', '2.1.0')).toBe(false)
    expect(compareSemver('2.2.0', '2.1.9')).toBe(false)
    expect(compareSemver('2.1.0-beta.1', '2.1.0')).toBe(true)
    expect(compareSemver('2.1.0', '2.1.0-beta.1')).toBe(false)
  })

  it('detects portable environment via PORTABLE_EXECUTABLE_DIR', () => {
    delete process.env.PORTABLE_EXECUTABLE_DIR
    expect(isPortableBuild()).toBe(false)
    process.env.PORTABLE_EXECUTABLE_DIR = 'D:\\Portable\\SidPlayer'
    expect(isPortableBuild()).toBe(true)
  })
})
