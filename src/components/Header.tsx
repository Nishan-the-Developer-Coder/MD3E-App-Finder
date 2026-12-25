import { Bookmark, Columns2, Compass, History, Moon, Sun } from 'lucide-react';
import type { User } from 'firebase/auth';
import { AccountSyncMenu, type SyncState } from './AccountSyncMenu.tsx';

export type ActiveTab = 'finder' | 'compare' | 'saved' | 'history';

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

const NAV_ITEMS: Array<{
  id: ActiveTab;
  label: string;
  mobileLabel: string;
  icon: typeof Compass;
}> = [
  { id: 'finder', label: 'Finder', mobileLabel: 'Finder', icon: Compass },
  { id: 'compare', label: 'Compare', mobileLabel: 'Compare', icon: Columns2 },
  { id: 'saved', label: 'Saved', mobileLabel: 'Saved', icon: Bookmark },
  { id: 'history', label: 'History', mobileLabel: 'History', icon: History },
];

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
  const countFor = (id: ActiveTab) =>
    id === 'saved' ? savedCount : id === 'history' ? historyCount : 0;

  return (
    <>
      <header className="sticky top-0 z-30 h-14 sm:h-16 bg-[var(--surface)]/92 backdrop-blur-md border-b border-[var(--outline-variant)]/40 pt-[env(safe-area-inset-top)]">
        <div className="max-w-3xl mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-3">
          {/* Zone 1: Clean single-line Brand wordmark */}
          <button
            type="button"
            onClick={() => onSelectTab('finder')}
            className="font-display text-base sm:text-lg font-bold tracking-tight text-[var(--on-surface)] whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--primary)] rounded min-h-[44px] flex items-center"
          >
            MD3E App Finder
          </button>

          {/* Zone 2: Desktop top navigation (mobile uses thumb-friendly bottom nav bar) */}
          <nav aria-label="Primary navigation" className="hidden sm:flex items-center gap-5">
            {NAV_ITEMS.map((item) => {
              const active = activeTab === item.id;
              const count = countFor(item.id);
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectTab(item.id)}
                  className={`min-h-[44px] text-sm font-medium whitespace-nowrap shrink-0 transition-colors m3-ease cursor-pointer relative flex items-center gap-1 ${
                    active
                      ? 'text-[var(--primary)] font-semibold'
                      : 'text-[var(--on-surface-variant)] hover:text-[var(--on-surface)]'
                  }`}
                >
                  <span>{item.label}</span>
                  {count > 0 && (
                    <span className="tabular-nums text-xs text-[var(--on-surface-variant)]">
                      ({count})
                    </span>
                  )}
                  {active && (
                    <span
                      aria-hidden="true"
                      className="absolute bottom-2 left-0 right-0 h-0.5 rounded-full bg-[var(--primary)]"
                    />
                  )}
                </button>
              );
            })}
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

      {/* Material 3 Expressive Bottom Navigation Bar (mobile only) */}
      <nav
        aria-label="Mobile navigation"
        className="sm:hidden fixed bottom-0 left-0 right-0 z-30 bg-[var(--surface-container)]/95 backdrop-blur-md border-t border-[var(--outline-variant)]/45 pb-[env(safe-area-inset-bottom)]"
      >
        <div className="grid grid-cols-4 h-[68px] px-1">
          {NAV_ITEMS.map((item) => {
            const active = activeTab === item.id;
            const Icon = item.icon;
            const count = countFor(item.id);
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                aria-current={active ? 'page' : undefined}
                className="flex flex-col items-center justify-center gap-1 min-h-[48px] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-[-4px] focus-visible:outline-[var(--primary)] rounded-2xl"
              >
                <span
                  className={`relative flex items-center justify-center w-14 h-8 rounded-full transition-colors m3-ease ${
                    active
                      ? 'bg-[var(--secondary-container)] text-[var(--on-secondary-container)]'
                      : 'text-[var(--on-surface-variant)]'
                  }`}
                >
                  <Icon className="w-5 h-5" strokeWidth={active ? 2.4 : 1.9} aria-hidden="true" />
                  {count > 0 && (
                    <span className="absolute -top-0.5 right-1 min-w-[16px] h-4 px-1 rounded-full bg-[var(--primary)] text-[var(--on-primary)] text-[10px] font-bold leading-4 text-center tabular-nums">
                      {count > 99 ? '99+' : count}
                    </span>
                  )}
                </span>
                <span
                  className={`text-[11px] leading-none tracking-tight ${
                    active
                      ? 'font-semibold text-[var(--on-surface)]'
                      : 'font-medium text-[var(--on-surface-variant)]'
                  }`}
                >
                  {item.mobileLabel}
                </span>
              </button>
            );
          })}
        </div>
      </nav>
    </>
  );
}
