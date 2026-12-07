# Changelog

All notable changes to SidPlayer are documented in this file.

## [2.2.0] - 2026-12-07 — Security Hardening, Playback Fixes & Media Enhancements

### Security
- Upgraded Electron from `33.2.1` (EOL) to `45.6.1`, Vite to `8.4.1`, Vitest to `5.1.2`, `electron-builder` to `26.18.1`, and `electron-updater` to `6.8.12`.
- Enabled renderer `sandbox: true` and switched production UI loading to dedicated `app://sidplayer` custom origin with separated dev/prod Content Security Policy (`script-src 'self'` in production).
- Enabled Electron Fuses (`runAsNode: false`, `enableCookieEncryption: true`, `enableNodeOptionsEnvironmentVariable: false`, `enableNodeCliInspectArguments: false`, `enableEmbeddedAsarIntegrityValidation: true`, `onlyLoadAppFromAsar: true`, `grantFileProtocolExtraPrivileges: false`).
- Added strict IPC sender, main-frame, origin, and runtime primitive validation across all `ipcMain.handle` endpoints including updater handlers.
- Replaced lexical path-prefix authorization with canonical `realpath` regular-file containment, extension allowlists, scoped `userData/thumbnails` access, and main-owned file/folder/save/backup grants (`FileAccessRegistry`).
- Upgraded drag-and-drop to trusted preload capture using `webUtils.getPathForFile` and `event.isTrusted`.
- Removed implicit current-working-directory FFmpeg/FFprobe lookup, enforced `-protocol_whitelist file,pipe`, bounded child process streams, added timeouts, and terminated active child processes on quit.
- Rebuilt folder PIN locking in the main process using salted `crypto.scryptSync`, rate-limiting (5 attempts), session auto-lock, PIN verification for lock removal/changes, legacy SHA-256 migration, and metadata/thumbnail redaction while locked.
- Added strict versioned backup schema validation, JSON nesting depth limits, backup preview modal before import, referential integrity checks, durable `saveImmediateOrThrow` with `.bak` recovery, and rollback on write failure.
- Distinguished Portable vs Installed update behavior and fixed offline update check errors so network failures report `error` instead of `not-available`.

### Fixed
- Fixed `switchAudioTrack` FFmpeg muxer failure by using `.mp4` temp filenames, explicit `-f mp4`, audio-relative `audioIndex` mapping, per-key job deduplication, cancellation awaiting, and full playback state restoration.
- Fixed embedded subtitle extraction (`streamIndex` propagation in `mediaInfo.ts`).
- Fixed RFC 7233 `Range` parser to reject partial numeric strings and multi-range smuggling, added `HEAD` and `405` handling, backpressure-aware streaming, and immediate file descriptor cleanup on abort/cancel.
- Unified supported video extensions across scanner, watcher, Explorer shell integration, file associations, and dialogs; added Explorer directory launch handling.
- Fixed `SettingsView` "Clear Cache" stub to actually clear transmux, thumbnail, and subtitle caches with disk quota LRU eviction.
- Fixed `AboutModal` and `SettingsView` hardcoded `2.0.0` version strings and eliminated hardcoded keyboard shortcut fallback collisions.

### Added
- **Quick Play** mode to open and play a video without forcing library indexing.
- **Virtualized library scrolling** in Grid and List views for large collections.
- **Media Chapters** extraction via FFprobe (`-show_chapters`), seek bar chapter markers, and chapter jump menus.
- **Real-time Audio Delay** (`DelayNode`, 0–2000 ms) and **per-video playback preferences** (speed, aspect ratio, audio delay, preferred subtitle/audio language).
- **Windows Media Keys / SMTC** integration via `navigator.mediaSession`.
- **Media & FFmpeg Diagnostics** screen showing real FFmpeg/FFprobe availability, provenance, `libx264` support, runtime versions, and cache disk usage.
- Dark charcoal & restrained amber UI theme overhaul and removal of unused packages (`clsx`, `tailwind-merge`, `vite-plugin-electron-renderer`) and unused `keyboard.ts`.
- Automated GitHub Actions CI, dependency review, SBOM generation, and gated release workflows.

## [2.0.1] - 2026-10-18
- Initial security audit remediations (`media://` range parser, basic path checks, backup sanitization, centralized `binaries.ts`).
- Added Windows Explorer "Open with" and right-click context menu integration.
- Fixed playback timer, duration, and playing state updates.

## [2.0.0] - 2026-09-27
- Added GitHub Releases auto-updater integration, Settings UI, and library management features.

## [1.0.0] - 2026-09-23
- Initial SidPlayer desktop release for Windows x64.
