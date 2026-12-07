<div align="center">

# SidPlayer

**Your videos. Your library. Your way.**

A local-first desktop video player for Windows, with a built-in media library, playback tools and keyboard-driven navigation.

[![Windows x64](https://img.shields.io/badge/Windows-x64-292524?style=flat-square)](https://github.com/sakirhossn/SidPlayer/releases)
[![Electron](https://img.shields.io/badge/Electron-desktop-78716c?style=flat-square)](https://www.electronjs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-source-b45309?style=flat-square)](https://www.typescriptlang.org/)
[![Release](https://img.shields.io/github/v/release/sakirhossn/SidPlayer?style=flat-square&color=ca8a04)](https://github.com/sakirhossn/SidPlayer/releases)

[Download](https://github.com/sakirhossn/SidPlayer/releases) · [Features](#features) · [Development](#development) · [Report an issue](https://github.com/sakirhossn/SidPlayer/issues)

</div>

---

## Overview

SidPlayer brings local video playback and library organization into a single Windows application. Open individual videos, scan folders, organize playlists and return to your previous playback position. No account is required for local playback.

## Download

Visit [GitHub Releases](https://github.com/sakirhossn/SidPlayer/releases) and choose the appropriate Windows x64 package.

| Package | Intended use |
| --- | --- |
| NSIS installer (.exe) | Standard Windows installation with Explorer integration and optional GitHub update checks |
| Portable executable (.exe) | Launch without installation; checks GitHub Releases manually (shares profile under `%APPDATA%\SidPlayer`) |

Current builds should be treated as unsigned unless their Authenticode signature has been independently verified. Do not bypass Windows security warnings blindly. Verify the publisher and any published checksums before running a downloaded executable.

## Getting started

1. Launch SidPlayer.
2. Open a video or add a folder to your library.
3. Use the player controls to adjust playback, audio and subtitles.
4. Manage favorites, playlists and resume history from the library.
5. For formats that require conversion, make sure FFmpeg and FFprobe are available (see below).

## Features

| Area | Capabilities |
| --- | --- |
| Playback | Seeking, speed control, aspect ratio, zoom, A–B repeat, frame stepping, media chapters, Windows Media Keys (SMTC) and resume playback |
| Library | Quick Play (no forced indexing), virtualized large grids/lists, folder scanning, watched folders, search, filters, favorites, playlists and missing-file relinking |
| Audio & subtitles | Audio track selection, real-time audio delay, loudness compressor, subtitle discovery, styling, timing adjustment and embedded subtitle extraction |
| Productivity | Timeline bookmarks, screenshot capture, bounded GIF export (up to 15s), diagnostics screen, always-on-top and configurable shortcuts |
| Windows | File & folder opening, trusted drag and drop, HKCU Explorer integration and update checks |
| Local data | Schema-validated backup preview/restore, cache management and salted `scrypt` folder PINs (convenience privacy only, not file encryption) |

Feature availability and performance depend on the installed build, media file, system configuration and available codecs. Some media require remuxing or transcoding before playback.

## Media compatibility

| Category | Intended formats |
| --- | --- |
| Containers | MP4, MKV, WebM, MOV, AVI, M4V, MPEG, MPG, WMV, TS, M2TS, FLV, 3GP, VOB |
| Video | H.264, H.265/HEVC, VP8, VP9, AV1 |
| Audio | AAC, MP3, Opus, Vorbis, FLAC, PCM; other codecs may require conversion |
| Subtitles | SRT, VTT, ASS/SSA and supported embedded text tracks |

Compatibility is not guaranteed for every codec/container combination. Hardware decoding depends on GPU, drivers and runtime support. ASS/SSA styling and bitmap subtitles may not be preserved. Conversion can take time and consume temporary disk space.

## Keyboard shortcuts

Default shortcuts are configurable in Settings.

| Shortcut | Action |
| --- | --- |
| Space / K | Play or pause |
| Left / Right | Seek |
| Up / Down | Change volume |
| M | Mute |
| F | Fullscreen |
| P | Picture-in-picture |
| C | Cycle subtitle tracks |
| Z / X | Subtitle delay (-100ms / +100ms) |
| R | Set or clear A–B repeat |
| B | Add bookmark |
| I | Media diagnostics |
| Alt + S | Screenshot |
| Ctrl + K | Command palette |
| Esc | Exit current overlay/fullscreen |

## Privacy and local data

SidPlayer is designed for local media. Update checks contact GitHub; local playback does not require an online account. Library records and backups may contain file paths, watch history, preferences and other private information. Keep backups private. Removing an item from the library is intended to leave the original media file intact. A folder PIN does not protect media from Windows Explorer or other applications; use OS-level protections for sensitive files.

## Development

### Requirements

- Windows x64 development environment for testing Windows packaging and shell integration.
- Git and a supported Node.js LTS version compatible with the project's dependencies.
- npm and FFmpeg/FFprobe for media conversion, probing and related features.

### Clone and run

```bash
git clone https://github.com/sakirhossn/SidPlayer.git
cd SidPlayer
npm ci
npm run dev
```

### FFmpeg setup

Obtain FFmpeg from a trusted distribution linked at [ffmpeg.org/download.html](https://ffmpeg.org/download.html). Install FFmpeg and FFprobe in `C:\ffmpeg\bin\` or on your trusted system PATH. Do not place unverified executables in the project or application working directory. Verify the installed tools:

```powershell
ffmpeg -version
ffprobe -version
```

The current packaging configuration does not explicitly include FFmpeg resources; do not assume a fresh installation bundles them. A build with `libx264` support is needed for the existing software H.264 fallback.

### Build and test

```bash
npm test
npm run build
npm run dist:win
# Portable only
npm run dist:portable
```

Packaged artifacts are generated in `release/`. Exact names depend on the version and packaging configuration. Release builds should be tested on a clean Windows machine, including install, uninstall, file associations, playback and updates.

### Project layout

```text
SidPlayer/
├── src/
│   ├── main/          # Electron main process and media services
│   ├── preload/       # Renderer bridge
│   ├── renderer/      # React interface
│   └── shared/        # Shared types
├── tests/             # Automated tests
├── build/             # Windows installer resources
├── audit/             # Audit materials
├── electron-builder.json
├── package.json
├── package-lock.json
└── README.md
```

## Troubleshooting

| Issue | What to check |
| --- | --- |
| Video does not play | Try another file; check codec, GPU drivers and FFmpeg availability |
| Audio/subtitle track unavailable | Inspect media tracks; verify FFprobe is installed |
| Conversion slow | Allow processing time, check free disk space, or use a natively supported file |
| Library file missing | Relink the item or rescan the folder |
| Update fails | Check the official release page; verify the new package before installing |

## Contributing

Open an issue describing the problem, expected behavior, app version, Windows version and reproducible steps. Avoid posting private file names, full paths, watch history or sensitive logs. For changes, use a focused branch and run the tests and production build before submitting a pull request.

## Security

See [SECURITY.md](SECURITY.md) for the vulnerability reporting process, threat model, folder PIN scope, and unsigned release verification guidance. See [CHANGELOG.md](CHANGELOG.md), [CONTRIBUTING.md](CONTRIBUTING.md), and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for release history, contribution guidelines, and component notices.

## License and third-party software

The package manifest declares MIT. Refer to the repository's license text when available. Electron, React, FFmpeg and other third-party components retain their respective licenses. FFmpeg build options affect its licensing obligations; see [FFmpeg legal information](https://ffmpeg.org/legal.html).

---

<div align="center">
Built for people who prefer their media library on their own machine.
</div>
