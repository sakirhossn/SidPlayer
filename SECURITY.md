# Security Policy

## Supported Versions

| Version | Supported | Notes |
| --- | --- | --- |
| 2.1.x (hardening branch) | Yes | Electron 45.x, sandboxed renderer, hardened IPC & `media://` |
| <= 2.0.1 | No | Unsupported Electron 33 EOL; upgrade recommended |

## Reporting a Vulnerability

Please report security vulnerabilities privately via [GitHub Private Vulnerability Reporting](https://github.com/sakirhossn/SidPlayer/security/advisories/new) if enabled on the repository, or contact the repository maintainer directly without posting exploit details, private paths, or PoCs in public issues.

When reporting an issue, please include:
- SidPlayer version and package type (NSIS installer vs Portable executable)
- Windows version and whether FFmpeg/FFprobe is installed
- Minimal reproduction steps and expected vs actual behavior

## Security Architecture & Boundaries

SidPlayer is a local-first Windows desktop media player. Its security model relies on:

1. **Process & Renderer Isolation:** `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, `webSecurity: true`, custom `app://sidplayer` production origin, strict CSP (`script-src 'self'`), and denied navigation/redirects/popups outside explicitly approved HTTPS links.
2. **IPC & Filesystem Authorization:** Main-process IPC handlers validate sender `webContents` identity, main-frame origin, and runtime schemas. Media streaming via `media://` enforces canonical `realpath` regular-file containment, extension allowlists, and strict RFC 7233 `Range` validation.
3. **External Tools (FFmpeg / FFprobe):** Resolved only from packaged resources, `C:\ffmpeg\bin`, `Program Files\ffmpeg\bin`, or explicit absolute `PATH` directories (never from the current working directory). Spawned without a shell (`shell: false`) with `-protocol_whitelist file,pipe`.
4. **Folder PIN Lock Scope:** Folder PIN locks use salted `scrypt` (`crypto.scryptSync`) with rate-limiting and session auto-lock inside SidPlayer to hide thumbnails, metadata, and playback from casual UI access. **This is convenience privacy, not file encryption.** Files remain readable in Windows Explorer and other applications; use Windows BitLocker or OS file permissions for real confidentiality.
5. **Release Verification:** Community builds without an Authenticode code-signing certificate are unsigned. Always verify the SHA-256 checksums published with official GitHub Releases before executing downloaded binaries. Portable builds do not auto-install updates and open the official GitHub Releases page for manual verification.
