import { useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import { collection, doc, limit, onSnapshot, query as fsQuery, where } from 'firebase/firestore';
import { AlertCircle, RotateCcw } from 'lucide-react';
import type { SyncState } from './components/AccountSyncMenu.tsx';
import { AiPromptBar } from './components/AiPromptBar.tsx';
import { ComparerView } from './components/ComparerView.tsx';
import { FilterForm } from './components/FilterForm.tsx';
import { Header, type ActiveTab } from './components/Header.tsx';
import { HistoryView } from './components/HistoryView.tsx';
import { ResultsView } from './components/ResultsView.tsx';
import { SavedView } from './components/SavedView.tsx';
import { WavyProgress } from './components/WavyProgress.tsx';
import {
  OperationType,
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  testConnection,
} from './lib/firebase.ts';
import {
  clearCloudHistory,
  mergeLocalToCloud,
  removeHistoryItem,
  removeSavedApp,
  upsertHistoryItem,
  upsertPreferences,
  upsertSavedApp,
} from './lib/firebaseSync.ts';
import {
  normalizeQuery,
  type AppRecommendation,
  type MatcherPreferences,
  type ResearchQuery,
  type ResearchResult,
  type SavedAppEntry,
} from './types.ts';
import {
  emptyPersonalizationProfile,
  hasActivePersonalization,
  loadPersonalization,
  recordReorderFeedback,
  savePersonalization,
  summarizePersonalization,
  syncLearnedSignalsToMatcherPrefs,
  toPersonalizationPayload,
  type PersonalizationProfile,
} from './utils/personalization.ts';
import { isGitHubPagesHost, runStaticLiveSearch } from './utils/staticLiveSearch.ts';

const SAVED_STORAGE_KEY = 'md3e-saved-apps-v1';
const HISTORY_STORAGE_KEY = 'md3e-search-history-v1';
const MATCHER_STORAGE_KEY = 'md3e-matcher-prefs-v1';
const THEME_STORAGE_KEY = 'md3e-theme';

const DEFAULT_MATCHER_PREFS: MatcherPreferences = {
  priorities: {
    md3e: 'prefer',
    'dynamic-color': 'prefer',
    features: 'prefer',
    active: 'prefer',
    foss: 'prefer',
  },
  customKeywords: '',
  scope: 'current',
};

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
    materialType: 'any',
    minAndroidSdk: 30,
    mustHaveFeatures: '',
  });

  const [isLoading, setIsLoading] = useState(false);
  const [phase, setPhase] = useState<'searching' | 'synthesizing'>('searching');
  const [statusMessage, setStatusMessage] = useState('');
  const [liveQueries, setLiveQueries] = useState<string[]>([]);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [result, setResult] = useState<ResearchResult | null>(null);
  const [showFilterForm, setShowFilterForm] = useState(true);
  const [compareInitialLinks, setCompareInitialLinks] = useState<string[] | undefined>(undefined);

  const [savedApps, setSavedApps] = useState<SavedAppEntry[]>(() =>
    loadJsonStorage<SavedAppEntry[]>(SAVED_STORAGE_KEY, [])
  );
  const [history, setHistory] = useState<ResearchResult[]>(() => {
    const raw = loadJsonStorage<ResearchResult[]>(HISTORY_STORAGE_KEY, []);
    return raw.map((item) => ({ ...item, query: normalizeQuery(item.query ?? {}) }));
  });
  const [matcherPrefs, setMatcherPrefs] = useState<MatcherPreferences>(() =>
    loadJsonStorage<MatcherPreferences>(MATCHER_STORAGE_KEY, DEFAULT_MATCHER_PREFS)
  );
  const [personalization, setPersonalization] = useState<PersonalizationProfile>(() =>
    loadPersonalization()
  );

  useEffect(() => {
    savePersonalization(personalization);
  }, [personalization]);

  const abortRef = useRef<AbortController | null>(null);
  const prefsDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const applyingRemotePrefsRef = useRef(false);
  const localStateRef = useRef({
    savedApps,
    history,
    matcherPrefs,
    isDark,
  });

  useEffect(() => {
    localStateRef.current = { savedApps, history, matcherPrefs, isDark };
  }, [savedApps, history, matcherPrefs, isDark]);

  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [syncState, setSyncState] = useState<SyncState>('local');
  const [syncError, setSyncError] = useState<string | null>(null);

  useEffect(() => {
    void testConnection();
    const unsub = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (!nextUser) {
        setSyncState('local');
        setSyncError(null);
      }
    });
    return unsub;
  }, []);

  const formatReadableSyncError = (err: unknown): string => {
    const raw = err instanceof Error ? err.message : String(err);
    try {
      const parsed = JSON.parse(raw) as { error?: string };
      if (parsed.error) return parsed.error;
    } catch {
      // Keep raw
    }
    return raw;
  };

  const runMergeSync = useCallback(async (activeUser: User) => {
    setSyncState('syncing');
    setSyncError(null);
    const snap = localStateRef.current;
    try {
      await mergeLocalToCloud(
        activeUser,
        snap.savedApps,
        snap.history,
        snap.matcherPrefs,
        snap.isDark ? 'dark' : 'light'
      );
      setSyncState('synced');
    } catch (err: unknown) {
      setSyncState('error');
      setSyncError(formatReadableSyncError(err));
    }
  }, []);

  // Merge localStorage data on sign-in and subscribe to real-time updates (bounded queries)
  useEffect(() => {
    if (!authReady || !user) return;
    const uid = user.uid;
    let cancelled = false;
    let mergeDone = false;

    void runMergeSync(user).finally(() => {
      mergeDone = true;
    });

    const savedPath = `users/${uid}/savedApps`;
    const unsubSaved = onSnapshot(
      fsQuery(collection(db, 'users', uid, 'savedApps'), where('ownerId', '==', uid), limit(100)),
      (snapshot) => {
        if (cancelled) return;
        const remoteEntries: SavedAppEntry[] = snapshot.docs
          .map((d) => {
            const data = d.data();
            if (!data.app || typeof data.app !== 'object') return null;
            return {
              savedAt: typeof data.savedAt === 'string' ? data.savedAt : new Date().toISOString(),
              category: typeof data.category === 'string' ? data.category : '',
              app: data.app as AppRecommendation,
            };
          })
          .filter((e): e is SavedAppEntry => Boolean(e))
          .sort((a, b) => (b.savedAt > a.savedAt ? 1 : -1));
        if (!mergeDone && remoteEntries.length === 0 && localStateRef.current.savedApps.length > 0) {
          return;
        }
        setSavedApps(remoteEntries);
        setSyncState('synced');
      },
      (error) => {
        setSyncState('error');
        setSyncError(error.message);
        handleFirestoreError(error, OperationType.LIST, savedPath);
      }
    );

    const histPath = `users/${uid}/history`;
    const unsubHistory = onSnapshot(
      fsQuery(collection(db, 'users', uid, 'history'), where('ownerId', '==', uid), limit(25)),
      (snapshot) => {
        if (cancelled) return;
        const remoteHistory: ResearchResult[] = snapshot.docs
          .map((d) => {
            const data = d.data();
            return {
              id: typeof data.id === 'string' ? data.id : d.id,
              timestamp:
                typeof data.timestamp === 'string' ? data.timestamp : new Date().toISOString(),
              query: normalizeQuery((data.query ?? {}) as Partial<ResearchQuery>),
              topPickName: typeof data.topPickName === 'string' ? data.topPickName : '',
              topPickRationale:
                typeof data.topPickRationale === 'string' ? data.topPickRationale : '',
              apps: Array.isArray(data.apps) ? (data.apps as AppRecommendation[]) : [],
              excludedNotes: Array.isArray(data.excludedNotes)
                ? (data.excludedNotes as string[])
                : [],
              searchQueriesUsed: Array.isArray(data.searchQueriesUsed)
                ? (data.searchQueriesUsed as string[])
                : [],
              sources: Array.isArray(data.sources)
                ? (data.sources as Array<{ title: string; url: string }>)
                : [],
            };
          })
          .sort((a, b) => (b.timestamp > a.timestamp ? 1 : -1));
        if (!mergeDone && remoteHistory.length === 0 && localStateRef.current.history.length > 0) {
          return;
        }
        setHistory(remoteHistory);
        setSyncState('synced');
      },
      (error) => {
        setSyncState('error');
        setSyncError(error.message);
        handleFirestoreError(error, OperationType.LIST, histPath);
      }
    );

    const prefPath = `users/${uid}/preferences/matcher`;
    const unsubPrefs = onSnapshot(
      doc(db, 'users', uid, 'preferences', 'matcher'),
      (snap) => {
        if (cancelled || !snap.exists()) return;
        const data = snap.data();
        applyingRemotePrefsRef.current = true;
        setMatcherPrefs({
          priorities:
            data.priorities && typeof data.priorities === 'object'
              ? (data.priorities as MatcherPreferences['priorities'])
              : DEFAULT_MATCHER_PREFS.priorities,
          customKeywords: typeof data.customKeywords === 'string' ? data.customKeywords : '',
          scope:
            data.scope === 'saved' || data.scope === 'combined' ? data.scope : 'current',
        });
        if (data.theme === 'dark' || data.theme === 'light') {
          const darkVal = data.theme === 'dark';
          setIsDark(darkVal);
          document.documentElement.classList.toggle('dark', darkVal);
          try {
            localStorage.setItem(THEME_STORAGE_KEY, data.theme);
          } catch {
            // Ignore
          }
        }
        setTimeout(() => {
          applyingRemotePrefsRef.current = false;
        }, 0);
      },
      (error) => {
        setSyncState('error');
        setSyncError(error.message);
        handleFirestoreError(error, OperationType.GET, prefPath);
      }
    );

    return () => {
      cancelled = true;
      unsubSaved();
      unsubHistory();
      unsubPrefs();
    };
  }, [authReady, user, runMergeSync]);

  // Always keep localStorage updated as instant cache and offline fallback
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

  useEffect(() => {
    try {
      localStorage.setItem(MATCHER_STORAGE_KEY, JSON.stringify(matcherPrefs));
    } catch {
      // Ignore storage quota errors
    }
    if (!user || applyingRemotePrefsRef.current) return;
    if (prefsDebounceRef.current) clearTimeout(prefsDebounceRef.current);
    const uid = user.uid;
    const themeVal: 'light' | 'dark' = localStateRef.current.isDark ? 'dark' : 'light';
    prefsDebounceRef.current = setTimeout(() => {
      void upsertPreferences(uid, matcherPrefs, themeVal).catch((err) => {
        setSyncState('error');
        setSyncError(formatReadableSyncError(err));
      });
    }, 1200);
    return () => {
      if (prefsDebounceRef.current) clearTimeout(prefsDebounceRef.current);
    };
  }, [matcherPrefs, user]);

  const handleSignIn = async () => {
    setSyncError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Google sign-in could not complete.';
      if (/unauthorized-domain/i.test(msg)) {
        const host = typeof window !== 'undefined' ? window.location.hostname : 'this domain';
        setSyncError(
          `Add "${host}" under Firebase Authentication → Settings → Authorized domains to enable Google Sign-In here. Local storage continues to work.`
        );
      } else if (!/popup-closed-by-user/i.test(msg)) {
        setSyncError(msg);
      }
    }
  };

  const handleSignOut = async () => {
    setSyncError(null);
    try {
      await signOut(auth);
    } catch (err: unknown) {
      setSyncError(err instanceof Error ? err.message : 'Could not sign out.');
    }
  };

  const handleSyncNow = async () => {
    if (!user) return;
    await runMergeSync(user);
  };

  const toggleTheme = () => {
    setIsDark((prev) => {
      const next = !prev;
      const themeStr: 'light' | 'dark' = next ? 'dark' : 'light';
      document.documentElement.classList.toggle('dark', next);
      try {
        localStorage.setItem(THEME_STORAGE_KEY, themeStr);
      } catch {
        // Ignore
      }
      if (user) {
        void upsertPreferences(user.uid, localStateRef.current.matcherPrefs, themeStr).catch(
          (err) => {
            setSyncState('error');
            setSyncError(formatReadableSyncError(err));
          }
        );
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
    const alreadySaved = savedApps.some((e) => appIdentityKey(e.app) === key);
    if (alreadySaved) {
      setSavedApps((prev) => prev.filter((e) => appIdentityKey(e.app) !== key));
      if (user) {
        void removeSavedApp(user.uid, app).catch((err) => {
          setSyncState('error');
          setSyncError(formatReadableSyncError(err));
        });
      }
    } else {
      const newEntry: SavedAppEntry = {
        savedAt: new Date().toISOString(),
        category,
        app,
      };
      setSavedApps((prev) => [newEntry, ...prev]);
      if (user) {
        void upsertSavedApp(user.uid, newEntry).catch((err) => {
          setSyncState('error');
          setSyncError(formatReadableSyncError(err));
        });
      }
    }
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
      `Searching Google Search, GitHub, F-Droid, IzzyOnDroid, and Google Play for ${activeQuery.category.trim()}…`
    );

    try {
      // Skip POST /api/research on GitHub Pages where no backend server exists
      if (isGitHubPagesHost()) {
        setStatusMessage(
          `Running direct GitHub search for ${activeQuery.category.trim()} (static hosting mode)…`
        );
        const staticResult = await runStaticLiveSearch(activeQuery, personalization);
        if (!controller.signal.aborted) {
          setResult(staticResult);
          setHistory((prev) => {
            const filtered = prev.filter((item) => item.id !== staticResult.id);
            return [staticResult, ...filtered].slice(0, 15);
          });
          if (user) {
            void upsertHistoryItem(user.uid, staticResult).catch((err) => {
              setSyncState('error');
              setSyncError(formatReadableSyncError(err));
            });
          }
          setIsLoading(false);
        }
        return;
      }

      const persPayload = toPersonalizationPayload(personalization);
      const response = await fetch('/api/research', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          persPayload ? { ...activeQuery, personalization: persPayload } : activeQuery
        ),
        signal: controller.signal,
      });

      const contentType = response.headers.get('content-type') || '';
      const isStaticMissingApi =
        response.status === 404 ||
        response.status === 405 ||
        (response.ok && contentType.includes('text/html'));

      if (isStaticMissingApi) {
        setStatusMessage(
          `Running direct GitHub search for ${activeQuery.category.trim()} (static hosting mode)…`
        );
        const staticResult = await runStaticLiveSearch(activeQuery, personalization);
        if (!controller.signal.aborted) {
          setResult(staticResult);
          setHistory((prev) => {
            const filtered = prev.filter((item) => item.id !== staticResult.id);
            return [staticResult, ...filtered].slice(0, 15);
          });
          if (user) {
            void upsertHistoryItem(user.uid, staticResult).catch((err) => {
              setSyncState('error');
              setSyncError(formatReadableSyncError(err));
            });
          }
          setIsLoading(false);
        }
        return;
      }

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
          if (user) {
            void upsertHistoryItem(user.uid, finalResult).catch((err) => {
              setSyncState('error');
              setSyncError(formatReadableSyncError(err));
            });
          }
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
      if (err instanceof TypeError) {
        try {
          const staticResult = await runStaticLiveSearch(activeQuery, personalization);
          if (!controller.signal.aborted) {
            setResult(staticResult);
            setHistory((prev) => {
              const filtered = prev.filter((item) => item.id !== staticResult.id);
              return [staticResult, ...filtered].slice(0, 15);
            });
            if (user) {
              void upsertHistoryItem(user.uid, staticResult).catch((err) => {
                setSyncState('error');
                setSyncError(formatReadableSyncError(err));
              });
            }
            setIsLoading(false);
          }
          return;
        } catch (fallbackErr: unknown) {
          setErrorMessage(
            fallbackErr instanceof Error
              ? fallbackErr.message
              : 'Unable to reach search APIs right now.'
          );
          setIsLoading(false);
          return;
        }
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
    setQuery(normalizeQuery(item.query ?? {}));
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
        user={user}
        authReady={authReady}
        syncState={syncState}
        syncError={syncError}
        onSignIn={handleSignIn}
        onSignOut={handleSignOut}
        onSyncNow={handleSyncNow}
      />

      <main className="flex-1 w-full max-w-3xl mx-auto px-4 sm:px-6 pt-5 sm:pt-10 pb-[calc(6.5rem+env(safe-area-inset-bottom))] sm:pb-12">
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
                      Pick a category, tune your filters, and add extra features. We combine Google Search, GitHub, F-Droid, IzzyOnDroid, and Google Play to surface verified apps with screenshots and direct download links.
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

                <AiPromptBar
                  isSearching={isLoading}
                  onApplyFilters={(nextQuery, runImmediately) => {
                    setQuery(nextQuery);
                    if (runImmediately) {
                      void runResearch(nextQuery);
                    }
                  }}
                />

                <FilterForm
                  query={query}
                  onChange={setQuery}
                  onSubmit={() => runResearch()}
                  isLoading={isLoading}
                  personalizationNote={
                    hasActivePersonalization(personalization)
                      ? summarizePersonalization(personalization)
                      : undefined
                  }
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
                  if (user) {
                    void upsertHistoryItem(user.uid, updated).catch((err) => {
                      setSyncState('error');
                      setSyncError(formatReadableSyncError(err));
                    });
                  }
                }}
                onOpenComparer={(prefillLinks) => {
                  if (prefillLinks && prefillLinks.length >= 2) {
                    setCompareInitialLinks(prefillLinks);
                  }
                  setActiveTab('compare');
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                savedApps={savedApps}
                matcherPrefs={matcherPrefs}
                onMatcherPrefsChange={setMatcherPrefs}
                isBookmarked={isBookmarked}
                onToggleBookmark={toggleBookmark}
                personalization={personalization}
                onRecordReorderFeedback={(input) => {
                  const nextProfile = recordReorderFeedback(personalization, input);
                  setPersonalization(nextProfile);
                  setMatcherPrefs((prev) => syncLearnedSignalsToMatcherPrefs(nextProfile, prev));
                }}
                onResetPersonalization={() => {
                  setPersonalization(emptyPersonalizationProfile());
                }}
              />
            )}
          </div>
        )}

        {activeTab === 'compare' && (
          <ComparerView
            currentResult={result}
            savedApps={savedApps}
            preferences={matcherPrefs}
            onPreferencesChange={setMatcherPrefs}
            onJumpToAppInResults={(appName) => {
              const target = result?.apps.find(
                (a) => a.name.toLowerCase() === appName.trim().toLowerCase()
              );
              setActiveTab('finder');
              setShowFilterForm(false);
              if (target) {
                setTimeout(() => {
                  document
                    .getElementById(`app-card-${target.rank}`)
                    ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                }, 60);
              }
            }}
            isBookmarked={isBookmarked}
            onToggleBookmark={toggleBookmark}
            initialLinks={compareInitialLinks}
            onConsumedInitialLinks={() => setCompareInitialLinks(undefined)}
            personalization={personalization}
            onRecordReorderFeedback={(input) => {
              const nextProfile = recordReorderFeedback(personalization, input);
              setPersonalization(nextProfile);
              setMatcherPrefs((prev) => syncLearnedSignalsToMatcherPrefs(nextProfile, prev));
            }}
            onResetPersonalization={() => {
              setPersonalization(emptyPersonalizationProfile());
            }}
          />
        )}

        {activeTab === 'saved' && (
          <SavedView
            entries={savedApps}
            isSynced={Boolean(user)}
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
            onDeleteResult={(id) => {
              setHistory((prev) => prev.filter((item) => item.id !== id));
              if (user) {
                void removeHistoryItem(user.uid, id).catch((err) => {
                  setSyncState('error');
                  setSyncError(formatReadableSyncError(err));
                });
              }
            }}
            onClearHistory={() => {
              setHistory([]);
              if (user) {
                void clearCloudHistory(user.uid).catch((err) => {
                  setSyncState('error');
                  setSyncError(formatReadableSyncError(err));
                });
              }
            }}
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
