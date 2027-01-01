import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Bookmark,
  BookmarkCheck,
  ChevronDown,
  ChevronUp,
  Columns2,
  Download,
  GripVertical,
  Link2,
  Plus,
  RotateCcw,
  Sparkles,
  Trash2,
  Undo2,
} from 'lucide-react';
import type {
  AppRecommendation,
  MatcherPreferences,
  ResearchQuery,
  ResearchResult,
  SavedAppEntry,
} from '../types.ts';
import {
  formatDisambiguatedAppName,
  getAppSourceIdentity,
  getAppUniqueKey,
} from '../utils/appIdentity.ts';
import { hasDynamicColorSupport, triggerMarkdownDownload } from '../utils/exportMarkdown.ts';
import {
  DOWN_REASON_OPTIONS,
  UP_REASON_OPTIONS,
  hasActivePersonalization,
  summarizePersonalization,
  type PersonalizationProfile,
} from '../utils/personalization.ts';
import { fetchAppFromLink } from '../utils/staticLiveSearch.ts';
import { ComparisonPanel } from './ComparisonPanel.tsx';
import { PriorityMatcherSection } from './PriorityMatcherSection.tsx';
import { ScreenshotsSection } from './ScreenshotsSection.tsx';

const COMPARER_STORAGE_KEY = 'md3e-comparer-v1';

interface ComparerState {
  links: string[];
  apps: AppRecommendation[];
}

interface PendingCompareReorder {
  movedApp: AppRecommendation;
  bypassedApps: AppRecommendation[];
  fromRank: number;
  toRank: number;
  previousApps: AppRecommendation[];
  reasonIds: string[];
  note: string;
}

interface ComparerViewProps {
  currentResult: ResearchResult | null;
  savedApps: SavedAppEntry[];
  preferences: MatcherPreferences;
  onPreferencesChange: (next: MatcherPreferences) => void;
  onJumpToAppInResults?: (appName: string) => void;
  isBookmarked: (app: AppRecommendation) => boolean;
  onToggleBookmark: (app: AppRecommendation, category: string) => void;
  initialLinks?: string[];
  onConsumedInitialLinks?: () => void;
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

const DEFAULT_COMPARE_QUERY: ResearchQuery = {
  category: 'Android Comparison',
  licenseMode: 'include-free-non-foss',
  materialType: 'any',
  minAndroidSdk: 0,
  mustHaveFeatures: '',
};

const SAMPLE_PAIR = [
  'https://github.com/breezy-weather/breezy-weather',
  'https://f-droid.org/packages/org.fossify.filemanager/',
];

function loadComparerState(): ComparerState {
  try {
    const raw = localStorage.getItem(COMPARER_STORAGE_KEY);
    if (!raw) return { links: ['', ''], apps: [] };
    const parsed = JSON.parse(raw) as Partial<ComparerState>;
    const links = Array.isArray(parsed.links) && parsed.links.length >= 2
      ? parsed.links.map((l) => (typeof l === 'string' ? l : ''))
      : ['', ''];
    const apps = Array.isArray(parsed.apps) ? parsed.apps : [];
    return { links, apps };
  } catch {
    return { links: ['', ''], apps: [] };
  }
}

function appLinkCandidate(app: AppRecommendation): string {
  if (app.repoUrl) return app.repoUrl;
  const fdroid = app.downloadLinks.find((l) => l.type === 'fdroid');
  if (fdroid) return fdroid.url;
  const play = app.downloadLinks.find((l) => l.type === 'playstore');
  if (play) return play.url;
  return app.downloadLinks[0]?.url || '';
}

function generateComparisonMarkdown(apps: AppRecommendation[]): string {
  const lines: string[] = [];
  lines.push(`# App Comparison`);
  lines.push('');
  lines.push(`Generated with MD3E App Finder on ${new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}.`);
  lines.push('');
  for (const app of apps) {
    const source = getAppSourceIdentity(app);
    lines.push(`## ${app.rank}. ${formatDisambiguatedAppName(app)}`);
    if (source.kind === 'oss-repo') {
      lines.push(`- **Repository:** ${source.label}`);
    }
    lines.push(`- **Developer / Publisher:** ${app.developer}`);
    if (app.packageName) {
      lines.push(`- **Package:** \`${app.packageName}\``);
    }
    lines.push(`- **License:** ${app.licenseType} (${app.licenseName})`);
    lines.push(`- **Minimum Android:** ${app.minAndroidVersion}${app.minSdk > 0 ? ` (API ${app.minSdk})` : ''}`);
    lines.push(`- **Jetpack Compose:** ${app.usesJetpackCompose ? 'Yes' : 'No / Unverified'}`);
    lines.push(`- **Dynamic Color (Monet):** ${hasDynamicColorSupport(app) ? 'Yes' : 'Not listed'}`);
    lines.push(`- **Latest Version:** ${app.latestVersion} (${app.lastUpdated})`);
    if (app.md3eElements.length > 0) {
      lines.push(`- **Material Elements:** ${app.md3eElements.join(', ')}`);
    }
    if (app.downloadLinks.length > 0) {
      lines.push(`- **Links:** ${app.downloadLinks.map((l) => `[${l.label}](${l.url})`).join(' · ')}`);
    }
    lines.push('');
  }
  return lines.join('\n');
}

export function ComparerView({
  currentResult,
  savedApps,
  preferences,
  onPreferencesChange,
  onJumpToAppInResults,
  isBookmarked,
  onToggleBookmark,
  initialLinks,
  onConsumedInitialLinks,
  personalization,
  onRecordReorderFeedback,
  onResetPersonalization,
}: ComparerViewProps) {
  const initial = useMemo(() => loadComparerState(), []);
  const [links, setLinks] = useState<string[]>(initial.links);
  const [comparedApps, setComparedApps] = useState<AppRecommendation[]>(initial.apps);
  const [isComparing, setIsComparing] = useState(false);
  const [slotErrors, setSlotErrors] = useState<Record<number, string>>({});
  const [generalError, setGeneralError] = useState<string | null>(null);
  const [draggedIdx, setDraggedIdx] = useState<number | null>(null);
  const [dragOverIdx, setDragOverIdx] = useState<number | null>(null);
  const [pendingReorder, setPendingReorder] = useState<PendingCompareReorder | null>(null);
  const [savedFeedbackMsg, setSavedFeedbackMsg] = useState<string | null>(null);

  const performReorder = (fromIdx: number, toIdx: number) => {
    if (
      fromIdx === toIdx ||
      fromIdx < 0 ||
      toIdx < 0 ||
      fromIdx >= comparedApps.length ||
      toIdx >= comparedApps.length
    ) {
      return;
    }
    const previousApps = comparedApps;
    const reordered = [...comparedApps];
    const [movedItem] = reordered.splice(fromIdx, 1);
    reordered.splice(toIdx, 0, movedItem);

    const bypassedApps =
      toIdx < fromIdx
        ? comparedApps.slice(toIdx, fromIdx)
        : comparedApps.slice(fromIdx + 1, toIdx + 1);

    const numbered = reordered.map((a, i) => ({ ...a, rank: i + 1 }));
    setComparedApps(numbered);
    setSavedFeedbackMsg(null);
    setPendingReorder({
      movedApp: numbered[toIdx],
      bypassedApps,
      fromRank: fromIdx + 1,
      toRank: toIdx + 1,
      previousApps,
      reasonIds: [],
      note: '',
    });
  };

  const handleToggleReason = (id: string) => {
    setPendingReorder((prev) => {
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
    if (!pendingReorder) return;
    onRecordReorderFeedback({
      movedApp: pendingReorder.movedApp,
      bypassedApps: pendingReorder.bypassedApps,
      fromRank: pendingReorder.fromRank,
      toRank: pendingReorder.toRank,
      reasonIds: pendingReorder.reasonIds,
      note: pendingReorder.note,
    });
    setSavedFeedbackMsg(
      `Got it — future finds will adapt to your preference for ${formatDisambiguatedAppName(pendingReorder.movedApp)}.`
    );
    setPendingReorder(null);
  };

  const handleUndoReorder = () => {
    if (!pendingReorder) return;
    setComparedApps(pendingReorder.previousApps);
    setPendingReorder(null);
  };

  const isPersonalized = hasActivePersonalization(personalization);
  const persSummary = summarizePersonalization(personalization);

  useEffect(() => {
    try {
      localStorage.setItem(
        COMPARER_STORAGE_KEY,
        JSON.stringify({ links, apps: comparedApps })
      );
    } catch {
      // Ignore storage errors
    }
  }, [links, comparedApps]);

  const runComparison = async (targetLinks: string[]) => {
    const entries = targetLinks
      .map((url, idx) => ({ idx, url: url.trim() }))
      .filter((e) => e.url.length > 0);

    if (entries.length < 2) {
      setGeneralError('Enter at least 2 app links (GitHub, GitLab, F-Droid, or Google Play) to compare.');
      return;
    }

    setIsComparing(true);
    setSlotErrors({});
    setGeneralError(null);

    const nextErrors: Record<number, string> = {};
    const resolved: AppRecommendation[] = [];

    // Process in polite batches of 4 concurrent requests so comparing many apps stays reliable
    const BATCH_SIZE = 4;
    for (let start = 0; start < entries.length; start += BATCH_SIZE) {
      const batch = entries.slice(start, start + BATCH_SIZE);
      const settled = await Promise.allSettled(
        batch.map((entry) => fetchAppFromLink(entry.url, DEFAULT_COMPARE_QUERY, []))
      );
      settled.forEach((outcome, i) => {
        const slotIdx = batch[i].idx;
        if (outcome.status === 'fulfilled') {
          resolved.push({
            ...outcome.value.evaluatedApp,
            rank: resolved.length + 1,
          });
        } else {
          const msg =
            outcome.reason instanceof Error
              ? outcome.reason.message
              : 'Could not inspect this link.';
          nextErrors[slotIdx] = msg;
        }
      });
    }

    setSlotErrors(nextErrors);
    setIsComparing(false);

    if (resolved.length < 2) {
      setComparedApps([]);
      setGeneralError(
        resolved.length === 1
          ? 'Only 1 link could be loaded. Fix the error above so at least 2 apps can be compared.'
          : 'Could not load any of the provided links. Double-check the URLs and try again.'
      );
      return;
    }

    setComparedApps(resolved);
    setTimeout(() => {
      document.getElementById('comparison-panel')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
  };

  useEffect(() => {
    if (initialLinks && initialLinks.length >= 2) {
      setLinks(initialLinks);
      onConsumedInitialLinks?.();
      void runComparison(initialLinks);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialLinks]);

  const quickPickPool = useMemo(() => {
    const seen = new Set<string>();
    const out: Array<{ name: string; tag: string; link: string; key: string }> = [];
    const addList = (apps: AppRecommendation[]) => {
      for (const app of apps) {
        const link = appLinkCandidate(app);
        const key = getAppUniqueKey(app);
        if (!link || seen.has(key)) continue;
        seen.add(key);
        out.push({
          name: app.name,
          tag: getAppSourceIdentity(app).displayTag,
          link,
          key,
        });
      }
    };
    if (currentResult) addList(currentResult.apps);
    addList(savedApps.map((e) => e.app));
    return out;
  }, [currentResult, savedApps]);

  const fillQuickPick = (link: string) => {
    if (links.some((l) => l.trim().toLowerCase() === link.toLowerCase())) return;
    const emptyIdx = links.findIndex((l) => !l.trim());
    if (emptyIdx !== -1) {
      setLinks((prev) => prev.map((val, i) => (i === emptyIdx ? link : val)));
      return;
    }
    setLinks((prev) => [...prev, link]);
  };

  const highlights = useMemo(() => {
    if (comparedApps.length < 2) return [];
    const items: Array<{ label: string; value: string }> = [];
    const withSdk = comparedApps.filter((a) => a.minSdk > 0);
    if (withSdk.length > 0) {
      const bestSdk = [...withSdk].sort((a, b) => a.minSdk - b.minSdk)[0];
      items.push({
        label: 'Broadest Android support',
        value: `${formatDisambiguatedAppName(bestSdk)} (${bestSdk.minAndroidVersion}, API ${bestSdk.minSdk})`,
      });
    }
    const fossApps = comparedApps.filter((a) => a.isOpenSource);
    if (fossApps.length > 0) {
      items.push({
        label: 'Verified FOSS',
        value: fossApps.map(formatDisambiguatedAppName).join(', '),
      });
    }
    const bestMd3 = [...comparedApps].sort(
      (a, b) =>
        b.md3eElements.length + (b.usesJetpackCompose ? 2 : 0) -
        (a.md3eElements.length + (a.usesJetpackCompose ? 2 : 0))
    )[0];
    if (bestMd3 && (bestMd3.md3eElements.length > 0 || bestMd3.usesJetpackCompose)) {
      items.push({
        label: 'Strongest Material / Compose signals',
        value: formatDisambiguatedAppName(bestMd3),
      });
    }
    const directApk = comparedApps.filter((a) =>
      a.downloadLinks.some((l) => /direct apk|f-droid/i.test(l.label))
    );
    if (directApk.length > 0) {
      items.push({
        label: 'Direct APK / F-Droid ready',
        value: directApk.map(formatDisambiguatedAppName).join(', '),
      });
    }
    return items;
  }, [comparedApps]);

  const filledCount = links.filter((l) => l.trim().length > 0).length;

  return (
    <div className="space-y-6 pb-12">
      <div>
        <h1 className="text-2xl sm:text-3xl font-bold text-[var(--on-surface)] tracking-tight">
          Compare apps side by side
        </h1>
        <p className="mt-1.5 text-xs sm:text-sm text-[var(--on-surface-variant)] leading-relaxed">
          Paste 2 or more links (no cap) from GitHub, GitLab, F-Droid, IzzyOnDroid, or Google Play Store to compare licenses, Android compatibility, Material 3 styling, features, and screenshots.
        </p>
      </div>

      {/* Input Card */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void runComparison(links);
        }}
        className="rounded-[24px] sm:rounded-[28px] bg-[var(--surface-container-low)] border border-[var(--outline-variant)]/50 p-4 sm:p-6 space-y-4"
      >
        <div className="space-y-3">
          {links.map((val, idx) => (
            <div key={idx} className="space-y-1">
              <div className="flex items-center gap-2">
                <div className="relative flex-1 min-w-0">
                  <Link2
                    className="w-4 h-4 text-[var(--on-surface-variant)] absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    type="text"
                    inputMode="url"
                    autoCapitalize="none"
                    autoCorrect="off"
                    value={val}
                    onChange={(e) => {
                      const nextVal = e.target.value;
                      setLinks((prev) => prev.map((l, i) => (i === idx ? nextVal : l)));
                      if (slotErrors[idx]) {
                        setSlotErrors((prev) => {
                          const copy = { ...prev };
                          delete copy[idx];
                          return copy;
                        });
                      }
                      if (generalError) setGeneralError(null);
                    }}
                    placeholder={
                      idx === 0
                        ? 'App 1: github.com/owner/repo or Play Store link'
                        : idx === 1
                        ? 'App 2: f-droid.org/packages/... or GitLab link'
                        : `App ${idx + 1}: GitHub, GitLab, F-Droid, or Play Store link`
                    }
                    disabled={isComparing}
                    aria-label={`App link ${idx + 1}`}
                    className="w-full min-h-[48px] pl-11 pr-4 rounded-2xl bg-[var(--surface-container-lowest)] text-[var(--on-surface)] placeholder:text-[var(--outline)] border border-[var(--outline-variant)]/70 focus:border-[var(--primary)] focus:outline-none focus:ring-2 focus:ring-[var(--primary)]/25 text-base transition-colors m3-ease disabled:opacity-60"
                  />
                </div>
                {links.length > 2 && (
                  <button
                    type="button"
                    onClick={() => {
                      setLinks((prev) => prev.filter((_, i) => i !== idx));
                      setSlotErrors({});
                    }}
                    aria-label={`Remove app link ${idx + 1}`}
                    className="min-h-[48px] min-w-[44px] shrink-0 rounded-full flex items-center justify-center text-[var(--on-surface-variant)] hover:bg-[var(--danger-surface)] hover:text-[var(--danger-ink)] transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
              {slotErrors[idx] && (
                <p role="alert" className="text-xs text-[var(--danger-ink)] pl-2">
                  {slotErrors[idx]}
                </p>
              )}
            </div>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={isComparing}
            onClick={() => setLinks((prev) => [...prev, ''])}
            className="min-h-[40px] px-4 rounded-full bg-[var(--surface-container-high)] text-[var(--on-surface)] hover:bg-[var(--secondary-container)] hover:text-[var(--on-secondary-container)] text-xs sm:text-sm font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>Add another app</span>
          </button>

          <button
            type="button"
            disabled={isComparing}
            onClick={() => {
              setLinks([...SAMPLE_PAIR]);
              setSlotErrors({});
              setGeneralError(null);
            }}
            className="min-h-[40px] px-3.5 rounded-full text-xs font-medium text-[var(--primary)] hover:bg-[var(--primary-container)]/40 cursor-pointer transition-colors"
          >
            Try example pair
          </button>
        </div>

        {quickPickPool.length > 0 && (
          <div className="pt-3 border-t border-[var(--outline-variant)]/40">
            <p className="text-xs text-[var(--on-surface-variant)] mb-2">
              Quick-add from your results &amp; saved apps:
            </p>
            <div className="flex flex-wrap gap-2">
              {quickPickPool.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => fillQuickPick(item.link)}
                  className="min-h-[38px] px-3.5 rounded-full bg-[var(--surface-container)] text-[var(--on-surface)] hover:bg-[var(--secondary-container)] hover:text-[var(--on-secondary-container)] text-xs font-medium inline-flex items-center gap-1 max-w-full cursor-pointer transition-colors"
                >
                  <span className="truncate">+ {item.name}</span>
                  {item.tag && (
                    <span className="font-mono text-[11px] opacity-70 truncate">
                      · {item.tag}
                    </span>
                  )}
                </button>
              ))}
            </div>
          </div>
        )}

        {generalError && (
          <div
            role="alert"
            className="rounded-2xl bg-[var(--danger-surface)] border border-[var(--danger-ink)]/20 px-4 py-3 flex items-start gap-2.5 text-xs sm:text-sm text-[var(--danger-ink)]"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{generalError}</span>
          </div>
        )}

        <button
          type="submit"
          disabled={filledCount < 2 || isComparing}
          className="w-full min-h-[52px] px-6 rounded-full bg-[var(--primary)] text-[var(--on-primary)] hover:bg-[var(--primary-hover)] disabled:opacity-50 disabled:cursor-not-allowed font-semibold text-sm sm:text-base inline-flex items-center justify-center gap-2 transition-all m3-ease active:scale-[0.99] cursor-pointer"
        >
          <Columns2 className="w-4 h-4" aria-hidden="true" />
          <span>{isComparing ? 'Inspecting & comparing…' : 'Compare apps'}</span>
        </button>

        {isComparing && (
          <div className="pt-1" role="progressbar" aria-label="Comparing app links">
            <div className="w-full overflow-hidden py-1">
              <svg
                className="w-full h-4 overflow-visible"
                viewBox="0 0 384 16"
                preserveAspectRatio="none"
                aria-hidden="true"
              >
                <g className="md3e-wave-track">
                  <path
                    d="M 0 8 Q 12 1, 24 8 T 48 8 T 72 8 T 96 8 T 120 8 T 144 8 T 168 8 T 192 8 T 216 8 T 240 8 T 264 8 T 288 8 T 312 8 T 336 8 T 360 8 T 384 8 T 408 8 T 432 8"
                    fill="none"
                    stroke="var(--primary)"
                    strokeWidth="3.5"
                    strokeLinecap="round"
                  />
                </g>
              </svg>
            </div>
          </div>
        )}
      </form>

      {/* Quick Winners & Side-by-Side Output */}
      {comparedApps.length >= 2 && (
        <div className="space-y-5">
          {highlights.length > 0 && (
            <section
              aria-label="Comparison summary highlights"
              className="rounded-[24px] bg-[var(--primary-container)]/50 dark:bg-[var(--primary-container)]/35 border border-[var(--primary)]/20 p-5 sm:p-6 space-y-3"
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <h2 className="text-base sm:text-lg font-bold text-[var(--on-surface)] tracking-tight">
                  At a glance
                </h2>
                <button
                  type="button"
                  onClick={() =>
                    triggerMarkdownDownload(
                      'md3e-app-comparison',
                      generateComparisonMarkdown(comparedApps)
                    )
                  }
                  className="min-h-[40px] px-4 rounded-full bg-[var(--surface-container-lowest)] text-[var(--on-surface)] hover:bg-[var(--surface-container-high)] text-xs font-semibold inline-flex items-center justify-center gap-1.5 self-start sm:self-auto cursor-pointer transition-colors"
                >
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Export comparison</span>
                </button>
              </div>
              <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs sm:text-sm">
                {highlights.map((h) => (
                  <div key={h.label}>
                    <dt className="text-[var(--on-surface-variant)]">{h.label}</dt>
                    <dd className="font-semibold text-[var(--on-surface)] mt-0.5">{h.value}</dd>
                  </div>
                ))}
              </dl>
            </section>
          )}

          {/* Reorderable Compare Rank List */}
          <section aria-label="Rank order of compared apps">
            <div className="mb-3">
              <h2 className="text-base sm:text-lg font-bold text-[var(--on-surface)] tracking-tight">
                Your rank order
              </h2>
              <p className="text-xs text-[var(--on-surface-variant)] mt-0.5">
                Drag or use ↑↓ to reorder compared apps — updates the comparison columns and personalizes upcoming finds.
              </p>
            </div>

            {isPersonalized && !pendingReorder && (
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
              {comparedApps.map((app, idx) => {
                const source = getAppSourceIdentity(app);
                const isDragging = draggedIdx === idx;
                const isDragOver = dragOverIdx === idx && draggedIdx !== idx;
                return (
                  <li
                    key={getAppUniqueKey(app)}
                    draggable={comparedApps.length > 1}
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
                    className={`flex items-center gap-2 px-3 sm:px-4 py-3 transition-colors m3-ease ${
                      isDragging
                        ? 'opacity-50 bg-[var(--surface-container)]'
                        : isDragOver
                        ? 'bg-[var(--primary-container)]/35 ring-2 ring-inset ring-[var(--primary)]/50'
                        : 'hover:bg-[var(--surface-container)]'
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      title="Drag to reorder"
                      className="hidden sm:flex items-center justify-center w-6 h-10 text-[var(--outline)] hover:text-[var(--on-surface-variant)] cursor-grab active:cursor-grabbing shrink-0"
                    >
                      <GripVertical className="w-4 h-4" />
                    </span>

                    <div className="flex-1 min-w-0">
                      <div className="flex items-baseline gap-2 min-w-0">
                        <span className="font-mono text-xs font-semibold text-[var(--primary)] tabular-nums shrink-0">
                          {idx + 1}.
                        </span>
                        <span className="text-sm sm:text-base font-semibold text-[var(--on-surface)] truncate">
                          {app.name}
                        </span>
                      </div>
                      {source.displayTag && (
                        <p className="mt-0.5 font-mono text-[11px] sm:text-xs text-[var(--on-surface-variant)] truncate">
                          {source.kind === 'oss-repo' ? `OSS · ${source.label}` : source.displayTag}
                        </p>
                      )}
                      <p className="mt-0.5 text-xs text-[var(--on-surface-variant)] leading-snug">
                        <span className="font-medium text-[var(--on-surface)]">{app.licenseType}</span>
                        {app.licenseName ? ` (${app.licenseName})` : ''}{' '}
                        <span aria-hidden="true">·</span>{' '}
                        <span className="tabular-nums">
                          {app.minAndroidVersion}
                          {app.minSdk > 0 ? ` (API ${app.minSdk})` : ''}
                        </span>
                      </p>
                    </div>

                    <div className="flex flex-col shrink-0">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => performReorder(idx, idx - 1)}
                        aria-label={`Move ${formatDisambiguatedAppName(app)} up`}
                        title="Move up"
                        className="min-h-[30px] min-w-[34px] rounded-lg flex items-center justify-center text-[var(--on-surface-variant)] hover:bg-[var(--surface-container-high)] hover:text-[var(--on-surface)] disabled:opacity-25 disabled:cursor-not-allowed cursor-pointer transition-colors"
                      >
                        <ChevronUp className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === comparedApps.length - 1}
                        onClick={() => performReorder(idx, idx + 1)}
                        aria-label={`Move ${formatDisambiguatedAppName(app)} down`}
                        title="Move down"
                        className="min-h-[30px] min-w-[34px] rounded-lg flex items-center justify-center text-[var(--on-surface-variant)] hover:bg-[var(--surface-container-high)] hover:text-[var(--on-surface)] disabled:opacity-25 disabled:cursor-not-allowed cursor-pointer transition-colors"
                      >
                        <ChevronDown className="w-4 h-4" />
                      </button>
                    </div>
                  </li>
                );
              })}
            </ol>

            {/* Inline "Why did you reorder?" prompt */}
            {pendingReorder && (() => {
              const movedUp = pendingReorder.toRank < pendingReorder.fromRank;
              const options = movedUp ? UP_REASON_OPTIONS : DOWN_REASON_OPTIONS;
              return (
                <div
                  role="region"
                  aria-live="polite"
                  aria-label="Explain why you reordered this compared app"
                  className="mt-3 rounded-[24px] bg-[var(--primary-container)]/45 dark:bg-[var(--primary-container)]/35 border border-[var(--primary)]/25 p-4 sm:p-5 space-y-3.5"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[var(--primary)]">
                        Moved #{pendingReorder.fromRank} → #{pendingReorder.toRank}
                      </p>
                      <h3 className="text-sm sm:text-base font-bold text-[var(--on-surface)] mt-0.5">
                        Why did you move {formatDisambiguatedAppName(pendingReorder.movedApp)} {movedUp ? 'higher' : 'lower'}?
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
                      const active = pendingReorder.reasonIds.includes(opt.id);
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
                    <label htmlFor="compare-reorder-why-note" className="sr-only">
                      Optional note about why you reordered this app
                    </label>
                    <input
                      id="compare-reorder-why-note"
                      type="text"
                      value={pendingReorder.note}
                      onChange={(e) =>
                        setPendingReorder((prev) =>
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
                      onClick={() => setPendingReorder(null)}
                      className="min-h-[42px] px-4 rounded-full bg-[var(--surface-container-lowest)] text-[var(--on-surface-variant)] hover:text-[var(--on-surface)] text-xs sm:text-sm font-medium cursor-pointer transition-colors"
                    >
                      Keep order only
                    </button>
                  </div>
                </div>
              );
            })()}

            {savedFeedbackMsg && !pendingReorder && (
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

          <ComparisonPanel
            apps={comparedApps}
            onRemoveApp={(app) => {
              const key = getAppUniqueKey(app);
              setComparedApps((prev) =>
                prev
                  .filter((a) => getAppUniqueKey(a) !== key)
                  .map((a, i) => ({ ...a, rank: i + 1 }))
              );
            }}
            onClearAll={() => {
              setComparedApps([]);
              setPendingReorder(null);
            }}
            onClose={() => {
              setComparedApps([]);
              setPendingReorder(null);
            }}
          />

          {/* Per-app bookmark & expandable screenshots */}
          <section className="space-y-4" aria-label="Compared app details and screenshots">
            {comparedApps.map((app, idx) => {
              const saved = isBookmarked(app);
              const source = getAppSourceIdentity(app);
              return (
                <article
                  key={getAppUniqueKey(app)}
                  className="rounded-[24px] bg-[var(--surface-container-low)] border border-[var(--outline-variant)]/50 p-4 sm:p-6"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs text-[var(--on-surface-variant)]">
                        <span className="font-mono font-semibold text-[var(--primary)] tabular-nums">
                          Rank {idx + 1}
                        </span>
                        {source.displayTag && (
                          <>
                            {' '}
                            <span aria-hidden="true">·</span>{' '}
                            <span className="font-mono text-[var(--on-surface)] font-medium">
                              {source.kind === 'oss-repo' ? `OSS ${source.label}` : source.displayTag}
                            </span>
                          </>
                        )}
                      </p>
                      <h3 className="text-lg font-bold text-[var(--on-surface)] mt-0.5">{app.name}</h3>
                      <p className="text-xs text-[var(--on-surface-variant)] mt-0.5 break-all">
                        {app.developer} · {app.licenseType} ({app.licenseName})
                        {app.packageName ? ` · ${app.packageName}` : ''}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onToggleBookmark(app, 'Comparison')}
                      aria-label={
                        saved
                          ? `Remove ${formatDisambiguatedAppName(app)} from favorites`
                          : `Save ${formatDisambiguatedAppName(app)} to favorites`
                      }
                      className="min-h-[44px] min-w-[44px] shrink-0 rounded-full flex items-center justify-center bg-[var(--surface-container)] hover:bg-[var(--primary-container)] text-[var(--on-surface)] cursor-pointer transition-colors"
                    >
                      {saved ? (
                        <BookmarkCheck className="w-5 h-5 text-[var(--primary)]" />
                      ) : (
                        <Bookmark className="w-5 h-5" />
                      )}
                    </button>
                  </div>
                  <p className="mt-2.5 text-sm text-[var(--on-surface)] leading-relaxed">
                    {app.summary}
                  </p>
                  <ScreenshotsSection appName={app.name} screenshots={app.screenshots} />
                </article>
              );
            })}
          </section>
        </div>
      )}

      {/* Match Priority Ranker (works across compared, searched, and saved apps) */}
      <PriorityMatcherSection
        preferences={preferences}
        onPreferencesChange={onPreferencesChange}
        comparedApps={comparedApps}
        currentResult={currentResult}
        savedApps={savedApps}
        onJumpToAppInResults={onJumpToAppInResults}
        defaultOpen
      />
    </div>
  );
}
