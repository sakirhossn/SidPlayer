# SidPlayer — Architecture & Optional libmpv Feasibility Evaluation

**Date:** 2026-12-07  
**Target:** SidPlayer v2.1.0 (Hardening Branch)  

## 1. Current Architecture (Chromium HTML5 `<video>` + `media://` + On-Demand FFmpeg)

- **Strengths:**
  - Zero native C++ addon ABI fragility across Electron major upgrades (e.g., Electron 33 → 45 required zero N-API rebuilds).
  - Compact Electron-only footprint without bundling native `libmpv`/FFmpeg GPL binaries (measured Electron 45.6.1 builds: 118.5 MB NSIS installer, 107.2 MB portable executable).
  - Full Windows sandboxing (`sandbox: true`, `contextIsolation: true`) and Web Audio API integration (`DelayNode`, `DynamicsCompressorNode`, MediaSession/SMTC).
  - Direct hardware-accelerated decoding on Windows for H.264/VP9/AV1 (and HEVC where OS/GPU drivers expose Chromium MediaFoundation/DXVA/D3D11VA decoders).
- **Measured Limitations:**
  - Containers/codecs unsupported by Chromium (MPEG-TS `.ts`/`.m2ts`, AVI, FLV, WMV, AC3/EAC3/DTS/TrueHD audio) require on-demand FFmpeg remuxing or transcoding to MP4 into `%TEMP%\SidPlayer\cache` before playback starts.
  - Multi-track audio switching requires FFmpeg stream-copy/AAC remuxing rather than instant in-player demuxer switching.
  - Bitmap subtitles (PGS/VobSub) and complex ASS/SSA karaoke/vector animations are not rendered natively; text tracks (SRT/VTT/ASS Dialogue) are rendered cleanly via `SubtitleOverlay`.
  - Frame stepping relies on `1 / fps` time seeking, which is approximate on Variable Frame Rate (VFR) streams.

## 2. Optional `libmpv` Backend Feasibility Spike Assessment

| Criterion | Current Chromium + FFmpeg | Optional `libmpv` Backend |
| --- | --- | --- |
| **Codec & Container Coverage** | Native MP4/WebM; FFmpeg remux/transcode fallback | Native MKV/AVI/TS/AC3/DTS/HEVC/AV1 with zero remux wait |
| **Audio Track Switching** | Re-muxed MP4 via FFmpeg (~0.3–5s depending on file size) | Instant in-demuxer track switching |
| **Subtitles (ASS/PGS)** | Text cues only (SRT/VTT/ASS stripped text) | Full libass styling + PGS/DVD bitmap subtitles |
| **Packaging Size Impact** | ~85 MB installer | +40–70 MB for `libmpv-2.dll` + dependencies |
| **Electron Sandbox / Security** | Full Chromium renderer sandbox (`sandbox: true`) | Requires native node-ffi/N-API or external `mpv.exe` IPC process + window handle parenting |
| **Licensing Impact** | MIT app; FFmpeg optional user-installed | Distributing `libmpv` compiled with GPL (`--enable-gpl`, `libx264`, etc.) triggers GPL/LGPL redistribution obligations |
| **Maintenance Risk** | Low (pure TypeScript + Electron standard APIs) | High (HWND/overlay focus/fullscreen Z-order bugs on Windows, N-API ABI churn per Electron upgrade) |

## 3. Recommendation

**Defer `libmpv` integration** for v2.1.0. Keeping the Chromium + `media://` + hardened FFmpeg architecture preserves full Electron sandboxing, zero native addon maintenance, clean MIT licensing without forced GPL binary bundling, and fast startup/build cycles. Revisit `libmpv` only as an isolated out-of-process JSON-IPC worker (`mpv.exe --wid=...`) if users explicitly request native PGS bitmap subtitles or zero-remux DTS/TrueHD passthrough.
