#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

mkdir -p releases
BUILD_DIR="$ROOT_DIR/build-appimage"
APPDIR="$BUILD_DIR/OmniDownloader.AppDir"
rm -rf "$BUILD_DIR"
mkdir -p "$APPDIR/usr/bin" "$APPDIR/usr/lib/omni/bin" "$APPDIR/usr/share/icons/hicolor/scalable/apps" "$APPDIR/usr/share/icons/hicolor/256x256/apps"

echo "[1/5] Building frontend SPA..."
npm run build

echo "[2/5] Bundling backend server..."
npx esbuild server.ts \
  --bundle \
  --platform=node \
  --format=cjs \
  --external:vite \
  --outfile="$APPDIR/usr/lib/omni/server.cjs"

cp -r dist "$APPDIR/usr/lib/omni/dist"
cp "$(command -v node)" "$APPDIR/usr/bin/node"
chmod +x "$APPDIR/usr/bin/node"

for tool in yt-dlp ffmpeg ffprobe aria2c; do
  if [ -f ".omni-data/bin/$tool" ]; then
    cp ".omni-data/bin/$tool" "$APPDIR/usr/lib/omni/bin/$tool"
    chmod +x "$APPDIR/usr/lib/omni/bin/$tool"
  elif command -v "$tool" >/dev/null 2>&1; then
    cp "$(command -v "$tool")" "$APPDIR/usr/lib/omni/bin/$tool"
    chmod +x "$APPDIR/usr/lib/omni/bin/$tool"
  fi
done

echo "[3/5] Writing desktop entry and icons..."
cat > "$APPDIR/omnidownloader.desktop" <<'EOF'
[Desktop Entry]
Name=OmniDownloader
Comment=Multi-platform video, audio, and FFmpeg workstation
Exec=AppRun
Icon=omnidownloader
Terminal=false
Type=Application
Categories=AudioVideo;Network;Utility;
EOF

cat > "$APPDIR/omnidownloader.svg" <<'EOF'
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256">
  <rect width="256" height="256" rx="56" fill="#2563eb"/>
  <path d="M128 52v96m0 0l-38-38m38 38l38-38M64 188h128" stroke="#ffffff" stroke-width="20" stroke-linecap="round" stroke-linejoin="round" fill="none"/>
</svg>
EOF
cp "$APPDIR/omnidownloader.svg" "$APPDIR/usr/share/icons/hicolor/scalable/apps/omnidownloader.svg"

node -e '
const fs = require("fs");
const zlib = require("zlib");
const w = 128, h = 128;
const raw = Buffer.alloc(h * (1 + w * 4));
for (let y = 0; y < h; y++) {
  raw[y * (1 + w * 4)] = 0;
  for (let x = 0; x < w; x++) {
    const idx = y * (1 + w * 4) + 1 + x * 4;
    const inArrow = (Math.abs(x - 64) < 8 && y >= 26 && y <= 82) || (y >= 56 && y <= 84 && Math.abs(Math.abs(x - 64) - (84 - y)) < 8) || (y >= 94 && y <= 104 && x >= 32 && x <= 96);
    raw[idx] = inArrow ? 255 : 37;
    raw[idx + 1] = inArrow ? 255 : 99;
    raw[idx + 2] = inArrow ? 255 : 235;
    raw[idx + 3] = 255;
  }
}
function crc32(buf) {
  let c = -1;
  for (let i = 0; i < buf.length; i++) {
    c = (c >>> 8) ^ crcTable[(c ^ buf[i]) & 0xff];
  }
  return (c ^ -1) >>> 0;
}
const crcTable = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  crcTable[n] = c;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const t = Buffer.from(type);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
  return Buffer.concat([len, t, data, crc]);
}
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
ihdr[8] = 8; ihdr[9] = 6;
const png = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  chunk("IHDR", ihdr),
  chunk("IDAT", zlib.deflateSync(raw)),
  chunk("IEND", Buffer.alloc(0)),
]);
fs.writeFileSync(process.argv[1], png);
' "$APPDIR/omnidownloader.png"
cp "$APPDIR/omnidownloader.png" "$APPDIR/.DirIcon"
cp "$APPDIR/omnidownloader.png" "$APPDIR/usr/share/icons/hicolor/256x256/apps/omnidownloader.png"

echo "[4/5] Writing AppRun launcher..."
cat > "$APPDIR/AppRun" <<'EOF'
#!/usr/bin/env bash
set -euo pipefail
HERE="$(dirname "$(readlink -f "${0}")")"

if [ "${1:-}" = "--version" ]; then
  echo "OmniDownloader 1.0.0"
  exit 0
fi

export NODE_ENV=production
export OMNI_APP_ROOT="$HERE/usr/lib/omni"
export OMNI_BUNDLED_BIN_DIR="$HERE/usr/lib/omni/bin"
export OMNI_DATA_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/omnidownloader"
export PATH="$HERE/usr/bin:$HERE/usr/lib/omni/bin:$PATH"
export PORT="${OMNI_PORT:-3487}"
export HOST="127.0.0.1"

if [ "${1:-}" = "--check" ]; then
  "$HERE/usr/bin/node" --version
  exit 0
fi

"$HERE/usr/bin/node" "$HERE/usr/lib/omni/server.cjs" &
SERVER_PID=$!
trap 'kill "$SERVER_PID" 2>/dev/null || true' EXIT

for _ in $(seq 1 30); do
  if curl -fsS "http://127.0.0.1:${PORT}/api/health" >/dev/null 2>&1; then
    break
  fi
  sleep 0.25
done

if [ "${1:-}" != "--headless" ] && [ "${1:-}" != "--server" ]; then
  URL="http://127.0.0.1:${PORT}"
  if command -v chromium >/dev/null 2>&1; then
    chromium --app="$URL" >/dev/null 2>&1 &
  elif command -v google-chrome >/dev/null 2>&1; then
    google-chrome --app="$URL" >/dev/null 2>&1 &
  elif command -v xdg-open >/dev/null 2>&1; then
    xdg-open "$URL" >/dev/null 2>&1 &
  fi
fi

wait "$SERVER_PID"
EOF
chmod +x "$APPDIR/AppRun"

echo "[5/5] Packing releases/OmniDownloader-x86_64.AppImage..."
APPIMAGETOOL="$BUILD_DIR/appimagetool-x86_64.AppImage"
if [ ! -f "$APPIMAGETOOL" ]; then
  curl -fsSL "https://github.com/AppImage/appimagetool/releases/download/continuous/appimagetool-x86_64.AppImage" -o "$APPIMAGETOOL"
  chmod +x "$APPIMAGETOOL"
fi

ARCH=x86_64 "$APPIMAGETOOL" --appimage-extract-and-run --no-appstream "$APPDIR" "$ROOT_DIR/releases/OmniDownloader-x86_64.AppImage"
chmod +x "$ROOT_DIR/releases/OmniDownloader-x86_64.AppImage"
rm -rf "$BUILD_DIR"
echo "Built releases/OmniDownloader-x86_64.AppImage"
