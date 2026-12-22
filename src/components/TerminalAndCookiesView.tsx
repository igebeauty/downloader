import React, { useState } from 'react';
import { Cookie, Play, Plus, Trash2 } from 'lucide-react';
import type { CookieProfile } from '../types/downloader';

interface TerminalAndCookiesViewProps {
  cookies: CookieProfile[];
  onRefreshCookies: () => void;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

export const TerminalAndCookiesView: React.FC<TerminalAndCookiesViewProps> = ({
  cookies,
  onRefreshCookies,
  onNotify,
}) => {
  const [command, setCommand] = useState('ffmpeg -version');
  const [output, setOutput] = useState('Ready. Run yt-dlp, ffmpeg, ffprobe, or aria2c diagnostics.');
  const [running, setRunning] = useState(false);

  const [profileName, setProfileName] = useState('');
  const [domainHint, setDomainHint] = useState('youtube.com');
  const [cookieContent, setCookieContent] = useState('');

  const runCommand = async (cmdToRun?: string) => {
    const finalCmd = (cmdToRun ?? command).trim();
    if (!finalCmd) return;
    setRunning(true);
    try {
      const res = await fetch('/api/terminal/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ command: finalCmd }),
      });
      const data = await res.json();
      setOutput(`$ ${finalCmd}\n\n${data.output || data.error || ''}`);
    } catch (err) {
      setOutput(err instanceof Error ? err.message : 'Execution error');
    } finally {
      setRunning(false);
    }
  };

  const handleSaveCookie = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cookieContent.trim()) {
      onNotify('Paste Netscape cookies.txt content first.', 'error');
      return;
    }
    const res = await fetch('/api/cookies', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: profileName || 'Cookies Profile',
        source: 'cookies-txt',
        domainHint,
        cookieContent,
      }),
    });
    if (res.ok) {
      setProfileName('');
      setCookieContent('');
      onNotify('Cookie profile saved for authenticated extractions.');
      onRefreshCookies();
    }
  };

  const handleDeleteCookie = async (id: string) => {
    await fetch(`/api/cookies/${id}`, { method: 'DELETE' });
    onRefreshCookies();
  };

  return (
    <div className="max-w-5xl mx-auto grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
        <div className="space-y-1">
          <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">Engine Terminal</h2>
          <p className="text-xs text-slate-500">
            Execute sandboxed yt-dlp, ffmpeg, ffprobe, and aria2c commands directly against the installed binaries.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {['ffmpeg -version', 'yt-dlp --version', 'aria2c --version', 'ffprobe -version'].map((preset) => (
            <button
              key={preset}
              type="button"
              onClick={() => {
                setCommand(preset);
                void runCommand(preset);
              }}
              className="px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 font-mono text-[11px] hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              {preset}
            </button>
          ))}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void runCommand();
          }}
          className="flex gap-2"
        >
          <input
            type="text"
            value={command}
            onChange={(e) => setCommand(e.target.value)}
            className="flex-1 h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono text-xs"
          />
          <button
            type="submit"
            disabled={running}
            className="h-10 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium flex items-center gap-1.5 whitespace-nowrap"
          >
            <Play className="w-3.5 h-3.5" />
            Run
          </button>
        </form>

        <pre className="bg-slate-950 text-emerald-300 rounded-lg p-4 text-xs font-mono overflow-x-auto min-h-[220px] max-h-[340px] whitespace-pre-wrap">
          {output}
        </pre>
      </div>

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
        <div className="space-y-1">
          <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">Cookies &amp; Auth Profiles</h2>
          <p className="text-xs text-slate-500">
            Supply Netscape cookies.txt files for age-gated streams, private playlists, or datacenter IP verification.
          </p>
        </div>

        <form onSubmit={handleSaveCookie} className="space-y-3">
          <div className="grid grid-cols-2 gap-2">
            <input
              type="text"
              placeholder="Profile name"
              value={profileName}
              onChange={(e) => setProfileName(e.target.value)}
              className="h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs"
            />
            <input
              type="text"
              placeholder="Domain hint (e.g. youtube.com)"
              value={domainHint}
              onChange={(e) => setDomainHint(e.target.value)}
              className="h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs"
            />
          </div>
          <div className="flex items-center justify-between gap-2">
            <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800">
              <Cookie className="w-3.5 h-3.5" />
              Upload cookies.txt file
              <input
                type="file"
                accept=".txt,text/plain"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  if (!profileName) setProfileName(file.name.replace(/\.txt$/i, ''));
                  const reader = new FileReader();
                  reader.onload = () => setCookieContent(String(reader.result || ''));
                  reader.readAsText(file);
                }}
              />
            </label>
            <span className="text-[11px] text-slate-500">Or paste Netscape format below</span>
          </div>
          <textarea
            rows={4}
            placeholder="# Netscape HTTP Cookie File..."
            value={cookieContent}
            onChange={(e) => setCookieContent(e.target.value)}
            className="w-full p-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono text-xs"
          />
          <button
            type="submit"
            className="px-4 py-2 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-medium flex items-center gap-1.5"
          >
            <Plus className="w-3.5 h-3.5" />
            Save Cookie Profile
          </button>
        </form>

        {cookies.length > 0 && (
          <div className="border-t border-slate-200 dark:border-slate-800 pt-3 divide-y divide-slate-200 dark:divide-slate-800">
            {cookies.map((c) => (
              <div key={c.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  <Cookie className="w-4 h-4 text-slate-400 shrink-0" />
                  <span className="font-medium truncate">{c.name}</span>
                  <span className="text-slate-500">· {c.domainHint}</span>
                </div>
                <button
                  type="button"
                  onClick={() => handleDeleteCookie(c.id)}
                  className="p-1 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
