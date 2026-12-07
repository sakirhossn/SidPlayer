import { app, BrowserWindow, shell } from 'electron'
import { autoUpdater } from 'electron-updater'
import https from 'node:https'
import { UpdateStatus, UpdateInfo, UpdateProgress } from '../shared/types'
import { isApprovedExternalUrl } from './security'

const GITHUB_OWNER = 'sakirhossn'
const GITHUB_REPO = 'SidPlayer'
const RELEASES_PAGE_URL = `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}/releases`

export function isPortableBuild(): boolean {
  return Boolean(process.env.PORTABLE_EXECUTABLE_DIR)
}

export function compareSemver(current: string, latest: string): boolean {
  const parse = (ver: string) => {
    const cleaned = ver.trim().replace(/^v/i, '')
    const [core, pre] = cleaned.split('-', 2)
    const nums = core.split('.').map((p) => {
      const n = parseInt(p, 10)
      return Number.isFinite(n) && n >= 0 ? n : 0
    })
    return {
      major: nums[0] || 0,
      minor: nums[1] || 0,
      patch: nums[2] || 0,
      pre: pre || ''
    }
  }

  const c = parse(current)
  const l = parse(latest)

  if (l.major !== c.major) return l.major > c.major
  if (l.minor !== c.minor) return l.minor > c.minor
  if (l.patch !== c.patch) return l.patch > c.patch

  // Stable release > pre-release with same major.minor.patch
  if (c.pre && !l.pre) return true
  if (!c.pre && l.pre) return false
  if (c.pre && l.pre) return l.pre > c.pre
  return false
}

let updateStatus: UpdateStatus = {
  status: 'idle',
  currentVersion: typeof app !== 'undefined' && app?.getVersion ? app.getVersion() : '2.0.1',
  isPortable: isPortableBuild(),
  signedRelease: false
}

let targetWindow: BrowserWindow | null = null

function sendStatusToRenderer(status: UpdateStatus) {
  updateStatus = {
    ...status,
    isPortable: isPortableBuild(),
    signedRelease: false
  }
  if (targetWindow && !targetWindow.isDestroyed()) {
    targetWindow.webContents.send('updater-status-changed', updateStatus)
  }
}

async function fetchLatestGitHubRelease(): Promise<{
  ok: boolean
  version?: string
  releaseNotes?: string
  downloadUrl?: string
  publishedAt?: string
  error?: string
}> {
  return new Promise((resolve) => {
    const options = {
      hostname: 'api.github.com',
      path: `/repos/${GITHUB_OWNER}/${GITHUB_REPO}/releases/latest`,
      headers: {
        'User-Agent': 'SidPlayer-Desktop-App',
        Accept: 'application/vnd.github+json'
      },
      timeout: 8000
    }

    const req = https.get(options, (res) => {
      let data = ''
      let abortedForSize = false
      res.on('data', (chunk) => {
        if (data.length + chunk.length > 512 * 1024) {
          abortedForSize = true
          req.destroy()
          return
        }
        data += chunk
      })
      res.on('end', () => {
        if (abortedForSize) {
          resolve({ ok: false, error: 'GitHub API response exceeded size limit' })
          return
        }
        if (res.statusCode !== 200) {
          resolve({ ok: false, error: `GitHub API returned HTTP ${res.statusCode}` })
          return
        }
        try {
          const parsed = JSON.parse(data)
          const tagName = String(parsed.tag_name || '')
          const version = tagName.replace(/^v/i, '')
          const rawUrl = String(parsed.html_url || RELEASES_PAGE_URL)
          const downloadUrl = isApprovedExternalUrl(rawUrl) ? rawUrl : RELEASES_PAGE_URL
          resolve({
            ok: true,
            version,
            releaseNotes: typeof parsed.body === 'string' ? parsed.body : 'No release notes provided.',
            downloadUrl,
            publishedAt: typeof parsed.published_at === 'string' ? parsed.published_at : undefined
          })
        } catch {
          resolve({ ok: false, error: 'Failed to parse GitHub release metadata' })
        }
      })
    })

    req.on('error', (err) => resolve({ ok: false, error: err.message || 'Network error while checking updates' }))
    req.on('timeout', () => {
      req.destroy()
      resolve({ ok: false, error: 'Update check timed out' })
    })
  })
}

export function getUpdateStatus(): UpdateStatus {
  return updateStatus
}

export async function checkForAppUpdates(): Promise<UpdateStatus> {
  const currentVersion = app.getVersion()
  sendStatusToRenderer({
    status: 'checking',
    currentVersion
  })

  // Unpackaged dev or Portable builds use manual GitHub Release verification
  if (!app.isPackaged || isPortableBuild()) {
    const gh = await fetchLatestGitHubRelease()
    if (!gh.ok || !gh.version) {
      sendStatusToRenderer({
        status: 'error',
        currentVersion,
        error: gh.error || 'Unable to reach GitHub Releases'
      })
      return updateStatus
    }

    if (compareSemver(currentVersion, gh.version)) {
      sendStatusToRenderer({
        status: 'available',
        currentVersion,
        updateInfo: {
          version: gh.version,
          releaseDate: gh.publishedAt,
          releaseNotes: gh.releaseNotes,
          downloadUrl: gh.downloadUrl
        }
      })
    } else {
      sendStatusToRenderer({
        status: 'not-available',
        currentVersion
      })
    }
    return updateStatus
  }

  try {
    await autoUpdater.checkForUpdates()
  } catch (err: any) {
    sendStatusToRenderer({
      status: 'error',
      currentVersion,
      error: err?.message || 'Failed to check for updates'
    })
  }
  return updateStatus
}

export async function downloadAppUpdate(): Promise<{ success: boolean; error?: string; openedBrowser?: boolean }> {
  const targetUrl = updateStatus.updateInfo?.downloadUrl
  const safeUrl = targetUrl && isApprovedExternalUrl(targetUrl) ? targetUrl : RELEASES_PAGE_URL

  if (!app.isPackaged || isPortableBuild()) {
    await shell.openExternal(safeUrl)
    return { success: true, openedBrowser: true }
  }

  try {
    sendStatusToRenderer({
      status: 'downloading',
      currentVersion: app.getVersion(),
      updateInfo: updateStatus.updateInfo
    })
    await autoUpdater.downloadUpdate()
    return { success: true }
  } catch (err: any) {
    sendStatusToRenderer({
      status: 'error',
      currentVersion: app.getVersion(),
      error: err?.message || 'Failed to download update'
    })
    return { success: false, error: err?.message || 'Failed to download update' }
  }
}

export function quitAndInstallAppUpdate(): void {
  if (app.isPackaged && !isPortableBuild() && updateStatus.status === 'downloaded') {
    autoUpdater.quitAndInstall(false, true)
  }
}

export function initAutoUpdater(mainWindow: BrowserWindow): void {
  targetWindow = mainWindow
  updateStatus = {
    status: 'idle',
    currentVersion: app.getVersion(),
    isPortable: isPortableBuild(),
    signedRelease: false
  }

  autoUpdater.autoDownload = false
  autoUpdater.autoInstallOnAppQuit = false

  autoUpdater.on('checking-for-update', () => {
    sendStatusToRenderer({
      status: 'checking',
      currentVersion: app.getVersion()
    })
  })

  autoUpdater.on('update-available', (info) => {
    const candidateUrl = `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}/releases/tag/v${info.version}`
    const updateInfo: UpdateInfo = {
      version: info.version,
      releaseDate: info.releaseDate,
      releaseNotes: typeof info.releaseNotes === 'string' ? info.releaseNotes : undefined,
      downloadUrl: isApprovedExternalUrl(candidateUrl) ? candidateUrl : RELEASES_PAGE_URL
    }

    sendStatusToRenderer({
      status: 'available',
      currentVersion: app.getVersion(),
      updateInfo
    })
  })

  autoUpdater.on('update-not-available', () => {
    sendStatusToRenderer({
      status: 'not-available',
      currentVersion: app.getVersion()
    })
  })

  autoUpdater.on('download-progress', (prog) => {
    const progress: UpdateProgress = {
      percent: Math.round(prog.percent * 10) / 10,
      bytesPerSecond: prog.bytesPerSecond,
      transferred: prog.transferred,
      total: prog.total
    }

    sendStatusToRenderer({
      status: 'downloading',
      currentVersion: app.getVersion(),
      updateInfo: updateStatus.updateInfo,
      progress
    })
  })

  autoUpdater.on('update-downloaded', (info) => {
    sendStatusToRenderer({
      status: 'downloaded',
      currentVersion: app.getVersion(),
      updateInfo: {
        version: info.version,
        releaseDate: info.releaseDate
      }
    })
  })

  autoUpdater.on('error', (err) => {
    console.warn('electron-updater error:', err?.message || err)
    sendStatusToRenderer({
      status: 'error',
      currentVersion: app.getVersion(),
      error: err?.message || 'Update check failed'
    })
  })
}
