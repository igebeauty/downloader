export type PlatformId =
  | 'youtube'
  | 'rumble'
  | 'bitchute'
  | 'facebook'
  | 'tiktok'
  | 'instagram'
  | 'x'
  | 'reddit'
  | 'soundcloud'
  | 'vimeo'
  | 'twitch'
  | 'bandcamp'
  | 'bilibili'
  | 'peertube'
  | 'spotify'
  | 'generic';

export type OutputFormat =
  | 'mp4'
  | 'mkv'
  | 'webm'
  | 'mp3'
  | 'm4a'
  | 'aac'
  | 'flac'
  | 'opus'
  | 'wav'
  | 'gif';

export type AccentTheme = 'cobalt' | 'emerald' | 'crimson' | 'amber' | 'graphite';

export type BinaryToolId = 'ytdlp' | 'ffmpeg' | 'aria2c';

export interface BinaryToolStatus {
  id: BinaryToolId;
  name: string;
  available: boolean;
  installedVersion: string;
  initialVersion: string;
  latestVersion: string;
  updateNeeded: boolean;
  canRollback: boolean;
  source: 'managed' | 'system' | 'missing';
  autoUpdate?: boolean;
  lastCheckedAt?: string;
}

export interface EngineCapabilities {
  ffmpegAvailable: boolean;
  ffmpegVersion: string;
  ffprobeAvailable: boolean;
  ytdlpAvailable: boolean;
  ytdlpVersion: string;
  ytdlpPath: string;
  aria2cAvailable: boolean;
  aria2cVersion: string;
  autoUpdateYtDlp: boolean;
  maxConcurrent: number;
  activeCount: number;
  tools: Record<BinaryToolId, BinaryToolStatus>;
}

export interface MediaFormatOption {
  id: string;
  label: string;
  ext: OutputFormat;
  type: 'video' | 'audio';
  resolution?: string;
  fps?: number;
  vcodec?: string;
  acodec?: string;
  bitrate?: string;
  filesizeApprox?: string;
  ytdlpFormatExpr: string;
}

export interface ChapterItem {
  title: string;
  start: number;
  end: number;
}

export interface ExtractedMedia {
  url: string;
  id: string;
  platform: PlatformId;
  platformName: string;
  title: string;
  uploader: string;
  channelUrl?: string;
  durationSec: number;
  durationFormatted: string;
  thumbnailUrl?: string;
  isPlaylist: boolean;
  playlistCount?: number;
  uploadDate?: string;
  viewCount?: number;
  extractionMode: 'yt-dlp' | 'oembed' | 'fallback';
  formats: MediaFormatOption[];
  subtitlesAvailable: string[];
  chapters: ChapterItem[];
}

export interface JobOptions {
  format: OutputFormat;
  qualityLabel: string;
  ytdlpFormatExpr: string;
  mediaType: 'video' | 'audio';
  audioBitrate: string;
  sampleRate: string;
  videoCodec: 'auto' | 'h264' | 'hevc' | 'vp9' | 'copy';
  filenameTemplate: string;
  outputFolder: string;
  embedThumbnail: boolean;
  embedMetadata: boolean;
  embedLyrics: boolean;
  embedChapters: boolean;
  subtitlesEnabled: boolean;
  subtitleLang: string;
  embedSubtitles: boolean;
  sponsorBlockEnabled: boolean;
  sponsorBlockCategories: string[];
  trimStart: string;
  trimEnd: string;
  cropAspect: 'none' | '1:1' | '9:16' | '4:5';
  loudnessNormalize: boolean;
  customFfmpegArgs: string;
  customYtdlpArgs: string;
  useAria2c: boolean;
  cookieProfileId?: string;
  metadataTitle?: string;
  metadataArtist?: string;
  metadataAlbum?: string;
}

export interface MediaMetadataFields {
  title?: string;
  artist?: string;
  album?: string;
  genre?: string;
  year?: string;
  track?: string;
  comment?: string;
}

export type QueueStatus =
  | 'queued'
  | 'scheduled'
  | 'extracting'
  | 'downloading'
  | 'converting'
  | 'paused'
  | 'completed'
  | 'error';

export type JobPriority = 'high' | 'normal' | 'low';

export interface QueueJob {
  id: string;
  url: string;
  sourceType: 'url' | 'local-file' | 'sample';
  platform: PlatformId;
  platformName: string;
  title: string;
  uploader: string;
  thumbnailUrl?: string;
  durationFormatted: string;
  status: QueueStatus;
  priority: JobPriority;
  progress: number;
  speed: string;
  eta: string;
  sizeText: string;
  createdAt: string;
  scheduledAt?: string;
  completedAt?: string;
  outputFileName?: string;
  downloadUrl?: string;
  cliCommand: string;
  options: JobOptions;
  logs: string[];
  errorMessage?: string;
}

export interface SubscriptionItem {
  id: string;
  name: string;
  url: string;
  platform: PlatformId;
  folder: string;
  intervalHours: number;
  autoQueue: boolean;
  includeLivestreams: boolean;
  formatPreset: OutputFormat;
  lastCheckedAt: string;
  knownVideoCount: number;
  newVideosDetected: number;
  status: 'active' | 'paused';
  recentItems: {
    id: string;
    title: string;
    publishedAt: string;
    downloaded: boolean;
  }[];
}

export interface CookieProfile {
  id: string;
  name: string;
  source: 'cookies-txt' | 'browser-import';
  browserName?: string;
  domainHint: string;
  cookieContent?: string;
  updatedAt: string;
}

export interface ReleaseAsset {
  name: string;
  sizeText: string;
  url: string;
  platform: string;
}
