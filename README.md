# OmniDownloader

Multi-platform open-source video, audio, and FFmpeg media workstation combining the strongest capabilities of **yt-dlp**, **YTDLnis**, **Seal**, **NewPipe**, **Open Video Downloader**, **Parabolic**, **Tartube**, **MeTube**, and **Cobalt**.

---

## 1. High-Level Architecture & Tech-Stack Decision

```text
+-----------------------------------------------------------------------+
|                       OmniDownloader Clients                          |
|  Web SPA (React 19 + Vite) | Linux Desktop AppImage | Android APK     |
+-----------------------------------------------------------------------+
                                   |
                                   v
+-----------------------------------------------------------------------+
|                    Core Queue & Process Engine                        |
|  - Priority Queue (concurrency 1..6, pause/resume, schedule, retry)   |
|  - Template & Metadata Engine (ID3v2.3, cover art, chapters, subs)    |
|  - Archive & Cookie Vault (blank-slate channel/playlist tracker)      |
+-----------------------------------------------------------------------+
          |                        |                        |
          v                        v                        v
+------------------+   +-----------------------+   +--------------------+
| yt-dlp (Latest)  |   | FFmpeg + FFprobe      |   | aria2c (1.37.0)    |
| 1700+ extractors |   | MP3/MP4/FLAC/GIF/Crop |   | Multi-conn chunks  |
+------------------+   +-----------------------+   +--------------------+
```

**Why TypeScript + Node/Express + React (Web/AppImage) + Native Kotlin/Compose (Android):**
- **Web & Linux AppImage** share a single Express API + React SPA bundled with embedded Node, `yt-dlp`, `ffmpeg`, `ffprobe`, and `aria2c` so users get instant upgrades without waiting on OS package repos.
- **Android APK** uses native Kotlin + Jetpack Compose with Material 3 / Material You dynamic color and embeds `youtubedl-android` (`yt-dlp`, `FFmpeg`, `aria2c`) for 100% offline execution and system share-sheet capture.

---

## 2. Feature Matrix & Inspiration

| Feature | Inspired By | Implementation in OmniDownloader |
| :--- | :--- | :--- |
| 1700+ sites (YouTube, Rumble, BitChute, Facebook, TikTok, etc.) | `yt-dlp` | Managed auto-updatable `yt-dlp` + `--js-runtimes node` |
| Paste URL -> instant quality picker -> download | `Cobalt`, `Seal` | One-click format matrix + quick presets |
| Concurrent queue, priority, reorder, pause/resume, schedule | `YTDLnis`, `Tartube` | Priority-weighted scheduler with live logs & retries |
| Channel & playlist archiving | `Tartube`, `MeTube` | Blank-slate Archive tab with subfolder presets & auto-queue |
| Filename templates, metadata, thumbnail, chapter & subtitle embedding | `Seal`, `Parabolic` | Full `--embed-metadata`, `--embed-thumbnail`, `--embed-chapters` |
| SponsorBlock, time-range cutting, aspect crop & EBU R128 loudness | `YTDLnis`, `FFmpeg` | Native `-ss/-to`, `crop=...`, `loudnorm`, `--sponsorblock-remove` |
| Sandboxed CLI Terminal & `cookies.txt` manager | `YTDLnis` | Interactive Terminal & Auth tab |
| Portable Linux AppImage & Offline Android Material You APK | `Open Video Downloader`, `Seal` | Prebuilt binaries in `/releases/` |

---

## 3. Repository Layout

- `/src/` — React 19 + Tailwind CSS v4 frontend (`GrabAndConvertView`, `QueueView`, `SubscriptionsView`, `TerminalAndCookiesView`, `PlatformLogo`).
- `/public/logos/` — Crisp local SVG platform badges (`youtube`, `rumble`, `bitchute`, `facebook`, etc.).
- `/server/engine.ts` — Extraction, FFmpeg transcoding, `ffprobe` playability validation, and binary version/update/rollback manager.
- `/server.ts` — Express API server + queue worker + release binary server.
- `/android-app/` — Production Android & F-Droid workspace configured for **API 36** (`compileSdk = 36`, `targetSdk = 36`, `minSdk = 24`), adaptive/monochrome icons, Fastlane metadata, F-Droid recipe YAML, and Play Store/F-Droid PNG store assets.
- `/android/` — Legacy local Android project folder.
- `/releases/` — Compiled standalone `OmniDownloader-debug.apk` and `OmniDownloader-x86_64.AppImage`.
- `/docker/Dockerfile` — Self-hostable container image.
- `/scripts/` — Build automation helpers (`build-apk.sh`, `build-appimage.sh`).

---

## 4. Core Queue, Metadata Editing & Playability Guarantee

- Every `yt-dlp` extraction uses an explicit `${stem}.%(ext)s` template so raw container streams never mis-write directly to `.mp3`.
- MP3 conversions strip incompatible source `isom`/`mp4` metadata (`-map_metadata -1`), enforce stereo `44100 Hz` `-c:a libmp3lame -id3v2_version 3 -write_xing 1`, and pass `ffprobe` stream validation before completion.
- Completed downloads and conversions support **optional lossless post-processing metadata editing** (Title, Artist, Album, Genre, Year, Track, Comment) via `ffprobe` tag inspection and `ffmpeg -map 0 -c copy` atomic replacement without re-encoding.

---

## 5. Building Locally

- **Web Server**: `npm install && npm run build && npm start`
- **GitHub Pages (Static UI)**: Push to `main` and set **Settings → Pages → Source: GitHub Actions** (uses `.github/workflows/deploy-pages.yml` and relative `./` Vite asset paths).
- **Android Debug / Release / Play Store AAB / F-Droid (`/android-app`, API 36)**:
  - `cd android-app && bash build-release.sh debug` (Debug APK)
  - `cd android-app && bash build-release.sh apk` (Release APK)
  - `cd android-app && bash build-release.sh aab` (Google Play App Bundle)
  - `cd android-app && bash build-release.sh fdroid` (F-Droid ABI-split APKs)
- **Linux AppImage**: `bash scripts/build-appimage.sh` (artifact output in `releases/OmniDownloader-x86_64.AppImage`)

---

## 6. Store Visual Assets (Icon & Banners)

| Asset | Preview | File Path |
| :--- | :--- | :--- |
| **App Icon (`512x512` PNG)** | ![OmniDownloader App Icon](android-app/store-assets/app-icon-512.png) | `android-app/store-assets/app-icon-512.png` (mirrored to `android-app/fastlane/metadata/android/en-US/images/icon.png`) |
| **Play Store Feature Graphic (`1024x500` PNG)** | ![Play Store Feature Graphic](android-app/store-assets/playstore-feature-1024x500.png) | `android-app/store-assets/playstore-feature-1024x500.png` (mirrored to `android-app/fastlane/metadata/android/en-US/images/featureGraphic.png`) |
| **Play Store Banner (`1280x720` PNG)** | ![Play Store Banner](android-app/store-assets/playstore-banner-1280x720.png) | `android-app/store-assets/playstore-banner-1280x720.png` |
| **F-Droid Banner (`1280x720` PNG)** | ![F-Droid Banner](android-app/store-assets/fdroid-banner-1280x720.png) | `android-app/store-assets/fdroid-banner-1280x720.png` |

---

## 7. Google Play Store Listing Copy

- **App Name (max 30 chars)**: `OmniDownloader`
- **Short Description (max 80 chars)**: `Offline video, audio & FFmpeg converter powered by yt-dlp and aria2c.`
- **Package ID**: `org.omnidownloader.app`
- **SDK Levels**: `minSdk = 24` · `compileSdk = 36` · `targetSdk = 36`
- **Category**: Video Players & Editors / Tools
- **Default Language**: English (United States) — `en-US`
- **Privacy / Data Safety**:
  - Data collected: **None**
  - Data shared with third parties: **None**
  - Ads / Analytics / Telemetry: **None**
  - Cookies (`cookies.txt`) are stored solely on-device and excluded from Android cloud backup rules.

**Full Description (Play Store):**

> OmniDownloader is a fast, open-source, privacy-first media downloader and FFmpeg converter built for Android with Material You (Material 3) dynamic theming.
>
> Everything runs directly on your device with no ads, no tracking, and no third-party relay servers. Powered by embedded yt-dlp, FFmpeg, and aria2c, OmniDownloader handles both online media links and local file conversions completely offline.
>
> **Key Features**
> - Paste any link or share directly from your browser or other apps via the Android share sheet
> - Local video and audio transcoding with FFmpeg (MP4, MKV, WebM, MP3, M4A, FLAC, OPUS, WAV, Animated GIF)
> - Optional post-download and post-conversion metadata editor (Title, Artist, Album, Genre, Year, Track, Comment) using lossless FFmpeg stream copy
> - SponsorBlock segment removal, time-range trimming, custom filename templates, and custom FFmpeg arguments
> - Multi-connection download acceleration with aria2c
> - Blank-slate Archive tab for saving your favorite channels and playlists
> - On-device Netscape `cookies.txt` manager excluded from cloud backups
> - Built-in offline engine terminal for running `yt-dlp`, `ffmpeg`, and `aria2c` commands
> - Material You dynamic colors, light/dark modes, and monochrome themed app icon
> - Playable MP3 and MP4 validation with clean ID3v2.3 tags and faststart headers
>
> Open source under the GPL-3.0-or-later license.

**Release Notes (`v1.0.0`, `versionCode 1`):**

> Initial release (v1.0.0):
> - Built for Android API 36 (minSdk 24, compileSdk 36, targetSdk 36)
> - Embedded offline yt-dlp, FFmpeg, and aria2c engine
> - Instant URL grab, local file conversion, Archive subscriptions, and Terminal
> - Optional lossless post-download and post-conversion metadata editor
> - Material You dynamic theming with dark/light modes and monochrome launcher icon

---

## 8. F-Droid Listing Copy & Submission Metadata

- **App Name**: `OmniDownloader`
- **Summary (max 80 chars)**: `Offline video, audio & FFmpeg converter powered by yt-dlp and aria2c.`
- **License**: `GPL-3.0-or-later`
- **Categories**: `Multimedia`, `Internet`
- **Anti-Features**: **None** (no ads, no tracking, no non-free network services, no non-free assets, no dependency metadata blob)
- **Recipe File**: `android-app/fdroid/org.omnidownloader.app.yml`
- **Fastlane Metadata Folder**: `android-app/fastlane/metadata/android/en-US/`
- **Reproducible Build Flags**: `dependenciesInfo { includeInApk = false; includeInBundle = false }` enabled in `android-app/app/build.gradle.kts`

**Description (F-Droid):**

> OmniDownloader is a libre, privacy-respecting media workstation for Android combining `yt-dlp`, `FFmpeg`, and `aria2c` directly on your device with a clean Material 3 / Material You interface.
>
> Features include:
> * Share-sheet capture and paste-to-grab media downloads across 1700+ supported extractors (YouTube, Rumble, BitChute, Facebook, TikTok, Vimeo, SoundCloud, PeerTube, Bandcamp, and more).
> * Offline FFmpeg transcoding for local files into MP4, MKV, WebM, MP3 (ID3v2.3), M4A, FLAC, OPUS, WAV, and animated GIF.
> * Optional lossless post-download and post-conversion metadata tag editor (Title, Artist, Album, Genre, Year, Track, Comment).
> * SponsorBlock segment removal, time-range trimming, filename templates, and custom FFmpeg arguments.
> * Blank-slate channel/playlist Archive and built-in offline engine terminal.
> * On-device `cookies.txt` storage excluded from cloud backups.
> * Zero telemetry, zero ads, and reproducible builds with proprietary dependency metadata stripped.

**F-Droid Submission Checklist:**
1. Push a Git tag (e.g., `v1.0.0`) matching `versionName` and `versionCode` in `android-app/app/build.gradle.kts`.
2. Update the `WebSite`, `SourceCode`, `IssueTracker`, `Changelog`, and `Repo` URLs inside `android-app/fdroid/org.omnidownloader.app.yml` to your public repository URL.
3. Submit a Merge Request to `fdroid/fdroiddata` adding `metadata/org.omnidownloader.app.yml`.
4. Ensure `android-app/fastlane/metadata/android/en-US/` stays committed so F-Droid automatically pulls the title, summary, description, changelog, icon, and feature graphic.

