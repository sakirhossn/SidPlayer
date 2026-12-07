import fs from 'node:fs'
import path from 'node:path'
import { isSupportedVideoExtension } from '../shared/media'
import { canonicalizeExistingDir } from './security'

type FolderChangeCallback = (data: { folder: string; eventType: string; filename: string }) => void

class FolderWatcherManager {
  private watchers = new Map<string, fs.FSWatcher>()
  private changeCallback: FolderChangeCallback | null = null
  private debounceTimers = new Map<string, NodeJS.Timeout>()

  public setCallback(cb: FolderChangeCallback): void {
    this.changeCallback = cb
  }

  public updateFolders(folders: string[]): void {
    const currentFolders = new Set(this.watchers.keys())
    const targetFolders = new Set<string>()
    for (const f of folders) {
      const canon = canonicalizeExistingDir(f)
      if (canon) targetFolders.add(canon)
    }

    for (const folder of currentFolders) {
      if (!targetFolders.has(folder)) {
        this.stopWatching(folder)
      }
    }

    for (const folder of targetFolders) {
      if (!this.watchers.has(folder)) {
        this.startWatching(folder)
      }
    }
  }

  private startWatching(folderPath: string): void {
    try {
      const canon = canonicalizeExistingDir(folderPath)
      if (!canon) return

      const watcher = fs.watch(canon, { recursive: true }, (eventType, filename) => {
        if (!filename) return
        const nameStr = filename.toString()
        const ext = path.extname(nameStr).toLowerCase()
        if (ext && !isSupportedVideoExtension(nameStr)) return

        const key = `${canon}:${nameStr}`
        if (this.debounceTimers.has(key)) {
          clearTimeout(this.debounceTimers.get(key)!)
        }

        const timer = setTimeout(() => {
          this.debounceTimers.delete(key)
          if (this.changeCallback) {
            this.changeCallback({
              folder: canon,
              eventType,
              filename: nameStr
            })
          }
        }, 1500)

        this.debounceTimers.set(key, timer)
      })

      watcher.on('error', (err) => {
        console.warn(`Watcher error for folder ${canon}:`, err)
        this.stopWatching(canon)
      })

      this.watchers.set(canon, watcher)
    } catch (err) {
      console.warn(`Failed to watch folder ${folderPath}:`, err)
    }
  }

  private stopWatching(folderPath: string): void {
    const watcher = this.watchers.get(folderPath)
    if (watcher) {
      try {
        watcher.close()
      } catch {}
      this.watchers.delete(folderPath)
    }
  }

  public stopAll(): void {
    for (const watcher of this.watchers.values()) {
      try {
        watcher.close()
      } catch {}
    }
    this.watchers.clear()
    for (const timer of this.debounceTimers.values()) {
      clearTimeout(timer)
    }
    this.debounceTimers.clear()
  }
}

export const folderWatcher = new FolderWatcherManager()
