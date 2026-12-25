import { useState } from 'react';
import { AlertCircle, ArrowRight, Check, Loader2, Wand2 } from 'lucide-react';
import type { AiSuggestResponse, ResearchQuery } from '../types.ts';
import { parsePromptLocally } from '../utils/localAiParser.ts';
import { isGitHubPagesHost } from '../utils/staticLiveSearch.ts';

interface AiPromptBarProps {
  onApplyFilters: (next: ResearchQuery, runImmediately: boolean) => void;
  isSearching: boolean;
}

const EXAMPLE_PROMPTS = [
  'Offline FOSS music player with Material 3 Expressive and Android 9+',
  'Weather app with Material You dynamic color and home widgets',
  'Lightweight file manager with Shizuku support on Android 10+',
];

export function AiPromptBar({ onApplyFilters, isSearching }: AiPromptBarProps) {
  const [prompt, setPrompt] = useState('');
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [lastResult, setLastResult] = useState<AiSuggestResponse | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const applySuggestion = (suggestion: AiSuggestResponse, runImmediately: boolean) => {
    setLastResult(suggestion);
    setErrorMsg(null);
    onApplyFilters(
      {
        category: suggestion.category,
        licenseMode: suggestion.licenseMode,
        materialType: suggestion.materialType,
        minAndroidSdk: suggestion.minAndroidSdk,
        mustHaveFeatures: suggestion.mustHaveFeatures,
      },
      runImmediately
    );
  };

  const handleParseLocally = (runImmediately: boolean) => {
    const trimmed = prompt.trim();
    if (!trimmed) return;
    const localSuggestion = parsePromptLocally(trimmed);
    applySuggestion(localSuggestion, runImmediately);
  };

  const handleSubmit = async (e: React.FormEvent, runImmediately = false) => {
    e.preventDefault();
    const trimmed = prompt.trim();
    if (!trimmed || isAnalyzing || isSearching) return;

    setIsAnalyzing(true);
    setErrorMsg(null);
    setLastResult(null);

    try {
      // Skip POST /api/ai-suggest on GitHub Pages where no backend server runs
      if (isGitHubPagesHost()) {
        const localSuggestion = parsePromptLocally(trimmed);
        applySuggestion(localSuggestion, runImmediately);
        return;
      }

      const response = await fetch('/api/ai-suggest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: trimmed }),
      });

      // On other static deployments where no Express server exists, use the local parser transparently
      if (response.status === 404 || response.status === 405) {
        const localSuggestion = parsePromptLocally(trimmed);
        applySuggestion(localSuggestion, runImmediately);
        return;
      }

      const contentType = response.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) {
        const localSuggestion = parsePromptLocally(trimmed);
        applySuggestion(localSuggestion, runImmediately);
        return;
      }

      const data = (await response.json()) as Partial<AiSuggestResponse> & { error?: string };
      if (!response.ok) {
        throw new Error(
          typeof data.error === 'string'
            ? data.error
            : `AI smart fill returned an error (${response.status}).`
        );
      }

      applySuggestion(
        {
          category: data.category || 'Weather',
          materialType: data.materialType || 'any',
          licenseMode: data.licenseMode || 'strict-foss',
          minAndroidSdk: typeof data.minAndroidSdk === 'number' ? data.minAndroidSdk : 30,
          mustHaveFeatures: data.mustHaveFeatures || '',
          rationale: data.rationale || 'Applied filters matching your description.',
          source: data.source === 'gemini' ? 'gemini' : 'local',
        },
        runImmediately
      );
    } catch (err: unknown) {
      // Network error (static host / offline) falls back transparently; API errors show honestly
      if (err instanceof TypeError) {
        const localSuggestion = parsePromptLocally(trimmed);
        applySuggestion(localSuggestion, runImmediately);
      } else {
        setErrorMsg(
          err instanceof Error
            ? err.message
            : 'Unable to reach AI smart fill right now. You can parse locally instead.'
        );
      }
    } finally {
      setIsAnalyzing(false);
    }
  };

  return (
    <section
      aria-label="Describe your ideal app with AI"
      className="rounded-[24px] bg-[var(--surface-container)] border border-[var(--outline-variant)]/50 p-5 sm:p-6"
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <label
            htmlFor="home-ai-prompt"
            className="text-sm font-semibold text-[var(--on-surface)] flex items-center gap-2"
          >
            <Wand2 className="w-4 h-4 text-[var(--primary)] shrink-0" aria-hidden="true" />
            <span>Describe what you want</span>
          </label>
          <p className="mt-0.5 text-xs text-[var(--on-surface-variant)]">
            AI translates plain English into category, Material type, license, Android version, and feature filters.
          </p>
        </div>
      </div>

      <form onSubmit={(e) => handleSubmit(e, false)} className="mt-3 space-y-3">
        <textarea
          id="home-ai-prompt"
          rows={2}
          value={prompt}
          onChange={(e) => {
            setPrompt(e.target.value);
            if (errorMsg) setErrorMsg(null);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              void handleSubmit(e, true);
            }
          }}
          placeholder="e.g., FOSS weather app with Material 3 Expressive, widgets, and Android 9+ support"
          disabled={isAnalyzing || isSearching}
          className="w-full px-4 py-3 rounded-2xl bg-[var(--surface-container-lowest)] text-[var(--on-surface)] placeholder:text-[var(--outline)] border border-[var(--outline-variant)]/70 focus:border-[var(--primary)] focus:outline-none focus:ring-2 focus:ring-[var(--primary)]/25 text-base resize-none transition-colors m3-ease disabled:opacity-60"
        />

        <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={!prompt.trim() || isAnalyzing || isSearching}
            onClick={(e) => void handleSubmit(e, true)}
            className="min-h-[44px] px-4 rounded-full bg-[var(--primary)] text-[var(--on-primary)] hover:bg-[var(--primary-hover)] disabled:opacity-50 disabled:cursor-not-allowed text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors m3-ease cursor-pointer"
          >
            {isAnalyzing ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                <span>Thinking…</span>
              </>
            ) : (
              <>
                <span>Fill &amp; search</span>
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </>
            )}
          </button>

          <button
            type="submit"
            disabled={!prompt.trim() || isAnalyzing || isSearching}
            className="min-h-[44px] px-4 rounded-full bg-[var(--surface-container-high)] text-[var(--on-surface)] hover:bg-[var(--secondary-container)] hover:text-[var(--on-secondary-container)] disabled:opacity-50 disabled:cursor-not-allowed text-xs sm:text-sm font-medium inline-flex items-center justify-center whitespace-nowrap transition-colors m3-ease cursor-pointer"
          >
            Fill filters only
          </button>
        </div>

        <div className="flex flex-col sm:flex-row sm:flex-wrap gap-1 sm:gap-1.5 pt-0.5">
          {EXAMPLE_PROMPTS.map((example) => (
            <button
              key={example}
              type="button"
              onClick={() => {
                setPrompt(example);
                setErrorMsg(null);
              }}
              className="text-left text-xs text-[var(--on-surface-variant)] hover:text-[var(--primary)] underline decoration-[var(--outline-variant)] hover:decoration-[var(--primary)] underline-offset-2 transition-colors cursor-pointer py-1.5 sm:py-1 pr-2 min-h-[36px] sm:min-h-0 flex items-center"
            >
              {example}
            </button>
          ))}
        </div>
      </form>

      {lastResult && !errorMsg && (
        <p
          aria-live="polite"
          className="mt-3 pt-3 border-t border-[var(--outline-variant)]/40 text-xs text-[var(--on-surface)] flex items-start gap-2 leading-relaxed"
        >
          <Check className="w-4 h-4 text-[var(--positive-ink)] shrink-0 mt-0.5" aria-hidden="true" />
          <span>
            {lastResult.rationale}{' '}
            <span className="text-[var(--on-surface-variant)]">
              ({lastResult.source === 'gemini' ? 'AI parsed' : 'Local parser'})
            </span>
          </span>
        </p>
      )}

      {errorMsg && (
        <div
          role="alert"
          className="mt-3 rounded-2xl bg-[var(--warning-surface)] border border-[var(--warning-ink)]/20 px-4 py-3 text-xs text-[var(--on-surface)] space-y-2"
        >
          <div className="flex items-start gap-2">
            <AlertCircle className="w-4 h-4 text-[var(--warning-ink)] shrink-0 mt-0.5" aria-hidden="true" />
            <p className="leading-relaxed">{errorMsg}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => handleParseLocally(false)}
              className="min-h-[34px] px-3.5 rounded-full bg-[var(--surface-container-lowest)] text-[var(--on-surface)] hover:bg-[var(--secondary-container)] text-xs font-semibold cursor-pointer transition-colors"
            >
              Parse locally instead
            </button>
            <button
              type="button"
              onClick={() => handleParseLocally(true)}
              className="min-h-[34px] px-3.5 rounded-full bg-[var(--primary)] text-[var(--on-primary)] text-xs font-semibold cursor-pointer transition-colors"
            >
              Parse locally &amp; search
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
