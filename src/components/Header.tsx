import { Moon, Sun } from 'lucide-react';

export type ActiveTab = 'finder' | 'saved' | 'history';

interface HeaderProps {
  activeTab: ActiveTab;
  onSelectTab: (tab: ActiveTab) => void;
  savedCount: number;
  historyCount: number;
  isDark: boolean;
  onToggleTheme: () => void;
}

export function Header({
  activeTab,
  onSelectTab,
  savedCount,
  historyCount,
  isDark,
  onToggleTheme,
}: HeaderProps) {
  return (
    <header className="sticky top-0 z-30 h-14 sm:h-16 bg-[var(--surface)]/92 backdrop-blur-md border-b border-[var(--outline-variant)]/40">
      <div className="max-w-3xl mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-4">
        {/* Zone 1: Single-line Brand wordmark */}
        <button
          type="button"
          onClick={() => onSelectTab('finder')}
          className="font-display text-base sm:text-lg font-bold tracking-tight text-[var(--on-surface)] whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--primary)] rounded"
        >
          MD3E App Finder
        </button>

        {/* Zone 2: Concise single-line navigation links */}
        <nav aria-label="Primary navigation" className="flex items-center gap-3 sm:gap-6">
          <button
            type="button"
            onClick={() => onSelectTab('finder')}
            className={`min-h-[44px] text-sm font-medium whitespace-nowrap shrink-0 transition-colors m3-ease cursor-pointer relative flex items-center ${
              activeTab === 'finder'
                ? 'text-[var(--primary)] font-semibold'
                : 'text-[var(--on-surface-variant)] hover:text-[var(--on-surface)]'
            }`}
          >
            Finder
            {activeTab === 'finder' && (
              <span
                aria-hidden="true"
                className="absolute bottom-2 left-0 right-0 h-0.5 rounded-full bg-[var(--primary)]"
              />
            )}
          </button>

          <button
            type="button"
            onClick={() => onSelectTab('saved')}
            className={`min-h-[44px] text-sm font-medium whitespace-nowrap shrink-0 transition-colors m3-ease cursor-pointer relative flex items-center gap-1 ${
              activeTab === 'saved'
                ? 'text-[var(--primary)] font-semibold'
                : 'text-[var(--on-surface-variant)] hover:text-[var(--on-surface)]'
            }`}
          >
            <span>Saved</span>
            {savedCount > 0 && (
              <span className="tabular-nums text-xs text-[var(--on-surface-variant)]">
                ({savedCount})
              </span>
            )}
            {activeTab === 'saved' && (
              <span
                aria-hidden="true"
                className="absolute bottom-2 left-0 right-0 h-0.5 rounded-full bg-[var(--primary)]"
              />
            )}
          </button>

          <button
            type="button"
            onClick={() => onSelectTab('history')}
            className={`min-h-[44px] text-sm font-medium whitespace-nowrap shrink-0 transition-colors m3-ease cursor-pointer relative flex items-center gap-1 ${
              activeTab === 'history'
                ? 'text-[var(--primary)] font-semibold'
                : 'text-[var(--on-surface-variant)] hover:text-[var(--on-surface)]'
            }`}
          >
            <span>History</span>
            {historyCount > 0 && (
              <span className="tabular-nums text-xs text-[var(--on-surface-variant)] hidden sm:inline">
                ({historyCount})
              </span>
            )}
            {activeTab === 'history' && (
              <span
                aria-hidden="true"
                className="absolute bottom-2 left-0 right-0 h-0.5 rounded-full bg-[var(--primary)]"
              />
            )}
          </button>
        </nav>

        {/* Zone 3: Single primary utility button */}
        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
          title={isDark ? 'Light theme' : 'Dark theme'}
          className="min-h-[44px] min-w-[44px] shrink-0 rounded-full flex items-center justify-center text-[var(--on-surface-variant)] hover:bg-[var(--surface-container-high)] hover:text-[var(--on-surface)] transition-colors m3-ease cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)]"
        >
          {isDark ? <Sun className="w-5 h-5" /> : <Moon className="w-5 h-5" />}
        </button>
      </div>
    </header>
  );
}
