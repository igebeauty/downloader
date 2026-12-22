import { spawn } from 'child_process';
import crypto from 'crypto';
import express from 'express';
import fs from 'fs';
import multer from 'multer';
import path from 'path';
import {
  bootstrapInitialEngineState,
  buildYtDlpCommand,
  checkBinaryUpdates,
  COOKIE_DIR,
  ensureDataDirs,
  extractMediaInfo,
  findAria2cBinary,
  findFfmpegBinary,
  findFfprobeBinary,
  findYtDlpBinary,
  generateSampleVideo,
  getEngineCapabilities,
  OUTPUT_DIR,
  readMediaMetadata,
  rollbackBinaryTool,
  runFfmpegConversion,
  setAutoUpdateYtDlp,
  tokenizeArgs,
  updateBinaryTool,
  updateMediaMetadata,
  UPLOAD_DIR,
  verifyMediaPlayable,
} from './server/engine.ts';
import type {
  BinaryToolId,
  CookieProfile,
  JobOptions,
  JobPriority,
  MediaMetadataFields,
  OutputFormat,
  QueueJob,
  QueueStatus,
  SubscriptionItem,
} from './src/types/downloader.ts';

ensureDataDirs();
void bootstrapInitialEngineState();

const app = express();
app.use(express.json({ limit: '4mb' }));

const upload = multer({
  dest: UPLOAD_DIR,
  limits: { fileSize: 500 * 1024 * 1024 },
});

let maxConcurrent = 3;
const queueJobs: QueueJob[] = [];
const cookieProfiles: CookieProfile[] = [];
const subscriptions: SubscriptionItem[] = [];

const priorityWeight: Record<JobPriority, number> = {
  high: 3,
  normal: 2,
  low: 1,
};

const MIME_MAP: Record<OutputFormat, string> = {
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  flac: 'audio/flac',
  opus: 'audio/opus',
  wav: 'audio/wav',
  mp4: 'video/mp4',
  mkv: 'video/x-matroska',
  webm: 'video/webm',
  gif: 'image/gif',
};

function sanitizeFileName(name: string): string {
  return name.replace(/[^a-zA-Z0-9._-]+/g, '_').slice(0, 80) || 'omni_media';
}

function activeJobCount(): number {
  return queueJobs.filter((j) => ['extracting', 'downloading', 'converting'].includes(j.status)).length;
}

async function processNextInQueue() {
  while (activeJobCount() < maxConcurrent) {
    const now = Date.now();
    const candidates = queueJobs
      .filter((j) => {
        if (j.status === 'queued') return true;
        if (j.status === 'scheduled' && j.scheduledAt) {
          return new Date(j.scheduledAt).getTime() <= now;
        }
        return false;
      })
      .sort((a, b) => priorityWeight[b.priority] - priorityWeight[a.priority]);

    const next = candidates[0];
    if (!next) break;
    void runJob(next);
  }
}

async function runJob(job: QueueJob) {
  const safeBase = sanitizeFileName(job.title);
  const stem = `${safeBase}_${job.id.slice(0, 6)}`;
  const outName = `${stem}.${job.options.format}`;
  const outPath = path.join(OUTPUT_DIR, outName);
  let tempCookiePath: string | undefined;

  try {
    if (job.sourceType === 'sample') {
      job.status = 'converting';
      job.progress = 15;
      job.speed = 'FFmpeg';
      const tempSource = path.join(UPLOAD_DIR, `src_${job.id}.mp4`);
      await generateSampleVideo(tempSource, 6);

      if ((job.status as QueueStatus) === 'paused') {
        if (fs.existsSync(tempSource)) fs.unlinkSync(tempSource);
        return;
      }

      await runFfmpegConversion(
        tempSource,
        outPath,
        job.options,
        (pct, speed) => {
          job.progress = pct;
          job.speed = speed;
          job.eta = pct >= 100 ? '00:00' : '00:02';
        },
        (line) => {
          job.logs = [...job.logs.slice(-40), line];
        },
      );

      if (fs.existsSync(tempSource)) fs.unlinkSync(tempSource);
      const stat = fs.statSync(outPath);
      job.status = 'completed';
      job.progress = 100;
      job.speed = 'Done';
      job.eta = '00:00';
      job.sizeText =
        stat.size > 1024 * 1024
          ? `${(stat.size / (1024 * 1024)).toFixed(2)} MB`
          : `${Math.max(1, Math.round(stat.size / 1024))} KB`;
      job.completedAt = new Date().toISOString();
      job.outputFileName = outName;
      job.downloadUrl = `/api/files/${job.id}/download`;
      void processNextInQueue();
      return;
    }

    const ytdlpBin = findYtDlpBinary() || 'yt-dlp';
    job.status = 'downloading';
    job.progress = 4;
    job.speed = 'Starting';
    job.logs.push(`Starting yt-dlp extraction for ${job.url}`);

    const profile = cookieProfiles.find((p) => p.id === job.options.cookieProfileId);
    if (profile?.cookieContent && profile.cookieContent.trim().length > 0) {
      tempCookiePath = path.join(COOKIE_DIR, `${job.id}.txt`);
      fs.writeFileSync(tempCookiePath, profile.cookieContent, 'utf-8');
    }

    const outTemplate = path.join(OUTPUT_DIR, `${stem}.%(ext)s`);
    const args: string[] = [
      '--js-runtimes',
      `node:${process.execPath}`,
      '--ffmpeg-location',
      findFfmpegBinary(),
      '--no-playlist',
      '--newline',
    ];

    if (tempCookiePath) {
      args.push('--cookies', tempCookiePath);
    }

    if (job.options.useAria2c) {
      args.push('--downloader', 'aria2c');
    }

    if (job.options.mediaType === 'audio') {
      args.push('-x', '--audio-format', job.options.format);
      if (job.options.audioBitrate) {
        args.push('--audio-quality', job.options.audioBitrate === 'v0' ? '0' : job.options.audioBitrate);
      }
      if (job.options.format === 'mp3') {
        const rate =
          job.options.sampleRate && ['44100', '48000'].includes(job.options.sampleRate)
            ? job.options.sampleRate
            : '44100';
        args.push(
          '--postprocessor-args',
          `ffmpeg:-c:a libmp3lame -ac 2 -ar ${rate} -id3v2_version 3 -write_xing 1`,
        );
      }
    } else {
      args.push('-f', job.options.ytdlpFormatExpr, '--merge-output-format', job.options.format);
    }

    if (job.options.embedMetadata) args.push('--embed-metadata');
    if (job.options.embedThumbnail && job.options.format !== 'wav' && job.options.format !== 'opus') {
      args.push('--embed-thumbnail');
    }
    if (job.options.embedChapters) args.push('--embed-chapters');
    if (job.options.subtitlesEnabled) {
      args.push('--write-subs', '--write-auto-subs', '--sub-langs', job.options.subtitleLang || 'en');
      if (job.options.embedSubtitles) args.push('--embed-subs');
    }
    if (job.options.sponsorBlockEnabled && job.options.sponsorBlockCategories.length > 0) {
      args.push('--sponsorblock-remove', job.options.sponsorBlockCategories.join(','));
    }
    if (job.options.trimStart || job.options.trimEnd) {
      args.push('--download-sections', `*${job.options.trimStart || '0:00'}-${job.options.trimEnd || 'inf'}`);
    }
    if (job.options.customYtdlpArgs.trim()) {
      args.push(...tokenizeArgs(job.options.customYtdlpArgs));
    }

    args.push('-o', outTemplate, job.url);

    let lastStderr = '';
    const ok = await new Promise<boolean>((resolve) => {
      const proc = spawn(ytdlpBin, args, { shell: false });
      proc.stdout.on('data', (chunk: Buffer) => {
        const line = chunk.toString().trim();
        if (line) job.logs = [...job.logs.slice(-40), line];
        const pctMatch = line.match(/(\d+(?:\.\d+)?)%/);
        const speedMatch = line.match(/at\s+([^\s]+\/s)/);
        const etaMatch = line.match(/ETA\s+([^\s]+)/);
        if (pctMatch) job.progress = Math.min(96, Math.round(parseFloat(pctMatch[1])));
        if (speedMatch) job.speed = speedMatch[1];
        if (etaMatch) job.eta = etaMatch[1];
      });
      proc.stderr.on('data', (chunk: Buffer) => {
        const line = chunk.toString().trim();
        if (line) {
          lastStderr = line;
          job.logs = [...job.logs.slice(-40), line];
        }
      });
      proc.on('close', (code) => resolve(code === 0));
      proc.on('error', (err) => {
        lastStderr = err.message;
        resolve(false);
      });
    });

    const matchedFile = fs
      .readdirSync(OUTPUT_DIR)
      .find((f) => f.startsWith(`${stem}.`) && !f.endsWith('.part') && !f.endsWith('.ytdl'));

    if (!ok || !matchedFile) {
      const needsCookies =
        lastStderr.toLowerCase().includes('confirm you') ||
        lastStderr.toLowerCase().includes('cookies') ||
        lastStderr.toLowerCase().includes('sign in');
      throw new Error(
        needsCookies
          ? 'Platform requested sign-in / cookies for this server IP. Upload cookies.txt in Terminal & Auth and select the Cookie Profile, or run locally via Desktop/Android.'
          : lastStderr || 'Download failed in yt-dlp.',
      );
    }

    const producedPath = path.join(OUTPUT_DIR, matchedFile);
    let finalPath = outPath;
    let finalName = outName;

    if (
      matchedFile !== outName ||
      job.options.loudnessNormalize ||
      job.options.cropAspect !== 'none' ||
      job.options.customFfmpegArgs.trim().length > 0
    ) {
      job.status = 'converting';
      const intermediatePath = path.join(UPLOAD_DIR, `conv_${matchedFile}`);
      fs.renameSync(producedPath, intermediatePath);
      await runFfmpegConversion(
        intermediatePath,
        outPath,
        job.options,
        (pct, speed) => {
          job.progress = Math.max(job.progress, pct);
          job.speed = speed;
        },
        (line) => {
          job.logs = [...job.logs.slice(-40), line];
        },
      );
      if (fs.existsSync(intermediatePath)) fs.unlinkSync(intermediatePath);
    } else {
      finalPath = producedPath;
      finalName = matchedFile;
    }

    const playable = await verifyMediaPlayable(finalPath);
    if (!playable.valid) {
      throw new Error(`Playability verification failed: ${playable.reason}`);
    }

    const stat = fs.statSync(finalPath);
    job.status = 'completed';
    job.progress = 100;
    job.speed = 'Complete';
    job.eta = '00:00';
    job.sizeText =
      stat.size > 1024 * 1024
        ? `${(stat.size / (1024 * 1024)).toFixed(2)} MB`
        : `${Math.max(1, Math.round(stat.size / 1024))} KB`;
    job.completedAt = new Date().toISOString();
    job.outputFileName = finalName;
    job.downloadUrl = `/api/files/${job.id}/download`;
  } catch (err) {
    job.status = 'error';
    job.errorMessage = err instanceof Error ? err.message : 'Processing failed';
    job.logs.push(`Error: ${job.errorMessage}`);
  } finally {
    if (tempCookiePath && fs.existsSync(tempCookiePath)) {
      fs.unlinkSync(tempCookiePath);
    }
    void processNextInQueue();
  }
}

setInterval(() => {
  void processNextInQueue();
}, 5000);

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'OmniDownloader' });
});

app.get('/api/engine/status', async (_req, res) => {
  const caps = await getEngineCapabilities(maxConcurrent, activeJobCount());
  res.json(caps);
});

app.post('/api/engine/check-updates', async (_req, res) => {
  await checkBinaryUpdates();
  const caps = await getEngineCapabilities(maxConcurrent, activeJobCount());
  res.json(caps);
});

app.post('/api/engine/update-all', async (_req, res) => {
  const results = await Promise.all([
    updateBinaryTool('ytdlp'),
    updateBinaryTool('ffmpeg'),
    updateBinaryTool('aria2c'),
  ]);
  const caps = await getEngineCapabilities(maxConcurrent, activeJobCount());
  const ok = results.every((r) => r.ok);
  res.json({
    ok,
    message: results.map((r) => r.message).join(' '),
    capabilities: caps,
  });
});

app.get('/api/releases', (_req, res) => {
  const relDir = path.resolve(process.env.OMNI_APP_ROOT || process.cwd(), 'releases');
  if (!fs.existsSync(relDir)) {
    res.json({ files: [] });
    return;
  }
  const files = fs
    .readdirSync(relDir)
    .filter((f) => f.endsWith('.apk') || f.endsWith('.AppImage'))
    .map((f) => {
      const stat = fs.statSync(path.join(relDir, f));
      return {
        name: f,
        sizeText: `${(stat.size / (1024 * 1024)).toFixed(1)} MB`,
        url: `/api/releases/${encodeURIComponent(f)}`,
        platform: f.endsWith('.apk') ? 'Android APK' : 'Linux AppImage',
      };
    });
  res.json({ files });
});

app.get('/api/releases/:filename', (req, res) => {
  const cleanName = path.basename(req.params.filename);
  const filePath = path.resolve(process.env.OMNI_APP_ROOT || process.cwd(), 'releases', cleanName);
  if (!fs.existsSync(filePath)) {
    res.status(404).json({ error: 'Release binary not found' });
    return;
  }
  res.download(filePath, cleanName);
});

app.post('/api/engine/update', async (req, res) => {
  const { tool, autoUpdateYtDlp } = req.body as { tool?: BinaryToolId; autoUpdateYtDlp?: boolean };
  if (typeof autoUpdateYtDlp === 'boolean') {
    setAutoUpdateYtDlp(autoUpdateYtDlp);
  }
  let result = { ok: true, message: 'Settings saved.' };
  if (tool) {
    result = await updateBinaryTool(tool);
  }
  const caps = await getEngineCapabilities(maxConcurrent, activeJobCount());
  res.json({ ...result, capabilities: caps });
});

app.post('/api/engine/rollback', async (req, res) => {
  const { tool } = req.body as { tool?: BinaryToolId };
  if (!tool) {
    res.status(400).json({ error: 'Tool id required' });
    return;
  }
  const result = await rollbackBinaryTool(tool);
  const caps = await getEngineCapabilities(maxConcurrent, activeJobCount());
  res.json({ ...result, capabilities: caps });
});

app.post('/api/engine/update-ytdlp', async (_req, res) => {
  const result = await updateBinaryTool('ytdlp');
  const caps = await getEngineCapabilities(maxConcurrent, activeJobCount());
  res.json({ ...result, capabilities: caps });
});

app.post('/api/extract', async (req, res) => {
  try {
    const { url, cookieProfileId } = req.body as { url?: string; cookieProfileId?: string };
    if (!url || typeof url !== 'string' || !url.trim()) {
      res.status(400).json({ error: 'Please provide a valid media URL.' });
      return;
    }
    const cookie = cookieProfiles.find((p) => p.id === cookieProfileId)?.cookieContent;
    const media = await extractMediaInfo(url, cookie);
    res.json(media);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Extraction failed' });
  }
});

app.get('/api/queue', (_req, res) => {
  res.json({ jobs: queueJobs, maxConcurrent });
});

app.post('/api/queue/settings', (req, res) => {
  const { maxConcurrent: nextMax } = req.body as { maxConcurrent?: number };
  if (typeof nextMax === 'number' && nextMax >= 1 && nextMax <= 6) {
    maxConcurrent = nextMax;
    void processNextInQueue();
  }
  res.json({ maxConcurrent });
});

app.post('/api/queue', (req, res) => {
  const body = req.body as {
    url: string;
    platform: QueueJob['platform'];
    platformName: string;
    title: string;
    uploader: string;
    thumbnailUrl?: string;
    durationFormatted: string;
    priority?: JobPriority;
    scheduledAt?: string;
    options: JobOptions;
    sourceType?: QueueJob['sourceType'];
  };

  if (!body.url || !body.options) {
    res.status(400).json({ error: 'Missing required job details.' });
    return;
  }

  const id = crypto.randomUUID();
  const isScheduled = Boolean(body.scheduledAt && new Date(body.scheduledAt).getTime() > Date.now());
  const job: QueueJob = {
    id,
    url: body.url,
    sourceType: body.sourceType || 'url',
    platform: body.platform || 'generic',
    platformName: body.platformName || 'Web Stream',
    title: body.title || 'Media Download',
    uploader: body.uploader || 'Unknown Creator',
    thumbnailUrl: body.thumbnailUrl,
    durationFormatted: body.durationFormatted || '03:00',
    status: isScheduled ? 'scheduled' : 'queued',
    priority: body.priority || 'normal',
    progress: 0,
    speed: isScheduled ? 'Scheduled' : 'Waiting',
    eta: '--:--',
    sizeText: '--',
    createdAt: new Date().toISOString(),
    scheduledAt: body.scheduledAt,
    cliCommand: buildYtDlpCommand(body.url, body.options),
    options: body.options,
    logs: [`Queued ${body.options.format.toUpperCase()} (${body.options.qualityLabel})`],
  };

  queueJobs.unshift(job);
  void processNextInQueue();
  res.status(201).json(job);
});

app.patch('/api/queue/:id', (req, res) => {
  const job = queueJobs.find((j) => j.id === req.params.id);
  if (!job) {
    res.status(404).json({ error: 'Job not found' });
    return;
  }
  const { action, priority } = req.body as { action?: 'pause' | 'resume' | 'retry'; priority?: JobPriority };
  if (priority) {
    job.priority = priority;
  }
  if (action === 'pause' && ['queued', 'downloading', 'converting', 'scheduled'].includes(job.status)) {
    job.status = 'paused';
    job.speed = 'Paused';
  } else if (action === 'resume' && job.status === 'paused') {
    job.status = 'queued';
    job.speed = 'Queued';
    void processNextInQueue();
  } else if (action === 'retry') {
    job.status = 'queued';
    job.progress = 0;
    job.errorMessage = undefined;
    job.speed = 'Retrying';
    void processNextInQueue();
  }
  res.json(job);
});

app.post('/api/queue/reorder', (req, res) => {
  const { id, direction } = req.body as { id: string; direction: 'up' | 'down' };
  const idx = queueJobs.findIndex((j) => j.id === id);
  if (idx === -1) {
    res.status(404).json({ error: 'Job not found' });
    return;
  }
  const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
  if (targetIdx >= 0 && targetIdx < queueJobs.length) {
    const [item] = queueJobs.splice(idx, 1);
    queueJobs.splice(targetIdx, 0, item);
  }
  res.json({ jobs: queueJobs });
});

app.delete('/api/queue/:id', (req, res) => {
  const idx = queueJobs.findIndex((j) => j.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'Job not found' });
    return;
  }
  const [removed] = queueJobs.splice(idx, 1);
  if (removed.outputFileName) {
    const p = path.join(OUTPUT_DIR, removed.outputFileName);
    if (fs.existsSync(p)) fs.unlinkSync(p);
  }
  res.json({ ok: true });
});

app.get('/api/files/:jobId/download', (req, res) => {
  const job = queueJobs.find((j) => j.id === req.params.jobId);
  if (!job || !job.outputFileName) {
    res.status(404).json({ error: 'Converted file not found' });
    return;
  }
  const filePath = path.join(OUTPUT_DIR, job.outputFileName);
  if (!fs.existsSync(filePath)) {
    res.status(404).json({ error: 'File expired or deleted' });
    return;
  }
  const stat = fs.statSync(filePath);
  const ext = path.extname(job.outputFileName).replace('.', '').toLowerCase() as OutputFormat;
  const contentType = MIME_MAP[ext] || 'application/octet-stream';
  res.setHeader('Content-Type', contentType);
  res.setHeader('Content-Length', String(stat.size));
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Content-Disposition', `attachment; filename="${job.outputFileName}"`);
  fs.createReadStream(filePath).pipe(res);
});

app.get('/api/queue/:id/metadata', async (req, res) => {
  const job = queueJobs.find((j) => j.id === req.params.id);
  if (!job || job.status !== 'completed' || !job.outputFileName) {
    res.status(404).json({ error: 'Completed media file not found' });
    return;
  }
  const filePath = path.join(OUTPUT_DIR, job.outputFileName);
  if (!fs.existsSync(filePath)) {
    res.status(404).json({ error: 'Output file missing from disk' });
    return;
  }
  try {
    const metadata = await readMediaMetadata(filePath);
    res.json({ metadata });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to read metadata' });
  }
});

app.patch('/api/queue/:id/metadata', async (req, res) => {
  const job = queueJobs.find((j) => j.id === req.params.id);
  if (!job || job.status !== 'completed' || !job.outputFileName) {
    res.status(404).json({ error: 'Completed media file not found' });
    return;
  }
  const filePath = path.join(OUTPUT_DIR, job.outputFileName);
  if (!fs.existsSync(filePath)) {
    res.status(404).json({ error: 'Output file missing from disk' });
    return;
  }
  const body = (req.body || {}) as MediaMetadataFields;
  const cleanField = (val: unknown) => (typeof val === 'string' ? val.trim().slice(0, 500) : '');
  const metadata: MediaMetadataFields = {
    title: cleanField(body.title),
    artist: cleanField(body.artist),
    album: cleanField(body.album),
    genre: cleanField(body.genre),
    year: cleanField(body.year),
    track: cleanField(body.track),
    comment: cleanField(body.comment),
  };

  try {
    await updateMediaMetadata(filePath, metadata);
    const stat = fs.statSync(filePath);
    job.sizeText =
      stat.size > 1024 * 1024
        ? `${(stat.size / (1024 * 1024)).toFixed(2)} MB`
        : `${Math.max(1, Math.round(stat.size / 1024))} KB`;
    if (metadata.title) {
      job.title = metadata.title;
      job.options.metadataTitle = metadata.title;
    }
    if (metadata.artist !== undefined) {
      job.options.metadataArtist = metadata.artist;
      if (metadata.artist) job.uploader = metadata.artist;
    }
    if (metadata.album !== undefined) {
      job.options.metadataAlbum = metadata.album;
    }
    job.logs = [...job.logs.slice(-40), 'Updated embedded metadata tags via FFmpeg stream copy.'];
    res.json({ ok: true, job, metadata });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to update metadata' });
  }
});

app.post('/api/convert', upload.single('file'), async (req, res) => {
  const uploaded = req.file;
  if (!uploaded) {
    res.status(400).json({ error: 'No media file uploaded' });
    return;
  }

  let options: JobOptions;
  try {
    options = JSON.parse(req.body.options);
  } catch {
    fs.unlinkSync(uploaded.path);
    res.status(400).json({ error: 'Invalid conversion options payload' });
    return;
  }

  const jobId = crypto.randomUUID();
  const baseName = sanitizeFileName(path.parse(uploaded.originalname).name);
  const outName = `${baseName}_${jobId.slice(0, 6)}.${options.format}`;
  const outPath = path.join(OUTPUT_DIR, outName);

  const job: QueueJob = {
    id: jobId,
    url: uploaded.originalname,
    sourceType: 'local-file',
    platform: 'generic',
    platformName: 'Local File',
    title: uploaded.originalname,
    uploader: 'FFmpeg Converter',
    durationFormatted: '--:--',
    status: 'converting',
    priority: 'high',
    progress: 5,
    speed: 'FFmpeg',
    eta: '00:05',
    sizeText: `${(uploaded.size / (1024 * 1024)).toFixed(2)} MB`,
    createdAt: new Date().toISOString(),
    cliCommand: `ffmpeg -i "${uploaded.originalname}" ${options.customFfmpegArgs || ''} "${outName}"`.trim(),
    options,
    logs: [`Uploaded ${uploaded.originalname} (${(uploaded.size / 1024).toFixed(0)} KB)`],
  };

  queueJobs.unshift(job);

  void (async () => {
    try {
      await runFfmpegConversion(
        uploaded.path,
        outPath,
        options,
        (pct, speed) => {
          job.progress = pct;
          job.speed = speed;
        },
        (line) => {
          job.logs = [...job.logs.slice(-40), line];
        },
      );
      const stat = fs.statSync(outPath);
      job.status = 'completed';
      job.progress = 100;
      job.speed = 'Done';
      job.eta = '00:00';
      job.sizeText =
        stat.size > 1024 * 1024
          ? `${(stat.size / (1024 * 1024)).toFixed(2)} MB`
          : `${Math.max(1, Math.round(stat.size / 1024))} KB`;
      job.completedAt = new Date().toISOString();
      job.outputFileName = outName;
      job.downloadUrl = `/api/files/${job.id}/download`;
    } catch (err) {
      job.status = 'error';
      job.errorMessage = err instanceof Error ? err.message : 'FFmpeg conversion failed';
      job.logs.push(`Error: ${job.errorMessage}`);
    } finally {
      if (fs.existsSync(uploaded.path)) fs.unlinkSync(uploaded.path);
    }
  })();

  res.status(201).json(job);
});

app.get('/api/subscriptions', (_req, res) => {
  res.json({ subscriptions });
});

app.post('/api/subscriptions', async (req, res) => {
  const { name, url, folder, intervalHours, autoQueue, includeLivestreams, formatPreset } =
    req.body as Partial<SubscriptionItem>;
  if (!url) {
    res.status(400).json({ error: 'Channel or playlist URL is required' });
    return;
  }
  const meta = await extractMediaInfo(url);
  const sub: SubscriptionItem = {
    id: crypto.randomUUID(),
    name: name?.trim() || meta.uploader || meta.title,
    url: url.trim(),
    platform: meta.platform,
    folder: folder?.trim() || 'Subscriptions',
    intervalHours: intervalHours || 6,
    autoQueue: Boolean(autoQueue),
    includeLivestreams: Boolean(includeLivestreams),
    formatPreset: formatPreset || 'mp4',
    lastCheckedAt: new Date().toISOString(),
    knownVideoCount: meta.playlistCount || 0,
    newVideosDetected: 0,
    status: 'active',
    recentItems: [],
  };
  subscriptions.unshift(sub);
  res.status(201).json(sub);
});

app.post('/api/subscriptions/:id/check', async (req, res) => {
  const sub = subscriptions.find((s) => s.id === req.params.id);
  if (!sub) {
    res.status(404).json({ error: 'Subscription not found' });
    return;
  }
  sub.lastCheckedAt = new Date().toISOString();
  const meta = await extractMediaInfo(sub.url);
  const item = {
    id: meta.id,
    title: meta.title,
    publishedAt: 'Checked now',
    downloaded: sub.autoQueue,
  };
  if (!sub.recentItems.some((r) => r.id === item.id)) {
    sub.recentItems.unshift(item);
    sub.newVideosDetected += 1;
    sub.knownVideoCount += 1;
  }

  if (sub.autoQueue) {
    const opts: JobOptions = {
      format: sub.formatPreset,
      qualityLabel: sub.formatPreset === 'flac' ? 'FLAC Lossless' : '1080p MP4',
      ytdlpFormatExpr: 'bestvideo[height<=1080]+bestaudio/best',
      mediaType: ['mp3', 'm4a', 'flac', 'opus', 'wav', 'aac'].includes(sub.formatPreset) ? 'audio' : 'video',
      audioBitrate: '320k',
      sampleRate: '44100',
      videoCodec: 'auto',
      filenameTemplate: '%(uploader)s/%(upload_date)s - %(title)s.%(ext)s',
      outputFolder: sub.folder,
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
    const job: QueueJob = {
      id: crypto.randomUUID(),
      url: sub.url,
      sourceType: 'url',
      platform: sub.platform,
      platformName: sub.platform.toUpperCase(),
      title: item.title,
      uploader: sub.name,
      durationFormatted: meta.durationFormatted,
      status: 'queued',
      priority: 'normal',
      progress: 0,
      speed: 'Queued',
      eta: '--:--',
      sizeText: '--',
      createdAt: new Date().toISOString(),
      cliCommand: buildYtDlpCommand(sub.url, opts),
      options: opts,
      logs: [`Queued from subscription "${sub.name}"`],
    };
    queueJobs.unshift(job);
    void processNextInQueue();
  }

  res.json(sub);
});

app.delete('/api/subscriptions/:id', (req, res) => {
  const idx = subscriptions.findIndex((s) => s.id === req.params.id);
  if (idx !== -1) subscriptions.splice(idx, 1);
  res.json({ ok: true });
});

app.get('/api/cookies', (_req, res) => {
  res.json({ profiles: cookieProfiles });
});

app.post('/api/cookies', (req, res) => {
  const { name, source, browserName, domainHint, cookieContent } = req.body as Partial<CookieProfile>;
  const profile: CookieProfile = {
    id: crypto.randomUUID(),
    name: name?.trim() || 'Custom Auth Profile',
    source: source || 'cookies-txt',
    browserName,
    domainHint: domainHint?.trim() || 'All supported extractors',
    cookieContent,
    updatedAt: new Date().toISOString(),
  };
  cookieProfiles.push(profile);
  res.status(201).json(profile);
});

app.delete('/api/cookies/:id', (req, res) => {
  const idx = cookieProfiles.findIndex((p) => p.id === req.params.id);
  if (idx !== -1) cookieProfiles.splice(idx, 1);
  res.json({ ok: true });
});

app.post('/api/terminal/run', async (req, res) => {
  const { command } = req.body as { command?: string };
  if (!command || typeof command !== 'string') {
    res.status(400).json({ error: 'Command required' });
    return;
  }
  const tokens = tokenizeArgs(command.trim());
  if (tokens.length === 0) {
    res.status(400).json({ error: 'Empty command' });
    return;
  }

  const binName = tokens[0];
  const args = tokens.slice(1);
  let executable = '';
  if (binName === 'ffmpeg') executable = findFfmpegBinary();
  else if (binName === 'ffprobe') executable = findFfprobeBinary();
  else if (binName === 'aria2c') executable = findAria2cBinary() || 'aria2c';
  else if (binName === 'yt-dlp') executable = findYtDlpBinary() || 'yt-dlp';
  else {
    res.status(403).json({
      output: `Blocked "${binName}". Allowed engine binaries: ffmpeg, ffprobe, yt-dlp, aria2c.`,
      exitCode: 1,
    });
    return;
  }

  try {
    const out = await new Promise<{ output: string; exitCode: number }>((resolve) => {
      const child = spawn(executable, args, { shell: false });
      let buf = '';
      const timer = setTimeout(() => {
        child.kill('SIGKILL');
        resolve({ output: buf + '\n[Timed out after 12s]', exitCode: 124 });
      }, 12000);

      child.stdout.on('data', (c: Buffer) => {
        buf = (buf + c.toString()).slice(-16000);
      });
      child.stderr.on('data', (c: Buffer) => {
        buf = (buf + c.toString()).slice(-16000);
      });
      child.on('error', (err) => {
        clearTimeout(timer);
        resolve({ output: err.message, exitCode: 1 });
      });
      child.on('close', (code) => {
        clearTimeout(timer);
        resolve({ output: buf.trim() || '(no output)', exitCode: code ?? 0 });
      });
    });
    res.json(out);
  } catch (err) {
    res.status(500).json({
      output: err instanceof Error ? err.message : 'Execution failed',
      exitCode: 1,
    });
  }
});

async function startServer() {
  const port = Number(process.env.PORT) || 3000;
  const host = process.env.HOST || '0.0.0.0';

  if (process.env.NODE_ENV === 'production') {
    const appRoot = process.env.OMNI_APP_ROOT ? path.resolve(process.env.OMNI_APP_ROOT) : process.cwd();
    const distDir = path.resolve(appRoot, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(port, host, () => {
    console.log(`OmniDownloader server listening on http://${host}:${port}`);
  });
}

startServer();
