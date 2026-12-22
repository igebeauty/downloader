# OmniDownloader — Android & F-Droid Build Workspace (`/android-app`)

This folder is a self-contained native **Kotlin + Jetpack Compose (Material 3 / Material You)** Android project ready for **Google Play Store** and **F-Droid** submissions.

## SDK Configuration

- **`compileSdk = 36`**
- **`targetSdk = 36`**
- **`minSdk = 24`**
- **Java / Kotlin JVM Target**: `17`
- **AGP**: `8.9.1` · **Kotlin**: `2.1.20` · **Gradle**: `8.11.1`

## Folder Layout

```text
android-app/
├── app/
│   ├── build.gradle.kts          # API 36, dependenciesInfo disabled, ABI splits, env signing
│   ├── proguard-rules.pro
│   └── src/main/
│       ├── AndroidManifest.xml   # Predictive back, adaptive icons, share-sheet capture
│       ├── java/org/omnidownloader/app/
│       │   ├── OmniApp.kt
│       │   ├── DownloaderEngine.kt  # Includes lossless FFmpeg post-job metadata editor
│       │   └── MainActivity.kt
│       └── res/                  # Adaptive vector + monochrome icons, mipmap PNGs, XML rules
├── fastlane/metadata/android/en-US/
│   ├── title.txt
│   ├── short_description.txt
│   ├── full_description.txt
│   ├── changelogs/1.txt
│   └── images/
│       ├── icon.png              # 512x512 Play Store & F-Droid icon
│       └── featureGraphic.png    # 1024x500 Play Store feature graphic
├── fdroid/
│   └── org.omnidownloader.app.yml # Ready-to-submit fdroiddata recipe
├── store-assets/
│   ├── app-icon-512.png
│   ├── playstore-feature-1024x500.png
│   ├── playstore-banner-1280x720.png
│   └── fdroid-banner-1280x720.png
├── build.gradle.kts
├── settings.gradle.kts
├── gradle.properties
├── local.properties.example
└── build-release.sh
```

## Quick Build Instructions

1. Install **Android Studio** (or Android command-line tools with `platforms;android-36` and `build-tools;36.0.0`).
2. Copy `local.properties.example` to `local.properties` and point `sdk.dir` to your SDK.
3. Run:
   - Debug APK: `bash build-release.sh debug`
   - Signed Release APK: `bash build-release.sh apk`
   - Google Play AAB: `bash build-release.sh aab`
   - F-Droid ABI-split APKs: `bash build-release.sh fdroid`

## Release Signing (Environment Variables Only)

Never commit `.jks` keystores or passwords. Export them before running a Play Store release build:

```bash
export OMNI_KEYSTORE_FILE="/secure/path/omnidownloader-release.jks"
export OMNI_KEYSTORE_PASSWORD="your-store-password"
export OMNI_KEY_ALIAS="omnidownloader"
export OMNI_KEY_PASSWORD="your-key-password"
bash build-release.sh aab
```

## F-Droid Compliance Checklist

- Pure FOSS dependencies (`youtubedl-android`, AndroidX, Material 3, Kotlin Coroutines).
- `dependenciesInfo { includeInApk = false; includeInBundle = false }` strips Google's proprietary dependency block.
- Cookies stored exclusively on device and excluded from cloud backup rules.
- Fastlane metadata (`en-US`) and `fdroid/org.omnidownloader.app.yml` included.
