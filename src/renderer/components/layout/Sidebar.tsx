import React, { useState } from 'react'
import {
  Home,
  Film,
  Folder,
  ListMusic,
  Heart,
  History,
  Clock,
  Settings,
  Info,
  ChevronLeft,
  ChevronRight,
  FolderPlus,
  FilePlus,
  Zap
} from 'lucide-react'
import { useLibraryStore, setActiveTab, NavTab } from '../../stores/useLibraryStore'

interface SidebarProps {
  onOpenFile: () => void
  onQuickOpen: () => void
  onOpenFolder: () => void
  onOpenAbout: () => void
}

export const Sidebar: React.FC<SidebarProps> = ({
  onOpenFile,
  onQuickOpen,
  onOpenFolder,
  onOpenAbout
}) => {
  const [collapsed, setCollapsed] = useState(false)
  const { activeTab, videos, playlists, history } = useLibraryStore()

  const favoritesCount = videos.filter((v) => v.isFavorite && !v.isLocked).length
  const continueWatchingCount = videos.filter((v) => v.resumePosition > 10 && !v.completed && !v.isLocked).length

  const navItems: Array<{
    id: NavTab
    label: string
    icon: React.ComponentType<{ className?: string }>
    badge?: number
  }> = [
    { id: 'home', label: 'Home', icon: Home },
    { id: 'videos', label: 'Videos', icon: Film, badge: videos.length },
    { id: 'folders', label: 'Folders', icon: Folder },
    { id: 'playlists', label: 'Playlists', icon: ListMusic, badge: playlists.length },
    { id: 'favorites', label: 'Favorites', icon: Heart, badge: favoritesCount },
    { id: 'history', label: 'Recently Played', icon: History, badge: history.length },
    { id: 'continue-watching', label: 'Continue Watching', icon: Clock, badge: continueWatchingCount }
  ]

  return (
    <aside
      aria-label="Primary navigation"
      className={`h-full bg-sid-950 border-r border-white/[0.06] flex flex-col justify-between transition-all duration-200 select-none z-30 ${
        collapsed ? 'w-14' : 'w-56'
      }`}
    >
      <div className="flex flex-col p-2 gap-1 overflow-y-auto">
        <div className="flex flex-col gap-1.5 mb-3 px-1 pt-1">
          <button
            onClick={onOpenFile}
            className={`flex items-center gap-2.5 px-3 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-zinc-950 font-semibold text-xs shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${
              collapsed ? 'justify-center px-0' : ''
            }`}
            title="Open Video and Add to Library"
          >
            <FilePlus className="w-4 h-4 shrink-0" />
            {!collapsed && <span className="truncate">Open Video</span>}
          </button>

          <button
            onClick={onQuickOpen}
            className={`flex items-center gap-2.5 px-3 py-1.5 rounded-lg bg-sid-900 hover:bg-sid-850 text-sid-200 border border-white/[0.07] hover:border-amber-500/30 font-medium text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/70 ${
              collapsed ? 'justify-center px-0' : ''
            }`}
            title="Quick Open without indexing into library"
          >
            <Zap className="w-3.5 h-3.5 shrink-0 text-amber-400" />
            {!collapsed && <span className="truncate">Quick Play</span>}
          </button>

          <button
            onClick={onOpenFolder}
            className={`flex items-center gap-2.5 px-3 py-1.5 rounded-lg bg-sid-900 hover:bg-sid-850 text-sid-200 border border-white/[0.07] hover:border-white/20 font-medium text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/70 ${
              collapsed ? 'justify-center px-0' : ''
            }`}
            title="Scan Folder into Library"
          >
            <FolderPlus className="w-3.5 h-3.5 shrink-0 text-amber-400" />
            {!collapsed && <span className="truncate">Scan Folder</span>}
          </button>
        </div>

        <nav className="flex flex-col gap-0.5">
          {navItems.map((item) => {
            const Icon = item.icon
            const isActive = activeTab === item.id
            return (
              <button
                key={item.id}
                onClick={() => setActiveTab(item.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`relative flex items-center gap-3 px-3 py-2 rounded-lg text-xs font-medium transition-colors group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/70 ${
                  isActive
                    ? 'bg-amber-500/12 text-amber-400 border border-amber-500/25'
                    : 'text-sid-400 hover:text-sid-100 hover:bg-white/[0.04]'
                } ${collapsed ? 'justify-center px-0' : ''}`}
                title={collapsed ? item.label : undefined}
              >
                <Icon
                  className={`w-4 h-4 shrink-0 transition-colors ${
                    isActive ? 'text-amber-400' : 'text-sid-400 group-hover:text-sid-200'
                  }`}
                />
                {!collapsed && (
                  <div className="flex-1 flex items-center justify-between truncate">
                    <span className="truncate">{item.label}</span>
                    {typeof item.badge === 'number' && item.badge > 0 && (
                      <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-sid-800 text-sid-400 border border-white/[0.05]">
                        {item.badge}
                      </span>
                    )}
                  </div>
                )}
                {isActive && (
                  <div className="absolute left-0 top-1.5 bottom-1.5 w-0.5 bg-amber-500 rounded-r" />
                )}
              </button>
            )
          })}
        </nav>
      </div>

      <div className="p-2 border-t border-white/[0.06] flex flex-col gap-1">
        <button
          onClick={() => setActiveTab('settings')}
          aria-current={activeTab === 'settings' ? 'page' : undefined}
          className={`flex items-center gap-3 px-3 py-2 rounded-lg text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/70 ${
            activeTab === 'settings'
              ? 'bg-amber-500/12 text-amber-400 border border-amber-500/25'
              : 'text-sid-400 hover:text-sid-100 hover:bg-white/[0.04]'
          } ${collapsed ? 'justify-center px-0' : ''}`}
          title="Settings"
        >
          <Settings className="w-4 h-4 shrink-0" />
          {!collapsed && <span className="truncate">Settings</span>}
        </button>

        <button
          onClick={onOpenAbout}
          className={`flex items-center gap-3 px-3 py-2 rounded-lg text-xs font-medium text-sid-400 hover:text-sid-100 hover:bg-white/[0.04] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/70 ${
            collapsed ? 'justify-center px-0' : ''
          }`}
          title="About SidPlayer"
        >
          <Info className="w-4 h-4 shrink-0" />
          {!collapsed && <span className="truncate">About</span>}
        </button>

        <button
          onClick={() => setCollapsed(!collapsed)}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          className="mt-1 flex items-center justify-center p-2 rounded-lg text-sid-500 hover:text-sid-200 hover:bg-white/[0.04] transition-colors"
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          {collapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
        </button>
      </div>
    </aside>
  )
}
