import { app } from 'electron'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import { execFile } from 'node:child_process'
import { SUPPORTED_VIDEO_EXTENSIONS } from '../shared/media'

export const VIDEO_EXTENSIONS: string[] = [...SUPPORTED_VIDEO_EXTENSIONS]

function getTargetExePath(): string {
  if (app.isPackaged) {
    return app.getPath('exe')
  }
  const builtExe = path.join(process.cwd(), 'release', 'win-unpacked', 'SidPlayer.exe')
  if (fs.existsSync(builtExe)) {
    return builtExe
  }
  return app.getPath('exe')
}

function validateExePathForReg(exePath: string): string {
  if (!exePath || !path.isAbsolute(exePath)) {
    throw new Error('Executable path must be absolute')
  }
  if (/["\r\n\0]/.test(exePath)) {
    throw new Error('Executable path contains unsafe characters')
  }
  return exePath
}

function runRegImport(regFilePath: string): Promise<void> {
  return new Promise((resolve, reject) => {
    execFile('reg.exe', ['import', regFilePath], { timeout: 10000, windowsHide: true }, (error, _stdout, stderr) => {
      if (error) {
        reject(new Error(stderr || error.message))
      } else {
        resolve()
      }
    })
  })
}

export function generateRegistrationReg(exePath: string): string {
  const safeExe = validateExePathForReg(exePath)
  const escapedExe = safeExe.replace(/\\/g, '\\\\')
  let reg = 'Windows Registry Editor Version 5.00\r\n\r\n'

  reg += '[HKEY_CURRENT_USER\\Software\\Classes\\Applications\\SidPlayer.exe]\r\n'
  reg += '"FriendlyAppName"="SidPlayer"\r\n'
  reg += '"ApplicationCompany"="SidPlayer Team"\r\n'
  reg += `"Icon"="\\"${escapedExe}\\",0"\r\n\r\n`

  reg += '[HKEY_CURRENT_USER\\Software\\Classes\\Applications\\SidPlayer.exe\\DefaultIcon]\r\n'
  reg += `@="\\"${escapedExe}\\",0"\r\n\r\n`

  reg += '[HKEY_CURRENT_USER\\Software\\Classes\\Applications\\SidPlayer.exe\\shell\\open\\command]\r\n'
  reg += `@="\\"${escapedExe}\\" \\"%1\\""\r\n\r\n`

  reg += '[HKEY_CURRENT_USER\\Software\\Classes\\Applications\\SidPlayer.exe\\SupportedTypes]\r\n'
  for (const ext of VIDEO_EXTENSIONS) {
    reg += `"${ext}"=""\r\n`
  }
  reg += '\r\n'

  reg += '[HKEY_CURRENT_USER\\Software\\Classes\\SidPlayer.Video]\r\n'
  reg += '@="Video File"\r\n\r\n'

  reg += '[HKEY_CURRENT_USER\\Software\\Classes\\SidPlayer.Video\\DefaultIcon]\r\n'
  reg += `@="\\"${escapedExe}\\",0"\r\n\r\n`

  reg += '[HKEY_CURRENT_USER\\Software\\Classes\\SidPlayer.Video\\shell\\open\\command]\r\n'
  reg += `@="\\"${escapedExe}\\" \\"%1\\""\r\n\r\n`

  reg += '[HKEY_CURRENT_USER\\Software\\Classes\\SystemFileAssociations\\video\\shell\\SidPlayer]\r\n'
  reg += '@="Play with SidPlayer"\r\n'
  reg += `"Icon"="\\"${escapedExe}\\",0"\r\n\r\n`

  reg += '[HKEY_CURRENT_USER\\Software\\Classes\\SystemFileAssociations\\video\\shell\\SidPlayer\\command]\r\n'
  reg += `@="\\"${escapedExe}\\" \\"%1\\""\r\n\r\n`

  reg += '[HKEY_CURRENT_USER\\Software\\Classes\\Directory\\shell\\SidPlayer]\r\n'
  reg += '@="Play with SidPlayer"\r\n'
  reg += `"Icon"="\\"${escapedExe}\\",0"\r\n\r\n`

  reg += '[HKEY_CURRENT_USER\\Software\\Classes\\Directory\\shell\\SidPlayer\\command]\r\n'
  reg += `@="\\"${escapedExe}\\" \\"%1\\""\r\n\r\n`

  for (const ext of VIDEO_EXTENSIONS) {
    reg += `[HKEY_CURRENT_USER\\Software\\Classes\\${ext}\\OpenWithProgids]\r\n`
    reg += '"SidPlayer.Video"=""\r\n\r\n'
    reg += `[HKEY_CURRENT_USER\\Software\\Classes\\${ext}\\OpenWithList\\SidPlayer.exe]\r\n\r\n`
  }

  return reg
}

export function generateUnregistrationReg(): string {
  let reg = 'Windows Registry Editor Version 5.00\r\n\r\n'
  reg += '[-HKEY_CURRENT_USER\\Software\\Classes\\Applications\\SidPlayer.exe]\r\n\r\n'
  reg += '[-HKEY_CURRENT_USER\\Software\\Classes\\SidPlayer.Video]\r\n\r\n'
  reg += '[-HKEY_CURRENT_USER\\Software\\Classes\\SystemFileAssociations\\video\\shell\\SidPlayer]\r\n\r\n'
  reg += '[-HKEY_CURRENT_USER\\Software\\Classes\\Directory\\shell\\SidPlayer]\r\n\r\n'

  for (const ext of VIDEO_EXTENSIONS) {
    reg += `[HKEY_CURRENT_USER\\Software\\Classes\\${ext}\\OpenWithProgids]\r\n`
    reg += '"SidPlayer.Video"=-\r\n\r\n'
    reg += `[-HKEY_CURRENT_USER\\Software\\Classes\\${ext}\\OpenWithList\\SidPlayer.exe]\r\n\r\n`
  }

  return reg
}

export async function registerWindowsContextMenu(exePathOverride?: string): Promise<{ success: boolean; error?: string }> {
  if (process.platform !== 'win32') {
    return { success: false, error: 'Context menu integration is only supported on Windows.' }
  }

  const exePath = exePathOverride || getTargetExePath()
  const regContent = generateRegistrationReg(exePath)
  const tmpPath = path.join(os.tmpdir(), `sidplayer_register_${process.pid}_${crypto.randomUUID()}.reg`)

  try {
    fs.writeFileSync(tmpPath, '\ufeff' + regContent, { encoding: 'utf16le' })
    await runRegImport(tmpPath)
    return { success: true }
  } catch (err: any) {
    return { success: false, error: err.message || 'Failed to import registry file.' }
  } finally {
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath)
    } catch {}
  }
}

export async function unregisterWindowsContextMenu(): Promise<{ success: boolean; error?: string }> {
  if (process.platform !== 'win32') {
    return { success: false, error: 'Context menu integration is only supported on Windows.' }
  }

  const regContent = generateUnregistrationReg()
  const tmpPath = path.join(os.tmpdir(), `sidplayer_unregister_${process.pid}_${crypto.randomUUID()}.reg`)

  try {
    fs.writeFileSync(tmpPath, '\ufeff' + regContent, { encoding: 'utf16le' })
    await runRegImport(tmpPath)
    return { success: true }
  } catch (err: any) {
    return { success: false, error: err.message || 'Failed to remove registry entries.' }
  } finally {
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath)
    } catch {}
  }
}

export async function isWindowsContextMenuRegistered(): Promise<boolean> {
  if (process.platform !== 'win32') return false
  return new Promise<boolean>((resolve) => {
    execFile('reg.exe', ['query', 'HKCU\\Software\\Classes\\Applications\\SidPlayer.exe'], { timeout: 5000, windowsHide: true }, (error) => {
      resolve(!error)
    })
  })
}
