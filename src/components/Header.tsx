import { Moon, Sun } from 'lucide-react';
import type { User } from 'firebase/auth';
import { AccountSyncMenu, type SyncState } from './AccountSyncMenu.tsx';

export type ActiveTab = 'finder' | 'ask' | 'saved' | 'history';

interface HeaderProps {
  activeTab: ActiveTab;
  onSelectTab: (tab: ActiveTab) => void;
  savedCount: number;
  historyCount: number;
  isDark: boolean;
  onToggleTheme: () => void;
  user: User | null;
  authReady: boolean;
  syncState: SyncState;
  syncError: string | null;
  onSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onSyncNow: () => Promise<void>;
}

export function Header({
  activeTab,
  onSelectTab,
  savedCount,
  historyCount,
  isDark,
  onToggleTheme,
  user,
  authReady,
  syncState,
  syncError,
  onSignIn,
  onSignOut,
  onSyncNow,
}: HeaderProps) {
  return (
    <header className="sticky top-0 z-30 h-14 sm:h-16 bg-[var(--surface)]/92 backdrop-blur-md border-b border-[var(--outline-variant)]/40">
      <div className="max-w-3xl mx-auto h-full px-3 sm:px-6 flex items-center justify-between gap-2 sm:gap-4">
        <div className="flex items-center min-w-0">
          {/* Zone 1: Single-line Brand wordmark */}
          <button
            type="button"
            onClick={() => onSelectTab('finder')}
            className="font-display text-base sm:text-lg font-bold tracking-tight text-[var(--on-surface)] whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--primary)] rounded"
          >
            <span className="hidden sm:inline">MD3E App Finder</span>
            <span className="sm:hidden">MD3E</span>
          </button>
        </div>

        {/* Zone 2: Concise single-line navigation links */}
        <nav aria-label="Primary navigation" className="flex items-center gap-2.5 sm:gap-5">
          <button
            type="button"
            onClick={() => onSelectTab('finder')}
            className={`min-h-[44px] text-xs sm:text-sm font-medium whitespace-nowrap shrink-0 transition-colors m3-ease cursor-pointer relative flex items-center ${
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
            onClick={() => onSelectTab('ask')}
            aria-label="Priority matcher"
            className={`min-h-[44px] text-xs sm:text-sm font-medium whitespace-nowrap shrink-0 transition-colors m3-ease cursor-pointer relative flex items-center ${
              activeTab === 'ask'
                ? 'text-[var(--primary)] font-semibold'
                : 'text-[var(--on-surface-variant)] hover:text-[var(--on-surface)]'
            }`}
          >
            <span className="hidden sm:inline">Matcher</span>
            <span className="sm:hidden">Match</span>
            {activeTab === 'ask' && (
              <span
                aria-hidden="true"
                className="absolute bottom-2 left-0 right-0 h-0.5 rounded-full bg-[var(--primary)]"
              />
            )}
          </button>

          <button
            type="button"
            onClick={() => onSelectTab('saved')}
            className={`min-h-[44px] text-xs sm:text-sm font-medium whitespace-nowrap shrink-0 transition-colors m3-ease cursor-pointer relative flex items-center gap-0.5 sm:gap-1 ${
              activeTab === 'saved'
                ? 'text-[var(--primary)] font-semibold'
                : 'text-[var(--on-surface-variant)] hover:text-[var(--on-surface)]'
            }`}
          >
            <span>Saved</span>
            {savedCount > 0 && (
              <span className="tabular-nums text-[11px] sm:text-xs text-[var(--on-surface-variant)] hidden sm:inline">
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
            className={`min-h-[44px] text-xs sm:text-sm font-medium whitespace-nowrap shrink-0 transition-colors m3-ease cursor-pointer relative flex items-center gap-0.5 sm:gap-1 ${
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

        {/* Zone 3: Account sync menu & theme toggle */}
        <div className="flex items-center shrink-0">
          <AccountSyncMenu
            user={user}
            authReady={authReady}
            syncState={syncState}
            syncError={syncError}
            onSignIn={onSignIn}
            onSignOut={onSignOut}
            onSyncNow={onSyncNow}
          />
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
      </div>
    </header>
  );
}
