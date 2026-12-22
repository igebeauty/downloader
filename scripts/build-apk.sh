#!/usr/bin/env bash
set -euo pipefail
mkdir -p releases
if [ -z "${ANDROID_HOME:-}" ]; then
  echo "Set ANDROID_HOME to your Android SDK path."
  exit 1
fi
gradle -p android assembleDebug --no-daemon --max-workers=1
cp android/app/build/outputs/apk/debug/app-debug.apk releases/OmniDownloader-debug.apk
echo "Built releases/OmniDownloader-debug.apk"
