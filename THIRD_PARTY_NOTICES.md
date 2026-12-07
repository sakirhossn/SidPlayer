# Third-Party Notices

SidPlayer is distributed under the terms declared in `package.json` (MIT) and relies on the following open-source projects, each of which retains its own license:

| Component | Purpose | License | Upstream |
| --- | --- | --- | --- |
| Electron | Desktop application runtime & Chromium wrapper | MIT | https://www.electronjs.org/ |
| Chromium | HTML5 video rendering & Web Audio API | BSD-style / Chromium | https://www.chromium.org/ |
| React & React DOM | User interface rendering | MIT | https://react.dev/ |
| Lucide React | UI iconography | ISC | https://lucide.dev/ |
| Tailwind CSS | Utility CSS styling | MIT | https://tailwindcss.com/ |
| TypeScript | Static typing & compilation | Apache-2.0 | https://www.typescriptlang.org/ |
| Vite & plugins | Build tooling | MIT | https://vite.dev/ |
| Vitest | Unit & integration test runner | MIT | https://vitest.dev/ |
| electron-builder / electron-updater | Windows NSIS & Portable packaging / updates | MIT | https://www.electron.build/ |
| FFmpeg & FFprobe (External Tool) | Optional user-installed remuxing, probing, thumbnails & GIF export | LGPL v2.1+ or GPL v2+/v3+ depending on build flags | https://www.ffmpeg.org/legal.html |

## Note on FFmpeg Licensing

SidPlayer does not bundle FFmpeg or FFprobe inside the default installer/portable packages. Users install FFmpeg separately (for example from builds linked at https://ffmpeg.org/download.html). If a downstream distributor bundles FFmpeg binaries built with GPL components such as `libx264` or `libx265`, that distributor must comply with the applicable GPL/LGPL source and notice obligations.
