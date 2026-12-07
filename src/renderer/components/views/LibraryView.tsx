import React, { useMemo } from 'react'
import { useLibraryStore } from '../../stores/useLibraryStore'
import { FilterBar } from '../library/FilterBar'
import { VideoGrid } from '../library/VideoGrid'
import { VideoItem } from '@shared/types'

interface LibraryViewProps {
  onOpenFile: () => void
  onOpenFolder: () => void
  onRelink: (video: VideoItem) => void
}

export const LibraryView: React.FC<LibraryViewProps> = ({ onOpenFile, onOpenFolder, onRelink }) => {
  const { videos, searchQuery, sortOption, filterOption, viewMode, activeTab } = useLibraryStore()

  const filteredVideos = useMemo(() => {
    let result = activeTab === 'continue-watching'
      ? videos.filter((v) => !v.isLocked && v.resumePosition > 10 && !v.completed)
      : [...videos]

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase()
      result = result.filter((v) => {
        if (v.isLocked) return false
        return (
          v.title.toLowerCase().includes(q) ||
          v.filename.toLowerCase().includes(q) ||
          v.format.toLowerCase().includes(q) ||
          v.folder.toLowerCase().includes(q)
        )
      })
    }

    if (filterOption === 'unwatched') {
      result = result.filter((v) => !v.isLocked && !v.completed && v.playCount === 0)
    } else if (filterOption === 'favorites') {
      result = result.filter((v) => !v.isLocked && v.isFavorite)
    } else if (filterOption === 'large') {
      result = result.filter((v) => !v.isLocked && v.size >= 1024 * 1024 * 1024)
    }

    result.sort((a, b) => {
      switch (sortOption) {
        case 'name':
          return a.title.localeCompare(b.title)
        case 'duration':
          return b.duration - a.duration
        case 'size':
          return b.size - a.size
        case 'modified':
          return b.dateModified - a.dateModified
        case 'mostWatched':
          return (b.playCount || 0) - (a.playCount || 0)
        case 'recent':
        default:
          return b.dateAdded - a.dateAdded
      }
    })

    return result
  }, [videos, searchQuery, sortOption, filterOption, activeTab])

  return (
    <div className="flex-1 flex flex-col overflow-hidden">
      <FilterBar />
      <VideoGrid
        videos={filteredVideos}
        viewMode={viewMode}
        onOpenFile={onOpenFile}
        onOpenFolder={onOpenFolder}
        onRelink={onRelink}
      />
    </div>
  )
}
