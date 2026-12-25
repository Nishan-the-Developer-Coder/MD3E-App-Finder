import { useState } from 'react';
import {
  BookmarkX,
  Check,
  Columns2,
  Download,
  ExternalLink,
  Search,
} from 'lucide-react';
import type { AppRecommendation, SavedAppEntry } from '../types.ts';
import {
  generateFavoritesMarkdown,
  hasDynamicColorSupport,
  triggerMarkdownDownload,
} from '../utils/exportMarkdown.ts';
import { ComparisonPanel } from './ComparisonPanel.tsx';
import { ScreenshotsSection } from './ScreenshotsSection.tsx';

interface SavedViewProps {
  entries: SavedAppEntry[];
  isSynced?: boolean;
  onRemove: (app: AppRecommendation) => void;
  onStartSearch: () => void;
}

function appKey(app: AppRecommendation): string {
  return (app.packageName || app.name).toLowerCase();
}

export function SavedView({ entries, isSynced = false, onRemove, onStartSearch }: SavedViewProps) {
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [showComparison, setShowComparison] = useState(false);

  const selectedApps = entries
    .map((e) => e.app)
    .filter((app) => selectedKeys.includes(appKey(app)));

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

  const handleExport = () => {
    const md = generateFavoritesMarkdown(entries);
    triggerMarkdownDownload('md3e-saved-favorites', md);
  };

  if (entries.length === 0) {
    return (
      <section className="rounded-[28px] bg-[var(--surface-container-low)] border border-[var(--outline-variant)]/50 p-8 sm:p-10 text-center">
        <h1 className="text-xl sm:text-2xl font-bold text-[var(--on-surface)] tracking-tight">
          No saved apps yet
        </h1>
        <p className="mt-2 text-sm text-[var(--on-surface-variant)] max-w-md mx-auto leading-relaxed">
          Tap the bookmark icon on any app in your search results to save it here for quick downloads, Markdown export, and side-by-side comparison.
        </p>
        <button
          type="button"
          onClick={onStartSearch}
          className="mt-6 min-h-[48px] px-6 rounded-full bg-[var(--primary)] text-[var(--on-primary)] hover:bg-[var(--primary-hover)] text-sm font-semibold inline-flex items-center gap-2 transition-colors m3-ease cursor-pointer"
        >
          <Search className="w-4 h-4" aria-hidden="true" />
          <span>Find Android apps</span>
        </button>
      </section>
    );
  }

  return (
    <div className="space-y-6 pb-20">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-[var(--on-surface)] tracking-tight">
            Saved favorites
          </h1>
          <p className="mt-1 text-xs sm:text-sm text-[var(--on-surface-variant)] tabular-nums">
            {entries.length} {entries.length === 1 ? 'app' : 'apps'} saved{' '}
            {isSynced ? '· synced across devices' : 'locally'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExport}
            className="min-h-[44px] px-4 rounded-full bg-[var(--primary-container)] text-[var(--on-primary-container)] hover:opacity-90 text-sm font-semibold inline-flex items-center gap-2 whitespace-nowrap transition-opacity cursor-pointer"
          >
            <Download className="w-4 h-4" aria-hidden="true" />
            <span>Export Markdown</span>
          </button>

          {selectedApps.length >= 2 && (
            <button
              type="button"
              onClick={() => setShowComparison((prev) => !prev)}
              className="min-h-[44px] px-4 rounded-full bg-[var(--primary)] text-[var(--on-primary)] hover:bg-[var(--primary-hover)] text-sm font-semibold inline-flex items-center gap-2 whitespace-nowrap transition-colors m3-ease cursor-pointer"
            >
              <Columns2 className="w-4 h-4" aria-hidden="true" />
              <span>{showComparison ? 'Hide comparison' : `Compare (${selectedApps.length})`}</span>
            </button>
          )}
        </div>
      </div>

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

      <div className="space-y-4">
        {entries.map((entry) => {
          const { app, category } = entry;
          const key = appKey(app);
          const selected = selectedKeys.includes(key);
          const dynColor = hasDynamicColorSupport(app);
          return (
            <article
              key={key}
              className="rounded-[24px] bg-[var(--surface-container-low)] border border-[var(--outline-variant)]/50 p-4 sm:p-6"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs text-[var(--on-surface-variant)]">
                    {category} <span aria-hidden="true">·</span> {app.developer}
                  </p>
                  <h2 className="mt-1 text-lg sm:text-xl font-bold text-[var(--on-surface)] tracking-tight">
                    {app.name}
                  </h2>
                  <p className="mt-1 text-xs text-[var(--on-surface-variant)]">
                    {app.licenseType} ({app.licenseName}) <span aria-hidden="true">·</span>{' '}
                    <span className="tabular-nums">
                      {app.minAndroidVersion}
                      {app.minSdk > 0 ? ` / API ${app.minSdk}` : ''}
                    </span>
                    {dynColor && (
                      <>
                        {' '}
                        <span aria-hidden="true">·</span> Dynamic color
                      </>
                    )}
                  </p>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={selected}
                    aria-label={`Select ${app.name} to compare`}
                    onClick={() => toggleSelect(app)}
                    className="min-h-[44px] min-w-[44px] rounded-full flex items-center justify-center hover:bg-[var(--surface-container-high)] transition-colors cursor-pointer"
                  >
                    <span
                      className={`w-5 h-5 rounded-md flex items-center justify-center border transition-colors ${
                        selected
                          ? 'bg-[var(--primary)] border-[var(--primary)] text-[var(--on-primary)]'
                          : 'border-[var(--outline)]'
                      }`}
                    >
                      {selected && <Check className="w-3.5 h-3.5" strokeWidth={2.5} aria-hidden="true" />}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedKeys((prev) => prev.filter((k) => k !== key));
                      onRemove(app);
                    }}
                    aria-label={`Remove ${app.name} from favorites`}
                    title="Remove bookmark"
                    className="min-h-[44px] min-w-[44px] rounded-full flex items-center justify-center text-[var(--on-surface-variant)] hover:text-[var(--danger-ink)] hover:bg-[var(--danger-surface)] transition-colors m3-ease cursor-pointer"
                  >
                    <BookmarkX className="w-5 h-5" />
                  </button>
                </div>
              </div>

              <p className="mt-3 text-sm text-[var(--on-surface)] leading-relaxed">{app.summary}</p>

              {app.md3eElements.length > 0 && (
                <p className="mt-2.5 text-xs text-[var(--on-surface-variant)]">
                  {app.md3eElements.slice(0, 4).join(' · ')}
                </p>
              )}

              <ScreenshotsSection appName={app.name} screenshots={app.screenshots} />

              <div className="mt-4 flex flex-wrap items-center gap-2">
                {app.downloadLinks.slice(0, 3).map((link) => (
                  <a
                    key={link.url}
                    href={link.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[44px] px-4 rounded-full bg-[var(--primary)] text-[var(--on-primary)] hover:bg-[var(--primary-hover)] text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors m3-ease"
                  >
                    <span>{link.label}</span>
                    <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                  </a>
                ))}
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
