#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

if [ -z "${ANDROID_HOME:-}" ] && [ -z "${ANDROID_SDK_ROOT:-}" ] && [ ! -f "$ROOT_DIR/local.properties" ]; then
  echo "ERROR: Set ANDROID_HOME or copy local.properties.example to local.properties with sdk.dir."
  exit 1
fi

MODE="${1:-all}"
GRADLE_CMD="gradle"
if [ -x "$ROOT_DIR/gradlew" ]; then
  GRADLE_CMD="$ROOT_DIR/gradlew"
fi

case "$MODE" in
  debug)
    "$GRADLE_CMD" assembleDebug
    ;;
  apk)
    "$GRADLE_CMD" assembleRelease
    ;;
  aab)
    "$GRADLE_CMD" bundleRelease
    ;;
  fdroid)
    "$GRADLE_CMD" assembleRelease -PenableAbiSplits=true
    ;;
  all)
    "$GRADLE_CMD" assembleDebug assembleRelease bundleRelease
    ;;
  *)
    echo "Usage: $0 [debug|apk|aab|fdroid|all]"
    exit 1
    ;;
esac

echo "Build complete. Outputs are under app/build/outputs/apk/ and app/build/outputs/bundle/."
