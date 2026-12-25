import { useState } from 'react';
import {
  ArrowDown,
  Bookmark,
  BookmarkCheck,
  Check,
  Columns2,
  Copy,
  Download,
  ExternalLink,
  GitBranch,
  SlidersHorizontal,
  Target,
} from 'lucide-react';
import {
  formatMaterialTypeLabel,
  formatMinAndroidLabel,
  type AppRecommendation,
  type ResearchResult,
} from '../types.ts';
import {
  generateResearchMarkdown,
  hasDynamicColorSupport,
  triggerMarkdownDownload,
} from '../utils/exportMarkdown.ts';
import { AddRepoCard } from './AddRepoCard.tsx';
import { ComparisonPanel } from './ComparisonPanel.tsx';
import { ScreenshotsSection } from './ScreenshotsSection.tsx';

interface ResultsViewProps {
  result: ResearchResult;
  onEditFilters: () => void;
  onUpdateResult: (updated: ResearchResult) => void;
  onOpenComparer: (prefillLinks?: string[]) => void;
  onOpenPriorityMatcher: () => void;
  isBookmarked: (app: AppRecommendation) => boolean;
  onToggleBookmark: (app: AppRecommendation, category: string) => void;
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
  onOpenPriorityMatcher,
  isBookmarked,
  onToggleBookmark,
}: ResultsViewProps) {
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [showComparison, setShowComparison] = useState(false);
  const [showAddRepo, setShowAddRepo] = useState(false);
  const [recentlyAdded, setRecentlyAdded] = useState<AppRecommendation | null>(null);
  const [copied, setCopied] = useState(false);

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
      if (prev.length >= 4) {
        return [...prev.slice(1), key];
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

  const licenseSummary =
    result.query.licenseMode === 'strict-foss' ? 'Strict FOSS Only' : 'Free Non-FOSS Included';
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
            onClick={onOpenPriorityMatcher}
            className="col-span-2 sm:col-span-1 min-h-[44px] px-3 sm:px-4 rounded-full bg-[var(--surface-container)] text-[var(--on-surface)] hover:bg-[var(--secondary-container)] hover:text-[var(--on-secondary-container)] text-xs sm:text-sm font-medium inline-flex items-center justify-center gap-1.5 sm:gap-2 whitespace-nowrap shrink-0 transition-colors m3-ease cursor-pointer"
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
                {topPick.developer} <span aria-hidden="true">·</span> {topPick.licenseType}{' '}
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

      {/* 2. Quick Summary List (Ranked 1–5) */}
      <section aria-label="Quick summary list">
        <div className="flex items-end justify-between gap-4 mb-3">
          <div>
            <h2 className="text-lg sm:text-xl font-bold text-[var(--on-surface)] tracking-tight">
              Quick summary list
            </h2>
            <p className="text-xs text-[var(--on-surface-variant)] mt-0.5">
              Tap an app to jump to details, or select 2–4 apps to compare.
            </p>
          </div>
          {selectedApps.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setSelectedKeys([]);
                setShowComparison(false);
              }}
              className="text-xs font-medium text-[var(--primary)] hover:underline whitespace-nowrap shrink-0 cursor-pointer min-h-[36px] px-2"
            >
              Clear selection ({selectedApps.length})
            </button>
          )}
        </div>

        <ol className="rounded-[24px] bg-[var(--surface-container-low)] border border-[var(--outline-variant)]/50 divide-y divide-[var(--outline-variant)]/40 overflow-hidden">
          {result.apps.map((app) => {
            const selected = selectedKeys.includes(appKey(app));
            const saved = isBookmarked(app);
            return (
              <li
                key={appKey(app)}
                className="flex items-center gap-3 px-4 sm:px-5 py-3.5 hover:bg-[var(--surface-container)] transition-colors m3-ease"
              >
                {/* Compare Select Checkbox */}
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={selected}
                  aria-label={`Select ${app.name} to compare`}
                  onClick={() => toggleSelect(app)}
                  className={`min-h-[44px] min-w-[44px] -ml-2 rounded-full flex items-center justify-center shrink-0 transition-colors m3-ease cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-[-4px] focus-visible:outline-[var(--primary)]`}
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
                    {app.licenseType} <span aria-hidden="true">·</span>{' '}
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

                {/* Bookmark Toggle */}
                <button
                  type="button"
                  onClick={() => onToggleBookmark(app, result.query.category)}
                  aria-label={saved ? `Remove ${app.name} from favorites` : `Save ${app.name} to favorites`}
                  className="min-h-[44px] min-w-[44px] -mr-2 rounded-full flex items-center justify-center shrink-0 text-[var(--on-surface-variant)] hover:text-[var(--primary)] hover:bg-[var(--surface-container-high)] transition-colors m3-ease cursor-pointer"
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
