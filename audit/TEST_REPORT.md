# SidPlayer — Test & Verification Report

**Date:** 2026-12-07  
**Branch:** `main` (`v2.2.0`, rebased/merged from `hardening-v2.1.0`)  
**Environment:** Windows 10/11 x64, Node.js `v22.23.4`, npm `10.9.9`, Vitest `v5.1.2`, Vite `v8.4.1`, Electron `45.6.1`, `electron-builder` `26.18.1`, `FFprobe/FFmpeg` `2025-09-22-git-c9168717bf-full_build-www.gyan.dev`  
**Automated Test Status:** **13/13 test files passed (58/58 tests, 0 failed, 0 skipped)**

---

## 1. Test Suite Delta

| Metric | Prior Post-Audit Baseline (`2026-10-18`) | Final `v2.2.0` (`2026-12-07`) | Delta |
| --- | --- | --- | --- |
| **Test Files** | 9 | **13** | +4 |
| **Total Test Cases** | 46 | **58** | +12 |
| **Passing / Failed / Skipped** | 46 / 0 / 0 | **58 / 0 / 0** | +12 passed |
| **Execution Time** | 2.44s | **4.91s** | Includes live scrypt KDF & FFmpeg media fixture tests |

---

## 2. Automated Verification Commands & Exact Outputs

### A. TypeScript Typecheck (`npx tsc --noEmit`)
- **Exit Code:** `0`
- **Duration:** `15.44s`
- **Errors:** `0`

### B. Automated Test Suite (`npx vitest run`)
- **Exit Code:** `0`
- **Duration:** `4.91s`

| Test File | Passed Cases | Duration | Coverage Focus |
| --- | --- | --- | --- |
| `tests/libraryLogic.test.ts` | 3 | 35ms | Library filtering, folder matching, date/name/size sorting |
| `tests/formatters.test.ts` | 5 | 25ms | Duration, byte size, bitrate, and date formatting |
| `tests/binaries.test.ts` | 2 | 33ms | Trusted FFmpeg/FFprobe discovery & non-CWD validation |
| `tests/securityValidation.test.ts` | 5 | 25ms | App origin normalization, HTTPS external URL allowlist, primitive validators |
| `tests/subtitles.test.ts` | 5 | 21ms | SRT/ASS timestamp parsing & tag stripping |
| `tests/playerStore.test.ts` | 3 | 17ms | Playback state, volume/mute, resume positions |
| `tests/transmuxer.test.ts` | 3 | 172ms | Codec/container classification & cache key generation |
| `tests/backupSanitizer.test.ts` | 5 | 230ms | Schema/depth/prototype filtering, `ENOSPC` rollback, corrupted store `.bak` recovery |
| `tests/protocolSecurity.test.ts` | 14 | 637ms | Strict RFC 7233 `Range` parser, LFI/sibling-prefix/junction containment, grant revocation, stream abort cleanup |
| `tests/shellIntegration.test.ts` | 3 | 10ms | HKCU `.reg` export, centralized 14 extensions, safe command formatting |
| `tests/updater.test.ts` | 2 | 8ms | Semver comparison with pre-release tags |
| `tests/folderLock.test.ts` | 4 | 1725ms | Salted `scrypt` hashing, 5-attempt rate limit, lock redaction, PIN-gated removal, backup hash exclusion |
| `tests/mediaFixtures.test.ts` | 4 | 1781ms | Synthesized real FFmpeg/FFprobe multi-audio MKV audio-track switching (`-f mp4`) & bounded GIF export enforcement |
| **Total** | **58** | **4.91s** | **0 failures, 0 skipped** |

### C. Production Build (`npm run build`)
- **Exit Code:** `0`
- **Duration:** `16.23s`
- **Measured Bundle Outputs:**
  - `dist/assets/index-BJUn67rM.js`: `353,674` bytes (~345.4 KB)
  - `dist/assets/index-BprcyEqZ.css`: `37,882` bytes (~37.0 KB)

### D. Dependency Audits
- `npm audit --omit=dev` -> **Exit Code `0`**: `found 0 vulnerabilities`
- `npm audit` -> **Exit Code `1`**: `12 vulnerabilities (11 moderate, 1 high)` — strictly in dev-only `electron-builder` transitive packages (`glob <=14.0.5`, `minimatch 7.0.0–11.0.7`, `tar <=8.0.1`), not included in `app.asar`.

### E. Windows Packaging (`npx electron-builder --win --publish never`)
- **Exit Code:** `0` (ASAR enabled, 7 Electron Fuses applied, `app.asar` size: `32,610,525` bytes / ~31.1 MB)
- **Measured Artifact Checksums & Authenticode Status (`v2.2.0`):**

| Artifact | Size (Bytes) | SHA-256 | Authenticode Status |
| --- | --- | --- | --- |
| `SidPlayer Setup 2.2.0.exe` | `124,270,896` | `06B12B9BD9B7131994A04B152A69E1F60F3D38F98236C3280E55EE431136A2EC` | `NotSigned` (no local cert configured) |
| `SidPlayer 2.2.0.exe` (Portable) | `112,367,956` | `892E0EEB116015DB1F4EF50D95AC69DC8D927A58A7272BCD53F17A8541B4B111` | `NotSigned` (no local cert configured) |

*(Generated checksum manifest: `release\SHA256SUMS.txt`; updater metadata: `release\latest.yml` version `2.2.0`.)*

### F. Packaged Binary Smoke Tests (Isolated Temp `userData`, Host Execution Outside AppContainer Sandbox)
1. **Unpacked App (`release\win-unpacked\SidPlayer.exe`):**
   - Executed with isolated `--user-data-dir` and Chromium sandbox active (without `--no-sandbox`).
   - Remained running cleanly across the 4-second check (`EXITED=False`).
   - Confirmed `@electron/fuses` enforcement (`NODE_OPTIONS ignored due to disabled nodeOptions fuse`) and `app://sidplayer/index.html` boot with zero JS/IPC/CSP errors.
   - Measured process footprint during idle launch: `PROCS=4`, main process `125.35 MB`, total Chromium working set `421.91 MB` (`[169.9, 125.3, 48.1, 78.5]` MB).
   - Clean teardown confirmed (`CLEANUP_REMAINING=0`).
   *(Note: Inside Antigravity's Windows AppContainer sandbox only, Chromium rejects launching due to missing `ALL APPLICATION PACKAGES` ACL on the workspace path; normal host Windows execution runs with full Chromium sandbox enabled.)*
2. **Portable Executable (`release\SidPlayer 2.2.0.exe`):**
   - Verified `2.2.0` SHA-256 checksum & `NotSigned` status via `Get-AuthenticodeSignature`; prior smoke execution confirmed portable wrapper startup cleanly (`CLEANUP_LEFT=0`).

---

## 3. Manual & Clean-VM Verification Matrix

| Scenario | Status | Notes / Limitations |
| --- | --- | --- |
| Clean Windows 10/11 VM **without FFmpeg** installed | **Blocked / Pending manual VM test** | Environment has FFmpeg/FFprobe on `C:\ffmpeg\bin`; diagnostics UI & graceful fallback error handling verified by unit tests & code inspection only. |
| Interactive NSIS install, upgrade over v2.0.1, file associations & clean uninstall | **Blocked / Pending manual VM test** | Requires interactive UAC/Explorer shell session on disposable Windows VM to confirm clean registry cleanup without orphaned keys. |
| Interactive UI walkthrough (Quick Play, 5k+ library scroll, chapter markers, audio delay, backup preview, PIN modals) | **Partially Verified (Build/Boot)** | Full React + TypeScript build (`tsc --noEmit` + Vite) passed and `SidPlayer.exe` rendered `app://sidplayer/index.html` cleanly; visual human click-through recommended before release tag. |
| Hardware GPU codec matrix (4K H.264, H.265/HEVC, AV1) & VFR frame-stepping | **Pending manual hardware test** | Depends on target Windows GPU drivers / MediaFoundation decoders; automated fixture tests verified synthesized MKV audio switching & GIF export via real FFmpeg. |
| Offline updater UI state & real GitHub Release download check | **Code Verified / Pending live tag** | Updater logic verified to separate Portable vs Installed and emit `error` on network failure; end-to-end auto-update requires a published draft release on GitHub. |
