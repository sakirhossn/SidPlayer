import React, { useEffect, useState } from 'react'
import { Play, X, Shield, Cpu, Film } from 'lucide-react'

interface AboutModalProps {
  isOpen: boolean
  onClose: () => void
}

export const AboutModal: React.FC<AboutModalProps> = ({ isOpen, onClose }) => {
  const [appVersion, setAppVersion] = useState<string>('2.0.1')

  useEffect(() => {
    if (isOpen && window.electronAPI?.app?.getVersion) {
      window.electronAPI.app.getVersion().then((v) => {
        if (v) setAppVersion(v)
      }).catch(() => {})
    }
  }, [isOpen])

  if (!isOpen) return null

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 bg-black/65 backdrop-blur-sm z-50 flex items-center justify-center p-4 animate-fade-in select-none"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md bg-sid-900 border border-white/10 rounded-2xl shadow-2xl p-6 text-xs text-sid-300 animate-scale-in"
      >
        <div className="flex items-center justify-between pb-3 border-b border-white/[0.08] mb-4">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-amber-500 to-amber-700 flex items-center justify-center text-zinc-950 shadow-md shadow-amber-900/30">
              <Play className="w-4 h-4 fill-current ml-0.5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-white">SidPlayer Desktop</h3>
              <span className="text-[10px] text-amber-400 font-mono font-medium">
                Version {appVersion}
              </span>
            </div>
          </div>
          <button
            onClick={onClose}
            aria-label="Close about dialog"
            className="p-1 rounded-lg text-sid-400 hover:text-white hover:bg-white/10"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-sid-400 leading-relaxed mb-4">
          SidPlayer is a local-first Windows desktop video player with an indexed offline library, byte-range streaming, subtitle support, and on-demand FFmpeg remuxing.
        </p>

        <div className="space-y-2.5 bg-sid-950/60 p-3.5 rounded-xl border border-white/[0.05] mb-4">
          <div className="flex items-center gap-2 text-sid-300">
            <Cpu className="w-4 h-4 text-amber-400 shrink-0" />
            <span>Chromium media pipeline + optional FFmpeg remux/transcode</span>
          </div>
          <div className="flex items-center gap-2 text-sid-300">
            <Shield className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>Local-only playback: no account or telemetry; update checks contact GitHub</span>
          </div>
          <div className="flex items-center gap-2 text-sid-300">
            <Film className="w-4 h-4 text-amber-400 shrink-0" />
            <span>Built with Electron, React, TypeScript, and Tailwind CSS</span>
          </div>
        </div>

        <div className="flex items-center justify-between pt-2 border-t border-white/[0.06] text-[11px] text-sid-500">
          <span>© 2026 SidPlayer Team · MIT License</span>
          <button
            onClick={onClose}
            className="px-3.5 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-zinc-950 font-semibold transition-colors"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  )
}
