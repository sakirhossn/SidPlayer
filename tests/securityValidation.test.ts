import { describe, it, expect } from 'vitest'
import {
  assertBoolean,
  assertFiniteNumber,
  assertNonEmptyString,
  isApprovedExternalUrl,
  validateIpcSender
} from '../src/main/security'

describe('Electron IPC Sender, Origin & Runtime Schema Validation', () => {
  const createMockEvent = (senderId: number, frameUrl: string, isMainFrame = true) => {
    const mainFrame = { url: frameUrl }
    const senderFrame = isMainFrame ? mainFrame : { url: frameUrl }
    const win = {
      isDestroyed: () => false,
      webContents: {
        id: 1,
        mainFrame
      }
    } as any
    const event = {
      sender: { id: senderId, isDestroyed: () => false },
      senderFrame
    } as any
    return { win, event }
  }

  it('accepts trusted main-frame IPC calls from app://sidplayer origin', () => {
    const { win, event } = createMockEvent(1, 'app://sidplayer/index.html', true)
    expect(() =>
      validateIpcSender(event, {
        getMainWindow: () => win,
        prodAppOrigin: 'app://sidplayer'
      })
    ).not.toThrow()
  })

  it('rejects IPC calls from untrusted subframes / iframes', () => {
    const { win, event } = createMockEvent(1, 'app://sidplayer/index.html', false)
    expect(() =>
      validateIpcSender(event, {
        getMainWindow: () => win,
        prodAppOrigin: 'app://sidplayer'
      })
    ).toThrow(/non-main-frame/i)
  })

  it('rejects IPC calls from unexpected origins or wrong webContents ID', () => {
    const wrongOrigin = createMockEvent(1, 'https://evil.example/payload.html', true)
    expect(() =>
      validateIpcSender(wrongOrigin.event, {
        getMainWindow: () => wrongOrigin.win,
        prodAppOrigin: 'app://sidplayer'
      })
    ).toThrow(/unauthorized origin/i)

    const wrongSender = createMockEvent(99, 'app://sidplayer/index.html', true)
    expect(() =>
      validateIpcSender(wrongSender.event, {
        getMainWindow: () => wrongSender.win,
        prodAppOrigin: 'app://sidplayer'
      })
    ).toThrow(/untrusted sender/i)
  })

  it('allows only approved HTTPS external URLs', () => {
    expect(isApprovedExternalUrl('https://github.com/sakirhossn/SidPlayer/releases')).toBe(true)
    expect(isApprovedExternalUrl('https://ffmpeg.org/download.html')).toBe(true)
    expect(isApprovedExternalUrl('http://github.com/sakirhossn/SidPlayer')).toBe(false)
    expect(isApprovedExternalUrl('file:///C:/Windows/System32/cmd.exe')).toBe(false)
    expect(isApprovedExternalUrl('https://evil.com/sakirhossn/SidPlayer')).toBe(false)
    expect(isApprovedExternalUrl('javascript:alert(1)')).toBe(false)
  })

  it('validates runtime IPC primitives strictly', () => {
    expect(assertNonEmptyString('abc', 'id')).toBe('abc')
    expect(() => assertNonEmptyString('', 'id')).toThrow()
    expect(() => assertNonEmptyString('bad\0path', 'path')).toThrow()
    expect(assertFiniteNumber(42, 'num', 0, 100)).toBe(42)
    expect(() => assertFiniteNumber(NaN, 'num')).toThrow()
    expect(() => assertFiniteNumber(200, 'num', 0, 100)).toThrow()
    expect(assertBoolean(true, 'flag')).toBe(true)
    expect(() => assertBoolean('true', 'flag')).toThrow()
  })
})
