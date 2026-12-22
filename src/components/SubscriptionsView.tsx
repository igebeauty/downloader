import React, { useState } from 'react';
import { FolderArchive, Plus, RefreshCw, Trash2 } from 'lucide-react';
import type { AccentTheme, OutputFormat, SubscriptionItem } from '../types/downloader';
import { PlatformLogo } from './PlatformLogo';

interface SubscriptionsViewProps {
  accent: AccentTheme;
  subscriptions: SubscriptionItem[];
  onRefresh: () => void;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

export const SubscriptionsView: React.FC<SubscriptionsViewProps> = ({
  subscriptions,
  onRefresh,
  onNotify,
}) => {
  const [url, setUrl] = useState('');
  const [name, setName] = useState('');
  const [folder, setFolder] = useState('Archive');
  const [formatPreset, setFormatPreset] = useState<OutputFormat>('mp4');
  const [autoQueue, setAutoQueue] = useState(true);
  const [adding, setAdding] = useState(false);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!url.trim()) {
      onNotify('Enter a channel or playlist URL.', 'error');
      return;
    }
    setAdding(true);
    try {
      const res = await fetch('/api/subscriptions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name,
          url,
          folder,
          formatPreset,
          autoQueue,
          intervalHours: 6,
          includeLivestreams: false,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to subscribe');
      setUrl('');
      setName('');
      onNotify(`Subscribed to "${data.name}".`);
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Subscription error', 'error');
    } finally {
      setAdding(false);
    }
  };

  const handleCheck = async (id: string) => {
    await fetch(`/api/subscriptions/${id}/check`, { method: 'POST' });
    onNotify('Checked channel for new uploads.');
    onRefresh();
  };

  const handleDelete = async (id: string) => {
    await fetch(`/api/subscriptions/${id}`, { method: 'DELETE' });
    onRefresh();
  };

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      <form
        onSubmit={handleAdd}
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4"
      >
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">Channel &amp; Playlist Archive</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Track YouTube, Rumble, BitChute, Facebook, PeerTube, or Podcast feeds and auto-queue new uploads.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <input
            type="url"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="Channel or playlist URL..."
            className="sm:col-span-2 h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
          />
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Custom label (optional)"
            className="h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
          />
          <div className="flex gap-2">
            <select
              value={formatPreset}
              onChange={(e) => setFormatPreset(e.target.value as OutputFormat)}
              className="h-10 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs flex-1"
            >
              <option value="mp4">MP4 1080p</option>
              <option value="mkv">MKV Best</option>
              <option value="mp3">MP3 320k</option>
              <option value="flac">FLAC</option>
            </select>
            <button
              type="submit"
              disabled={adding}
              className="h-10 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium flex items-center gap-1.5 whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              Add
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600 dark:text-slate-300">
          <label className="flex items-center gap-2">
            <span>Subfolder</span>
            <input
              type="text"
              value={folder}
              onChange={(e) => setFolder(e.target.value)}
              className="h-8 px-2.5 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs"
            />
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={autoQueue}
              onChange={(e) => setAutoQueue(e.target.checked)}
              className="rounded border-slate-300 text-blue-600"
            />
            Auto-queue new uploads
          </label>
        </div>
      </form>

      {subscriptions.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-12 text-center space-y-2">
          <FolderArchive className="w-7 h-7 mx-auto text-slate-400" />
          <p className="text-sm font-medium text-slate-800 dark:text-slate-200">Archive is empty</p>
          <p className="text-xs text-slate-500">
            Add a channel or playlist URL above to start tracking uploads on your own schedule.
          </p>
        </div>
      ) : (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl divide-y divide-slate-200 dark:divide-slate-800">
          {subscriptions.map((sub) => (
            <div key={sub.id} className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-3 min-w-0">
                <PlatformLogo platform={sub.platform} size={22} className="mt-0.5" />
                <div className="min-w-0 space-y-1">
                  <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">{sub.name}</div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 tabular-nums">
                    <span>{sub.formatPreset.toUpperCase()}</span>
                    <span aria-hidden="true">·</span>
                    <span>Folder: {sub.folder}</span>
                    <span aria-hidden="true">·</span>
                    <span>{sub.knownVideoCount} tracked</span>
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => handleCheck(sub.id)}
                  className="px-3 py-1.5 rounded border border-slate-200 dark:border-slate-700 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1.5"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Check Now
                </button>
                <button
                  type="button"
                  onClick={() => handleDelete(sub.id)}
                  className="p-1.5 rounded border border-slate-200 dark:border-slate-700 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
