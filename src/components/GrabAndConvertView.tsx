import React, { useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  ClipboardPaste,
  Copy,
  Download,
  FileAudio,
  FileVideo,
  Link2,
  Loader2,
  Play,
  Scissors,
  SlidersHorizontal,
  Upload,
} from 'lucide-react';
import type {
  AccentTheme,
  CookieProfile,
  ExtractedMedia,
  JobOptions,
  JobPriority,
  MediaFormatOption,
  OutputFormat,
} from '../types/downloader';
import { PlatformLogo } from './PlatformLogo';

interface GrabAndConvertViewProps {
  accent: AccentTheme;
  cookies: CookieProfile[];
  onQueued: () => void;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

const ACCENT_BTN: Record<AccentTheme, string> = {
  cobalt: 'bg-blue-600 hover:bg-blue-700 text-white focus-visible:ring-blue-500',
  emerald: 'bg-emerald-600 hover:bg-emerald-700 text-white focus-visible:ring-emerald-500',
  crimson: 'bg-rose-600 hover:bg-rose-700 text-white focus-visible:ring-rose-500',
  amber: 'bg-amber-600 hover:bg-amber-700 text-white focus-visible:ring-amber-500',
  graphite: 'bg-slate-900 hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white text-white focus-visible:ring-slate-500',
};

const QUICK_FORMATS: { ext: OutputFormat; label: string; type: 'video' | 'audio'; expr: string }[] = [
  { ext: 'mp4', label: 'MP4 1080p', type: 'video', expr: 'bestvideo[height<=1080][ext=mp4]+bestaudio[ext=m4a]/best[height<=1080]/best' },
  { ext: 'mkv', label: 'MKV Best', type: 'video', expr: 'bestvideo+bestaudio/best' },
  { ext: 'webm', label: 'WebM VP9', type: 'video', expr: 'bestvideo[ext=webm]+bestaudio[ext=webm]/best' },
  { ext: 'mp3', label: 'MP3 320k', type: 'audio', expr: 'bestaudio/best' },
  { ext: 'm4a', label: 'M4A AAC', type: 'audio', expr: 'bestaudio[ext=m4a]/bestaudio/best' },
  { ext: 'flac', label: 'FLAC Lossless', type: 'audio', expr: 'bestaudio/best' },
  { ext: 'opus', label: 'OPUS 160k', type: 'audio', expr: 'bestaudio[acodec=opus]/bestaudio/best' },
  { ext: 'wav', label: 'WAV PCM', type: 'audio', expr: 'bestaudio/best' },
  { ext: 'gif', label: 'GIF Clip', type: 'video', expr: 'bestvideo[height<=720]/best' },
];

const DEFAULT_OPTIONS: JobOptions = {
  format: 'mp4',
  qualityLabel: 'MP4 1080p',
  ytdlpFormatExpr: 'bestvideo[height<=1080][ext=mp4]+bestaudio[ext=m4a]/best[height<=1080]/best',
  mediaType: 'video',
  audioBitrate: '320k',
  sampleRate: '44100',
  videoCodec: 'auto',
  filenameTemplate: '%(title)s [%(id)s].%(ext)s',
  outputFolder: '',
  embedThumbnail: true,
  embedMetadata: true,
  embedLyrics: false,
  embedChapters: true,
  subtitlesEnabled: false,
  subtitleLang: 'en',
  embedSubtitles: false,
  sponsorBlockEnabled: true,
  sponsorBlockCategories: ['sponsor', 'selfpromo'],
  trimStart: '',
  trimEnd: '',
  cropAspect: 'none',
  loudnessNormalize: false,
  customFfmpegArgs: '',
  customYtdlpArgs: '',
  useAria2c: false,
};

export const GrabAndConvertView: React.FC<GrabAndConvertViewProps> = ({
  accent,
  cookies,
  onQueued,
  onNotify,
}) => {
  const [mode, setMode] = useState<'url' | 'file'>('url');
  const [urlInput, setUrlInput] = useState('');
  const [extracting, setExtracting] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [extracted, setExtracted] = useState<ExtractedMedia | null>(null);
  const [options, setOptions] = useState<JobOptions>(DEFAULT_OPTIONS);
  const [priority, setPriority] = useState<JobPriority>('normal');
  const [scheduledAt, setScheduledAt] = useState('');
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [copiedCmd, setCopiedCmd] = useState(false);

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const cmdPreview = useMemo(() => {
    const parts: string[] = ['yt-dlp'];
    if (options.mediaType === 'audio') {
      parts.push('-x', '--audio-format', options.format);
      if (options.audioBitrate) parts.push('--audio-quality', options.audioBitrate === 'v0' ? '0' : options.audioBitrate);
    } else {
      parts.push('-f', `"${options.ytdlpFormatExpr}"`, '--merge-output-format', options.format);
    }
    if (options.filenameTemplate) parts.push('-o', `"${options.filenameTemplate}"`);
    if (options.embedMetadata) parts.push('--embed-metadata');
    if (options.embedThumbnail && options.format !== 'wav') parts.push('--embed-thumbnail');
    if (options.sponsorBlockEnabled && options.sponsorBlockCategories.length > 0) {
      parts.push('--sponsorblock-remove', options.sponsorBlockCategories.join(','));
    }
    if (options.trimStart || options.trimEnd) {
      parts.push('--download-sections', `"*${options.trimStart || '0:00'}-${options.trimEnd || 'inf'}"`);
    }
    if (options.useAria2c) parts.push('--downloader', 'aria2c');
    if (options.customYtdlpArgs.trim()) parts.push(options.customYtdlpArgs.trim());
    parts.push(`"${urlInput.trim() || 'https://...'}"`);
    return parts.join(' ');
  }, [options, urlInput]);

  const handlePaste = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) {
        setUrlInput(text.trim());
        onNotify('URL pasted from clipboard.');
      }
    } catch {
      onNotify('Clipboard permission blocked by browser. Paste with Ctrl+V.', 'error');
    }
  };

  const handleExtract = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const clean = urlInput.trim();
    if (!clean) {
      onNotify('Paste a valid media URL first.', 'error');
      return;
    }
    setExtracting(true);
    try {
      const res = await fetch('/api/extract', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: clean, cookieProfileId: options.cookieProfileId }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to inspect URL');
      setExtracted(data as ExtractedMedia);
      if (data.formats?.length > 0) {
        const first: MediaFormatOption = data.formats[0];
        setOptions((prev) => ({
          ...prev,
          format: first.ext,
          qualityLabel: first.label,
          ytdlpFormatExpr: first.ytdlpFormatExpr,
          mediaType: first.type,
        }));
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Extraction failed', 'error');
    } finally {
      setExtracting(false);
    }
  };

  const handleQueueUrl = async () => {
    const clean = urlInput.trim();
    if (!clean) {
      onNotify('Paste a video or audio URL first.', 'error');
      return;
    }
    setSubmitting(true);
    try {
      let meta = extracted;
      if (!meta || meta.url !== clean) {
        const extRes = await fetch('/api/extract', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: clean, cookieProfileId: options.cookieProfileId }),
        });
        if (extRes.ok) {
          meta = (await extRes.json()) as ExtractedMedia;
          setExtracted(meta);
        }
      }

      const res = await fetch('/api/queue', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: clean,
          sourceType: 'url',
          platform: meta?.platform || 'generic',
          platformName: meta?.platformName || 'Web Stream',
          title: meta?.title || 'Media Download',
          uploader: meta?.uploader || 'Web Creator',
          thumbnailUrl: meta?.thumbnailUrl,
          durationFormatted: meta?.durationFormatted || '--:--',
          priority,
          scheduledAt: scheduledAt || undefined,
          options,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to enqueue job');
      onNotify(`Queued "${data.title}" (${options.format.toUpperCase()}).`);
      onQueued();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Queue error', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConvertLocalFile = async () => {
    if (!selectedFile) {
      onNotify('Select a local video or audio file first.', 'error');
      return;
    }
    setSubmitting(true);
    try {
      const form = new FormData();
      form.append('file', selectedFile);
      form.append('options', JSON.stringify(options));
      const res = await fetch('/api/convert', { method: 'POST', body: form });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Conversion failed');
      onNotify(`Transcoding "${selectedFile.name}" to ${options.format.toUpperCase()}.`);
      onQueued();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Upload failed', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSampleTest = async () => {
    setSubmitting(true);
    try {
      const res = await fetch('/api/queue', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: 'sample://ffmpeg-testsrc',
          sourceType: 'sample',
          platform: 'generic',
          platformName: 'FFmpeg Sample',
          title: `Omni_Test_Clip.${options.format}`,
          uploader: 'Local FFmpeg Synthesizer',
          durationFormatted: '00:06',
          priority: 'high',
          options,
        }),
      });
      if (!res.ok) throw new Error('Failed to queue FFmpeg sample');
      onNotify(`Generating playable ${options.format.toUpperCase()} sample via FFmpeg.`);
      onQueued();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const selectQuickFormat = (q: (typeof QUICK_FORMATS)[number]) => {
    setOptions((prev) => ({
      ...prev,
      format: q.ext,
      qualityLabel: q.label,
      ytdlpFormatExpr: q.expr,
      mediaType: q.type,
    }));
  };

  const copyCommand = async () => {
    try {
      await navigator.clipboard.writeText(cmdPreview);
      setCopiedCmd(true);
      setTimeout(() => setCopiedCmd(false), 1500);
    } catch {
      onNotify('Copy failed.', 'error');
    }
  };

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
              Grab &amp; Convert Media
            </h1>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              YouTube, Rumble, BitChute, Facebook, TikTok, SoundCloud, 1700+ extractors, and local FFmpeg transcodes.
            </p>
          </div>

          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg self-start sm:self-auto shrink-0">
            <button
              type="button"
              onClick={() => setMode('url')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 ${
                mode === 'url'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <Link2 className="w-3.5 h-3.5" />
              Paste URL
            </button>
            <button
              type="button"
              onClick={() => setMode('file')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 ${
                mode === 'file'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <Upload className="w-3.5 h-3.5" />
              Convert Local File
            </button>
          </div>
        </div>

        {mode === 'url' ? (
          <form onSubmit={handleExtract} className="space-y-4">
            <div className="flex flex-col sm:flex-row gap-2.5">
              <div className="relative flex-1">
                <input
                  type="url"
                  value={urlInput}
                  onChange={(e) => setUrlInput(e.target.value)}
                  placeholder="Paste video, audio, channel, or playlist URL..."
                  className="w-full h-11 pl-4 pr-20 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
                <button
                  type="button"
                  onClick={handlePaste}
                  className="absolute right-2 top-1/2 -translate-y-1/2 px-2.5 py-1 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white rounded bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center gap-1 whitespace-nowrap"
                >
                  <ClipboardPaste className="w-3.5 h-3.5" />
                  Paste
                </button>
              </div>
              <button
                type="submit"
                disabled={extracting}
                className="h-11 px-4 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-sm font-medium text-slate-800 dark:text-slate-200 whitespace-nowrap shrink-0 flex items-center justify-center gap-2 disabled:opacity-60"
              >
                {extracting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
                Inspect Formats
              </button>
            </div>
          </form>
        ) : (
          <div className="space-y-4">
            <input
              ref={fileInputRef}
              type="file"
              accept="video/*,audio/*"
              onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
              className="hidden"
            />
            <div
              onClick={() => fileInputRef.current?.click()}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => e.key === 'Enter' && fileInputRef.current?.click()}
              className="border border-dashed border-slate-300 dark:border-slate-700 rounded-lg p-6 text-center cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-950/60 transition-colors"
            >
              <Upload className="w-6 h-6 mx-auto mb-2 text-slate-400" />
              <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
                {selectedFile ? selectedFile.name : 'Choose a local video or audio file to transcode'}
              </p>
              <p className="text-xs text-slate-500 mt-1 tabular-nums">
                {selectedFile
                  ? `${(selectedFile.size / (1024 * 1024)).toFixed(2)} MB · Ready for FFmpeg`
                  : 'Supports MP4, MKV, WebM, MOV, AVI, MP3, FLAC, WAV, OPUS'}
              </p>
            </div>
          </div>
        )}

        {extracted && mode === 'url' && (
          <div className="border-t border-slate-200 dark:border-slate-800 pt-5 flex flex-col sm:flex-row gap-4 items-start">
            {extracted.thumbnailUrl && (
              <img
                src={extracted.thumbnailUrl}
                alt={extracted.title}
                referrerPolicy="no-referrer"
                className="w-full sm:w-44 aspect-video rounded-lg object-cover border border-slate-200 dark:border-slate-800 shrink-0"
              />
            )}
            <div className="min-w-0 flex-1 space-y-2">
              <div className="flex items-center gap-2.5">
                <PlatformLogo platform={extracted.platform} size={20} />
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100 truncate">
                  {extracted.title}
                </h2>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                <span>{extracted.platformName}</span>
                <span aria-hidden="true">·</span>
                <span>{extracted.uploader}</span>
                <span aria-hidden="true">·</span>
                <span>{extracted.durationFormatted}</span>
                {extracted.isPlaylist && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>Playlist ({extracted.playlistCount || 0} items)</span>
                  </>
                )}
                <span aria-hidden="true">·</span>
                <span>Extractor: {extracted.extractionMode}</span>
              </div>
              <div className="flex flex-wrap gap-1.5 pt-1">
                {extracted.formats.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() =>
                      setOptions((prev) => ({
                        ...prev,
                        format: f.ext,
                        qualityLabel: f.label,
                        ytdlpFormatExpr: f.ytdlpFormatExpr,
                        mediaType: f.type,
                      }))
                    }
                    className={`px-2.5 py-1 text-xs font-medium rounded-md border transition-colors whitespace-nowrap ${
                      options.qualityLabel === f.label
                        ? 'border-blue-600 bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-500'
                        : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        <div className="border-t border-slate-200 dark:border-slate-800 pt-5 space-y-4">
          <div className="flex items-center justify-between gap-4">
            <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
              Output Format Preset
            </span>
            {options.mediaType === 'audio' && (
              <div className="flex items-center gap-2 text-xs">
                <span className="text-slate-500">Bitrate</span>
                {['320k', 'v0', '256k', '192k'].map((br) => (
                  <button
                    key={br}
                    type="button"
                    onClick={() => setOptions((prev) => ({ ...prev, audioBitrate: br }))}
                    className={`px-2 py-0.5 rounded border font-mono text-[11px] ${
                      options.audioBitrate === br
                        ? 'border-blue-600 text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/40'
                        : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {br}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="grid grid-cols-3 sm:grid-cols-5 lg:grid-cols-9 gap-2">
            {QUICK_FORMATS.map((q) => {
              const active = options.format === q.ext;
              return (
                <button
                  key={q.ext}
                  type="button"
                  onClick={() => selectQuickFormat(q)}
                  className={`px-3 py-2 rounded-lg border text-left transition-colors ${
                    active
                      ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300'
                      : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  <div className="flex items-center gap-1.5 text-xs font-semibold uppercase">
                    {q.type === 'audio' ? <FileAudio className="w-3.5 h-3.5" /> : <FileVideo className="w-3.5 h-3.5" />}
                    {q.ext}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">{q.label}</div>
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <button
            type="button"
            onClick={() => setShowAdvanced((v) => !v)}
            className="text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white flex items-center gap-1.5 whitespace-nowrap"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            Templates, SponsorBlock, Trim &amp; FFmpeg Args
            {showAdvanced ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={handleSampleTest}
              disabled={submitting}
              className="px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              Generate 6s {options.format.toUpperCase()} Sample
            </button>
            <button
              type="button"
              onClick={mode === 'url' ? handleQueueUrl : handleConvertLocalFile}
              disabled={submitting}
              className={`px-5 py-2.5 rounded-lg text-sm font-medium transition-colors flex items-center gap-2 whitespace-nowrap disabled:opacity-60 ${ACCENT_BTN[accent]}`}
            >
              {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
              {mode === 'url' ? `Download ${options.format.toUpperCase()}` : `Convert to ${options.format.toUpperCase()}`}
            </button>
          </div>
        </div>

        {showAdvanced && (
          <div className="border-t border-slate-200 dark:border-slate-800 pt-5 space-y-5">
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Filename Template
                </label>
                <input
                  type="text"
                  value={options.filenameTemplate}
                  onChange={(e) => setOptions((p) => ({ ...p, filenameTemplate: e.target.value }))}
                  className="w-full h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono text-xs"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Trim Section (Start / End)
                </label>
                <div className="flex items-center gap-2">
                  <Scissors className="w-4 h-4 text-slate-400 shrink-0" />
                  <input
                    type="text"
                    placeholder="0:00"
                    value={options.trimStart}
                    onChange={(e) => setOptions((p) => ({ ...p, trimStart: e.target.value }))}
                    className="w-full h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono text-xs"
                  />
                  <span className="text-slate-400">-</span>
                  <input
                    type="text"
                    placeholder="end"
                    value={options.trimEnd}
                    onChange={(e) => setOptions((p) => ({ ...p, trimEnd: e.target.value }))}
                    className="w-full h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono text-xs"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Crop Aspect &amp; Loudness
                </label>
                <div className="flex gap-2">
                  <select
                    value={options.cropAspect}
                    onChange={(e) => setOptions((p) => ({ ...p, cropAspect: e.target.value as JobOptions['cropAspect'] }))}
                    className="flex-1 h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs"
                  >
                    <option value="none">Original Aspect</option>
                    <option value="1:1">Square (1:1)</option>
                    <option value="9:16">Vertical (9:16)</option>
                    <option value="4:5">Portrait (4:5)</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => setOptions((p) => ({ ...p, loudnessNormalize: !p.loudnessNormalize }))}
                    className={`px-3 h-9 rounded-lg border text-xs font-medium whitespace-nowrap ${
                      options.loudnessNormalize
                        ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/40 text-blue-600 dark:text-blue-300'
                        : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    EBU R128
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Queue Priority &amp; Schedule
                </label>
                <div className="flex gap-2">
                  <select
                    value={priority}
                    onChange={(e) => setPriority(e.target.value as JobPriority)}
                    className="h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs"
                  >
                    <option value="high">High</option>
                    <option value="normal">Normal</option>
                    <option value="low">Low</option>
                  </select>
                  <input
                    type="datetime-local"
                    value={scheduledAt}
                    onChange={(e) => setScheduledAt(e.target.value)}
                    className="flex-1 h-9 px-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Auth Cookie Profile
                </label>
                <select
                  value={options.cookieProfileId || ''}
                  onChange={(e) => setOptions((p) => ({ ...p, cookieProfileId: e.target.value || undefined }))}
                  className="w-full h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs"
                >
                  <option value="">None (Public Stream)</option>
                  {cookies.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.domainHint})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Custom FFmpeg / yt-dlp Flags
                </label>
                <input
                  type="text"
                  placeholder="-r 30 or --geo-bypass"
                  value={options.customFfmpegArgs}
                  onChange={(e) => setOptions((p) => ({ ...p, customFfmpegArgs: e.target.value }))}
                  className="w-full h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono text-xs"
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-4 text-xs text-slate-700 dark:text-slate-300">
              {[
                { key: 'embedMetadata', label: 'Embed Metadata' },
                { key: 'embedThumbnail', label: 'Embed Cover Art' },
                { key: 'embedChapters', label: 'Embed Chapters' },
                { key: 'subtitlesEnabled', label: 'Download Subtitles' },
                { key: 'sponsorBlockEnabled', label: 'SponsorBlock Cut' },
                { key: 'useAria2c', label: 'Use aria2c Accelerator' },
              ].map((item) => (
                <label key={item.key} className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(options[item.key as keyof JobOptions])}
                    onChange={(e) =>
                      setOptions((prev) => ({ ...prev, [item.key]: e.target.checked }))
                    }
                    className="rounded border-slate-300 text-blue-600"
                  />
                  {item.label}
                </label>
              ))}
            </div>

            <div className="bg-slate-950 text-slate-200 rounded-lg p-3 flex items-center justify-between gap-3">
              <code className="text-xs font-mono truncate">{cmdPreview}</code>
              <button
                type="button"
                onClick={copyCommand}
                className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-xs flex items-center gap-1 shrink-0"
              >
                {copiedCmd ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedCmd ? 'Copied' : 'Copy'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
