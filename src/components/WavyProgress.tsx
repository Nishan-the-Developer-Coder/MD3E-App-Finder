import { Search, X } from 'lucide-react';

interface WavyProgressProps {
  statusMessage: string;
  phase: 'searching' | 'synthesizing';
  searchQueries: string[];
  category: string;
  onCancel: () => void;
}

export function WavyProgress({
  statusMessage,
  phase,
  searchQueries,
  category,
  onCancel,
}: WavyProgressProps) {
  return (
    <section
      aria-live="polite"
      className="rounded-[28px] bg-[var(--surface-container-low)] border border-[var(--outline-variant)]/50 p-6 sm:p-8"
    >
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="text-xs font-medium text-[var(--primary)] tracking-wide">
            {phase === 'searching' ? 'Live web research' : 'Verifying compatibility'}
          </p>
          <h2 className="mt-1 text-xl sm:text-2xl font-bold text-[var(--on-surface)] tracking-tight text-balance">
            Finding top MD3E {category} apps
          </h2>
          <p className="mt-2 text-sm text-[var(--on-surface-variant)] leading-relaxed">
            {statusMessage}
          </p>
        </div>
        <button
          type="button"
          onClick={onCancel}
          className="min-h-[44px] min-w-[44px] shrink-0 rounded-full flex items-center justify-center text-[var(--on-surface-variant)] hover:bg-[var(--surface-container-high)] hover:text-[var(--on-surface)] transition-colors m3-ease cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)]"
          aria-label="Cancel search"
          title="Cancel search"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Authentic Material 3 Expressive Wavy Progress Indicator */}
      <div className="mt-6 w-full overflow-hidden py-2" role="progressbar" aria-label="Searching Android repositories">
        <svg
          className="w-full h-5 overflow-visible"
          viewBox="0 0 384 20"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <g className="md3e-wave-track">
            <path
              d="M 0 10 Q 12 2, 24 10 T 48 10 T 72 10 T 96 10 T 120 10 T 144 10 T 168 10 T 192 10 T 216 10 T 240 10 T 264 10 T 288 10 T 312 10 T 336 10 T 360 10 T 384 10 T 408 10 T 432 10"
              fill="none"
              stroke="var(--primary)"
              strokeWidth="4"
              strokeLinecap="round"
            />
          </g>
        </svg>
      </div>

      {searchQueries.length > 0 && (
        <div className="mt-5 pt-5 border-t border-[var(--outline-variant)]/40">
          <p className="text-xs font-medium text-[var(--on-surface-variant)] mb-2.5">
            Queries executed
          </p>
          <ul className="space-y-2">
            {searchQueries.slice(-5).map((q) => (
              <li
                key={q}
                className="flex items-start gap-2.5 text-sm text-[var(--on-surface)]"
              >
                <Search className="w-4 h-4 mt-0.5 shrink-0 text-[var(--primary)]" />
                <span className="min-w-0 break-words">{q}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
