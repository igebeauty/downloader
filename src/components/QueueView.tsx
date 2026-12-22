import React, { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronUp,
  Download,
  Loader2,
  Pause,
  Play,
  RotateCw,
  Tag,
  Trash2,
} from 'lucide-react';
import type { MediaMetadataFields, QueueJob } from '../types/downloader';
import { PlatformLogo } from './PlatformLogo';

interface QueueViewProps {
  jobs: QueueJob[];
  maxConcurrent: number;
  onRefresh: () => void;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

const STATUS_TEXT: Record<QueueJob['status'], string> = {
  queued: 'text-slate-600 dark:text-slate-400',
  scheduled: 'text-amber-600 dark:text-amber-400',
  extracting: 'text-blue-600 dark:text-blue-400',
  downloading: 'text-blue-600 dark:text-blue-400',
  converting: 'text-indigo-600 dark:text-indigo-400',
  paused: 'text-amber-600 dark:text-amber-400',
  completed: 'text-emerald-600 dark:text-emerald-400',
  error: 'text-rose-600 dark:text-rose-400',
};

export const QueueView: React.FC<QueueViewProps> = ({ jobs, maxConcurrent, onRefresh, onNotify }) => {
  const [filter, setFilter] = useState<'all' | 'active' | 'completed' | 'error'>('all');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [editingMetaId, setEditingMetaId] = useState<string | null>(null);
  const [metaDraft, setMetaDraft] = useState<MediaMetadataFields>({});
  const [metaLoadingId, setMetaLoadingId] = useState<string | null>(null);
  const [metaSavingId, setMetaSavingId] = useState<string | null>(null);

  const filtered = jobs.filter((j) => {
    if (filter === 'all') return true;
    if (filter === 'active') return ['queued', 'scheduled', 'extracting', 'downloading', 'converting', 'paused'].includes(j.status);
    return j.status === filter;
  });

  const handleAction = async (id: string, action: 'pause' | 'resume' | 'retry') => {
    await fetch(`/api/queue/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action }),
    });
    onRefresh();
  };

  const handlePriority = async (id: string, priority: QueueJob['priority']) => {
    await fetch(`/api/queue/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ priority }),
    });
    onRefresh();
  };

  const handleReorder = async (id: string, direction: 'up' | 'down') => {
    await fetch('/api/queue/reorder', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, direction }),
    });
    onRefresh();
  };

  const handleDelete = async (id: string) => {
    await fetch(`/api/queue/${id}`, { method: 'DELETE' });
    onRefresh();
  };

  const updateConcurrency = async (next: number) => {
    await fetch('/api/queue/settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ maxConcurrent: next }),
    });
    onNotify(`Concurrent downloads set to ${next}.`);
    onRefresh();
  };

  const openMetadataEditor = async (job: QueueJob) => {
    if (editingMetaId === job.id) {
      setEditingMetaId(null);
      return;
    }
    setEditingMetaId(job.id);
    setMetaLoadingId(job.id);
    setMetaDraft({
      title: job.options.metadataTitle || job.title || '',
      artist: job.options.metadataArtist || job.uploader || '',
      album: job.options.metadataAlbum || '',
      genre: '',
      year: '',
      track: '',
      comment: '',
    });
    try {
      const res = await fetch(`/api/queue/${job.id}/metadata`);
      if (res.ok) {
        const data = (await res.json()) as { metadata?: MediaMetadataFields };
        if (data.metadata) {
          setMetaDraft({
            title: data.metadata.title ?? '',
            artist: data.metadata.artist ?? '',
            album: data.metadata.album ?? '',
            genre: data.metadata.genre ?? '',
            year: data.metadata.year ?? '',
            track: data.metadata.track ?? '',
            comment: data.metadata.comment ?? '',
          });
        }
      }
    } catch {
      // keep prefilled defaults
    } finally {
      setMetaLoadingId(null);
    }
  };

  const saveMetadata = async (jobId: string) => {
    setMetaSavingId(jobId);
    try {
      const res = await fetch(`/api/queue/${jobId}/metadata`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(metaDraft),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to update metadata');
      }
      onNotify('Metadata tags saved to file.');
      setEditingMetaId(null);
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to update metadata', 'error');
    } finally {
      setMetaSavingId(null);
    }
  };

  return (
    <div className="max-w-5xl mx-auto space-y-5">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg self-start sm:self-auto">
          {(['all', 'active', 'completed', 'error'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setFilter(tab)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md capitalize transition-colors whitespace-nowrap ${
                filter === tab
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
              }`}
            >
              {tab}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-3 text-xs text-slate-600 dark:text-slate-300">
          <span>Max concurrent workers</span>
          <div className="flex items-center gap-1">
            {[1, 2, 3, 4, 6].map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => updateConcurrency(n)}
                className={`w-7 h-7 rounded border font-mono tabular-nums ${
                  maxConcurrent === n
                    ? 'border-blue-600 bg-blue-50 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300'
                    : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                {n}
              </button>
            ))}
          </div>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-12 text-center space-y-2">
          <p className="text-sm font-medium text-slate-800 dark:text-slate-200">No items in queue</p>
          <p className="text-xs text-slate-500">
            Paste a link or upload a local file in Grab &amp; Convert to begin downloading or transcoding.
          </p>
        </div>
      ) : (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl divide-y divide-slate-200 dark:divide-slate-800">
          {filtered.map((job) => {
            const expanded = expandedId === job.id;
            return (
              <div key={job.id} className="p-4 sm:p-5 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0">
                    <PlatformLogo platform={job.platform} size={22} className="mt-0.5" />
                    <div className="min-w-0 space-y-1">
                      <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {job.title}
                      </h3>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                        <span className={`font-medium capitalize ${STATUS_TEXT[job.status]}`}>{job.status}</span>
                        <span aria-hidden="true">·</span>
                        <span>{job.options.format.toUpperCase()}</span>
                        <span aria-hidden="true">·</span>
                        <span>{job.speed}</span>
                        <span aria-hidden="true">·</span>
                        <span>ETA {job.eta}</span>
                        <span aria-hidden="true">·</span>
                        <span>{job.sizeText}</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <select
                      aria-label="Job priority"
                      value={job.priority}
                      onChange={(e) => handlePriority(job.id, e.target.value as QueueJob['priority'])}
                      className="h-8 px-2 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs"
                    >
                      <option value="high">High</option>
                      <option value="normal">Normal</option>
                      <option value="low">Low</option>
                    </select>

                    {['queued', 'downloading', 'converting'].includes(job.status) && (
                      <button
                        type="button"
                        onClick={() => handleAction(job.id, 'pause')}
                        title="Pause"
                        className="p-1.5 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        <Pause className="w-3.5 h-3.5" />
                      </button>
                    )}

                    {job.status === 'paused' && (
                      <button
                        type="button"
                        onClick={() => handleAction(job.id, 'resume')}
                        title="Resume"
                        className="p-1.5 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        <Play className="w-3.5 h-3.5" />
                      </button>
                    )}

                    {job.status === 'error' && (
                      <button
                        type="button"
                        onClick={() => handleAction(job.id, 'retry')}
                        title="Retry"
                        className="p-1.5 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        <RotateCw className="w-3.5 h-3.5" />
                      </button>
                    )}

                    {job.status === 'completed' && job.downloadUrl && (
                      <>
                        <button
                          type="button"
                          onClick={() => openMetadataEditor(job)}
                          title="Edit Metadata (Optional)"
                          className={`p-1.5 rounded border transition-colors ${
                            editingMetaId === job.id
                              ? 'border-blue-600 bg-blue-50 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300'
                              : 'border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                          }`}
                        >
                          <Tag className="w-3.5 h-3.5" />
                        </button>
                        <a
                          href={job.downloadUrl}
                          download={job.outputFileName}
                          className="px-3 py-1.5 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium flex items-center gap-1.5 whitespace-nowrap"
                        >
                          <Download className="w-3.5 h-3.5" />
                          Save File
                        </a>
                      </>
                    )}

                    <button
                      type="button"
                      onClick={() => handleReorder(job.id, 'up')}
                      title="Move up"
                      className="p-1.5 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleReorder(job.id, 'down')}
                      title="Move down"
                      className="p-1.5 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setExpandedId(expanded ? null : job.id)}
                      title="Logs & Command"
                      className="p-1.5 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(job.id)}
                      title="Delete"
                      className="p-1.5 rounded border border-slate-200 dark:border-slate-700 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="w-full h-1.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                  <div
                    className={`h-full transition-all duration-200 ${
                      job.status === 'error'
                        ? 'bg-rose-500'
                        : job.status === 'completed'
                        ? 'bg-emerald-500'
                        : 'bg-blue-600'
                    }`}
                    style={{ width: `${job.progress}%` }}
                  />
                </div>

                {job.errorMessage && (
                  <p className="text-xs text-rose-600 dark:text-rose-400">{job.errorMessage}</p>
                )}

                {editingMetaId === job.id && (
                  <div className="bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg p-3.5 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                        Edit Metadata (Optional)
                      </span>
                      {metaLoadingId === job.id && (
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-slate-500" />
                      )}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <input
                        type="text"
                        value={metaDraft.title ?? ''}
                        onChange={(e) => setMetaDraft((d) => ({ ...d, title: e.target.value }))}
                        placeholder="Title"
                        className="h-8 px-2.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                      />
                      <input
                        type="text"
                        value={metaDraft.artist ?? ''}
                        onChange={(e) => setMetaDraft((d) => ({ ...d, artist: e.target.value }))}
                        placeholder="Artist / Creator"
                        className="h-8 px-2.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                      />
                      <input
                        type="text"
                        value={metaDraft.album ?? ''}
                        onChange={(e) => setMetaDraft((d) => ({ ...d, album: e.target.value }))}
                        placeholder="Album / Series"
                        className="h-8 px-2.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                      />
                      <input
                        type="text"
                        value={metaDraft.genre ?? ''}
                        onChange={(e) => setMetaDraft((d) => ({ ...d, genre: e.target.value }))}
                        placeholder="Genre"
                        className="h-8 px-2.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                      />
                      <input
                        type="text"
                        value={metaDraft.year ?? ''}
                        onChange={(e) => setMetaDraft((d) => ({ ...d, year: e.target.value }))}
                        placeholder="Year (e.g. 2026)"
                        className="h-8 px-2.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                      />
                      <input
                        type="text"
                        value={metaDraft.track ?? ''}
                        onChange={(e) => setMetaDraft((d) => ({ ...d, track: e.target.value }))}
                        placeholder="Track #"
                        className="h-8 px-2.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                      />
                    </div>
                    <input
                      type="text"
                      value={metaDraft.comment ?? ''}
                      onChange={(e) => setMetaDraft((d) => ({ ...d, comment: e.target.value }))}
                      placeholder="Comment / Notes (optional)"
                      className="w-full h-8 px-2.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                    />
                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setEditingMetaId(null)}
                        className="px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 text-xs hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={metaSavingId === job.id}
                        onClick={() => saveMetadata(job.id)}
                        className="px-3 py-1 rounded bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs font-medium flex items-center gap-1.5"
                      >
                        {metaSavingId === job.id && <Loader2 className="w-3 h-3 animate-spin" />}
                        Save Metadata
                      </button>
                    </div>
                  </div>
                )}

                {expanded && (
                  <div className="bg-slate-950 text-slate-200 rounded-lg p-3 space-y-2 text-xs font-mono overflow-x-auto">
                    <div className="text-slate-400">$ {job.cliCommand}</div>
                    {job.logs.map((line, i) => (
                      <div key={i} className="text-emerald-300 whitespace-pre-wrap">
                        {line}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
