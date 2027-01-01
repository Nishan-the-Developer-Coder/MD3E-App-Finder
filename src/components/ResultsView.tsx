import { useState } from 'react';
import {
  ArrowDown,
  Bookmark,
  BookmarkCheck,
  Check,
  ChevronDown,
  ChevronUp,
  Columns2,
  Copy,
  Download,
  ExternalLink,
  GitBranch,
  GripVertical,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Target,
  Undo2,
} from 'lucide-react';
import {
  formatLicenseModeLabel,
  formatMaterialTypeLabel,
  formatMinAndroidLabel,
  type AppRecommendation,
  type MatcherPreferences,
  type ResearchResult,
  type SavedAppEntry,
} from '../types.ts';
import {
  generateResearchMarkdown,
  hasDynamicColorSupport,
  triggerMarkdownDownload,
} from '../utils/exportMarkdown.ts';
import { AddRepoCard } from './AddRepoCard.tsx';
import { ComparisonPanel } from './ComparisonPanel.tsx';
import { PriorityMatcherSection } from './PriorityMatcherSection.tsx';
import { ScreenshotsSection } from './ScreenshotsSection.tsx';
import {
  DOWN_REASON_OPTIONS,
  UP_REASON_OPTIONS,
  hasActivePersonalization,
  summarizePersonalization,
  type PersonalizationProfile,
} from '../utils/personalization.ts';

interface ResultsViewProps {
  result: ResearchResult;
  onEditFilters: () => void;
  onUpdateResult: (updated: ResearchResult) => void;
  onOpenComparer: (prefillLinks?: string[]) => void;
  savedApps: SavedAppEntry[];
  matcherPrefs: MatcherPreferences;
  onMatcherPrefsChange: (next: MatcherPreferences) => void;
  isBookmarked: (app: AppRecommendation) => boolean;
  onToggleBookmark: (app: AppRecommendation, category: string) => void;
  personalization: PersonalizationProfile;
  onRecordReorderFeedback: (input: {
    movedApp: AppRecommendation;
    bypassedApps: AppRecommendation[];
    fromRank: number;
    toRank: number;
    reasonIds: string[];
    note: string;
  }) => void;
  onResetPersonalization: () => void;
}

interface PendingReorderFeedback {
  movedApp: AppRecommendation;
  bypassedApps: AppRecommendation[];
  fromRank: number;
  toRank: number;
  previousApps: AppRecommendation[];
  previousTopPickName: string;
  reasonIds: string[];
  note: string;
}

function appKey(app: AppRecommendation): string {
  return (app.packageName || app.name).toLowerCase();
}

function linkForApp(app: AppRecommendation): string {
  if (app.repoUrl) return app.repoUrl;
  const fd = app.downloadLinks.find((l) => l.type === 'fdroid');
  if (fd) return fd.url;
  const ps = app.downloadLinks.find((l) => l.type === 'playstore');
  if (ps) return ps.url;
  return app.downloadLinks[0]?.url || '';
}

export function ResultsView({
  result,
  onEditFilters,
  onUpdateResult,
  onOpenComparer,
  savedApps,
  matcherPrefs,
  onMatcherPrefsChange,
  isBookmarked,
  onToggleBookmark,
  personalization,
  onRecordReorderFeedback,
  onResetPersonalization,
}: ResultsViewProps) {
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [showComparison, setShowComparison] = useState(false);
  const [showAddRepo, setShowAddRepo] = useState(false);
  const [showPriorityMatcher, setShowPriorityMatcher] = useState(false);
  const [recentlyAdded, setRecentlyAdded] = useState<AppRecommendation | null>(null);
  const [copied, setCopied] = useState(false);
  const [draggedIdx, setDraggedIdx] = useState<number | null>(null);
  const [dragOverIdx, setDragOverIdx] = useState<number | null>(null);
  const [pendingFeedback, setPendingFeedback] = useState<PendingReorderFeedback | null>(null);
  const [savedFeedbackMsg, setSavedFeedbackMsg] = useState<string | null>(null);

  const performReorder = (fromIdx: number, toIdx: number) => {
    if (
      fromIdx === toIdx ||
      fromIdx < 0 ||
      toIdx < 0 ||
      fromIdx >= result.apps.length ||
      toIdx >= result.apps.length
    ) {
      return;
    }
    const previousApps = result.apps;
    const previousTopPickName = result.topPickName;
    const reordered = [...result.apps];
    const [movedItem] = reordered.splice(fromIdx, 1);
    reordered.splice(toIdx, 0, movedItem);

    const bypassedApps =
      toIdx < fromIdx
        ? result.apps.slice(toIdx, fromIdx)
        : result.apps.slice(fromIdx + 1, toIdx + 1);

    const numbered = reordered.map((a, i) => ({ ...a, rank: i + 1 }));
    const updatedMoved = numbered[toIdx];

    onUpdateResult({
      ...result,
      topPickName: numbered[0]?.name || result.topPickName,
      apps: numbered,
    });

    setSavedFeedbackMsg(null);
    setPendingFeedback({
      movedApp: updatedMoved,
      bypassedApps,
      fromRank: fromIdx + 1,
      toRank: toIdx + 1,
      previousApps,
      previousTopPickName,
      reasonIds: [],
      note: '',
    });
  };

  const handleToggleReason = (id: string) => {
    setPendingFeedback((prev) => {
      if (!prev) return prev;
      const exists = prev.reasonIds.includes(id);
      return {
        ...prev,
        reasonIds: exists
          ? prev.reasonIds.filter((r) => r !== id)
          : [...prev.reasonIds, id],
      };
    });
  };

  const handleSaveFeedback = () => {
    if (!pendingFeedback) return;
    onRecordReorderFeedback({
      movedApp: pendingFeedback.movedApp,
      bypassedApps: pendingFeedback.bypassedApps,
      fromRank: pendingFeedback.fromRank,
      toRank: pendingFeedback.toRank,
      reasonIds: pendingFeedback.reasonIds,
      note: pendingFeedback.note,
    });
    setSavedFeedbackMsg(
      `Got it — future finds will adapt to your preference for ${pendingFeedback.movedApp.name}.`
    );
    setPendingFeedback(null);
  };

  const handleUndoReorder = () => {
    if (!pendingFeedback) return;
    onUpdateResult({
      ...result,
      topPickName: pendingFeedback.previousTopPickName,
      apps: pendingFeedback.previousApps,
    });
    setPendingFeedback(null);
  };

  const isPersonalized = hasActivePersonalization(personalization);
  const persSummary = summarizePersonalization(personalization);

  const topPick =
    result.apps.find((a) => a.name.toLowerCase() === result.topPickName.toLowerCase()) ??
    result.apps[0];

  const selectedApps = result.apps.filter((app) => selectedKeys.includes(appKey(app)));

  const toggleSelect = (app: AppRecommendation) => {
    const key = appKey(app);
    setSelectedKeys((prev) => {
      if (prev.includes(key)) {
        const next = prev.filter((k) => k !== key);
        if (next.length < 2) setShowComparison(false);
        return next;
      }
      return [...prev, key];
    });
  };

  const handleOpenComparison = () => {
    setShowComparison(true);
    setTimeout(() => {
      document.getElementById('comparison-panel')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 40);
  };

  const handleExportMarkdown = () => {
    const md = generateResearchMarkdown(result);
    triggerMarkdownDownload(`md3e-${result.query.category}`, md);
  };

  const handleCopyMarkdown = async () => {
    const md = generateResearchMarkdown(result);
    try {
      await navigator.clipboard.writeText(md);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback silently if clipboard denied
    }
  };

  const scrollToCard = (rank: number) => {
    document.getElementById(`app-card-${rank}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const licenseSummary = formatLicenseModeLabel(result.query.licenseMode);
  const materialSummary = formatMaterialTypeLabel(result.query.materialType);
  const androidSummary = formatMinAndroidLabel(
    typeof result.query.minAndroidSdk === 'number'
      ? result.query.minAndroidSdk
      : result.query.androidSupport === 'any'
      ? 0
      : 30
  );

  return (
    <div className="space-y-7 pb-24">
      {/* Compact Header & Export Bar */}
      <section className="flex flex-col gap-4">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-medium text-[var(--on-surface-variant)]">
              {materialSummary} <span aria-hidden="true">·</span> {licenseSummary}{' '}
              <span aria-hidden="true">·</span> {androidSummary}
              {result.query.mustHaveFeatures.trim() && (
                <>
                  {' '}
                  <span aria-hidden="true">·</span> {result.query.mustHaveFeatures.trim()}
                </>
              )}
            </p>
            <h1 className="mt-1 text-2xl sm:text-3xl font-bold text-[var(--on-surface)] tracking-tight text-balance">
              {result.query.category}
            </h1>
          </div>
          <button
            type="button"
            onClick={onEditFilters}
            className="min-h-[44px] px-4 rounded-full bg-[var(--surface-container-high)] text-[var(--on-surface)] hover:bg-[var(--secondary-container)] hover:text-[var(--on-secondary-container)] text-sm font-medium inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 self-start sm:self-auto transition-colors m3-ease cursor-pointer"
          >
            <SlidersHorizontal className="w-4 h-4" aria-hidden="true" />
            <span>Edit filters</span>
          </button>
        </div>

        {/* Action Strip: Export Markdown, Copy Markdown, Compare CTA */}
        <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportMarkdown}
            className="min-h-[44px] px-3 sm:px-4 rounded-full bg-[var(--primary-container)] text-[var(--on-primary-container)] hover:opacity-90 text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 sm:gap-2 whitespace-nowrap shrink-0 transition-opacity cursor-pointer"
          >
            <Download className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Export MD</span>
          </button>

          <button
            type="button"
            onClick={handleCopyMarkdown}
            className="min-h-[44px] px-3 sm:px-4 rounded-full bg-[var(--surface-container)] text-[var(--on-surface-variant)] hover:bg-[var(--surface-container-high)] hover:text-[var(--on-surface)] text-xs sm:text-sm font-medium inline-flex items-center justify-center gap-1.5 sm:gap-2 whitespace-nowrap shrink-0 transition-colors m3-ease cursor-pointer"
          >
            {copied ? (
              <>
                <Check className="w-4 h-4 text-[var(--primary)] shrink-0" aria-hidden="true" />
                <span>Copied</span>
              </>
            ) : (
              <>
                <Copy className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Copy MD</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => setShowAddRepo((prev) => !prev)}
            className={`min-h-[44px] px-3 sm:px-4 rounded-full text-xs sm:text-sm font-medium inline-flex items-center justify-center gap-1.5 sm:gap-2 whitespace-nowrap shrink-0 transition-colors m3-ease cursor-pointer ${
              showAddRepo
                ? 'bg-[var(--secondary-container)] text-[var(--on-secondary-container)] font-semibold'
                : 'bg-[var(--surface-container)] text-[var(--on-surface)] hover:bg-[var(--surface-container-high)]'
            }`}
          >
            <GitBranch className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Add app</span>
          </button>

          <button
            type="button"
            onClick={() => {
              const sourceApps = selectedApps.length >= 2 ? selectedApps : result.apps.slice(0, 2);
              const prefill = sourceApps.map(linkForApp).filter(Boolean);
              onOpenComparer(prefill.length >= 2 ? prefill : undefined);
            }}
            className="min-h-[44px] px-3 sm:px-4 rounded-full bg-[var(--surface-container)] text-[var(--on-surface)] hover:bg-[var(--secondary-container)] hover:text-[var(--on-secondary-container)] text-xs sm:text-sm font-medium inline-flex items-center justify-center gap-1.5 sm:gap-2 whitespace-nowrap shrink-0 transition-colors m3-ease cursor-pointer"
          >
            <Columns2 className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Compare links</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setShowPriorityMatcher((prev) => {
                const next = !prev;
                if (next) {
                  setTimeout(() => {
                    document
                      .getElementById('finder-priority-matcher')
                      ?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                  }, 40);
                }
                return next;
              });
            }}
            aria-expanded={showPriorityMatcher}
            className={`col-span-2 sm:col-span-1 min-h-[44px] px-3 sm:px-4 rounded-full text-xs sm:text-sm font-medium inline-flex items-center justify-center gap-1.5 sm:gap-2 whitespace-nowrap shrink-0 transition-colors m3-ease cursor-pointer ${
              showPriorityMatcher
                ? 'bg-[var(--secondary-container)] text-[var(--on-secondary-container)] font-semibold'
                : 'bg-[var(--surface-container)] text-[var(--on-surface)] hover:bg-[var(--secondary-container)] hover:text-[var(--on-secondary-container)]'
            }`}
          >
            <Target className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Match priority</span>
          </button>

          {selectedApps.length >= 2 && (
            <button
              type="button"
              onClick={handleOpenComparison}
              className="col-span-2 sm:col-span-1 min-h-[44px] px-4 rounded-full bg-[var(--primary)] text-[var(--on-primary)] hover:bg-[var(--primary-hover)] text-sm font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 transition-colors m3-ease cursor-pointer"
            >
              <Columns2 className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Compare ({selectedApps.length})</span>
            </button>
          )}
        </div>
      </section>

      {/* Inline Add App from Git Repo */}
      {showAddRepo && (
        <AddRepoCard
          result={result}
          onApplyRankedApp={(updated, inserted) => {
            onUpdateResult(updated);
            setRecentlyAdded(inserted);
            setShowAddRepo(false);
          }}
          onClose={() => setShowAddRepo(false)}
        />
      )}

      {/* Inline Match Priority Panel on top of found apps */}
      {showPriorityMatcher && (
        <PriorityMatcherSection
          sectionId="finder-priority-matcher"
          defaultPool="current"
          preferences={matcherPrefs}
          onPreferencesChange={onMatcherPrefsChange}
          comparedApps={[]}
          currentResult={result}
          savedApps={savedApps}
          jumpButtonLabel="View best match"
          onJumpToAppInResults={(appName) => {
            const target = result.apps.find(
              (a) => a.name.toLowerCase() === appName.trim().toLowerCase()
            );
            if (target) scrollToCard(target.rank);
          }}
          onApplyOrder={(orderedApps) => {
            setPendingFeedback(null);
            onUpdateResult({
              ...result,
              topPickName: orderedApps[0]?.name || result.topPickName,
              apps: orderedApps,
            });
            setSavedFeedbackMsg(
              `Reordered found apps by your match priorities — ${orderedApps[0]?.name || 'top match'} is now #1.`
            );
            setShowPriorityMatcher(false);
            setTimeout(() => {
              document
                .querySelector('[aria-label="Quick summary list"]')
                ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }, 40);
          }}
          onClose={() => setShowPriorityMatcher(false)}
        />
      )}

      {/* Confirmation Banner After Ranking a Submitted Repo */}
      {recentlyAdded && (
        <section
          aria-live="polite"
          className="rounded-[20px] bg-[var(--positive-surface)] border border-[var(--positive-ink)]/15 px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="min-w-0">
            <p className="text-sm font-semibold text-[var(--positive-ink)]">
              Added {recentlyAdded.name} at Rank #{recentlyAdded.rank}
            </p>
            {recentlyAdded.rankExplanation && (
              <p className="mt-1 text-xs sm:text-sm text-[var(--on-surface)] leading-relaxed">
                {recentlyAdded.rankExplanation}
              </p>
            )}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => scrollToCard(recentlyAdded.rank)}
              className="min-h-[38px] px-3.5 rounded-full bg-[var(--surface-container-lowest)] text-[var(--on-surface)] text-xs font-semibold cursor-pointer whitespace-nowrap"
            >
              Jump to card
            </button>
            <button
              type="button"
              onClick={() => setRecentlyAdded(null)}
              className="min-h-[38px] px-3 rounded-full text-xs font-medium text-[var(--on-surface-variant)] hover:text-[var(--on-surface)] cursor-pointer whitespace-nowrap"
            >
              Dismiss
            </button>
          </div>
        </section>
      )}

      {/* 1. Top Pick Highlight */}
      {topPick && (
        <section
          aria-label="Top pick highlight"
          className="rounded-[24px] sm:rounded-[28px] bg-[var(--primary-container)]/55 dark:bg-[var(--primary-container)]/40 border border-[var(--primary)]/20 p-5 sm:p-8"
        >
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <p className="text-xs font-semibold text-[var(--on-primary-container)] dark:text-[var(--primary)]">
                Top Pick
              </p>
              <h2 className="mt-1 text-2xl sm:text-3xl font-extrabold text-[var(--on-surface)] tracking-tight">
                {topPick.name}
              </h2>
              <p className="mt-1 text-xs sm:text-sm text-[var(--on-surface-variant)]">
                {topPick.developer} <span aria-hidden="true">·</span>{' '}
                <span className="font-medium text-[var(--on-surface)]">{topPick.licenseType}</span>
                {topPick.licenseName ? ` (${topPick.licenseName})` : ''}{' '}
                <span aria-hidden="true">·</span>{' '}
                <span className="tabular-nums">
                  {topPick.minAndroidVersion}
                  {topPick.minSdk > 0 ? ` (API ${topPick.minSdk})` : ''}
                </span>
              </p>
            </div>
            <button
              type="button"
              onClick={() => onToggleBookmark(topPick, result.query.category)}
              aria-label={isBookmarked(topPick) ? `Remove ${topPick.name} from favorites` : `Save ${topPick.name} to favorites`}
              className="min-h-[44px] min-w-[44px] shrink-0 rounded-full flex items-center justify-center bg-[var(--surface-container-lowest)]/80 text-[var(--on-surface)] hover:bg-[var(--surface-container-lowest)] transition-colors m3-ease cursor-pointer"
            >
              {isBookmarked(topPick) ? (
                <BookmarkCheck className="w-5 h-5 text-[var(--primary)]" />
              ) : (
                <Bookmark className="w-5 h-5" />
              )}
            </button>
          </div>

          <p className="mt-4 text-sm sm:text-base text-[var(--on-surface)] leading-relaxed max-w-2xl">
            {result.topPickRationale}
          </p>

          <div className="mt-5 flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => scrollToCard(topPick.rank)}
              className="min-h-[44px] px-5 rounded-full bg-[var(--primary)] text-[var(--on-primary)] hover:bg-[var(--primary-hover)] text-sm font-semibold inline-flex items-center gap-2 whitespace-nowrap cursor-pointer transition-colors m3-ease"
            >
              <span>View full breakdown</span>
              <ArrowDown className="w-4 h-4" aria-hidden="true" />
            </button>
            {topPick.downloadLinks[0] && (
              <a
                href={topPick.downloadLinks[0].url}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[44px] px-5 rounded-full bg-[var(--surface-container-lowest)] text-[var(--on-surface)] hover:bg-[var(--surface-container-high)] text-sm font-medium inline-flex items-center gap-2 whitespace-nowrap transition-colors m3-ease"
              >
                <span>{topPick.downloadLinks[0].label}</span>
                <ExternalLink className="w-4 h-4" aria-hidden="true" />
              </a>
            )}
          </div>
        </section>
      )}

      {/* 2. Quick Summary List (Reorderable via drag or arrows) */}
      <section aria-label="Quick summary list">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2 mb-3">
          <div>
            <h2 className="text-lg sm:text-xl font-bold text-[var(--on-surface)] tracking-tight">
              Quick summary list
            </h2>
            <p className="text-xs text-[var(--on-surface-variant)] mt-0.5">
              Drag or use ↑↓ to reorder ranks — we&apos;ll ask why and personalize upcoming finds.
            </p>
          </div>
          {selectedApps.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setSelectedKeys([]);
                setShowComparison(false);
              }}
              className="text-xs font-medium text-[var(--primary)] hover:underline whitespace-nowrap shrink-0 self-start sm:self-auto cursor-pointer min-h-[36px] px-2"
            >
              Clear selection ({selectedApps.length})
            </button>
          )}
        </div>

        {/* Active personalization indicator */}
        {isPersonalized && !pendingFeedback && (
          <div className="mb-3 rounded-2xl bg-[var(--secondary-container)]/55 border border-[var(--outline-variant)]/40 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
            <p className="text-[var(--on-secondary-container)] flex items-center gap-1.5 min-w-0">
              <Sparkles className="w-3.5 h-3.5 shrink-0 text-[var(--primary)]" aria-hidden="true" />
              <span className="font-semibold">Personalized:</span>
              <span className="truncate">{persSummary}</span>
            </p>
            <button
              type="button"
              onClick={onResetPersonalization}
              className="min-h-[32px] px-2.5 rounded-full text-[11px] font-semibold text-[var(--primary)] hover:bg-[var(--surface-container-lowest)]/70 inline-flex items-center gap-1 shrink-0 cursor-pointer transition-colors"
            >
              <RotateCcw className="w-3 h-3" aria-hidden="true" />
              <span>Reset</span>
            </button>
          </div>
        )}

        <ol className="rounded-[24px] bg-[var(--surface-container-low)] border border-[var(--outline-variant)]/50 divide-y divide-[var(--outline-variant)]/40 overflow-hidden">
          {result.apps.map((app, idx) => {
            const selected = selectedKeys.includes(appKey(app));
            const saved = isBookmarked(app);
            const isDragging = draggedIdx === idx;
            const isDragOver = dragOverIdx === idx && draggedIdx !== idx;
            return (
              <li
                key={appKey(app)}
                draggable={result.apps.length > 1}
                onDragStart={(e) => {
                  setDraggedIdx(idx);
                  e.dataTransfer.effectAllowed = 'move';
                  e.dataTransfer.setData('text/plain', String(idx));
                }}
                onDragOver={(e) => {
                  if (draggedIdx === null) return;
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'move';
                  if (dragOverIdx !== idx) setDragOverIdx(idx);
                }}
                onDragLeave={() => {
                  if (dragOverIdx === idx) setDragOverIdx(null);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  const from = draggedIdx ?? Number(e.dataTransfer.getData('text/plain'));
                  setDraggedIdx(null);
                  setDragOverIdx(null);
                  if (Number.isInteger(from)) {
                    performReorder(from, idx);
                  }
                }}
                onDragEnd={() => {
                  setDraggedIdx(null);
                  setDragOverIdx(null);
                }}
                className={`flex items-center gap-1.5 sm:gap-2.5 px-3 sm:px-4 py-3 transition-colors m3-ease ${
                  isDragging
                    ? 'opacity-50 bg-[var(--surface-container)]'
                    : isDragOver
                    ? 'bg-[var(--primary-container)]/35 ring-2 ring-inset ring-[var(--primary)]/50'
                    : 'hover:bg-[var(--surface-container)]'
                }`}
              >
                {/* Drag handle (desktop/pointer) */}
                {result.apps.length > 1 && (
                  <span
                    aria-hidden="true"
                    title="Drag to reorder"
                    className="hidden sm:flex items-center justify-center w-6 h-10 text-[var(--outline)] hover:text-[var(--on-surface-variant)] cursor-grab active:cursor-grabbing shrink-0"
                  >
                    <GripVertical className="w-4 h-4" />
                  </span>
                )}

                {/* Compare Select Checkbox */}
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={selected}
                  aria-label={`Select ${app.name} to compare`}
                  onClick={() => toggleSelect(app)}
                  className="min-h-[44px] min-w-[38px] sm:min-w-[40px] rounded-full flex items-center justify-center shrink-0 transition-colors m3-ease cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-[-4px] focus-visible:outline-[var(--primary)]"
                >
                  <span
                    className={`w-5 h-5 rounded-md flex items-center justify-center border transition-colors ${
                      selected
                        ? 'bg-[var(--primary)] border-[var(--primary)] text-[var(--on-primary)]'
                        : 'border-[var(--outline)] bg-transparent'
                    }`}
                  >
                    {selected && <Check className="w-3.5 h-3.5" strokeWidth={2.5} aria-hidden="true" />}
                  </span>
                </button>

                {/* Row Body - tap to scroll */}
                <button
                  type="button"
                  onClick={() => scrollToCard(app.rank)}
                  className="flex-1 min-w-0 text-left cursor-pointer py-1"
                >
                  <div className="flex items-baseline gap-2 min-w-0">
                    <span className="font-mono text-xs font-semibold text-[var(--primary)] tabular-nums shrink-0">
                      {app.rank}.
                    </span>
                    <span className="text-sm sm:text-base font-semibold text-[var(--on-surface)] truncate">
                      {app.name}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-[var(--on-surface-variant)] leading-snug">
                    <span className="font-medium text-[var(--on-surface)]">{app.licenseType}</span>
                    {app.licenseName ? ` (${app.licenseName})` : ''}{' '}
                    <span aria-hidden="true">·</span>{' '}
                    <span className="tabular-nums">
                      {app.minAndroidVersion}
                      {app.minSdk > 0 ? ` (API ${app.minSdk})` : ''}
                    </span>
                    {hasDynamicColorSupport(app) && (
                      <>
                        {' '}
                        <span aria-hidden="true">·</span> Dynamic color
                      </>
                    )}
                  </p>
                  {app.md3eElements.length > 0 && (
                    <p className="mt-1 text-xs text-[var(--on-surface-variant)]/90 line-clamp-1">
                      {app.md3eElements.slice(0, 3).join(' · ')}
                    </p>
                  )}
                </button>

                {/* Move Up / Down Reorder Buttons (mobile & keyboard friendly) */}
                {result.apps.length > 1 && (
                  <div className="flex flex-col shrink-0">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => performReorder(idx, idx - 1)}
                      aria-label={`Move ${app.name} up`}
                      title="Move up"
                      className="min-h-[30px] min-w-[34px] rounded-lg flex items-center justify-center text-[var(--on-surface-variant)] hover:bg-[var(--surface-container-high)] hover:text-[var(--on-surface)] disabled:opacity-25 disabled:cursor-not-allowed cursor-pointer transition-colors"
                    >
                      <ChevronUp className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === result.apps.length - 1}
                      onClick={() => performReorder(idx, idx + 1)}
                      aria-label={`Move ${app.name} down`}
                      title="Move down"
                      className="min-h-[30px] min-w-[34px] rounded-lg flex items-center justify-center text-[var(--on-surface-variant)] hover:bg-[var(--surface-container-high)] hover:text-[var(--on-surface)] disabled:opacity-25 disabled:cursor-not-allowed cursor-pointer transition-colors"
                    >
                      <ChevronDown className="w-4 h-4" />
                    </button>
                  </div>
                )}

                {/* Bookmark Toggle */}
                <button
                  type="button"
                  onClick={() => onToggleBookmark(app, result.query.category)}
                  aria-label={saved ? `Remove ${app.name} from favorites` : `Save ${app.name} to favorites`}
                  className="min-h-[44px] min-w-[40px] -mr-1 rounded-full flex items-center justify-center shrink-0 text-[var(--on-surface-variant)] hover:text-[var(--primary)] hover:bg-[var(--surface-container-high)] transition-colors m3-ease cursor-pointer"
                >
                  {saved ? (
                    <BookmarkCheck className="w-5 h-5 text-[var(--primary)]" />
                  ) : (
                    <Bookmark className="w-5 h-5" />
                  )}
                </button>
              </li>
            );
          })}
        </ol>

        {/* Inline "Why did you reorder?" feedback prompt */}
        {pendingFeedback && (() => {
          const movedUp = pendingFeedback.toRank < pendingFeedback.fromRank;
          const options = movedUp ? UP_REASON_OPTIONS : DOWN_REASON_OPTIONS;
          return (
            <div
              role="region"
              aria-live="polite"
              aria-label="Explain why you reordered this app"
              className="mt-3 rounded-[24px] bg-[var(--primary-container)]/45 dark:bg-[var(--primary-container)]/35 border border-[var(--primary)]/25 p-4 sm:p-5 space-y-3.5"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[var(--primary)]">
                    Moved #{pendingFeedback.fromRank} → #{pendingFeedback.toRank}
                  </p>
                  <h3 className="text-sm sm:text-base font-bold text-[var(--on-surface)] mt-0.5">
                    Why did you move {pendingFeedback.movedApp.name} {movedUp ? 'higher' : 'lower'}?
                  </h3>
                  <p className="text-xs text-[var(--on-surface-variant)] mt-0.5">
                    We&apos;ll use your answer to automatically personalize upcoming searches.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleUndoReorder}
                  className="min-h-[36px] px-3 rounded-full bg-[var(--surface-container-lowest)] text-[var(--on-surface)] hover:bg-[var(--surface-container-high)] text-xs font-medium inline-flex items-center gap-1 shrink-0 cursor-pointer transition-colors"
                >
                  <Undo2 className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Undo</span>
                </button>
              </div>

              <div className="flex flex-wrap gap-1.5" role="group" aria-label="Reasons">
                {options.map((opt) => {
                  const active = pendingFeedback.reasonIds.includes(opt.id);
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => handleToggleReason(opt.id)}
                      className={`min-h-[38px] px-3.5 rounded-full text-xs font-medium transition-colors cursor-pointer ${
                        active
                          ? 'bg-[var(--primary)] text-[var(--on-primary)] font-semibold'
                          : 'bg-[var(--surface-container-lowest)] text-[var(--on-surface)] hover:bg-[var(--surface-container-high)]'
                      }`}
                    >
                      {active ? `✓ ${opt.label}` : opt.label}
                    </button>
                  );
                })}
              </div>

              <div>
                <label htmlFor="reorder-why-note" className="sr-only">
                  Optional note about why you reordered this app
                </label>
                <input
                  id="reorder-why-note"
                  type="text"
                  value={pendingFeedback.note}
                  onChange={(e) =>
                    setPendingFeedback((prev) =>
                      prev ? { ...prev, note: e.target.value.slice(0, 180) } : prev
                    )
                  }
                  placeholder="Optional note (e.g., cleaner widget, prefer radar, avoid clutter)"
                  className="w-full min-h-[44px] px-4 rounded-2xl bg-[var(--surface-container-lowest)] text-[var(--on-surface)] placeholder:text-[var(--outline)] border border-[var(--outline-variant)]/70 focus:border-[var(--primary)] focus:outline-none focus:ring-2 focus:ring-[var(--primary)]/25 text-base"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleSaveFeedback}
                  className="min-h-[42px] px-5 rounded-full bg-[var(--primary)] text-[var(--on-primary)] hover:bg-[var(--primary-hover)] text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                >
                  <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Save &amp; personalize</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPendingFeedback(null)}
                  className="min-h-[42px] px-4 rounded-full bg-[var(--surface-container-lowest)] text-[var(--on-surface-variant)] hover:text-[var(--on-surface)] text-xs sm:text-sm font-medium cursor-pointer transition-colors"
                >
                  Keep order only
                </button>
              </div>
            </div>
          );
        })()}

        {savedFeedbackMsg && !pendingFeedback && (
          <div
            role="status"
            className="mt-3 rounded-2xl bg-[var(--positive-surface)] border border-[var(--positive-ink)]/15 px-4 py-3 flex items-center justify-between gap-3 text-xs sm:text-sm text-[var(--positive-ink)]"
          >
            <span className="font-medium">{savedFeedbackMsg}</span>
            <button
              type="button"
              onClick={() => setSavedFeedbackMsg(null)}
              className="text-xs font-semibold hover:underline shrink-0 cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}
      </section>

      {/* Inline Comparison Panel (when active) */}
      {showComparison && selectedApps.length >= 2 && (
        <ComparisonPanel
          apps={selectedApps}
          onRemoveApp={(app) => toggleSelect(app)}
          onClearAll={() => {
            setSelectedKeys([]);
            setShowComparison(false);
          }}
          onClose={() => setShowComparison(false)}
        />
      )}

      {/* 3. Detailed App Cards */}
      <section aria-label="Detailed app cards" className="space-y-5">
        <h2 className="text-lg sm:text-xl font-bold text-[var(--on-surface)] tracking-tight">
          Detailed app breakdown
        </h2>

        {result.apps.map((app) => {
          const selected = selectedKeys.includes(appKey(app));
          const saved = isBookmarked(app);
          const dynColor = hasDynamicColorSupport(app);
          return (
            <article
              key={appKey(app)}
              id={`app-card-${app.rank}`}
              className="scroll-mt-20 rounded-[24px] bg-[var(--surface-container-low)] border border-[var(--outline-variant)]/50 p-4 sm:p-7"
            >
              {/* Card Header */}
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs text-[var(--on-surface-variant)]">
                    <span className="font-mono font-semibold text-[var(--primary)] tabular-nums">
                      Rank {app.rank}
                    </span>{' '}
                    <span aria-hidden="true">·</span> {app.developer}
                    {app.userSubmitted && (
                      <>
                        {' '}
                        <span aria-hidden="true">·</span>{' '}
                        <span className="font-medium text-[var(--primary)]">Added from repo</span>
                      </>
                    )}
                  </p>
                  <h3 className="mt-1 text-xl sm:text-2xl font-bold text-[var(--on-surface)] tracking-tight">
                    {app.name}
                  </h3>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => onToggleBookmark(app, result.query.category)}
                    aria-label={saved ? `Remove ${app.name} from favorites` : `Save ${app.name} to favorites`}
                    className={`min-h-[44px] min-w-[44px] rounded-full flex items-center justify-center transition-colors m3-ease cursor-pointer ${
                      saved
                        ? 'bg-[var(--primary-container)] text-[var(--on-primary-container)]'
                        : 'text-[var(--on-surface-variant)] hover:bg-[var(--surface-container-high)] hover:text-[var(--on-surface)]'
                    }`}
                  >
                    {saved ? <BookmarkCheck className="w-5 h-5" /> : <Bookmark className="w-5 h-5" />}
                  </button>
                </div>
              </div>

              {/* Clean unboxed technical metadata row */}
              <p className="mt-2.5 text-xs sm:text-sm text-[var(--on-surface-variant)] leading-relaxed">
                <span className="font-medium text-[var(--on-surface)]">{app.licenseType}</span> (
                {app.licenseName}) <span aria-hidden="true">·</span>{' '}
                <span className="tabular-nums font-medium text-[var(--on-surface)]">
                  {app.minAndroidVersion}
                  {app.minSdk > 0 ? ` / API ${app.minSdk}` : ''}
                </span>{' '}
                <span aria-hidden="true">·</span>{' '}
                <span className="tabular-nums">{app.latestVersion}</span> ({app.lastUpdated})
              </p>

              {app.packageName && (
                <p className="mt-1 font-mono text-xs text-[var(--outline)] break-all">
                  {app.packageName}
                </p>
              )}

              <p className="mt-4 text-sm sm:text-base text-[var(--on-surface)] leading-relaxed">
                {app.summary}
              </p>

              {app.rankExplanation && (
                <p className="mt-3 text-xs sm:text-sm text-[var(--on-surface-variant)] leading-relaxed">
                  <span className="font-semibold text-[var(--on-surface)]">Why Rank #{app.rank}:</span>{' '}
                  {app.rankExplanation}
                </p>
              )}

              {app.filterMismatch && (
                <p className="mt-3 text-xs sm:text-sm text-[var(--warning-ink)] bg-[var(--warning-surface)] rounded-2xl px-3.5 py-2.5 leading-relaxed">
                  <span className="font-semibold">Filter note:</span> {app.filterMismatch}
                </p>
              )}

              {/* MD3E Design Audit */}
              <div className="mt-5 pt-5 border-t border-[var(--outline-variant)]/40">
                <h4 className="text-xs font-semibold text-[var(--primary)]">
                  Material 3 Expressive design
                </h4>
                {app.md3eHighlightNote && (
                  <p className="mt-1.5 text-sm text-[var(--on-surface-variant)] leading-relaxed">
                    {app.md3eHighlightNote}
                  </p>
                )}
                <p className="mt-2 text-xs sm:text-sm text-[var(--on-surface)] leading-relaxed">
                  {app.usesJetpackCompose ? 'Jetpack Compose' : 'Native Views'}
                  {dynColor ? ' · Dynamic Color (Monet)' : ''}
                  {app.md3eElements.length > 0 ? ` · ${app.md3eElements.join(' · ')}` : ''}
                </p>
              </div>

              {/* Complete Feature List */}
              {app.features.length > 0 && (
                <div className="mt-5 pt-5 border-t border-[var(--outline-variant)]/40">
                  <h4 className="text-xs font-semibold text-[var(--on-surface)] mb-2.5">
                    Features
                  </h4>
                  <ul className="space-y-1.5 text-sm text-[var(--on-surface-variant)] leading-relaxed">
                    {app.features.map((feat) => (
                      <li key={feat} className="flex items-start gap-2.5">
                        <span
                          aria-hidden="true"
                          className="mt-2 w-1.5 h-1.5 rounded-full bg-[var(--primary)] shrink-0"
                        />
                        <span className="text-[var(--on-surface)]">{feat}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Pros & Cons */}
              {(app.pros.length > 0 || app.cons.length > 0) && (
                <div className="mt-5 pt-5 border-t border-[var(--outline-variant)]/40 grid grid-cols-1 sm:grid-cols-2 gap-5">
                  {app.pros.length > 0 && (
                    <div>
                      <h4 className="text-xs font-semibold text-[var(--positive-ink)] mb-2">
                        Pros
                      </h4>
                      <ul className="space-y-1.5 text-sm text-[var(--on-surface)] leading-snug">
                        {app.pros.map((pro) => (
                          <li key={pro} className="flex items-start gap-2">
                            <span className="text-[var(--positive-ink)] font-semibold shrink-0" aria-hidden="true">
                              +
                            </span>
                            <span>{pro}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {app.cons.length > 0 && (
                    <div>
                      <h4 className="text-xs font-semibold text-[var(--danger-ink)] mb-2">
                        Cons
                      </h4>
                      <ul className="space-y-1.5 text-sm text-[var(--on-surface)] leading-snug">
                        {app.cons.map((con) => (
                          <li key={con} className="flex items-start gap-2">
                            <span className="text-[var(--danger-ink)] font-semibold shrink-0" aria-hidden="true">
                              −
                            </span>
                            <span>{con}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}

              {/* Expandable Screenshots Gallery (only shown when available) */}
              <ScreenshotsSection appName={app.name} screenshots={app.screenshots} />

              {/* Download Links & Compare Toggle */}
              <div className="mt-6 pt-5 border-t border-[var(--outline-variant)]/40 flex flex-wrap items-center gap-2">
                {app.downloadLinks.map((link) => (
                  <a
                    key={link.url}
                    href={link.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[44px] px-4 rounded-full bg-[var(--primary)] text-[var(--on-primary)] hover:bg-[var(--primary-hover)] text-sm font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors m3-ease"
                  >
                    <span>{link.label}</span>
                    <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                  </a>
                ))}
                {app.repoUrl && !app.downloadLinks.some((l) => l.url === app.repoUrl) && (
                  <a
                    href={app.repoUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[44px] px-4 rounded-full bg-[var(--surface-container-high)] text-[var(--on-surface)] hover:bg-[var(--secondary-container)] hover:text-[var(--on-secondary-container)] text-sm font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors m3-ease"
                  >
                    <span>Source Code</span>
                    <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                  </a>
                )}

                <button
                  type="button"
                  onClick={() => toggleSelect(app)}
                  className={`min-h-[44px] px-4 rounded-full text-sm font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors m3-ease cursor-pointer ${
                    selected
                      ? 'bg-[var(--secondary-container)] text-[var(--on-secondary-container)] font-semibold'
                      : 'bg-[var(--surface-container-high)] text-[var(--on-surface-variant)] hover:text-[var(--on-surface)]'
                  }`}
                >
                  <Columns2 className="w-4 h-4" aria-hidden="true" />
                  <span>{selected ? 'Selected to compare' : 'Compare'}</span>
                </button>
              </div>

              {app.verificationNote && (
                <p className="mt-3 text-xs text-[var(--outline)] leading-relaxed">
                  {app.verificationNote}
                </p>
              )}
            </article>
          );
        })}
      </section>

      {/* Excluded Notes */}
      {result.excludedNotes.length > 0 && (
        <section
          aria-label="Apps excluded by active filters"
          className="rounded-[24px] bg-[var(--surface-container-low)] border border-[var(--outline-variant)]/40 p-5 sm:p-6"
        >
          <h2 className="text-sm font-bold text-[var(--on-surface)]">
            Notable apps excluded by your filters
          </h2>
          <ul className="mt-3 space-y-1.5 text-sm text-[var(--on-surface-variant)] leading-relaxed">
            {result.excludedNotes.map((note) => (
              <li key={note} className="flex items-start gap-2.5">
                <span
                  aria-hidden="true"
                  className="mt-2 w-1.5 h-1.5 rounded-full bg-[var(--outline)] shrink-0"
                />
                <span>{note}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Grounded Sources */}
      {result.sources.length > 0 && (
        <section aria-label="Verified web sources" className="pt-2">
          <h2 className="text-sm font-bold text-[var(--on-surface)] mb-2.5">
            Sources checked
          </h2>
          <ul className="space-y-1.5">
            {result.sources.map((src) => (
              <li key={src.url}>
                <a
                  href={src.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs sm:text-sm text-[var(--primary)] hover:underline break-all"
                >
                  <span>{src.title}</span>
                  <ExternalLink className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Compact Sticky Bottom Compare Bar (positioned above mobile bottom nav) */}
      {selectedApps.length >= 2 && !showComparison && (
        <div className="fixed bottom-[calc(5rem+env(safe-area-inset-bottom))] sm:bottom-4 left-4 right-4 z-30 flex justify-center pointer-events-none">
          <button
            type="button"
            onClick={handleOpenComparison}
            className="pointer-events-auto min-h-[48px] px-6 rounded-full bg-[var(--primary)] text-[var(--on-primary)] shadow-lg shadow-black/20 hover:bg-[var(--primary-hover)] text-sm font-semibold inline-flex items-center gap-2 transition-all m3-ease active:scale-[0.98] cursor-pointer"
          >
            <Columns2 className="w-4 h-4" aria-hidden="true" />
            <span>Compare {selectedApps.length} selected apps</span>
          </button>
        </div>
      )}
    </div>
  );
}
