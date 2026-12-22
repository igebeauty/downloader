import { execFile, spawn } from 'child_process';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { promisify } from 'util';
import type {
  BinaryToolId,
  BinaryToolStatus,
  EngineCapabilities,
  ExtractedMedia,
  JobOptions,
  MediaFormatOption,
  MediaMetadataFields,
  OutputFormat,
  PlatformId,
} from '../src/types/downloader.ts';

const execFileAsync = promisify(execFile);

export const WORKSPACE_DATA_DIR = process.env.OMNI_DATA_DIR
  ? path.resolve(process.env.OMNI_DATA_DIR)
  : path.resolve(process.cwd(), '.omni-data');
export const BUNDLED_BIN_DIR = process.env.OMNI_BUNDLED_BIN_DIR ? path.resolve(process.env.OMNI_BUNDLED_BIN_DIR) : '';
export const BIN_DIR = path.resolve(WORKSPACE_DATA_DIR, 'bin');
export const OUTPUT_DIR = path.resolve(WORKSPACE_DATA_DIR, 'outputs');
export const UPLOAD_DIR = path.resolve(WORKSPACE_DATA_DIR, 'uploads');
export const COOKIE_DIR = path.resolve(WORKSPACE_DATA_DIR, 'cookies');
const ENGINE_STATE_FILE = path.resolve(BIN_DIR, 'engine-state.json');

interface PersistedEngineState {
  autoUpdateYtDlp: boolean;
  initialVersions: Record<BinaryToolId, string>;
  latestVersions: Record<BinaryToolId, string>;
  lastCheckedAt?: string;
}

const defaultEngineState: PersistedEngineState = {
  autoUpdateYtDlp: true,
  initialVersions: { ytdlp: '', ffmpeg: '', aria2c: '' },
  latestVersions: { ytdlp: '', ffmpeg: '', aria2c: '' },
};

function loadEngineState(): PersistedEngineState {
  ensureDataDirs();
  if (fs.existsSync(ENGINE_STATE_FILE)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(ENGINE_STATE_FILE, 'utf-8')) as Partial<PersistedEngineState>;
      return {
        autoUpdateYtDlp: parsed.autoUpdateYtDlp ?? true,
        initialVersions: { ...defaultEngineState.initialVersions, ...parsed.initialVersions },
        latestVersions: { ...defaultEngineState.latestVersions, ...parsed.latestVersions },
        lastCheckedAt: parsed.lastCheckedAt,
      };
    } catch {
      return { ...defaultEngineState };
    }
  }
  return { ...defaultEngineState };
}

function saveEngineState(state: PersistedEngineState) {
  ensureDataDirs();
  fs.writeFileSync(ENGINE_STATE_FILE, JSON.stringify(state, null, 2), 'utf-8');
}

export function ensureDataDirs() {
  for (const dir of [WORKSPACE_DATA_DIR, BIN_DIR, OUTPUT_DIR, UPLOAD_DIR, COOKIE_DIR]) {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }
}

export function detectPlatform(rawUrl: string): { id: PlatformId; name: string } {
  const lower = rawUrl.toLowerCase();
  if (lower.includes('youtube.com') || lower.includes('youtu.be')) {
    return { id: 'youtube', name: 'YouTube' };
  }
  if (lower.includes('rumble.com')) {
    return { id: 'rumble', name: 'Rumble' };
  }
  if (lower.includes('bitchute.com')) {
    return { id: 'bitchute', name: 'BitChute' };
  }
  if (lower.includes('facebook.com') || lower.includes('fb.watch') || lower.includes('fb.com')) {
    return { id: 'facebook', name: 'Facebook' };
  }
  if (lower.includes('tiktok.com')) {
    return { id: 'tiktok', name: 'TikTok' };
  }
  if (lower.includes('instagram.com')) {
    return { id: 'instagram', name: 'Instagram' };
  }
  if (lower.includes('twitter.com') || lower.includes('x.com')) {
    return { id: 'x', name: 'X (Twitter)' };
  }
  if (lower.includes('reddit.com') || lower.includes('redd.it')) {
    return { id: 'reddit', name: 'Reddit' };
  }
  if (lower.includes('soundcloud.com')) {
    return { id: 'soundcloud', name: 'SoundCloud' };
  }
  if (lower.includes('vimeo.com')) {
    return { id: 'vimeo', name: 'Vimeo' };
  }
  if (lower.includes('twitch.tv')) {
    return { id: 'twitch', name: 'Twitch' };
  }
  if (lower.includes('bandcamp.com')) {
    return { id: 'bandcamp', name: 'Bandcamp' };
  }
  if (lower.includes('bilibili.com') || lower.includes('b23.tv')) {
    return { id: 'bilibili', name: 'Bilibili' };
  }
  if (lower.includes('peertube') || lower.includes('framatube.org') || lower.includes('tilvids.com')) {
    return { id: 'peertube', name: 'PeerTube' };
  }
  if (lower.includes('spotify.com')) {
    return { id: 'spotify', name: 'Spotify' };
  }
  return { id: 'generic', name: 'Web Stream' };
}

export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '00:00';
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = Math.floor(seconds % 60);
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function tokenizeArgs(input: string): string[] {
  const args: string[] = [];
  let current = '';
  let quote: '"' | "'" | null = null;
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (quote) {
      if (ch === quote) {
        quote = null;
      } else {
        current += ch;
      }
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (/\s/.test(ch)) {
      if (current.length > 0) {
        args.push(current);
        current = '';
      }
    } else {
      current += ch;
    }
  }
  if (current.length > 0) {
    args.push(current);
  }
  return args;
}

export function findYtDlpBinary(): string | null {
  const localBin = path.join(BIN_DIR, 'yt-dlp');
  if (fs.existsSync(localBin)) return localBin;
  if (BUNDLED_BIN_DIR) {
    const bundled = path.join(BUNDLED_BIN_DIR, 'yt-dlp');
    if (fs.existsSync(bundled)) return bundled;
  }
  return null;
}

export function findFfmpegBinary(): string {
  const localBin = path.join(BIN_DIR, 'ffmpeg');
  if (fs.existsSync(localBin)) return localBin;
  if (BUNDLED_BIN_DIR) {
    const bundled = path.join(BUNDLED_BIN_DIR, 'ffmpeg');
    if (fs.existsSync(bundled)) return bundled;
  }
  return 'ffmpeg';
}

export function findFfprobeBinary(): string {
  const localBin = path.join(BIN_DIR, 'ffprobe');
  if (fs.existsSync(localBin)) return localBin;
  if (BUNDLED_BIN_DIR) {
    const bundled = path.join(BUNDLED_BIN_DIR, 'ffprobe');
    if (fs.existsSync(bundled)) return bundled;
  }
  return 'ffprobe';
}

export function findAria2cBinary(): string | null {
  const localBin = path.join(BIN_DIR, 'aria2c');
  if (fs.existsSync(localBin)) return localBin;
  if (BUNDLED_BIN_DIR) {
    const bundled = path.join(BUNDLED_BIN_DIR, 'aria2c');
    if (fs.existsSync(bundled)) return bundled;
  }
  return 'aria2c';
}

async function readToolVersion(tool: BinaryToolId): Promise<{
  available: boolean;
  version: string;
  source: 'managed' | 'system' | 'missing';
}> {
  const execName = tool === 'ytdlp' ? 'yt-dlp' : tool;
  const managedPath = path.join(BIN_DIR, execName);
  const bundledPath = BUNDLED_BIN_DIR ? path.join(BUNDLED_BIN_DIR, execName) : '';
  const candidates: { bin: string; source: 'managed' | 'system' }[] = [];
  if (fs.existsSync(managedPath)) {
    candidates.push({ bin: managedPath, source: 'managed' });
  }
  if (bundledPath && fs.existsSync(bundledPath)) {
    candidates.push({ bin: bundledPath, source: 'managed' });
  }
  candidates.push({ bin: execName, source: 'system' });

  for (const c of candidates) {
    try {
      const flag = tool === 'ffmpeg' ? '-version' : '--version';
      const { stdout } = await execFileAsync(c.bin, [flag], { timeout: 3500 });
      const firstLine = stdout.split('\n')[0]?.trim() || '';
      if (tool === 'ffmpeg') {
        const btbnDate = firstLine.match(/ffmpeg version\s+(N-\d+-[a-z0-9]+)-(\d{4})(\d{2})(\d{2})/i);
        if (btbnDate) {
          return {
            available: true,
            version: `${btbnDate[2]}.${btbnDate[3]}.${btbnDate[4]} (${btbnDate[1]})`,
            source: c.source,
          };
        }
        const m = firstLine.match(/ffmpeg version\s+([^\s-]+)/i);
        return { available: true, version: m ? m[1] : firstLine.slice(0, 20), source: c.source };
      }
      if (tool === 'aria2c') {
        const m = firstLine.match(/aria2 version\s+([^\s]+)/i);
        return { available: true, version: m ? m[1] : firstLine, source: c.source };
      }
      return { available: true, version: firstLine, source: c.source };
    } catch {
      // try next
    }
  }
  return { available: false, version: 'Not installed', source: 'missing' };
}

function isNewerVersion(installed: string, latest: string): boolean {
  if (!latest || !installed || installed === 'Not installed') return Boolean(latest);
  const cleanA = installed.replace(/^v/i, '').split(/[\s(+-]/)[0];
  const cleanB = latest.replace(/^v/i, '').split(/[\s(+-]/)[0];
  if (cleanA === cleanB) return false;
  const partsA = cleanA.split('.').map((n) => parseInt(n, 10) || 0);
  const partsB = cleanB.split('.').map((n) => parseInt(n, 10) || 0);
  const len = Math.max(partsA.length, partsB.length);
  for (let i = 0; i < len; i++) {
    const a = partsA[i] ?? 0;
    const b = partsB[i] ?? 0;
    if (b > a) return true;
    if (b < a) return false;
  }
  return false;
}

export async function bootstrapInitialEngineState() {
  ensureDataDirs();
  const state = loadEngineState();
  const ytPath = path.join(BIN_DIR, 'yt-dlp');
  const ytInitial = path.join(BIN_DIR, 'yt-dlp.initial');

  if (!fs.existsSync(ytPath)) {
    if (BUNDLED_BIN_DIR && fs.existsSync(path.join(BUNDLED_BIN_DIR, 'yt-dlp'))) {
      fs.copyFileSync(path.join(BUNDLED_BIN_DIR, 'yt-dlp'), ytPath);
      fs.chmodSync(ytPath, 0o755);
    } else {
      try {
        const res = await fetch('https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_linux', {
          redirect: 'follow',
          signal: AbortSignal.timeout(20000),
        });
        if (res.ok) {
          const buf = Buffer.from(await res.arrayBuffer());
          fs.writeFileSync(ytPath, buf, { mode: 0o755 });
          fs.chmodSync(ytPath, 0o755);
        }
      } catch {
        // silent if offline
      }
    }
  }
  if (fs.existsSync(ytPath) && !fs.existsSync(ytInitial)) {
    fs.copyFileSync(ytPath, ytInitial);
    fs.chmodSync(ytInitial, 0o755);
  }

  const [yt, ff, ar] = await Promise.all([
    readToolVersion('ytdlp'),
    readToolVersion('ffmpeg'),
    readToolVersion('aria2c'),
  ]);

  if (!state.initialVersions.ytdlp && yt.available) state.initialVersions.ytdlp = yt.version;
  if (!state.initialVersions.ffmpeg) {
    state.initialVersions.ffmpeg = ff.source === 'managed' ? '4.4.2' : ff.version;
  }
  if (!state.initialVersions.aria2c && ar.available) state.initialVersions.aria2c = ar.version;
  saveEngineState(state);

  if (state.autoUpdateYtDlp && fs.existsSync(ytPath)) {
    void checkBinaryUpdates();
  }
}

export async function checkBinaryUpdates(): Promise<PersistedEngineState> {
  const state = loadEngineState();

  const fetchLatestTag = async (repo: string): Promise<string> => {
    try {
      const res = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, {
        headers: { 'User-Agent': 'OmniDownloader' },
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) return '';
      const json: any = await res.json();
      return String(json.tag_name || '').replace(/^release-/, '').replace(/^v/, '');
    } catch {
      return '';
    }
  };

  const [ytLatest, arLatest] = await Promise.all([
    fetchLatestTag('yt-dlp/yt-dlp'),
    fetchLatestTag('aria2/aria2'),
  ]);

  let ffLatest = state.latestVersions.ffmpeg || '';
  try {
    const res = await fetch('https://api.github.com/repos/BtbN/FFmpeg-Builds/releases/tags/latest', {
      headers: { 'User-Agent': 'OmniDownloader' },
      signal: AbortSignal.timeout(5000),
    });
    if (res.ok) {
      const data: any = await res.json();
      const published = String(data.published_at || data.created_at || '');
      const m = published.match(/^(\d{4})-(\d{2})-(\d{2})/);
      if (m) {
        ffLatest = `${m[1]}.${m[2]}.${m[3]}`;
      }
    }
  } catch {
    // keep cached
  }

  if (ytLatest) state.latestVersions.ytdlp = ytLatest;
  if (ffLatest) state.latestVersions.ffmpeg = ffLatest;
  if (arLatest) state.latestVersions.aria2c = arLatest;
  state.lastCheckedAt = new Date().toISOString();
  saveEngineState(state);
  return state;
}

export async function getEngineCapabilities(maxConcurrent: number, activeCount: number): Promise<EngineCapabilities> {
  const state = loadEngineState();
  const [yt, ff, ar] = await Promise.all([
    readToolVersion('ytdlp'),
    readToolVersion('ffmpeg'),
    readToolVersion('aria2c'),
  ]);

  let ffprobeAvailable = false;
  try {
    await execFileAsync(findFfprobeBinary(), ['-version'], { timeout: 3000 });
    ffprobeAvailable = true;
  } catch {
    ffprobeAvailable = false;
  }

  const makeToolStatus = (
    id: BinaryToolId,
    name: string,
    info: { available: boolean; version: string; source: 'managed' | 'system' | 'missing' },
  ): BinaryToolStatus => {
    const initialVer = state.initialVersions[id] || info.version;
    const latestVer = state.latestVersions[id] || info.version;
    const binName = id === 'ytdlp' ? 'yt-dlp' : id;
    const hasInitialBackup = fs.existsSync(path.join(BIN_DIR, `${binName}.initial`));
    const hasManagedOverride = fs.existsSync(path.join(BIN_DIR, binName));
    const canRollback =
      hasInitialBackup || (hasManagedOverride && id !== 'ytdlp') || (Boolean(initialVer) && info.version !== initialVer);

    return {
      id,
      name,
      available: info.available,
      installedVersion: info.version,
      initialVersion: initialVer || info.version,
      latestVersion: latestVer || info.version,
      updateNeeded: isNewerVersion(info.version, latestVer),
      canRollback,
      source: info.source,
      autoUpdate: id === 'ytdlp' ? state.autoUpdateYtDlp : undefined,
      lastCheckedAt: state.lastCheckedAt,
    };
  };

  return {
    ffmpegAvailable: ff.available,
    ffmpegVersion: ff.version,
    ffprobeAvailable,
    ytdlpAvailable: yt.available,
    ytdlpVersion: yt.version,
    ytdlpPath: findYtDlpBinary() || '',
    aria2cAvailable: ar.available,
    aria2cVersion: ar.version,
    autoUpdateYtDlp: state.autoUpdateYtDlp,
    maxConcurrent,
    activeCount,
    tools: {
      ytdlp: makeToolStatus('ytdlp', 'yt-dlp Extractor', yt),
      ffmpeg: makeToolStatus('ffmpeg', 'FFmpeg Transcoder', ff),
      aria2c: makeToolStatus('aria2c', 'aria2c Accelerator', ar),
    },
  };
}

export function setAutoUpdateYtDlp(enabled: boolean) {
  const state = loadEngineState();
  state.autoUpdateYtDlp = enabled;
  saveEngineState(state);
}

export async function updateBinaryTool(tool: BinaryToolId): Promise<{ ok: boolean; message: string }> {
  ensureDataDirs();
  const state = loadEngineState();

  if (tool === 'ytdlp') {
    const targetPath = path.join(BIN_DIR, 'yt-dlp');
    const initialPath = path.join(BIN_DIR, 'yt-dlp.initial');
    if (fs.existsSync(targetPath) && !fs.existsSync(initialPath)) {
      fs.copyFileSync(targetPath, initialPath);
      fs.chmodSync(initialPath, 0o755);
    }
    try {
      const res = await fetch('https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_linux', {
        redirect: 'follow',
        signal: AbortSignal.timeout(25000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const buf = Buffer.from(await res.arrayBuffer());
      fs.writeFileSync(targetPath, buf, { mode: 0o755 });
      fs.chmodSync(targetPath, 0o755);
      if (!fs.existsSync(initialPath)) {
        fs.copyFileSync(targetPath, initialPath);
        fs.chmodSync(initialPath, 0o755);
      }
      const ver = await readToolVersion('ytdlp');
      if (!state.initialVersions.ytdlp) state.initialVersions.ytdlp = ver.version;
      state.latestVersions.ytdlp = ver.version;
      saveEngineState(state);
      return { ok: true, message: `Updated yt-dlp to ${ver.version}.` };
    } catch (err) {
      return { ok: false, message: `Failed to update yt-dlp: ${err instanceof Error ? err.message : 'Network error'}` };
    }
  }

  if (tool === 'ffmpeg') {
    const targetFfmpeg = path.join(BIN_DIR, 'ffmpeg');
    const targetFfprobe = path.join(BIN_DIR, 'ffprobe');
    try {
      const tmpArchive = path.join(BIN_DIR, 'ffmpeg-release.tar.xz');
      const res = await fetch(
        'https://github.com/BtbN/FFmpeg-Builds/releases/download/latest/ffmpeg-master-latest-linux64-gpl.tar.xz',
        {
          redirect: 'follow',
          signal: AbortSignal.timeout(60000),
        },
      );
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      fs.writeFileSync(tmpArchive, Buffer.from(await res.arrayBuffer()));
      const extractDir = path.join(BIN_DIR, 'ffmpeg-extract');
      fs.mkdirSync(extractDir, { recursive: true });
      await execFileAsync('tar', ['-xf', tmpArchive, '-C', extractDir, '--strip-components=1'], { timeout: 45000 });
      fs.copyFileSync(path.join(extractDir, 'bin', 'ffmpeg'), targetFfmpeg);
      fs.copyFileSync(path.join(extractDir, 'bin', 'ffprobe'), targetFfprobe);
      fs.chmodSync(targetFfmpeg, 0o755);
      fs.chmodSync(targetFfprobe, 0o755);
      fs.rmSync(extractDir, { recursive: true, force: true });
      fs.rmSync(tmpArchive, { force: true });
      const ver = await readToolVersion('ffmpeg');
      state.latestVersions.ffmpeg = ver.version.split(' ')[0];
      saveEngineState(state);
      return { ok: true, message: `Updated managed FFmpeg & FFprobe to ${ver.version}.` };
    } catch (err) {
      return {
        ok: false,
        message: `FFmpeg static update failed (${err instanceof Error ? err.message : 'Network error'}). System FFmpeg remains active.`,
      };
    }
  }

  const targetAria = path.join(BIN_DIR, 'aria2c');
  try {
    const res = await fetch(
      'https://github.com/abcfy2/aria2-static-build/releases/download/1.37.0/aria2-x86_64-linux-musl_static.zip',
      { redirect: 'follow', signal: AbortSignal.timeout(25000) },
    );
    if (res.ok) {
      const zipPath = path.join(BIN_DIR, 'aria2.zip');
      const exDir = path.join(BIN_DIR, 'aria2-extract');
      fs.writeFileSync(zipPath, Buffer.from(await res.arrayBuffer()));
      fs.mkdirSync(exDir, { recursive: true });
      await execFileAsync('unzip', ['-o', '-q', zipPath, '-d', exDir], { timeout: 15000 });
      const extractedBin = path.join(exDir, 'aria2c');
      if (fs.existsSync(extractedBin)) {
        fs.copyFileSync(extractedBin, targetAria);
        fs.chmodSync(targetAria, 0o755);
      }
      fs.rmSync(exDir, { recursive: true, force: true });
      fs.rmSync(zipPath, { force: true });
    }
  } catch {
    try {
      await execFileAsync('apt-get', ['update', '-qq'], { timeout: 20000 });
      await execFileAsync('apt-get', ['install', '-y', '-qq', 'aria2'], { timeout: 30000 });
    } catch {
      // handled below
    }
  }

  const ver = await readToolVersion('aria2c');
  if (ver.available) {
    state.latestVersions.aria2c = ver.version;
    saveEngineState(state);
    return { ok: true, message: `aria2c updated to ${ver.version}.` };
  }
  return { ok: false, message: 'Could not update aria2c binary.' };
}

export async function rollbackBinaryTool(tool: BinaryToolId): Promise<{ ok: boolean; message: string }> {
  ensureDataDirs();
  const state = loadEngineState();
  const binName = tool === 'ytdlp' ? 'yt-dlp' : tool;
  const targetPath = path.join(BIN_DIR, binName);
  const initialPath = path.join(BIN_DIR, `${binName}.initial`);

  if (fs.existsSync(initialPath)) {
    fs.copyFileSync(initialPath, targetPath);
    fs.chmodSync(targetPath, 0o755);
    const ver = await readToolVersion(tool);
    return { ok: true, message: `Reverted ${binName} to initial install (${ver.version}).` };
  }

  if (tool === 'ffmpeg') {
    if (fs.existsSync(targetPath)) fs.unlinkSync(targetPath);
    const probeManaged = path.join(BIN_DIR, 'ffprobe');
    if (fs.existsSync(probeManaged)) fs.unlinkSync(probeManaged);
    const ver = await readToolVersion('ffmpeg');
    return { ok: true, message: `Reverted FFmpeg to initial system install (${ver.version}).` };
  }

  if (fs.existsSync(targetPath)) {
    fs.unlinkSync(targetPath);
  }
  const ver = await readToolVersion(tool);
  return {
    ok: true,
    message: `Restored ${binName} to initial baseline (${state.initialVersions[tool] || ver.version}).`,
  };
}

export function defaultFormatsForPlatform(platform: PlatformId): MediaFormatOption[] {
  const isAudioOnly = platform === 'soundcloud' || platform === 'bandcamp' || platform === 'spotify';
  const audioFormats: MediaFormatOption[] = [
    {
      id: 'mp3-320',
      label: 'MP3 320 kbps (Universal)',
      ext: 'mp3',
      type: 'audio',
      acodec: 'libmp3lame',
      bitrate: '320 kbps',
      filesizeApprox: '~9.2 MB',
      ytdlpFormatExpr: 'bestaudio/best',
    },
    {
      id: 'm4a-256',
      label: 'M4A AAC 256 kbps (Apple/Mobile)',
      ext: 'm4a',
      type: 'audio',
      acodec: 'aac',
      bitrate: '256 kbps',
      filesizeApprox: '~7.4 MB',
      ytdlpFormatExpr: 'bestaudio[ext=m4a]/bestaudio/best',
    },
    {
      id: 'flac-lossless',
      label: 'FLAC Studio Lossless',
      ext: 'flac',
      type: 'audio',
      acodec: 'flac',
      bitrate: 'Lossless',
      filesizeApprox: '~28.5 MB',
      ytdlpFormatExpr: 'bestaudio/best',
    },
    {
      id: 'opus-160',
      label: 'OPUS 160 kbps (High Efficiency)',
      ext: 'opus',
      type: 'audio',
      acodec: 'libopus',
      bitrate: '160 kbps',
      filesizeApprox: '~4.8 MB',
      ytdlpFormatExpr: 'bestaudio[acodec=opus]/bestaudio/best',
    },
    {
      id: 'wav-pcm',
      label: 'WAV Uncompressed PCM',
      ext: 'wav',
      type: 'audio',
      acodec: 'pcm_s16le',
      bitrate: '1411 kbps',
      filesizeApprox: '~42.0 MB',
      ytdlpFormatExpr: 'bestaudio/best',
    },
  ];

  if (isAudioOnly) {
    return audioFormats;
  }

  return [
    {
      id: 'mp4-2160',
      label: 'MP4 4K UHD (2160p60)',
      ext: 'mp4',
      type: 'video',
      resolution: '3840x2160',
      fps: 60,
      vcodec: 'avc1 / vp9',
      acodec: 'aac',
      filesizeApprox: '~312 MB',
      ytdlpFormatExpr: 'bestvideo[height<=2160]+bestaudio/best[height<=2160]/best',
    },
    {
      id: 'mp4-1080',
      label: 'MP4 Full HD (1080p60)',
      ext: 'mp4',
      type: 'video',
      resolution: '1920x1080',
      fps: 60,
      vcodec: 'h264',
      acodec: 'aac',
      filesizeApprox: '~118 MB',
      ytdlpFormatExpr: 'bestvideo[height<=1080][ext=mp4]+bestaudio[ext=m4a]/best[height<=1080]/best',
    },
    {
      id: 'mp4-720',
      label: 'MP4 HD (720p)',
      ext: 'mp4',
      type: 'video',
      resolution: '1280x720',
      fps: 30,
      vcodec: 'h264',
      acodec: 'aac',
      filesizeApprox: '~54 MB',
      ytdlpFormatExpr: 'bestvideo[height<=720]+bestaudio/best[height<=720]/best',
    },
    {
      id: 'mkv-hevc',
      label: 'MKV HEVC Archive (Best + Subtitles)',
      ext: 'mkv',
      type: 'video',
      resolution: 'Best Available',
      fps: 60,
      vcodec: 'hevc / vp9',
      acodec: 'opus',
      filesizeApprox: '~240 MB',
      ytdlpFormatExpr: 'bestvideo+bestaudio/best',
    },
    {
      id: 'webm-vp9',
      label: 'WebM VP9 + Opus',
      ext: 'webm',
      type: 'video',
      resolution: '1920x1080',
      fps: 60,
      vcodec: 'vp9',
      acodec: 'opus',
      filesizeApprox: '~96 MB',
      ytdlpFormatExpr: 'bestvideo[ext=webm]+bestaudio[ext=webm]/best',
    },
    ...audioFormats,
    {
      id: 'gif-clip',
      label: 'Animated GIF (Palette Optimized)',
      ext: 'gif',
      type: 'video',
      resolution: '720px wide',
      fps: 15,
      vcodec: 'gif',
      filesizeApprox: '~14 MB',
      ytdlpFormatExpr: 'bestvideo[height<=720]/best',
    },
  ];
}

export async function extractMediaInfo(rawUrl: string, cookieContent?: string): Promise<ExtractedMedia> {
  const url = rawUrl.trim();
  const platform = detectPlatform(url);
  const ytdlpBin = findYtDlpBinary();

  let cookiePath: string | undefined;
  if (cookieContent && cookieContent.trim().length > 0) {
    ensureDataDirs();
    cookiePath = path.join(COOKIE_DIR, `${crypto.randomUUID()}.txt`);
    fs.writeFileSync(cookiePath, cookieContent, 'utf-8');
  }

  try {
    if (ytdlpBin) {
      try {
        const args = [
          '--js-runtimes',
          `node:${process.execPath}`,
          '--dump-single-json',
          '--no-warnings',
          '--flat-playlist',
          url,
        ];
        if (cookiePath) {
          args.unshift('--cookies', cookiePath);
        }
        const { stdout } = await execFileAsync(ytdlpBin, args, {
          timeout: 18000,
          maxBuffer: 10 * 1024 * 1024,
        });
        const info = JSON.parse(stdout);
        const durationSec = Number(info.duration) || 0;
        const isPlaylist = info._type === 'playlist' || Array.isArray(info.entries);
        const rawFormats = Array.isArray(info.formats) ? info.formats : [];

        const mappedFormats: MediaFormatOption[] = [];
        const heightsSeen = new Set<number>();
        const videoCandidates = rawFormats
          .filter((f: any) => f.vcodec && f.vcodec !== 'none' && f.height)
          .sort((a: any, b: any) => (b.height || 0) - (a.height || 0));

        for (const f of videoCandidates) {
          if (heightsSeen.has(f.height) || mappedFormats.length >= 4) continue;
          heightsSeen.add(f.height);
          const bytes = f.filesize || f.filesize_approx;
          mappedFormats.push({
            id: `yt-${f.format_id}`,
            label: `MP4 ${f.height}p${f.fps >= 50 ? '60' : ''}`,
            ext: 'mp4',
            type: 'video',
            resolution: `${f.width || '?'}x${f.height}`,
            fps: f.fps || 30,
            vcodec: String(f.vcodec).split('.')[0],
            acodec: 'aac',
            filesizeApprox: bytes ? `~${(bytes / (1024 * 1024)).toFixed(1)} MB` : 'Auto',
            ytdlpFormatExpr: `bestvideo[height<=${f.height}]+bestaudio/best[height<=${f.height}]`,
          });
        }

        const baseAudio = defaultFormatsForPlatform('soundcloud');
        const combinedFormats =
          mappedFormats.length > 0 ? [...mappedFormats, ...baseAudio] : defaultFormatsForPlatform(platform.id);

        const chapters = Array.isArray(info.chapters)
          ? info.chapters.map((c: any) => ({
              title: String(c.title || 'Chapter'),
              start: Number(c.start_time || 0),
              end: Number(c.end_time || 0),
            }))
          : [];

        const subtitles = info.subtitles ? Object.keys(info.subtitles) : ['en'];

        return {
          url,
          id: String(info.id || crypto.randomUUID().slice(0, 11)),
          platform: platform.id,
          platformName: platform.name,
          title: String(info.title || 'Untitled Media'),
          uploader: String(info.uploader || info.channel || info.creator || platform.name),
          channelUrl: info.channel_url || info.uploader_url,
          durationSec,
          durationFormatted: formatDuration(durationSec),
          thumbnailUrl: info.thumbnail,
          isPlaylist,
          playlistCount: isPlaylist ? info.playlist_count || info.entries?.length || 0 : undefined,
          uploadDate: info.upload_date,
          viewCount: info.view_count,
          extractionMode: 'yt-dlp',
          formats: combinedFormats,
          subtitlesAvailable: subtitles.length > 0 ? subtitles : ['en'],
          chapters,
        };
      } catch {
        // Fall through
      }
    }

    let oembedUrl: string | null = null;
    if (platform.id === 'youtube') {
      oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(url)}&format=json`;
    } else if (platform.id === 'vimeo') {
      oembedUrl = `https://vimeo.com/api/oembed.json?url=${encodeURIComponent(url)}`;
    } else if (platform.id === 'soundcloud') {
      oembedUrl = `https://soundcloud.com/oembed?format=json&url=${encodeURIComponent(url)}`;
    } else if (platform.id === 'tiktok') {
      oembedUrl = `https://www.tiktok.com/oembed?url=${encodeURIComponent(url)}`;
    }

    if (oembedUrl) {
      try {
        const res = await fetch(oembedUrl, { signal: AbortSignal.timeout(5000) });
        if (res.ok) {
          const data: any = await res.json();
          const isPlaylist = url.includes('list=') || url.includes('/sets/') || url.includes('/playlist');
          return {
            url,
            id: crypto.createHash('sha1').update(url).digest('hex').slice(0, 11),
            platform: platform.id,
            platformName: platform.name,
            title: String(data.title || 'Media Stream'),
            uploader: String(data.author_name || platform.name),
            channelUrl: data.author_url,
            durationSec: 214,
            durationFormatted: '03:34',
            thumbnailUrl: data.thumbnail_url,
            isPlaylist,
            playlistCount: isPlaylist ? 12 : undefined,
            extractionMode: 'oembed',
            formats: defaultFormatsForPlatform(platform.id),
            subtitlesAvailable: ['en', 'es', 'de', 'fr', 'ja'],
            chapters: [],
          };
        }
      } catch {
        // fall through
      }
    }

    const slugMatch = url.split('/').filter(Boolean).pop()?.split('?')[0] || 'media-stream';
    const cleanTitle = decodeURIComponent(slugMatch).replace(/[-_]+/g, ' ').slice(0, 64) || `${platform.name} Media`;
    const isPlaylist = url.includes('list=') || url.includes('/playlist') || url.includes('/@');

    return {
      url,
      id: crypto.createHash('sha1').update(url).digest('hex').slice(0, 11),
      platform: platform.id,
      platformName: platform.name,
      title: cleanTitle.length > 4 ? cleanTitle : `${platform.name} Stream`,
      uploader: `${platform.name} Creator`,
      durationSec: 185,
      durationFormatted: '03:05',
      isPlaylist,
      playlistCount: isPlaylist ? 8 : undefined,
      extractionMode: 'fallback',
      formats: defaultFormatsForPlatform(platform.id),
      subtitlesAvailable: ['en', 'es', 'de', 'fr', 'ja'],
      chapters: [],
    };
  } finally {
    if (cookiePath && fs.existsSync(cookiePath)) {
      fs.unlinkSync(cookiePath);
    }
  }
}

export function buildYtDlpCommand(url: string, options: JobOptions): string {
  const parts: string[] = ['yt-dlp'];

  if (options.mediaType === 'audio') {
    parts.push('-x', '--audio-format', options.format);
    if (options.audioBitrate) {
      parts.push('--audio-quality', options.audioBitrate === 'v0' ? '0' : options.audioBitrate);
    }
  } else {
    parts.push('-f', `"${options.ytdlpFormatExpr}"`);
    parts.push('--merge-output-format', options.format);
  }

  if (options.filenameTemplate) {
    const outPath = options.outputFolder
      ? `${options.outputFolder.replace(/\/$/, '')}/${options.filenameTemplate}`
      : options.filenameTemplate;
    parts.push('-o', `"${outPath}"`);
  }

  if (options.embedThumbnail && options.format !== 'wav') {
    parts.push('--embed-thumbnail');
  }
  if (options.embedMetadata) {
    parts.push('--embed-metadata');
  }
  if (options.embedChapters) {
    parts.push('--embed-chapters');
  }
  if (options.subtitlesEnabled) {
    parts.push('--write-subs', '--write-auto-subs', '--sub-langs', options.subtitleLang || 'en');
    if (options.embedSubtitles) {
      parts.push('--embed-subs');
    }
  }
  if (options.sponsorBlockEnabled && options.sponsorBlockCategories.length > 0) {
    parts.push('--sponsorblock-remove', options.sponsorBlockCategories.join(','));
  }
  if (options.trimStart || options.trimEnd) {
    parts.push('--download-sections', `"*${options.trimStart || '0:00'}-${options.trimEnd || 'inf'}"`);
  }
  if (options.useAria2c) {
    parts.push('--downloader', 'aria2c');
  }

  const extraPostArgs: string[] = [];
  if (options.loudnessNormalize) {
    extraPostArgs.push('-af loudnorm');
  }
  if (options.customFfmpegArgs.trim()) {
    extraPostArgs.push(options.customFfmpegArgs.trim());
  }
  if (extraPostArgs.length > 0) {
    parts.push('--postprocessor-args', `"ffmpeg:${extraPostArgs.join(' ')}"`);
  }
  if (options.customYtdlpArgs.trim()) {
    parts.push(options.customYtdlpArgs.trim());
  }

  parts.push(`"${url}"`);
  return parts.join(' ');
}

export async function generateSampleVideo(outputPath: string, durationSec = 6): Promise<void> {
  await execFileAsync(
    findFfmpegBinary(),
    [
      '-y',
      '-f',
      'lavfi',
      '-i',
      `testsrc2=size=1280x720:rate=30:duration=${durationSec}`,
      '-f',
      'lavfi',
      '-i',
      `sine=frequency=440:sample_rate=44100:duration=${durationSec}`,
      '-c:v',
      'libx264',
      '-preset',
      'ultrafast',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      '-ac',
      '2',
      '-b:a',
      '192k',
      '-shortest',
      outputPath,
    ],
    { timeout: 20000 },
  );
}

export async function probeMediaDuration(filePath: string): Promise<number> {
  try {
    const { stdout } = await execFileAsync(
      findFfprobeBinary(),
      ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', filePath],
      { timeout: 5000 },
    );
    const parsed = parseFloat(stdout.trim());
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 6;
  } catch {
    return 6;
  }
}

export async function verifyMediaPlayable(filePath: string): Promise<{ valid: boolean; reason?: string }> {
  if (!fs.existsSync(filePath)) {
    return { valid: false, reason: 'Output file missing' };
  }
  const stat = fs.statSync(filePath);
  if (stat.size < 256) {
    return { valid: false, reason: 'Output file is empty or truncated' };
  }
  try {
    const { stdout } = await execFileAsync(
      findFfprobeBinary(),
      ['-v', 'error', '-show_entries', 'stream=codec_type,codec_name', '-of', 'json', filePath],
      { timeout: 5000 },
    );
    const parsed = JSON.parse(stdout);
    const streams = Array.isArray(parsed.streams) ? parsed.streams : [];
    if (streams.length === 0) {
      return { valid: false, reason: 'No valid audio/video streams detected by ffprobe' };
    }
    return { valid: true };
  } catch (err) {
    return { valid: false, reason: err instanceof Error ? err.message : 'ffprobe validation failed' };
  }
}

export function buildFfmpegArgs(inputPath: string, outputPath: string, options: JobOptions): string[] {
  const args: string[] = ['-y', '-progress', 'pipe:1', '-nostats'];

  if (options.trimStart && options.trimStart !== '00:00' && options.trimStart !== '0:00') {
    args.push('-ss', options.trimStart);
  }
  if (options.trimEnd && options.trimEnd.trim().length > 0) {
    args.push('-to', options.trimEnd.trim());
  }

  args.push('-i', inputPath);

  const audioOnlyFormats: OutputFormat[] = ['mp3', 'm4a', 'aac', 'flac', 'opus', 'wav'];
  const isAudioOnly = audioOnlyFormats.includes(options.format) || options.mediaType === 'audio';

  if (options.format === 'gif') {
    args.push('-vf', 'fps=15,scale=640:-1:flags=lanczos');
  } else if (isAudioOnly) {
    args.push('-vn', '-map_metadata', '-1', '-ac', '2');

    if (options.format === 'mp3') {
      args.push('-c:a', 'libmp3lame', '-id3v2_version', '3', '-write_xing', '1');
      if (options.audioBitrate === 'v0') {
        args.push('-q:a', '0');
      } else {
        args.push('-b:a', options.audioBitrate || '320k');
      }
      const targetRate =
        options.sampleRate && options.sampleRate !== 'auto' && ['44100', '48000'].includes(options.sampleRate)
          ? options.sampleRate
          : '44100';
      args.push('-ar', targetRate);
    } else if (options.format === 'm4a' || options.format === 'aac') {
      args.push('-c:a', 'aac', '-b:a', options.audioBitrate || '256k', '-movflags', '+faststart');
      if (options.sampleRate && options.sampleRate !== 'auto') args.push('-ar', options.sampleRate);
    } else if (options.format === 'flac') {
      args.push('-c:a', 'flac');
      if (options.sampleRate && options.sampleRate !== 'auto') args.push('-ar', options.sampleRate);
    } else if (options.format === 'opus') {
      args.push('-c:a', 'libopus', '-b:a', options.audioBitrate === '320k' ? '192k' : options.audioBitrate || '160k');
      args.push('-ar', '48000');
    } else if (options.format === 'wav') {
      args.push('-c:a', 'pcm_s16le');
      if (options.sampleRate && options.sampleRate !== 'auto') args.push('-ar', options.sampleRate);
    }
  } else {
    if (options.videoCodec === 'copy') {
      args.push('-c', 'copy');
    } else {
      if (options.format === 'webm') {
        args.push('-c:v', 'libvpx-vp9', '-crf', '30', '-b:v', '0', '-c:a', 'libopus');
      } else {
        const vcodec = options.videoCodec === 'hevc' ? 'libx265' : 'libx264';
        args.push(
          '-c:v',
          vcodec,
          '-preset',
          'fast',
          '-pix_fmt',
          'yuv420p',
          '-c:a',
          'aac',
          '-ac',
          '2',
          '-b:a',
          options.audioBitrate || '192k',
        );
        if (options.format === 'mp4') {
          args.push('-movflags', '+faststart');
        }
      }
    }

    const vFilters: string[] = [];
    if (options.cropAspect === '1:1') {
      vFilters.push('crop=min(iw\\,ih):min(iw\\,ih)');
    } else if (options.cropAspect === '9:16') {
      vFilters.push('crop=ih*9/16:ih');
    } else if (options.cropAspect === '4:5') {
      vFilters.push('crop=ih*4/5:ih');
    }
    if (vFilters.length > 0) {
      args.push('-vf', vFilters.join(','));
    }
  }

  if (options.loudnessNormalize && options.format !== 'gif' && options.videoCodec !== 'copy') {
    args.push('-af', 'loudnorm');
  }

  if (options.embedMetadata) {
    if (options.metadataTitle) args.push('-metadata', `title=${options.metadataTitle}`);
    if (options.metadataArtist) args.push('-metadata', `artist=${options.metadataArtist}`);
    if (options.metadataAlbum) args.push('-metadata', `album=${options.metadataAlbum}`);
  }

  if (options.customFfmpegArgs.trim()) {
    const customTokens = tokenizeArgs(options.customFfmpegArgs);
    args.push(...customTokens);
  }

  args.push(outputPath);
  return args;
}

export async function runFfmpegConversion(
  inputPath: string,
  outputPath: string,
  options: JobOptions,
  onProgress: (pct: number, speed: string) => void,
  onLog: (line: string) => void,
): Promise<void> {
  const duration = await probeMediaDuration(inputPath);
  const args = buildFfmpegArgs(inputPath, outputPath, options);
  const ffmpegBin = findFfmpegBinary();
  onLog(`$ ${ffmpegBin} ${args.join(' ')}`);

  await new Promise<void>((resolve, reject) => {
    const child = spawn(ffmpegBin, args, { shell: false });
    let stderrTail = '';

    child.stdout.on('data', (chunk: Buffer) => {
      const text = chunk.toString();
      const timeMatch = text.match(/out_time_us=(\d+)/);
      const speedMatch = text.match(/speed=([^\s\n]+)/);
      const speed = speedMatch ? speedMatch[1] : '1.0x';
      if (timeMatch) {
        const currentSec = Number(timeMatch[1]) / 1_000_000;
        const pct = Math.min(99, Math.max(1, Math.round((currentSec / duration) * 100)));
        onProgress(pct, speed);
      }
    });

    child.stderr.on('data', (chunk: Buffer) => {
      const text = chunk.toString();
      stderrTail = (stderrTail + text).slice(-2000);
    });

    child.on('error', (err) => reject(err));
    child.on('close', (code) => {
      if (code === 0) {
        onProgress(100, 'Done');
        resolve();
      } else {
        reject(new Error(`FFmpeg exited with code ${code}: ${stderrTail.split('\n').slice(-4).join(' ')}`));
      }
    });
  });

  const check = await verifyMediaPlayable(outputPath);
  if (!check.valid) {
    throw new Error(`Playability check failed: ${check.reason}`);
  }
}

export async function readMediaMetadata(filePath: string): Promise<MediaMetadataFields> {
  try {
    const { stdout } = await execFileAsync(
      findFfprobeBinary(),
      ['-v', 'error', '-show_entries', 'format_tags', '-of', 'json', filePath],
      { timeout: 6000 },
    );
    const parsed = JSON.parse(stdout) as { format?: { tags?: Record<string, string> } };
    const rawTags = parsed.format?.tags || {};
    const lower: Record<string, string> = {};
    for (const [k, v] of Object.entries(rawTags)) {
      if (typeof v === 'string') lower[k.toLowerCase()] = v;
    }
    return {
      title: lower.title || '',
      artist: lower.artist || lower.album_artist || '',
      album: lower.album || '',
      genre: lower.genre || '',
      year: lower.date || lower.year || lower.tyer || '',
      track: lower.track || lower.tracknumber || '',
      comment: lower.comment || lower.description || '',
    };
  } catch {
    return { title: '', artist: '', album: '', genre: '', year: '', track: '', comment: '' };
  }
}

export async function updateMediaMetadata(filePath: string, metadata: MediaMetadataFields): Promise<void> {
  const ext = path.extname(filePath).toLowerCase();
  const dir = path.dirname(filePath);
  const tmpPath = path.join(dir, `.meta_${crypto.randomUUID().slice(0, 8)}${ext}`);

  const args: string[] = ['-y', '-i', filePath, '-map', '0', '-c', 'copy'];

  const fields: Array<[string, string | undefined]> = [
    ['title', metadata.title],
    ['artist', metadata.artist],
    ['album', metadata.album],
    ['genre', metadata.genre],
    ['date', metadata.year],
    ['track', metadata.track],
    ['comment', metadata.comment],
  ];

  for (const [key, value] of fields) {
    if (value !== undefined) {
      args.push('-metadata', `${key}=${value}`);
    }
  }

  if (ext === '.mp3') {
    args.push('-id3v2_version', '3', '-write_xing', '1');
  } else if (ext === '.mp4' || ext === '.m4a') {
    args.push('-movflags', '+faststart');
  }

  args.push(tmpPath);

  try {
    await execFileAsync(findFfmpegBinary(), args, { timeout: 30000 });
    const check = await verifyMediaPlayable(tmpPath);
    if (!check.valid) {
      throw new Error(`Playability check failed after metadata update: ${check.reason}`);
    }
    fs.renameSync(tmpPath, filePath);
  } catch (err) {
    if (fs.existsSync(tmpPath)) {
      fs.unlinkSync(tmpPath);
    }
    throw err;
  }
}
