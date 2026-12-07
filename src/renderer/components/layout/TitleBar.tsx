import React, { useState, useEffect } from 'react'
import { Play, Minus, Square, X, Copy, Search, Film } from 'lucide-react'
import { usePlayerStore } from '../../stores/usePlayerStore'

interface TitleBarProps {
  onOpenCommandPalette: () => void
}

export const TitleBar: React.FC<TitleBarProps> = ({ onOpenCommandPalette }) => {
  const [isMaximized, setIsMaximized] = useState(false)
  const { currentVideo } = usePlayerStore()

  useEffect(() => {
    if (window.electronAPI) {
      window.electronAPI.window.isMaximized().then(setIsMaximized)
      const unbind = window.electronAPI.window.onMaximizeChange(setIsMaximized)
      return () => {
        unbind?.()
      }
    }
  }, [])

  const handleMinimize = (e: React.MouseEvent) => {
    e.stopPropagation()
    window.electronAPI?.window.minimize()
  }
  const handleMaximize = (e: React.MouseEvent) => {
    e.stopPropagation()
    window.electronAPI?.window.maximize()
  }
  const handleClose = (e: React.MouseEvent) => {
    e.stopPropagation()
    window.electronAPI?.window.close()
  }

  return (
    <div className="h-10 bg-sid-950/95 border-b border-white/[0.07] flex items-center justify-between px-3 text-xs select-none app-drag-region z-50">
      <div className="flex items-center gap-2 app-no-drag">
        <div className="w-5 h-5 rounded bg-gradient-to-br from-amber-500 to-amber-700 flex items-center justify-center text-zinc-950 shadow-sm shadow-amber-900/40">
          <Play className="w-3 h-3 fill-current ml-0.5" />
        </div>
        <span className="font-semibold tracking-wide text-sid-100 text-sm">SidPlayer</span>
      </div>

      <div className="flex-1 flex items-center justify-center max-w-md mx-4 app-no-drag">
        {currentVideo ? (
          <div className="flex items-center gap-1.5 text-sid-300 font-medium truncate text-xs">
            <Film className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span className="truncate">{currentVideo.title}</span>
          </div>
        ) : (
          <button
            onClick={(e) => {
              e.stopPropagation()
              onOpenCommandPalette()
            }}
            aria-label="Search videos or open command palette"
            className="w-full h-6 px-3 rounded-md bg-sid-900 border border-white/[0.08] hover:border-amber-500/40 text-sid-400 hover:text-sid-200 flex items-center justify-between transition-colors app-no-drag group cursor-pointer text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/70"
          >
            <div className="flex items-center gap-2">
              <Search className="w-3 h-3 text-sid-500 group-hover:text-amber-400 transition-colors" />
              <span>Search videos or commands...</span>
            </div>
            <kbd className="text-[10px] bg-sid-800 px-1.5 py-0.5 rounded text-sid-400 border border-white/[0.06]">
              Ctrl K
            </kbd>
          </button>
        )}
      </div>

      <div className="flex items-center app-no-drag">
        <button
          onClick={handleMinimize}
          aria-label="Minimize window"
          className="w-10 h-10 flex items-center justify-center text-sid-400 hover:text-white hover:bg-white/[0.08] transition-colors app-no-drag cursor-pointer"
          title="Minimize"
        >
          <Minus className="w-3.5 h-3.5 pointer-events-none" />
        </button>
        <button
          onClick={handleMaximize}
          aria-label={isMaximized ? 'Restore window' : 'Maximize window'}
          className="w-10 h-10 flex items-center justify-center text-sid-400 hover:text-white hover:bg-white/[0.08] transition-colors app-no-drag cursor-pointer"
          title={isMaximized ? 'Restore' : 'Maximize'}
        >
          {isMaximized ? (
            <Copy className="w-3 h-3 rotate-180 pointer-events-none" />
          ) : (
            <Square className="w-3 h-3 pointer-events-none" />
          )}
        </button>
        <button
          onClick={handleClose}
          aria-label="Close window"
          className="w-10 h-10 flex items-center justify-center text-sid-400 hover:text-white hover:bg-rose-600 transition-colors app-no-drag cursor-pointer"
          title="Close"
        >
          <X className="w-4 h-4 pointer-events-none" />
        </button>
      </div>
    </div>
  )
}
