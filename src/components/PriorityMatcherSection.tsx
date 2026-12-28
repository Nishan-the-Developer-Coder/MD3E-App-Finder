import { useMemo, useState } from 'react';
import { ArrowDownWideNarrow, ChevronDown, ChevronUp, RotateCcw, Target, X } from 'lucide-react';
import type {
  AppRecommendation,
  MatcherPreferences,
  MatcherScope,
  PriorityId,
  PriorityWeight,
  ResearchResult,
  SavedAppEntry,
} from '../types.ts';
import { getAppSourceIdentity, getAppUniqueKey } from '../utils/appIdentity.ts';
import {
  PRIORITY_DEFINITIONS,
  PRIORITY_PRESETS,
  runPriorityMatch,
  type CandidateWithMeta,
} from '../utils/priorityMatcher.ts';

interface PriorityMatcherSectionProps {
  preferences: MatcherPreferences;
  onPreferencesChange: (next: MatcherPreferences) => void;
  comparedApps: AppRecommendation[];
  currentResult: ResearchResult | null;
  savedApps: SavedAppEntry[];
  onJumpToAppInResults?: (appName: string) => void;
  jumpButtonLabel?: string;
  defaultOpen?: boolean;
  defaultPool?: 'compared' | MatcherScope;
  sectionId?: string;
  onClose?: () => void;
  onApplyOrder?: (orderedApps: AppRecommendation[]) => void;
}

function weightLabel(weight: PriorityWeight | undefined): string {
  if (weight === 'must') return 'Must';
  if (weight === 'prefer') return 'Prefer';
  return 'Off';
}

function nextWeight(current: PriorityWeight | undefined): PriorityWeight | undefined {
  if (!current) return 'prefer';
  if (current === 'prefer') return 'must';
  return undefined;
}

export function PriorityMatcherSection({
  preferences,
  onPreferencesChange,
  comparedApps,
  currentResult,
  savedApps,
  onJumpToAppInResults,
  jumpButtonLabel = 'View in Finder results',
  defaultOpen = true,
  defaultPool,
  sectionId = 'priority-matcher',
  onClose,
  onApplyOrder,
}: PriorityMatcherSectionProps) {
  const [expanded, setExpanded] = useState(defaultOpen);
  const [poolOverride, setPoolOverride] = useState<'compared' | MatcherScope | null>(
    defaultPool ?? null
  );

  const hasCompared = comparedApps.length >= 2;
  const activeMode: 'compared' | MatcherScope = poolOverride
    ? poolOverride === 'compared' && !hasCompared
      ? 'current'
      : poolOverride
    : hasCompared
    ? 'compared'
    : preferences.scope;

  const pool = useMemo<CandidateWithMeta[]>(() => {
    const seen = new Set<string>();
    const out: CandidateWithMeta[] = [];
    const add = (app: AppRecommendation, category: string | undefined, inCurrentList: boolean) => {
      const key = getAppUniqueKey(app);
      if (seen.has(key)) return;
      seen.add(key);
      out.push({ app, category, inCurrentList });
    };

    if (activeMode === 'compared') {
      comparedApps.forEach((a) => add(a, 'Comparison', false));
      return out;
    }

    if (activeMode === 'current' || activeMode === 'combined') {
      currentResult?.apps.forEach((a) => add(a, currentResult.query.category, true));
    }
    if (activeMode === 'saved' || activeMode === 'combined') {
      savedApps.forEach((e) => add(e.app, e.category, false));
    }
    // If current scope is empty but user has saved apps or compared apps, include gracefully
    if (out.length === 0 && activeMode === 'current') {
      if (hasCompared) {
        comparedApps.forEach((a) => add(a, 'Comparison', false));
      } else {
        savedApps.forEach((e) => add(e.app, e.category, false));
      }
    }
    return out;
  }, [activeMode, comparedApps, currentResult, savedApps, hasCompared]);

  const matchOutput = useMemo(
    () => runPriorityMatch(pool, preferences.priorities, preferences.customKeywords),
    [pool, preferences.priorities, preferences.customKeywords]
  );

  const activeCount = Object.values(preferences.priorities).filter(
    (w) => w === 'prefer' || w === 'must'
  ).length;
  const hasKeywords = preferences.customKeywords.trim().length > 0;

  const handleTogglePriority = (id: PriorityId) => {
    const next = nextWeight(preferences.priorities[id]);
    const nextPriorities: Partial<Record<PriorityId, PriorityWeight>> = {
      ...preferences.priorities,
    };
    if (next) {
      nextPriorities[id] = next;
    } else {
      delete nextPriorities[id];
    }
    onPreferencesChange({
      ...preferences,
      priorities: nextPriorities,
    });
  };

  const handleApplyPreset = (presetPriorities: Partial<Record<PriorityId, PriorityWeight>>) => {
    onPreferencesChange({
      ...preferences,
      priorities: { ...presetPriorities },
    });
  };

  const handleScopeSelect = (scope: 'compared' | MatcherScope) => {
    setPoolOverride(scope);
    if (scope !== 'compared') {
      onPreferencesChange({
        ...preferences,
        scope,
      });
    }
  };

  const scopeOptions: Array<{ id: 'compared' | MatcherScope; label: string }> = [
    ...(hasCompared
      ? [{ id: 'compared' as const, label: `Compared (${comparedApps.length})` }]
      : []),
    { id: 'current', label: `Found apps (${currentResult?.apps.length ?? 0})` },
    { id: 'saved', label: `Saved (${savedApps.length})` },
    { id: 'combined', label: 'Combined' },
  ];

  return (
    <section
      id={sectionId}
      aria-label="Match priority ranker"
      className="scroll-mt-20 rounded-[24px] sm:rounded-[28px] bg-[var(--surface-container-low)] border border-[var(--primary)]/25 overflow-hidden"
    >
      <div className="flex items-center justify-between gap-2 px-4 sm:px-6 py-3.5 sm:py-4">
        <button
          type="button"
          onClick={() => {
            if (!onClose) setExpanded((prev) => !prev);
          }}
          aria-expanded={onClose ? true : expanded}
          className={`flex-1 min-w-0 flex items-center gap-3 text-left ${
            onClose ? 'cursor-default' : 'cursor-pointer'
          }`}
        >
          <span className="w-9 h-9 rounded-full bg-[var(--primary-container)] text-[var(--on-primary-container)] flex items-center justify-center shrink-0">
            <Target className="w-4 h-4" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <h2 className="text-base sm:text-lg font-bold text-[var(--on-surface)] tracking-tight leading-tight">
              Match priority
            </h2>
            <p className="text-xs text-[var(--on-surface-variant)] truncate mt-0.5">
              {activeCount > 0 || hasKeywords
                ? `${activeCount} ${activeCount === 1 ? 'priority' : 'priorities'}${
                    hasKeywords ? ' + extra features' : ''
                  }${
                    matchOutput.bestPick
                      ? ` · Best match: ${matchOutput.bestPick.app.name} (${matchOutput.bestPick.matchPercent}%)`
                      : ''
                  }`
                : 'Pick your Must / Prefer priorities or type extra features to rank apps'}
            </p>
          </div>
        </button>
        {onClose ? (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close match priority"
            className="min-h-[40px] min-w-[40px] rounded-full flex items-center justify-center text-[var(--on-surface-variant)] hover:bg-[var(--surface-container-high)] hover:text-[var(--on-surface)] shrink-0 cursor-pointer transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            aria-label={expanded ? 'Collapse match priority' : 'Expand match priority'}
            className="min-h-[40px] min-w-[40px] rounded-full flex items-center justify-center text-[var(--on-surface-variant)] hover:bg-[var(--surface-container-high)] shrink-0 cursor-pointer transition-colors"
          >
            {expanded ? (
              <ChevronUp className="w-5 h-5" aria-hidden="true" />
            ) : (
              <ChevronDown className="w-5 h-5" aria-hidden="true" />
            )}
          </button>
        )}
      </div>

      {(onClose || expanded) && (
        <div className="px-4 sm:px-6 pb-5 sm:pb-6 pt-1 space-y-5 border-t border-[var(--outline-variant)]/40">
          {/* Source pool selector */}
          <div className="pt-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Apps to rank">
              {scopeOptions.map((opt) => {
                const active = activeMode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => handleScopeSelect(opt.id)}
                    className={`min-h-[38px] px-3.5 rounded-full text-xs font-medium whitespace-nowrap cursor-pointer transition-colors ${
                      active
                        ? 'bg-[var(--secondary-container)] text-[var(--on-secondary-container)] font-semibold'
                        : 'bg-[var(--surface-container)] text-[var(--on-surface-variant)] hover:text-[var(--on-surface)]'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() =>
                onPreferencesChange({
                  ...preferences,
                  priorities: {},
                  customKeywords: '',
                })
              }
              className="min-h-[36px] px-3 rounded-full text-xs font-medium text-[var(--on-surface-variant)] hover:text-[var(--on-surface)] hover:bg-[var(--surface-container)] inline-flex items-center gap-1 cursor-pointer transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Reset</span>
            </button>
          </div>

          {/* One-tap presets */}
          <div>
            <p className="text-xs font-medium text-[var(--on-surface-variant)] mb-2">Presets</p>
            <div className="flex flex-wrap gap-1.5">
              {PRIORITY_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => handleApplyPreset(preset.priorities)}
                  className="min-h-[36px] px-3.5 rounded-full bg-[var(--surface-container-high)]/70 text-[var(--on-surface)] hover:bg-[var(--primary-container)] hover:text-[var(--on-primary-container)] text-xs font-medium whitespace-nowrap cursor-pointer transition-colors"
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          {/* Priority chips: tap to cycle Off → Prefer → Must */}
          <div>
            <p className="text-xs font-medium text-[var(--on-surface-variant)] mb-2">
              Tap a priority to cycle: <span className="font-semibold">Off → Prefer → Must</span>
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {PRIORITY_DEFINITIONS.map((def) => {
                const weight: PriorityWeight | undefined = preferences.priorities[def.id];
                const isMust = weight === 'must';
                const isPrefer = weight === 'prefer';
                return (
                  <button
                    key={def.id}
                    type="button"
                    onClick={() => handleTogglePriority(def.id)}
                    aria-pressed={Boolean(weight)}
                    className={`min-h-[48px] px-3.5 py-2.5 rounded-2xl border text-left flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                      isMust
                        ? 'bg-[var(--primary-container)] border-[var(--primary)] text-[var(--on-primary-container)]'
                        : isPrefer
                        ? 'bg-[var(--secondary-container)]/80 border-[var(--outline)]/50 text-[var(--on-secondary-container)]'
                        : 'bg-[var(--surface-container-lowest)] border-[var(--outline-variant)]/50 text-[var(--on-surface)] hover:bg-[var(--surface-container)]'
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="text-xs sm:text-sm font-semibold leading-tight truncate">
                        {def.label}
                      </p>
                      <p className="text-[11px] opacity-80 leading-snug truncate mt-0.5">
                        {def.shortHint}
                      </p>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[11px] font-bold shrink-0 ${
                        isMust
                          ? 'bg-[var(--primary)] text-[var(--on-primary)]'
                          : isPrefer
                          ? 'bg-[var(--surface-container-lowest)]/80 text-[var(--on-surface)]'
                          : 'bg-[var(--surface-container)] text-[var(--on-surface-variant)]'
                      }`}
                    >
                      {weightLabel(weight)}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Extra features / custom keywords */}
          <div>
            <label
              htmlFor={`${sectionId}-keywords`}
              className="block text-xs font-medium text-[var(--on-surface-variant)] mb-1.5"
            >
              Extra features or keywords (comma-separated, optional)
            </label>
            <input
              id={`${sectionId}-keywords`}
              type="text"
              value={preferences.customKeywords}
              onChange={(e) =>
                onPreferencesChange({
                  ...preferences,
                  customKeywords: e.target.value,
                })
              }
              placeholder="e.g. radar, backup, lyrics, tablet"
              className="w-full min-h-[46px] px-4 rounded-2xl bg-[var(--surface-container-lowest)] text-[var(--on-surface)] placeholder:text-[var(--outline)] border border-[var(--outline-variant)]/70 focus:border-[var(--primary)] focus:outline-none focus:ring-2 focus:ring-[var(--primary)]/25 text-base"
            />
          </div>

          {/* Ranked Match Results */}
          {matchOutput.bestPick ? (
            <div className="space-y-3 pt-2 border-t border-[var(--outline-variant)]/40">
              <div className="rounded-[20px] bg-[var(--positive-surface)] border border-[var(--positive-ink)]/15 p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--positive-ink)]">
                      Best match
                    </p>
                    <h3 className="text-lg font-bold text-[var(--on-surface)] mt-0.5">
                      {matchOutput.bestPick.app.name}
                    </h3>
                    {getAppSourceIdentity(matchOutput.bestPick.app).displayTag && (
                      <p className="text-xs font-mono text-[var(--on-surface-variant)] truncate mt-0.5">
                        {getAppSourceIdentity(matchOutput.bestPick.app).displayTag}
                      </p>
                    )}
                  </div>
                  <span className="font-mono text-sm font-bold text-[var(--positive-ink)] tabular-nums shrink-0">
                    {matchOutput.bestPick.matchPercent}%
                  </span>
                </div>
                <p className="mt-1.5 text-xs sm:text-sm text-[var(--on-surface)] leading-relaxed">
                  {matchOutput.headlineReason}
                </p>
                {matchOutput.bestPick.matchedReasons.length > 0 && (
                  <p className="mt-2 text-xs text-[var(--on-surface-variant)]">
                    <span className="font-semibold text-[var(--positive-ink)]">Matches:</span>{' '}
                    {matchOutput.bestPick.matchedReasons.slice(0, 4).join(' · ')}
                  </p>
                )}
                {matchOutput.bestPick.missedMustHaves.length > 0 && (
                  <p className="mt-1 text-xs text-[var(--danger-ink)]">
                    <span className="font-semibold">Missed must-have:</span>{' '}
                    {matchOutput.bestPick.missedMustHaves.join(' · ')}
                  </p>
                )}
                {((onApplyOrder && activeMode === 'current' && matchOutput.allRanked.length >= 2) ||
                  (matchOutput.bestPick.inCurrentList && onJumpToAppInResults)) && (
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    {onApplyOrder && activeMode === 'current' && matchOutput.allRanked.length >= 2 && (
                      <button
                        type="button"
                        onClick={() =>
                          onApplyOrder(
                            matchOutput.allRanked.map((item, i) => ({
                              ...item.app,
                              rank: i + 1,
                            }))
                          )
                        }
                        className="min-h-[38px] px-4 rounded-full bg-[var(--primary)] text-[var(--on-primary)] hover:bg-[var(--primary-hover)] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                      >
                        <ArrowDownWideNarrow className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Apply order to found apps</span>
                      </button>
                    )}
                    {matchOutput.bestPick.inCurrentList && onJumpToAppInResults && (
                      <button
                        type="button"
                        onClick={() => onJumpToAppInResults(matchOutput.bestPick!.app.name)}
                        className="min-h-[38px] px-3.5 rounded-full bg-[var(--surface-container-lowest)] text-[var(--on-surface)] text-xs font-semibold cursor-pointer hover:bg-[var(--surface-container-high)] transition-colors"
                      >
                        {jumpButtonLabel}
                      </button>
                    )}
                  </div>
                )}
              </div>

              {matchOutput.runnerUps.length > 0 && (
                <ol className="divide-y divide-[var(--outline-variant)]/40 rounded-2xl bg-[var(--surface-container-lowest)] border border-[var(--outline-variant)]/40 overflow-hidden">
                  {matchOutput.runnerUps.map((item, idx) => {
                    const sourceTag = getAppSourceIdentity(item.app).displayTag;
                    return (
                      <li
                        key={getAppUniqueKey(item.app)}
                        className="px-4 py-3 flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-[var(--on-surface)] truncate">
                            <span className="font-mono text-xs text-[var(--on-surface-variant)] mr-2 tabular-nums">
                              #{idx + 2}
                            </span>
                            {item.app.name}
                            {sourceTag && (
                              <span className="ml-1.5 font-mono text-[11px] font-normal text-[var(--on-surface-variant)]">
                                {sourceTag}
                              </span>
                            )}
                          </p>
                          {item.missedMustHaves.length > 0 ? (
                            <p className="text-[11px] text-[var(--danger-ink)] truncate mt-0.5">
                              Missed: {item.missedMustHaves[0]}
                            </p>
                          ) : item.matchedReasons.length > 0 ? (
                            <p className="text-[11px] text-[var(--on-surface-variant)] truncate mt-0.5">
                              {item.matchedReasons.slice(0, 2).join(' · ')}
                            </p>
                          ) : null}
                        </div>
                        <span className="font-mono text-xs font-bold text-[var(--on-surface-variant)] tabular-nums shrink-0">
                          {item.matchPercent}%
                        </span>
                      </li>
                    );
                  })}
                </ol>
              )}
            </div>
          ) : (
            <p className="pt-2 text-xs sm:text-sm text-[var(--on-surface-variant)] border-t border-[var(--outline-variant)]/40">
              Compare 2+ app links above, run a search in Finder, or bookmark apps to rank them by your priorities.
            </p>
          )}
        </div>
      )}
    </section>
  );
}
