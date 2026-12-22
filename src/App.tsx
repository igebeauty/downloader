import { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Download,
  FolderArchive,
  KeyRound,
  ListChecks,
  Loader2,
  Moon,
  RefreshCw,
  RotateCcw,
  Settings,
  Sun,
  X,
} from 'lucide-react';
import { GrabAndConvertView } from './components/GrabAndConvertView';
import { QueueView } from './components/QueueView';
import { SubscriptionsView } from './components/SubscriptionsView';
import { TerminalAndCookiesView } from './components/TerminalAndCookiesView';
import type {
  AccentTheme,
  BinaryToolId,
  CookieProfile,
  EngineCapabilities,
  QueueJob,
  ReleaseAsset,
  SubscriptionItem,
} from './types/downloader';

type ActiveTab = 'grab' | 'queue' | 'archive' | 'terminal';

const THEME_SWATCHES: { id: AccentTheme; label: string; dot: string }[] = [
  { id: 'cobalt', label: 'Cobalt', dot: 'bg-blue-600' },
  { id: 'emerald', label: 'Emerald', dot: 'bg-emerald-600' },
  { id: 'crimson', label: 'Crimson', dot: 'bg-rose-600' },
  { id: 'amber', label: 'Amber', dot: 'bg-amber-600' },
  { id: 'graphite', label: 'Graphite', dot: 'bg-slate-700' },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('grab');
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem('omni_dark') === 'true';
    } catch {
      return false;
    }
  });
  const [accent, setAccent] = useState<AccentTheme>(() => {
    try {
      return (localStorage.getItem('omni_accent') as AccentTheme) || 'cobalt';
    } catch {
      return 'cobalt';
    }
  });
  const [settingsOpen, setSettingsOpen] = useState(false);

  const [capabilities, setCapabilities] = useState<EngineCapabilities | null>(null);
  const [releases, setReleases] = useState<ReleaseAsset[]>([]);
  const [jobs, setJobs] = useState<QueueJob[]>([]);
  const [maxConcurrent, setMaxConcurrent] = useState(3);
  const [subscriptions, setSubscriptions] = useState<SubscriptionItem[]>([]);
  const [cookies, setCookies] = useState<CookieProfile[]>([]);
  const [updatingTool, setUpdatingTool] = useState<BinaryToolId | 'all' | 'check' | null>(null);
  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);

  const notify = useCallback((msg: string, type: 'success' | 'error' = 'success') => {
    setToast({ msg, type });
    setTimeout(() => {
      setToast((prev) => (prev?.msg === msg ? null : prev));
    }, 3600);
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    try {
      localStorage.setItem('omni_dark', String(darkMode));
    } catch {
      // ignore
    }
  }, [darkMode]);

  useEffect(() => {
    try {
      localStorage.setItem('omni_accent', accent);
    } catch {
      // ignore
    }
  }, [accent]);

  const safeJson = async (res: Response) => {
    const ct = res.headers.get('content-type') || '';
    if (!res.ok || !ct.includes('application/json')) return null;
    return res.json();
  };

  const fetchEngineAndReleases = useCallback(async () => {
    try {
      const [engRes, relRes] = await Promise.all([fetch('/api/engine/status'), fetch('/api/releases')]);
      const engData = await safeJson(engRes);
      if (engData) setCapabilities(engData);
      const relData = await safeJson(relRes);
      if (relData) setReleases(relData.files || []);
    } catch {
      // silent when running statically (e.g. GitHub Pages)
    }
  }, []);

  const fetchQueue = useCallback(async () => {
    try {
      const data = await safeJson(await fetch('/api/queue'));
      if (data) {
        setJobs(data.jobs || []);
        setMaxConcurrent(data.maxConcurrent || 3);
      }
    } catch {
      // silent
    }
  }, []);

  const fetchSubscriptions = useCallback(async () => {
    try {
      const data = await safeJson(await fetch('/api/subscriptions'));
      if (data) setSubscriptions(data.subscriptions || []);
    } catch {
      // silent
    }
  }, []);

  const fetchCookies = useCallback(async () => {
    try {
      const data = await safeJson(await fetch('/api/cookies'));
      if (data) setCookies(data.profiles || []);
    } catch {
      // silent
    }
  }, []);

  useEffect(() => {
    void fetchEngineAndReleases();
    void fetchQueue();
    void fetchSubscriptions();
    void fetchCookies();
    const timer = setInterval(() => {
      void fetchQueue();
    }, 1500);
    return () => clearInterval(timer);
  }, [fetchEngineAndReleases, fetchQueue, fetchSubscriptions, fetchCookies]);

  const handleCheckUpdates = async () => {
    setUpdatingTool('check');
    try {
      const res = await fetch('/api/engine/check-updates', { method: 'POST' });
      if (res.ok) {
        setCapabilities(await res.json());
        notify('Checked upstream releases for yt-dlp, FFmpeg, and aria2c.');
      }
    } finally {
      setUpdatingTool(null);
    }
  };

  const handleUpdateAll = async () => {
    setUpdatingTool('all');
    try {
      const res = await fetch('/api/engine/update-all', { method: 'POST' });
      const data = await res.json();
      if (data.capabilities) setCapabilities(data.capabilities);
      notify(data.message || 'Engine binaries updated.', data.ok ? 'success' : 'error');
    } finally {
      setUpdatingTool(null);
    }
  };

  const handleUpdateTool = async (tool: BinaryToolId) => {
    setUpdatingTool(tool);
    try {
      const res = await fetch('/api/engine/update', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tool }),
      });
      const data = await res.json();
      if (data.capabilities) setCapabilities(data.capabilities);
      notify(data.message, data.ok ? 'success' : 'error');
    } finally {
      setUpdatingTool(null);
    }
  };

  const handleRollbackTool = async (tool: BinaryToolId) => {
    setUpdatingTool(tool);
    try {
      const res = await fetch('/api/engine/rollback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tool }),
      });
      const data = await res.json();
      if (data.capabilities) setCapabilities(data.capabilities);
      notify(data.message, data.ok ? 'success' : 'error');
    } finally {
      setUpdatingTool(null);
    }
  };

  const handleToggleAutoUpdate = async (enabled: boolean) => {
    const res = await fetch('/api/engine/update', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ autoUpdateYtDlp: enabled }),
    });
    const data = await res.json();
    if (data.capabilities) setCapabilities(data.capabilities);
  };

  const navItems: { id: ActiveTab; label: string }[] = [
    { id: 'grab', label: 'Grab & Convert' },
    { id: 'queue', label: jobs.length > 0 ? `Queue (${jobs.length})` : 'Queue' },
    { id: 'archive', label: 'Archive' },
    { id: 'terminal', label: 'Terminal & Auth' },
  ];

  const tools = capabilities ? Object.values(capabilities.tools) : [];

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <header className="sticky top-0 z-30 bg-white/95 dark:bg-slate-900/95 backdrop-blur border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-8">
          <button
            type="button"
            onClick={() => setActiveTab('grab')}
            className="text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0"
          >
            OmniDownloader
          </button>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium">
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`whitespace-nowrap shrink-0 py-1 transition-colors border-b-2 ${
                  activeTab === item.id
                    ? 'border-blue-600 text-slate-900 dark:text-white'
                    : 'border-transparent text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>

          <div className="flex items-center shrink-0 relative">
            <button
              type="button"
              aria-label="Settings"
              onClick={() => {
                setSettingsOpen((o) => !o);
                if (!settingsOpen) void fetchEngineAndReleases();
              }}
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 transition-colors"
            >
              <Settings className="w-4 h-4" />
            </button>

            {settingsOpen && (
              <div className="absolute right-0 top-12 w-[340px] sm:w-[400px] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-xl p-4 space-y-4 z-50 max-h-[82vh] overflow-y-auto">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-bold">Settings &amp; Engine Binaries</span>
                  <button
                    type="button"
                    onClick={() => setSettingsOpen(false)}
                    className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="flex items-center justify-between gap-3 pt-1 border-t border-slate-200 dark:border-slate-800">
                  <span className="text-xs font-medium text-slate-600 dark:text-slate-300">Appearance</span>
                  <div className="flex items-center gap-2">
                    <div className="flex items-center gap-1.5">
                      {THEME_SWATCHES.map((sw) => (
                        <button
                          key={sw.id}
                          type="button"
                          title={sw.label}
                          onClick={() => setAccent(sw.id)}
                          className={`w-4 h-4 rounded-full ${sw.dot} ${
                            accent === sw.id ? 'ring-2 ring-offset-2 ring-slate-900 dark:ring-white dark:ring-offset-slate-900' : ''
                          }`}
                        />
                      ))}
                    </div>
                    <button
                      type="button"
                      onClick={() => setDarkMode((d) => !d)}
                      className="px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 text-xs flex items-center gap-1.5"
                    >
                      {darkMode ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
                      {darkMode ? 'Light' : 'Dark'}
                    </button>
                  </div>
                </div>

                <div className="border-t border-slate-200 dark:border-slate-800 pt-3 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                      Engine Binaries
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={updatingTool !== null}
                        onClick={handleCheckUpdates}
                        className="px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 text-[11px] font-medium hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1"
                      >
                        <RefreshCw className={`w-3 h-3 ${updatingTool === 'check' ? 'animate-spin' : ''}`} />
                        Check
                      </button>
                      <button
                        type="button"
                        disabled={updatingTool !== null}
                        onClick={handleUpdateAll}
                        className="px-2.5 py-1 rounded bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-medium flex items-center gap-1"
                      >
                        {updatingTool === 'all' && <Loader2 className="w-3 h-3 animate-spin" />}
                        Update All
                      </button>
                    </div>
                  </div>

                  {capabilities && (
                    <label className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
                      <span>Auto-update yt-dlp on startup</span>
                      <input
                        type="checkbox"
                        checked={capabilities.autoUpdateYtDlp}
                        onChange={(e) => handleToggleAutoUpdate(e.target.checked)}
                        className="rounded border-slate-300 text-blue-600"
                      />
                    </label>
                  )}

                  <div className="divide-y divide-slate-200 dark:divide-slate-800">
                    {tools.map((tool) => (
                      <div key={tool.id} className="py-2.5 space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                            {tool.name}
                          </span>
                          <span
                            className={`text-[11px] font-medium ${
                              tool.updateNeeded
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-emerald-600 dark:text-emerald-400'
                            }`}
                          >
                            {tool.updateNeeded ? 'Update needed' : 'Up to date'}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                          Installed: {tool.installedVersion} · Latest: {tool.latestVersion}
                        </div>
                        <div className="flex items-center gap-2 pt-0.5">
                          <button
                            type="button"
                            disabled={updatingTool !== null}
                            onClick={() => handleUpdateTool(tool.id)}
                            className="px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 text-[11px] font-medium hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1"
                          >
                            {updatingTool === tool.id && <Loader2 className="w-3 h-3 animate-spin" />}
                            {tool.id === 'ytdlp' ? 'Update' : 'Manual Update'}
                          </button>
                          {tool.canRollback && (
                            <button
                              type="button"
                              disabled={updatingTool !== null}
                              onClick={() => handleRollbackTool(tool.id)}
                              className="px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 text-[11px] text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1"
                            >
                              <RotateCcw className="w-3 h-3" />
                              Initial Install
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="border-t border-slate-200 dark:border-slate-800 pt-3 space-y-2">
                  <span className="text-xs font-semibold text-slate-700 dark:text-slate-200 block">
                    Standalone Packages
                  </span>
                  {releases.length === 0 ? (
                    <p className="text-xs text-slate-500">
                      Run APK or AppImage build to publish artifacts in releases/.
                    </p>
                  ) : (
                    <div className="space-y-1.5">
                      {releases.map((rel) => (
                        <a
                          key={rel.name}
                          href={rel.url}
                          download={rel.name}
                          className="flex items-center justify-between gap-2 p-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="font-medium truncate">{rel.name}</div>
                            <div className="text-[11px] text-slate-500 tabular-nums">
                              {rel.platform} · {rel.sizeText}
                            </div>
                          </div>
                          <Download className="w-4 h-4 text-blue-600 shrink-0" />
                        </a>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </header>

      <main className="flex-1 px-4 sm:px-6 py-6 sm:py-8 pb-24 md:pb-10">
        {activeTab === 'grab' && (
          <GrabAndConvertView
            accent={accent}
            cookies={cookies}
            onQueued={() => {
              void fetchQueue();
              setActiveTab('queue');
            }}
            onNotify={notify}
          />
        )}
        {activeTab === 'queue' && (
          <QueueView
            jobs={jobs}
            maxConcurrent={maxConcurrent}
            onRefresh={() => void fetchQueue()}
            onNotify={notify}
          />
        )}
        {activeTab === 'archive' && (
          <SubscriptionsView
            accent={accent}
            subscriptions={subscriptions}
            onRefresh={() => void fetchSubscriptions()}
            onNotify={notify}
          />
        )}
        {activeTab === 'terminal' && (
          <TerminalAndCookiesView
            cookies={cookies}
            onRefreshCookies={() => void fetchCookies()}
            onNotify={notify}
          />
        )}
      </main>

      {toast && (
        <div
          className={`fixed bottom-20 md:bottom-6 right-4 sm:right-6 z-40 px-4 py-2.5 rounded-lg border shadow-lg text-xs font-medium flex items-center gap-2 ${
            toast.type === 'error'
              ? 'bg-rose-600 text-white border-rose-700'
              : 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 border-slate-800 dark:border-slate-200'
          }`}
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{toast.msg}</span>
        </div>
      )}

      <nav className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 dark:bg-slate-900/95 backdrop-blur border-t border-slate-200 dark:border-slate-800 flex items-center justify-around h-14 px-2">
        {[
          { id: 'grab' as const, label: 'Grab', icon: Download },
          { id: 'queue' as const, label: 'Queue', icon: ListChecks },
          { id: 'archive' as const, label: 'Archive', icon: FolderArchive },
          { id: 'terminal' as const, label: 'Terminal', icon: KeyRound },
        ].map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium px-3 py-1 ${
                active ? 'text-blue-600 dark:text-blue-400' : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
