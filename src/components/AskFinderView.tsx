import { useMemo } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Bookmark,
  BookmarkCheck,
  Check,
  ExternalLink,
  Search,
  Star,
} from 'lucide-react';
import type {
  AppRecommendation,
  MatcherPreferences,
  MatcherScope,
  PriorityId,
  ResearchResult,
  SavedAppEntry,
} from '../types.ts';
import {
  PRIORITY_DEFINITIONS,
  PRIORITY_PRESETS,
  runPriorityMatch,
  type CandidateWithMeta,
} from '../utils/priorityMatcher.ts';

interface AskFinderViewProps {
  preferences: MatcherPreferences;
  onPreferencesChange: (next: MatcherPreferences) => void;
  currentResult: ResearchResult | null;
  savedApps: SavedAppEntry[];
  isBookmarked: (app: AppRecommendation) => boolean;
  onToggleBookmark: (app: AppRecommendation, category: string) => void;
  onJumpToAppInResults: (appName: string) => void;
  onStartSearch: () => void;
}

function appKey(app: AppRecommendation): string {
  return (app.packageName || app.name).toLowerCase();
}

export function AskFinderView({
  preferences,
  onPreferencesChange,
  currentResult,
  savedApps,
  isBookmarked,
  onToggleBookmark,
  onJumpToAppInResults,
  onStartSearch,
}: AskFinderViewProps) {
  const effectiveScope: MatcherScope = (() => {
    if (preferences.scope === 'current' && (!currentResult || currentResult.apps.length === 0)) {
      return savedApps.length > 0 ? 'saved' : 'current';
    }
    if (preferences.scope === 'saved' && savedApps.length === 0) {
      return currentResult && currentResult.apps.length > 0 ? 'current' : 'saved';
    }
    return preferences.scope;
  })();

  const pool = useMemo<CandidateWithMeta[]>(() => {
    const map = new Map<string, CandidateWithMeta>();
    const addCurrent = () => {
      if (!currentResult) return;
      for (const app of currentResult.apps) {
        map.set(appKey(app), {
          app,
          category: currentResult.query.category,
          inCurrentList: true,
        });
      }
    };
    const addSaved = () => {
      for (const entry of savedApps) {
        const key = appKey(entry.app);
        const existing = map.get(key);
        map.set(key, {
          app: entry.app,
          category: entry.category || existing?.category,
          inCurrentList: Boolean(existing?.inCurrentList),
        });
      }
    };

    if (effectiveScope === 'current') {
      addCurrent();
    } else if (effectiveScope === 'saved') {
      addSaved();
    } else {
      addCurrent();
      addSaved();
    }
    return Array.from(map.values());
  }, [currentResult, savedApps, effectiveScope]);

  const matchResult = useMemo(
    () => runPriorityMatch(pool, preferences.priorities, preferences.customKeywords),
    [pool, preferences.priorities, preferences.customKeywords]
  );

  // Cycle priority state: Off -> Prefer -> Must-have -> Off
  const cyclePriority = (id: PriorityId) => {
    const current = preferences.priorities[id];
    const next = { ...preferences.priorities };
    if (!current) {
      next[id] = 'prefer';
    } else if (current === 'prefer') {
      next[id] = 'must';
    } else {
      delete next[id];
    }
    onPreferencesChange({ ...preferences, priorities: next });
  };

  const activeCount = Object.keys(preferences.priorities).length;
  const best = matchResult.bestPick;

  return (
    <div className="space-y-6 pb-20">
      {/* Header */}
      <div>
        <h1 className="text-2xl sm:text-3xl font-bold text-[var(--on-surface)] tracking-tight">
          Priority matcher
        </h1>
        <p className="mt-1 text-xs sm:text-sm text-[var(--on-surface-variant)] leading-relaxed">
          Tap what matters most to pick your best app instantly—runs locally in your browser with zero quota limits.
        </p>
      </div>

      {/* Empty State when no results or bookmarks exist yet */}
      {pool.length === 0 ? (
        <section className="rounded-[28px] bg-[var(--surface-container-low)] border border-[var(--outline-variant)]/50 p-8 sm:p-10 text-center">
          <h2 className="text-xl font-bold text-[var(--on-surface)] tracking-tight">
            No apps to match yet
          </h2>
          <p className="mt-2 text-sm text-[var(--on-surface-variant)] max-w-md mx-auto leading-relaxed">
            Run a live category search on Finder or bookmark a few apps first, then use Priority matcher to pick your winner instantaneously.
          </p>
          <button
            type="button"
            onClick={onStartSearch}
            className="mt-6 min-h-[48px] px-6 rounded-full bg-[var(--primary)] text-[var(--on-primary)] hover:bg-[var(--primary-hover)] text-sm font-semibold inline-flex items-center gap-2 transition-colors m3-ease cursor-pointer"
          >
            <Search className="w-4 h-4" aria-hidden="true" />
            <span>Search Android apps</span>
          </button>
        </section>
      ) : (
        <>
          {/* Scope Selector + Priority Picker Card */}
          <section
            aria-label="Priority controls"
            className="rounded-[24px] sm:rounded-[28px] bg-[var(--surface-container-low)] border border-[var(--outline-variant)]/50 p-4 sm:p-6 space-y-5"
          >
            {/* Scope Segmented Control */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div
                className="grid grid-cols-3 sm:inline-flex items-center gap-1 p-1 rounded-full bg-[var(--surface-container-high)] w-full sm:w-auto"
                role="radiogroup"
                aria-label="Apps to evaluate"
              >
                {(
                  [
                    {
                      id: 'current' as MatcherScope,
                      label: `Current (${currentResult?.apps.length ?? 0})`,
                      disabled: !currentResult || currentResult.apps.length === 0,
                    },
                    {
                      id: 'saved' as MatcherScope,
                      label: `Saved (${savedApps.length})`,
                      disabled: savedApps.length === 0,
                    },
                    {
                      id: 'combined' as MatcherScope,
                      label: 'All',
                      disabled: false,
                    },
                  ] as const
                ).map((opt) => {
                  const active = effectiveScope === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      disabled={opt.disabled}
                      onClick={() => onPreferencesChange({ ...preferences, scope: opt.id })}
                      className={`min-h-[40px] sm:min-h-[36px] px-2.5 sm:px-3.5 rounded-full text-xs font-medium whitespace-nowrap transition-colors m3-ease cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                        active
                          ? 'bg-[var(--surface-container-lowest)] text-[var(--on-surface)] font-semibold shadow-sm'
                          : 'text-[var(--on-surface-variant)] hover:text-[var(--on-surface)]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>

              {(activeCount > 0 || preferences.customKeywords.trim()) && (
                <button
                  type="button"
                  onClick={() =>
                    onPreferencesChange({
                      ...preferences,
                      priorities: {},
                      customKeywords: '',
                    })
                  }
                  className="text-xs font-medium text-[var(--primary)] hover:underline self-start sm:self-auto cursor-pointer min-h-[32px]"
                >
                  Reset priorities
                </button>
              )}
            </div>

            {/* One-tap Presets */}
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-[var(--on-surface-variant)] mr-1">Presets:</span>
              {PRIORITY_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() =>
                    onPreferencesChange({
                      ...preferences,
                      priorities: { ...preset.priorities },
                    })
                  }
                  className="min-h-[34px] px-3 rounded-full bg-[var(--surface-container)] text-[var(--on-surface-variant)] hover:bg-[var(--secondary-container)] hover:text-[var(--on-secondary-container)] text-xs font-medium whitespace-nowrap transition-colors m3-ease cursor-pointer"
                >
                  {preset.label}
                </button>
              ))}
            </div>

            {/* Priority Toggle Grid (tap cycles: Off -> Prefer -> Must) */}
            <div className="pt-4 border-t border-[var(--outline-variant)]/40">
              <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-1 sm:gap-2 mb-3">
                <h2 className="text-sm font-semibold text-[var(--on-surface)]">
                  Select priorities
                </h2>
                <span className="text-xs text-[var(--outline)]">
                  Tap once to prefer, twice for must-have
                </span>
              </div>

              <div className="flex flex-wrap gap-2">
                {PRIORITY_DEFINITIONS.map((def) => {
                  const weight = preferences.priorities[def.id];
                  return (
                    <button
                      key={def.id}
                      type="button"
                      onClick={() => cyclePriority(def.id)}
                      title={def.shortHint}
                      aria-pressed={Boolean(weight)}
                      className={`min-h-[44px] sm:min-h-[40px] px-3.5 rounded-full text-[13px] sm:text-sm font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors m3-ease cursor-pointer ${
                        weight === 'must'
                          ? 'bg-[var(--primary)] text-[var(--on-primary)] font-semibold'
                          : weight === 'prefer'
                          ? 'bg-[var(--primary-container)] text-[var(--on-primary-container)] font-semibold'
                          : 'bg-[var(--surface-container-lowest)] text-[var(--on-surface)] border border-[var(--outline-variant)]/60 hover:bg-[var(--surface-container-high)]'
                      }`}
                    >
                      {weight === 'must' && <Star className="w-3.5 h-3.5 fill-current" aria-hidden="true" />}
                      {weight === 'prefer' && <Check className="w-3.5 h-3.5" strokeWidth={2.5} aria-hidden="true" />}
                      <span>{def.label}</span>
                      {weight === 'must' && (
                        <span className="text-[11px] opacity-90">(Must)</span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Custom Keywords */}
            <div className="pt-4 border-t border-[var(--outline-variant)]/40">
              <label
                htmlFor="matcher-keywords"
                className="block text-sm font-semibold text-[var(--on-surface)]"
              >
                Specific feature keywords{' '}
                <span className="font-normal text-[var(--on-surface-variant)]">(optional)</span>
              </label>
              <input
                id="matcher-keywords"
                type="text"
                value={preferences.customKeywords}
                onChange={(e) =>
                  onPreferencesChange({
                    ...preferences,
                    customKeywords: e.target.value,
                  })
                }
                placeholder="e.g., shizuku, radar, flac, equalizer, backup"
                className="mt-2 w-full min-h-[48px] px-4 rounded-2xl bg-[var(--surface-container-lowest)] text-[var(--on-surface)] placeholder:text-[var(--outline)] border border-[var(--outline-variant)]/70 focus:border-[var(--primary)] focus:outline-none focus:ring-2 focus:ring-[var(--primary)]/20 text-base transition-colors m3-ease"
              />
            </div>
          </section>

          {/* Instant Best Pick Card */}
          {best && (
            <section
              aria-label="Instant best pick"
              className="rounded-[24px] sm:rounded-[28px] bg-[var(--primary-container)]/55 dark:bg-[var(--primary-container)]/40 border border-[var(--primary)]/20 p-5 sm:p-8 space-y-4"
            >
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[var(--on-primary-container)] dark:text-[var(--primary)] tabular-nums">
                    Best pick · {best.matchPercent}% match
                  </p>
                  <h2 className="mt-1 text-2xl sm:text-3xl font-extrabold text-[var(--on-surface)] tracking-tight">
                    {best.app.name}
                  </h2>
                  <p className="mt-1 text-xs sm:text-sm text-[var(--on-surface-variant)]">
                    {best.app.developer} <span aria-hidden="true">·</span> {best.app.licenseType} (
                    {best.app.licenseName}) <span aria-hidden="true">·</span>{' '}
                    <span className="tabular-nums">
                      {best.app.minAndroidVersion}
                      {best.app.minSdk > 0 ? ` / API ${best.app.minSdk}` : ''}
                    </span>
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => onToggleBookmark(best.app, best.category || 'Android')}
                  aria-label={
                    isBookmarked(best.app)
                      ? `Remove ${best.app.name} from favorites`
                      : `Save ${best.app.name} to favorites`
                  }
                  className="min-h-[44px] min-w-[44px] shrink-0 rounded-full flex items-center justify-center bg-[var(--surface-container-lowest)]/80 text-[var(--on-surface)] hover:bg-[var(--surface-container-lowest)] transition-colors m3-ease cursor-pointer"
                >
                  {isBookmarked(best.app) ? (
                    <BookmarkCheck className="w-5 h-5 text-[var(--primary)]" />
                  ) : (
                    <Bookmark className="w-5 h-5" />
                  )}
                </button>
              </div>

              <p className="text-sm sm:text-base text-[var(--on-surface)] leading-relaxed">
                {matchResult.headlineReason}
              </p>

              {/* Missed Must-Have Warning */}
              {best.missedMustHaves.length > 0 && (
                <div className="rounded-2xl bg-[var(--warning-surface)] border border-[var(--warning-ink)]/20 px-4 py-3 flex items-start gap-2.5">
                  <AlertTriangle className="w-4 h-4 text-[var(--warning-ink)] shrink-0 mt-0.5" aria-hidden="true" />
                  <p className="text-xs sm:text-sm text-[var(--warning-ink)] leading-snug">
                    No app in this pool met every must-have. Missing: {best.missedMustHaves.join('; ')}.
                  </p>
                </div>
              )}

              {/* Matched Strengths */}
              {best.matchedReasons.length > 0 && (
                <div className="pt-2">
                  <h3 className="text-xs font-semibold text-[var(--on-surface)] mb-2">
                    Why it matches
                  </h3>
                  <ul className="space-y-1.5 text-sm text-[var(--on-surface)] leading-snug">
                    {best.matchedReasons.map((reason) => (
                      <li key={reason} className="flex items-start gap-2">
                        <Check
                          className="w-4 h-4 text-[var(--primary)] shrink-0 mt-0.5"
                          aria-hidden="true"
                        />
                        <span>{reason}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Honest Trade-offs */}
              {best.tradeoffs.length > 0 && (
                <div className="pt-3 border-t border-[var(--primary)]/15">
                  <h3 className="text-xs font-semibold text-[var(--on-surface-variant)] mb-1.5">
                    Trade-offs to note
                  </h3>
                  <ul className="space-y-1 text-xs sm:text-sm text-[var(--on-surface-variant)] leading-relaxed">
                    {best.tradeoffs.map((t) => (
                      <li key={t} className="flex items-start gap-2">
                        <span
                          aria-hidden="true"
                          className="mt-2 w-1 h-1 rounded-full bg-[var(--outline)] shrink-0"
                        />
                        <span>{t}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Actions */}
              <div className="pt-2 flex flex-wrap items-center gap-2">
                {best.inCurrentList && (
                  <button
                    type="button"
                    onClick={() => onJumpToAppInResults(best.app.name)}
                    className="min-h-[44px] px-5 rounded-full bg-[var(--primary)] text-[var(--on-primary)] hover:bg-[var(--primary-hover)] text-sm font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors m3-ease cursor-pointer"
                  >
                    <span>View in results</span>
                    <ArrowRight className="w-4 h-4" aria-hidden="true" />
                  </button>
                )}
                {best.app.downloadLinks[0] && (
                  <a
                    href={best.app.downloadLinks[0].url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[44px] px-5 rounded-full bg-[var(--surface-container-lowest)] text-[var(--on-surface)] hover:bg-[var(--surface-container-high)] text-sm font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors m3-ease"
                  >
                    <span>{best.app.downloadLinks[0].label}</span>
                    <ExternalLink className="w-4 h-4" aria-hidden="true" />
                  </a>
                )}
              </div>
            </section>
          )}

          {/* Ranked Runner-ups */}
          {matchResult.runnerUps.length > 0 && (
            <section aria-label="Ranked alternatives">
              <h2 className="text-lg font-bold text-[var(--on-surface)] tracking-tight mb-3">
                Runner-ups
              </h2>
              <ol className="rounded-[24px] bg-[var(--surface-container-low)] border border-[var(--outline-variant)]/50 divide-y divide-[var(--outline-variant)]/40 overflow-hidden">
                {matchResult.runnerUps.map((item, idx) => (
                  <li key={appKey(item.app)} className="px-4 sm:px-5 py-4 space-y-1.5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm sm:text-base font-semibold text-[var(--on-surface)]">
                          <span className="font-mono text-xs text-[var(--primary)] tabular-nums mr-2">
                            #{idx + 2}
                          </span>
                          {item.app.name}
                        </p>
                        <p className="mt-0.5 text-xs text-[var(--on-surface-variant)] tabular-nums">
                          {item.matchPercent}% match <span aria-hidden="true">·</span>{' '}
                          {item.app.licenseType} <span aria-hidden="true">·</span>{' '}
                          {item.app.minAndroidVersion}
                          {item.app.minSdk > 0 ? ` (API ${item.app.minSdk})` : ''}
                        </p>
                      </div>

                      {item.inCurrentList && (
                        <button
                          type="button"
                          onClick={() => onJumpToAppInResults(item.app.name)}
                          className="text-xs font-semibold text-[var(--primary)] hover:underline whitespace-nowrap shrink-0 min-h-[36px] px-2 cursor-pointer"
                        >
                          View
                        </button>
                      )}
                    </div>

                    {item.matchedReasons.length > 0 && (
                      <p className="text-xs text-[var(--on-surface)] leading-relaxed">
                        Matches: {item.matchedReasons.slice(0, 3).join(' · ')}
                      </p>
                    )}
                    {item.missedMustHaves.length > 0 && (
                      <p className="text-xs text-[var(--warning-ink)] leading-relaxed">
                        Misses must-have: {item.missedMustHaves.join('; ')}
                      </p>
                    )}
                  </li>
                ))}
              </ol>
            </section>
          )}
        </>
      )}
    </div>
  );
}
