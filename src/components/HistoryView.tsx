import { ArrowRight, Search, Trash2 } from 'lucide-react';
import {
  formatMaterialTypeLabel,
  formatMinAndroidLabel,
  type ResearchResult,
} from '../types.ts';

interface HistoryViewProps {
  history: ResearchResult[];
  onOpenResult: (result: ResearchResult) => void;
  onDeleteResult: (id: string) => void;
  onClearHistory: () => void;
  onStartSearch: () => void;
}

export function HistoryView({
  history,
  onOpenResult,
  onDeleteResult,
  onClearHistory,
  onStartSearch,
}: HistoryViewProps) {
  if (history.length === 0) {
    return (
      <section className="rounded-[28px] bg-[var(--surface-container-low)] border border-[var(--outline-variant)]/50 p-8 sm:p-10 text-center">
        <h1 className="text-xl sm:text-2xl font-bold text-[var(--on-surface)] tracking-tight">
          No search history yet
        </h1>
        <p className="mt-2 text-sm text-[var(--on-surface-variant)] max-w-md mx-auto leading-relaxed">
          Completed searches are saved in your browser so you can reopen previous app rankings anytime without re-running web research.
        </p>
        <button
          type="button"
          onClick={onStartSearch}
          className="mt-6 min-h-[48px] px-6 rounded-full bg-[var(--primary)] text-[var(--on-primary)] hover:bg-[var(--primary-hover)] text-sm font-semibold inline-flex items-center gap-2 transition-colors m3-ease cursor-pointer"
        >
          <Search className="w-4 h-4" aria-hidden="true" />
          <span>Start a search</span>
        </button>
      </section>
    );
  }

  return (
    <div className="space-y-5 pb-20">
      <div className="flex items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-[var(--on-surface)] tracking-tight">
            Search history
          </h1>
          <p className="mt-1 text-xs sm:text-sm text-[var(--on-surface-variant)] tabular-nums">
            {history.length} recent {history.length === 1 ? 'report' : 'reports'}
          </p>
        </div>
        <button
          type="button"
          onClick={onClearHistory}
          className="min-h-[44px] px-3.5 rounded-full text-xs sm:text-sm font-medium text-[var(--on-surface-variant)] hover:bg-[var(--danger-surface)] hover:text-[var(--danger-ink)] transition-colors m3-ease cursor-pointer whitespace-nowrap"
        >
          Clear all
        </button>
      </div>

      <ul className="rounded-[24px] bg-[var(--surface-container-low)] border border-[var(--outline-variant)]/50 divide-y divide-[var(--outline-variant)]/40 overflow-hidden">
        {history.map((item) => {
          const dateLabel = new Date(item.timestamp).toLocaleDateString('en-US', {
            month: 'short',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
          });
          return (
            <li
              key={item.id}
              className="flex items-center gap-3 px-4 sm:px-5 py-3.5 hover:bg-[var(--surface-container)] transition-colors m3-ease"
            >
              <button
                type="button"
                onClick={() => onOpenResult(item)}
                className="flex-1 min-w-0 text-left cursor-pointer py-1"
              >
                <div className="flex items-center gap-2">
                  <span className="text-base font-semibold text-[var(--on-surface)] truncate">
                    {item.query.category}
                  </span>
                  <ArrowRight className="w-4 h-4 text-[var(--primary)] shrink-0" aria-hidden="true" />
                </div>
                <p className="mt-0.5 text-xs text-[var(--on-surface-variant)] leading-snug">
                  Top pick: <span className="font-medium text-[var(--on-surface)]">{item.topPickName}</span>{' '}
                  <span aria-hidden="true">·</span> {item.apps.length} apps{' '}
                  <span aria-hidden="true">·</span> {dateLabel}
                </p>
                <p className="mt-0.5 text-xs text-[var(--outline)]">
                  {formatMaterialTypeLabel(item.query.materialType)}{' '}
                  <span aria-hidden="true">·</span>{' '}
                  {item.query.licenseMode === 'strict-foss' ? 'Strict FOSS' : 'Free Non-FOSS allowed'}{' '}
                  <span aria-hidden="true">·</span>{' '}
                  {formatMinAndroidLabel(
                    typeof item.query.minAndroidSdk === 'number'
                      ? item.query.minAndroidSdk
                      : item.query.androidSupport === 'any'
                      ? 0
                      : 30
                  )}
                </p>
              </button>

              <button
                type="button"
                onClick={() => onDeleteResult(item.id)}
                aria-label={`Delete ${item.query.category} search`}
                className="min-h-[44px] min-w-[44px] -mr-2 rounded-full flex items-center justify-center shrink-0 text-[var(--on-surface-variant)] hover:text-[var(--danger-ink)] hover:bg-[var(--danger-surface)] transition-colors m3-ease cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
