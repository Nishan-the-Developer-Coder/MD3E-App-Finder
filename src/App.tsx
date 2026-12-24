import { useEffect, useRef, useState } from 'react';
import { AlertCircle, RotateCcw } from 'lucide-react';
import { FilterForm } from './components/FilterForm.tsx';
import { Header, type ActiveTab } from './components/Header.tsx';
import { HistoryView } from './components/HistoryView.tsx';
import { ResultsView } from './components/ResultsView.tsx';
import { SavedView } from './components/SavedView.tsx';
import { WavyProgress } from './components/WavyProgress.tsx';
import type {
  AppRecommendation,
  ResearchQuery,
  ResearchResult,
  SavedAppEntry,
} from './types.ts';

const SAVED_STORAGE_KEY = 'md3e-saved-apps-v1';
const HISTORY_STORAGE_KEY = 'md3e-search-history-v1';
const THEME_STORAGE_KEY = 'md3e-theme';

function loadJsonStorage<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function appIdentityKey(app: AppRecommendation): string {
  return (app.packageName || app.name).toLowerCase();
}

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('finder');
  const [isDark, setIsDark] = useState<boolean>(() =>
    document.documentElement.classList.contains('dark')
  );

  const [query, setQuery] = useState<ResearchQuery>({
    category: '',
    licenseMode: 'strict-foss',
    androidSupport: 'strict-api-30',
    mustHaveFeatures: '',
  });

  const [isLoading, setIsLoading] = useState(false);
  const [phase, setPhase] = useState<'searching' | 'synthesizing'>('searching');
  const [statusMessage, setStatusMessage] = useState('');
  const [liveQueries, setLiveQueries] = useState<string[]>([]);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [result, setResult] = useState<ResearchResult | null>(null);
  const [showFilterForm, setShowFilterForm] = useState(true);

  const [savedApps, setSavedApps] = useState<SavedAppEntry[]>(() =>
    loadJsonStorage<SavedAppEntry[]>(SAVED_STORAGE_KEY, [])
  );
  const [history, setHistory] = useState<ResearchResult[]>(() =>
    loadJsonStorage<ResearchResult[]>(HISTORY_STORAGE_KEY, [])
  );

  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(SAVED_STORAGE_KEY, JSON.stringify(savedApps));
    } catch {
      // Ignore storage quota errors
    }
  }, [savedApps]);

  useEffect(() => {
    try {
      localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(history));
    } catch {
      // Ignore storage quota errors
    }
  }, [history]);

  const toggleTheme = () => {
    setIsDark((prev) => {
      const next = !prev;
      document.documentElement.classList.toggle('dark', next);
      try {
        localStorage.setItem(THEME_STORAGE_KEY, next ? 'dark' : 'light');
      } catch {
        // Ignore
      }
      return next;
    });
  };

  const isBookmarked = (app: AppRecommendation) => {
    const key = appIdentityKey(app);
    return savedApps.some((e) => appIdentityKey(e.app) === key);
  };

  const toggleBookmark = (app: AppRecommendation, category: string) => {
    const key = appIdentityKey(app);
    setSavedApps((prev) => {
      if (prev.some((e) => appIdentityKey(e.app) === key)) {
        return prev.filter((e) => appIdentityKey(e.app) !== key);
      }
      return [
        {
          savedAt: new Date().toISOString(),
          category,
          app,
        },
        ...prev,
      ];
    });
  };

  const cancelSearch = () => {
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
    setIsLoading(false);
    setShowFilterForm(true);
  };

  const runResearch = async (overrideQuery?: ResearchQuery) => {
    const activeQuery = overrideQuery ?? query;
    if (!activeQuery.category.trim()) return;

    if (abortRef.current) {
      abortRef.current.abort();
    }
    const controller = new AbortController();
    abortRef.current = controller;

    setActiveTab('finder');
    setErrorMessage(null);
    setResult(null);
    setShowFilterForm(false);
    setIsLoading(true);
    setPhase('searching');
    setLiveQueries([]);
    setStatusMessage(
      `Scanning GitHub, F-Droid, IzzyOnDroid, and Google Play for ${activeQuery.category.trim()}…`
    );

    try {
      const response = await fetch('/api/research', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(activeQuery),
        signal: controller.signal,
      });

      if (!response.ok) {
        let msg = `Search failed (${response.status}).`;
        try {
          const errJson = await response.json();
          if (typeof errJson.error === 'string') msg = errJson.error;
        } catch {
          // Keep default error message
        }
        throw new Error(msg);
      }

      if (!response.body) {
        throw new Error('Streaming response is not available in this browser.');
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let receivedFinal = false;

      const processBlock = (block: string) => {
        const lines = block.split('\n');
        let eventType = 'message';
        const dataLines: string[] = [];
        for (const line of lines) {
          if (line.startsWith('event:')) {
            eventType = line.slice(6).trim();
          } else if (line.startsWith('data:')) {
            dataLines.push(line.slice(5).trim());
          }
        }
        if (dataLines.length === 0) return;
        const payloadText = dataLines.join('\n');
        let data: Record<string, unknown>;
        try {
          data = JSON.parse(payloadText);
        } catch {
          return;
        }

        if (eventType === 'status') {
          if (data.phase === 'synthesizing' || data.phase === 'searching') {
            setPhase(data.phase);
          }
          if (typeof data.message === 'string') {
            setStatusMessage(data.message);
          }
        } else if (eventType === 'search_query' && typeof data.query === 'string') {
          const q = data.query;
          setLiveQueries((prev) => (prev.includes(q) ? prev : [...prev, q]));
        } else if (eventType === 'result') {
          const finalResult = data as unknown as ResearchResult;
          receivedFinal = true;
          setResult(finalResult);
          setHistory((prev) => {
            const filtered = prev.filter((item) => item.id !== finalResult.id);
            return [finalResult, ...filtered].slice(0, 15);
          });
          setIsLoading(false);
        } else if (eventType === 'error') {
          receivedFinal = true;
          setErrorMessage(
            typeof data.message === 'string'
              ? data.message
              : 'Unable to complete the research request.'
          );
          setIsLoading(false);
        }
      };

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');
        const parts = buffer.split('\n\n');
        buffer = parts.pop() ?? '';
        for (const block of parts) {
          if (block.trim()) processBlock(block);
        }
      }
      if (buffer.trim()) {
        processBlock(buffer);
      }
      if (!receivedFinal && !controller.signal.aborted) {
        setErrorMessage('The search stream ended before results arrived. Please try again.');
        setIsLoading(false);
      }
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }
      setErrorMessage(
        err instanceof Error ? err.message : 'An unexpected error occurred while searching.'
      );
      setIsLoading(false);
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
    }
  };

  const handleOpenHistoryItem = (item: ResearchResult) => {
    setQuery(item.query);
    setResult(item);
    setErrorMessage(null);
    setIsLoading(false);
    setShowFilterForm(false);
    setActiveTab('finder');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div className="min-h-screen flex flex-col bg-[var(--surface)] text-[var(--on-surface)]">
      <Header
        activeTab={activeTab}
        onSelectTab={(tab) => {
          setActiveTab(tab);
          if (tab === 'finder' && !isLoading && !result) {
            setShowFilterForm(true);
          }
        }}
        savedCount={savedApps.length}
        historyCount={history.length}
        isDark={isDark}
        onToggleTheme={toggleTheme}
      />

      <main className="flex-1 w-full max-w-3xl mx-auto px-4 sm:px-6 pt-6 sm:pt-10 pb-12">
        {activeTab === 'finder' && (
          <div className="space-y-6">
            {/* Step 1: Interactive Filter Form */}
            {showFilterForm && !isLoading && (
              <div className="space-y-6">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div className="max-w-2xl">
                    <h1 className="text-3xl sm:text-4xl font-extrabold text-[var(--on-surface)] tracking-tight leading-[1.15] text-balance">
                      Discover feature-rich Material 3 Expressive Android apps
                    </h1>
                    <p className="mt-3 text-sm sm:text-base text-[var(--on-surface-variant)] leading-relaxed">
                      Set your license, Android compatibility, and feature rules. We search GitHub, F-Droid, IzzyOnDroid, and Google Play to surface verified apps with real Jetpack Compose polish and direct APK links.
                    </p>
                  </div>
                  {result && (
                    <button
                      type="button"
                      onClick={() => setShowFilterForm(false)}
                      className="min-h-[40px] px-4 rounded-full bg-[var(--surface-container-high)] text-[var(--on-surface)] hover:bg-[var(--secondary-container)] hover:text-[var(--on-secondary-container)] text-xs sm:text-sm font-medium whitespace-nowrap shrink-0 self-start transition-colors m3-ease cursor-pointer"
                    >
                      Back to results
                    </button>
                  )}
                </div>

                <FilterForm
                  query={query}
                  onChange={setQuery}
                  onSubmit={() => runResearch()}
                  isLoading={isLoading}
                />

                {history.length > 0 && !result && (
                  <div className="pt-2">
                    <p className="text-xs font-medium text-[var(--on-surface-variant)] mb-2.5">
                      Recent searches
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {history.slice(0, 4).map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => handleOpenHistoryItem(item)}
                          className="min-h-[38px] px-4 rounded-full bg-[var(--surface-container)] text-[var(--on-surface)] hover:bg-[var(--secondary-container)] hover:text-[var(--on-secondary-container)] text-xs sm:text-sm font-medium whitespace-nowrap transition-colors m3-ease cursor-pointer"
                        >
                          {item.query.category}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Step 2: Live Web Research Progress */}
            {isLoading && (
              <WavyProgress
                statusMessage={statusMessage}
                phase={phase}
                searchQueries={liveQueries}
                category={query.category.trim()}
                onCancel={cancelSearch}
              />
            )}

            {/* Honest Error Card */}
            {errorMessage && !isLoading && (
              <section
                role="alert"
                className="rounded-[24px] bg-[var(--danger-surface)] border border-[var(--danger-ink)]/20 p-5 sm:p-6"
              >
                <div className="flex items-start gap-3">
                  <AlertCircle className="w-5 h-5 text-[var(--danger-ink)] shrink-0 mt-0.5" aria-hidden="true" />
                  <div className="min-w-0 flex-1">
                    <h2 className="text-base font-semibold text-[var(--danger-ink)]">
                      Search could not finish
                    </h2>
                    <p className="mt-1 text-sm text-[var(--on-surface)] leading-relaxed">
                      {errorMessage}
                    </p>
                    <div className="mt-4 flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => runResearch()}
                        className="min-h-[42px] px-4 rounded-full bg-[var(--primary)] text-[var(--on-primary)] text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
                      >
                        <RotateCcw className="w-4 h-4" aria-hidden="true" />
                        <span>Retry</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setErrorMessage(null);
                          setShowFilterForm(true);
                        }}
                        className="min-h-[42px] px-4 rounded-full bg-[var(--surface-container-lowest)] text-[var(--on-surface)] text-sm font-medium cursor-pointer"
                      >
                        Adjust filters
                      </button>
                    </div>
                  </div>
                </div>
              </section>
            )}

            {/* Step 3: Results View */}
            {result && !isLoading && !showFilterForm && (
              <ResultsView
                result={result}
                onEditFilters={() => setShowFilterForm(true)}
                onUpdateResult={(updated) => {
                  setResult(updated);
                  setHistory((prev) =>
                    prev.map((item) => (item.id === updated.id ? updated : item))
                  );
                }}
                isBookmarked={isBookmarked}
                onToggleBookmark={toggleBookmark}
              />
            )}
          </div>
        )}

        {activeTab === 'saved' && (
          <SavedView
            entries={savedApps}
            onRemove={(app) => toggleBookmark(app, '')}
            onStartSearch={() => {
              setActiveTab('finder');
              setShowFilterForm(true);
            }}
          />
        )}

        {activeTab === 'history' && (
          <HistoryView
            history={history}
            onOpenResult={handleOpenHistoryItem}
            onDeleteResult={(id) =>
              setHistory((prev) => prev.filter((item) => item.id !== id))
            }
            onClearHistory={() => setHistory([])}
            onStartSearch={() => {
              setActiveTab('finder');
              setShowFilterForm(true);
            }}
          />
        )}
      </main>
    </div>
  );
}
