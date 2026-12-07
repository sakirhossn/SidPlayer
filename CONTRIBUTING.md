# Contributing to SidPlayer

Thank you for helping improve SidPlayer!

## Development Setup

- **OS:** Windows 10/11 x64 (required for testing Windows installer, Explorer context menus, and packaging).
- **Node.js:** 22 LTS or newer.
- **FFmpeg / FFprobe:** Install a trusted build from [ffmpeg.org/download.html](https://ffmpeg.org/download.html) into `C:\ffmpeg\bin` or on your system `PATH`. Never place untrusted executables inside the repository or working directory.

```powershell
git clone https://github.com/sakirhossn/SidPlayer.git
cd SidPlayer
npm ci
npm run dev
```

## Verification Before Submitting a PR

Run all checks locally and verify zero errors:

```powershell
npx tsc --noEmit
npm test
npm run build
```

## Guidelines

- Keep changes focused on a dedicated branch.
- Preserve renderer sandboxing (`sandbox: true`, `contextIsolation: true`, `nodeIntegration: false`) and strict main-process IPC / path validation.
- Do not add telemetry, remote accounts, or paid dependencies.
- When reporting issues or attaching logs, redact private file paths, watch history, or personal folder names.
