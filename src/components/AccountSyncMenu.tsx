import { useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import { Cloud, CloudOff, Loader2, LogOut, RefreshCw, UserCircle2 } from 'lucide-react';

export type SyncState = 'local' | 'syncing' | 'synced' | 'error';

interface AccountSyncMenuProps {
  user: User | null;
  authReady: boolean;
  syncState: SyncState;
  syncError: string | null;
  onSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onSyncNow: () => Promise<void>;
}

export function AccountSyncMenu({
  user,
  authReady,
  syncState,
  syncError,
  onSignIn,
  onSignOut,
  onSyncNow,
}: AccountSyncMenuProps) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setImgFailed(false);
  }, [user?.photoURL]);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [open]);

  const handleAction = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div ref={containerRef} className="relative shrink-0">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={user ? `Account and sync (${user.displayName || user.email || 'Signed in'})` : 'Sign in to sync across devices'}
        className="min-h-[44px] min-w-[44px] rounded-full flex items-center justify-center text-[var(--on-surface-variant)] hover:bg-[var(--surface-container-high)] hover:text-[var(--on-surface)] transition-colors m3-ease cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)]"
      >
        {user?.photoURL && !imgFailed ? (
          <img
            src={user.photoURL}
            alt=""
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="w-7 h-7 rounded-full object-cover border border-[var(--outline-variant)]/60"
          />
        ) : syncState === 'syncing' ? (
          <Loader2 className="w-5 h-5 text-[var(--primary)] animate-spin" aria-hidden="true" />
        ) : user ? (
          <Cloud className="w-5 h-5 text-[var(--primary)]" aria-hidden="true" />
        ) : (
          <UserCircle2 className="w-5 h-5" aria-hidden="true" />
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Account and cloud sync"
          className="fixed left-3 right-3 top-[calc(3.75rem+env(safe-area-inset-top))] sm:absolute sm:left-auto sm:right-0 sm:top-auto sm:mt-2 sm:w-72 rounded-[24px] bg-[var(--surface-container-low)] border border-[var(--outline-variant)]/60 shadow-xl shadow-black/15 p-4 z-40"
        >
          {!authReady ? (
            <div className="py-4 flex items-center justify-center gap-2 text-xs text-[var(--on-surface-variant)]">
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              <span>Checking sign-in status…</span>
            </div>
          ) : !user ? (
            <div className="space-y-3">
              <div className="flex items-start gap-2.5">
                <CloudOff className="w-4 h-4 text-[var(--on-surface-variant)] shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <p className="text-sm font-semibold text-[var(--on-surface)]">
                    Local storage only
                  </p>
                  <p className="mt-1 text-xs text-[var(--on-surface-variant)] leading-relaxed">
                    Your bookmarks, history, and preferences are saved in this browser. Sign in with Google to sync them live across devices.
                  </p>
                </div>
              </div>

              {syncError && (
                <p role="alert" className="text-xs text-[var(--danger-ink)] bg-[var(--danger-surface)] rounded-xl px-3 py-2 leading-relaxed">
                  {syncError}
                </p>
              )}

              <button
                type="button"
                disabled={busy}
                onClick={() => void handleAction(onSignIn)}
                className="w-full min-h-[44px] px-4 rounded-full bg-[var(--primary)] text-[var(--on-primary)] hover:bg-[var(--primary-hover)] disabled:opacity-60 text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors m3-ease cursor-pointer"
              >
                {busy ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                    <span>Signing in…</span>
                  </>
                ) : (
                  <span>Sign in with Google</span>
                )}
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-[var(--on-surface)] truncate">
                  {user.displayName || 'Google Account'}
                </p>
                {user.email && (
                  <p className="text-xs text-[var(--on-surface-variant)] truncate">
                    {user.email}
                  </p>
                )}
                <p className="mt-1.5 text-xs text-[var(--on-surface-variant)] flex items-center gap-1.5">
                  {syncState === 'syncing' ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--primary)]" aria-hidden="true" />
                      <span>Syncing with Firestore…</span>
                    </>
                  ) : syncState === 'error' ? (
                    <>
                      <CloudOff className="w-3.5 h-3.5 text-[var(--danger-ink)]" aria-hidden="true" />
                      <span className="text-[var(--danger-ink)]">Sync paused — local copy active</span>
                    </>
                  ) : (
                    <>
                      <Cloud className="w-3.5 h-3.5 text-[var(--positive-ink)]" aria-hidden="true" />
                      <span className="text-[var(--positive-ink)]">Synced across devices</span>
                    </>
                  )}
                </p>
              </div>

              {syncError && (
                <p role="alert" className="text-xs text-[var(--danger-ink)] bg-[var(--danger-surface)] rounded-xl px-3 py-2 leading-relaxed break-words">
                  {syncError}
                </p>
              )}

              <div className="pt-2 border-t border-[var(--outline-variant)]/40 flex items-center gap-2">
                <button
                  type="button"
                  disabled={busy || syncState === 'syncing'}
                  onClick={() => void handleAction(onSyncNow)}
                  className="flex-1 min-h-[40px] px-3 rounded-full bg-[var(--surface-container-high)] text-[var(--on-surface)] hover:bg-[var(--secondary-container)] hover:text-[var(--on-secondary-container)] disabled:opacity-50 text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                >
                  <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Sync now</span>
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void handleAction(async () => {
                      await onSignOut();
                      setOpen(false);
                    })
                  }
                  className="min-h-[40px] px-3.5 rounded-full bg-[var(--surface-container)] text-[var(--on-surface-variant)] hover:bg-[var(--danger-surface)] hover:text-[var(--danger-ink)] text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                >
                  <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Sign out</span>
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
