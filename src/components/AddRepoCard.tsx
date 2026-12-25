import { useState } from 'react';
import { AlertTriangle, GitBranch, Plus, X } from 'lucide-react';
import type { AppRecommendation, GroundedSource, ResearchResult } from '../types.ts';
import { evaluateRepoStatic, isGitHubPagesHost } from '../utils/staticLiveSearch.ts';

interface EvaluateRepoResponse {
  evaluatedApp: AppRecommendation;
  insertedRank: number;
  rankExplanation: string;
  topPickName: string;
  topPickRationale: string;
  filterViolations: string[];
  sources: GroundedSource[];
}

interface AddRepoCardProps {
  result: ResearchResult;
  onApplyRankedApp: (updatedResult: ResearchResult, insertedApp: AppRecommendation) => void;
  onClose: () => void;
}

export function AddRepoCard({ result, onApplyRankedApp, onClose }: AddRepoCardProps) {
  const [repoUrl, setRepoUrl] = useState('');
  const [isEvaluating, setIsEvaluating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [pendingMismatch, setPendingMismatch] = useState<EvaluateRepoResponse | null>(null);

  const insertAppIntoResult = (
    payload: EvaluateRepoResponse,
    mismatchNote?: string
  ) => {
    const submittedKey = (
      payload.evaluatedApp.packageName ||
      payload.evaluatedApp.repoUrl ||
      payload.evaluatedApp.name
    ).toLowerCase();

    // Avoid duplicate entry if re-evaluating the exact same repo
    const existingWithoutDuplicate = result.apps.filter((app) => {
      const k = (app.packageName || app.repoUrl || app.name).toLowerCase();
      return (
        k !== submittedKey &&
        (!payload.evaluatedApp.repoUrl ||
          app.repoUrl?.toLowerCase() !== payload.evaluatedApp.repoUrl.toLowerCase())
      );
    });

    const targetIndex = Math.max(
      0,
      Math.min(existingWithoutDuplicate.length, payload.insertedRank - 1)
    );

    const newApp: AppRecommendation = {
      ...payload.evaluatedApp,
      userSubmitted: true,
      rankExplanation: payload.rankExplanation,
      ...(mismatchNote ? { filterMismatch: mismatchNote } : {}),
    };

    const reordered = [
      ...existingWithoutDuplicate.slice(0, targetIndex),
      newApp,
      ...existingWithoutDuplicate.slice(targetIndex),
    ].map((app, idx) => ({
      ...app,
      rank: idx + 1,
    }));

    const mergedSources = new Map<string, GroundedSource>();
    for (const s of result.sources) mergedSources.set(s.url, s);
    for (const s of payload.sources) mergedSources.set(s.url, s);

    const matchTop = reordered.find(
      (a) => a.name.toLowerCase() === payload.topPickName.toLowerCase()
    );
    const nextTop = matchTop ?? reordered[0];

    const updatedResult: ResearchResult = {
      ...result,
      topPickName: mismatchNote ? result.topPickName : nextTop.name,
      topPickRationale: mismatchNote
        ? result.topPickRationale
        : payload.topPickRationale || result.topPickRationale,
      apps: reordered,
      sources: Array.from(mergedSources.values()).slice(0, 20),
    };

    const placedApp =
      reordered.find((a) => a.name === newApp.name && a.userSubmitted) ?? newApp;

    onApplyRankedApp(updatedResult, placedApp);
    setRepoUrl('');
    setPendingMismatch(null);
    setErrorMsg(null);
  };

  const applyEvaluationPayload = (payload: EvaluateRepoResponse) => {
    if (payload.filterViolations && payload.filterViolations.length > 0) {
      setPendingMismatch(payload);
    } else {
      insertAppIntoResult(payload);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = repoUrl.trim();
    if (!trimmed || isEvaluating) return;

    setIsEvaluating(true);
    setErrorMsg(null);
    setPendingMismatch(null);

    try {
      // Skip POST /api/evaluate-repo on GitHub Pages to avoid noisy 404/405 console errors
      if (isGitHubPagesHost()) {
        const staticPayload = await evaluateRepoStatic(trimmed, result.query, result.apps);
        applyEvaluationPayload(staticPayload);
        return;
      }

      const response = await fetch('/api/evaluate-repo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          repoUrl: trimmed,
          query: result.query,
          existingApps: result.apps,
        }),
      });

      const contentType = response.headers.get('content-type') || '';
      const isStaticMissingApi =
        response.status === 404 ||
        response.status === 405 ||
        !contentType.includes('application/json');

      if (isStaticMissingApi) {
        const staticPayload = await evaluateRepoStatic(trimmed, result.query, result.apps);
        applyEvaluationPayload(staticPayload);
        return;
      }

      const data = await response.json();
      if (!response.ok) {
        throw new Error(
          typeof data.error === 'string'
            ? data.error
            : `Could not evaluate repository (${response.status}).`
        );
      }

      applyEvaluationPayload(data as EvaluateRepoResponse);
    } catch (err: unknown) {
      if (err instanceof TypeError) {
        try {
          const staticPayload = await evaluateRepoStatic(trimmed, result.query, result.apps);
          applyEvaluationPayload(staticPayload);
          return;
        } catch (fallbackErr: unknown) {
          setErrorMsg(
            fallbackErr instanceof Error
              ? fallbackErr.message
              : 'Unable to evaluate that repository link.'
          );
          return;
        }
      }
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to evaluate that repository link.'
      );
    } finally {
      setIsEvaluating(false);
    }
  };

  return (
    <section
      aria-label="Add app from Git repository link"
      className="rounded-[24px] bg-[var(--surface-container-low)] border border-[var(--outline-variant)]/60 p-4 sm:p-6"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-medium text-[var(--primary)]">Add to current list</p>
          <h2 className="mt-0.5 text-lg font-bold text-[var(--on-surface)] tracking-tight">
            Research &amp; rank from a Git repo
          </h2>
          <p className="mt-1 text-xs sm:text-sm text-[var(--on-surface-variant)] leading-relaxed">
            Paste a public GitHub or GitLab link. We inspect its license, build.gradle minSdk, latest APK release, and README, then rank it against this list.
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close add repository form"
          className="min-h-[44px] min-w-[44px] -mt-1 -mr-1 shrink-0 rounded-full flex items-center justify-center text-[var(--on-surface-variant)] hover:bg-[var(--surface-container-high)] hover:text-[var(--on-surface)] transition-colors m3-ease cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <form onSubmit={handleSubmit} className="mt-4 space-y-3">
        <div className="relative">
          <GitBranch
            className="w-4 h-4 text-[var(--on-surface-variant)] absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="text"
            inputMode="url"
            autoCapitalize="none"
            autoCorrect="off"
            value={repoUrl}
            onChange={(e) => {
              setRepoUrl(e.target.value);
              if (errorMsg) setErrorMsg(null);
            }}
            placeholder="github.com/owner/repo or owner/repo"
            disabled={isEvaluating}
            required
            aria-label="GitHub or GitLab repository URL"
            className="w-full min-h-[48px] pl-11 pr-4 rounded-2xl bg-[var(--surface-container-lowest)] text-[var(--on-surface)] placeholder:text-[var(--outline)] border border-[var(--outline-variant)]/70 focus:border-[var(--primary)] focus:outline-none focus:ring-2 focus:ring-[var(--primary)]/25 text-base transition-colors m3-ease disabled:opacity-60"
          />
        </div>

        <button
          type="submit"
          disabled={!repoUrl.trim() || isEvaluating}
          className="w-full sm:w-auto min-h-[48px] px-5 rounded-full bg-[var(--primary)] text-[var(--on-primary)] hover:bg-[var(--primary-hover)] disabled:opacity-50 disabled:cursor-not-allowed text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors m3-ease cursor-pointer"
        >
          <Plus className="w-4 h-4" aria-hidden="true" />
          <span>{isEvaluating ? 'Researching & ranking…' : 'Research & rank'}</span>
        </button>
      </form>

      {/* Authentic mini MD3E wavy progress indicator while inspecting repo */}
      {isEvaluating && (
        <div className="mt-4 pt-3 border-t border-[var(--outline-variant)]/40" role="progressbar" aria-label="Analyzing repository">
          <p className="text-xs text-[var(--on-surface-variant)] mb-2">
            Checking license, minSdk in build.gradle, releases, and ranking against {result.apps.length} apps…
          </p>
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

      {/* Error message */}
      {errorMsg && !isEvaluating && (
        <p role="alert" className="mt-3 text-xs sm:text-sm text-[var(--danger-ink)] bg-[var(--danger-surface)] rounded-2xl px-4 py-3 leading-relaxed">
          {errorMsg}
        </p>
      )}

      {/* Honest filter violation prompt before inserting */}
      {pendingMismatch && !isEvaluating && (
        <div className="mt-4 rounded-2xl bg-[var(--warning-surface)] border border-[var(--warning-ink)]/20 p-4 space-y-3">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-[var(--warning-ink)] shrink-0 mt-0.5" aria-hidden="true" />
            <div className="min-w-0">
              <p className="text-sm font-semibold text-[var(--warning-ink)]">
                {pendingMismatch.evaluatedApp.name} didn&apos;t pass all active filters
              </p>
              <ul className="mt-1.5 space-y-1 text-xs text-[var(--on-surface)] leading-relaxed">
                {pendingMismatch.filterViolations.map((v) => (
                  <li key={v}>• {v}</li>
                ))}
              </ul>
              {pendingMismatch.rankExplanation && (
                <p className="mt-2 text-xs text-[var(--on-surface-variant)] leading-relaxed">
                  Suggested placement: Rank #{pendingMismatch.insertedRank}. {pendingMismatch.rankExplanation}
                </p>
              )}
            </div>
          </div>

          <div className="flex flex-col sm:flex-row gap-2">
            <button
              type="button"
              onClick={() =>
                insertAppIntoResult(
                  pendingMismatch,
                  pendingMismatch.filterViolations.join(' ')
                )
              }
              className="min-h-[44px] px-4 rounded-full bg-[var(--primary)] text-[var(--on-primary)] text-xs sm:text-sm font-semibold cursor-pointer"
            >
              Add anyway at Rank #{pendingMismatch.insertedRank}
            </button>
            <button
              type="button"
              onClick={() => setPendingMismatch(null)}
              className="min-h-[44px] px-4 rounded-full bg-[var(--surface-container-lowest)] text-[var(--on-surface)] text-xs sm:text-sm font-medium cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
