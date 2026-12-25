import { useEffect, useState } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Image as ImageIcon, X } from 'lucide-react';

interface ScreenshotsSectionProps {
  appName: string;
  screenshots?: string[];
}

export function ScreenshotsSection({ appName, screenshots }: ScreenshotsSectionProps) {
  const [expanded, setExpanded] = useState(false);
  const [brokenUrls, setBrokenUrls] = useState<Set<string>>(() => new Set());
  const [lightboxIdx, setLightboxIdx] = useState<number | null>(null);

  const validUrls = (screenshots ?? []).filter((u) => u && !brokenUrls.has(u));

  useEffect(() => {
    if (lightboxIdx === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightboxIdx(null);
      if (e.key === 'ArrowRight') {
        setLightboxIdx((prev) => (prev === null ? null : (prev + 1) % validUrls.length));
      }
      if (e.key === 'ArrowLeft') {
        setLightboxIdx((prev) =>
          prev === null ? null : (prev - 1 + validUrls.length) % validUrls.length
        );
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [lightboxIdx, validUrls.length]);

  if (validUrls.length === 0) return null;

  const markBroken = (url: string) => {
    setBrokenUrls((prev) => {
      if (prev.has(url)) return prev;
      const next = new Set(prev);
      next.add(url);
      return next;
    });
  };

  const activeLightboxUrl = lightboxIdx !== null ? validUrls[lightboxIdx] : null;

  return (
    <div className="mt-5 pt-4 border-t border-[var(--outline-variant)]/40">
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        aria-expanded={expanded}
        className="w-full sm:w-auto min-h-[44px] px-4 rounded-full bg-[var(--surface-container)] hover:bg-[var(--secondary-container)] hover:text-[var(--on-secondary-container)] text-[var(--on-surface)] text-xs sm:text-sm font-medium inline-flex items-center justify-between sm:justify-start gap-2 transition-colors m3-ease cursor-pointer"
      >
        <span className="inline-flex items-center gap-2">
          <ImageIcon className="w-4 h-4 text-[var(--primary)] shrink-0" aria-hidden="true" />
          <span>
            {expanded ? 'Hide screenshots' : `View screenshots (${validUrls.length})`}
          </span>
        </span>
        {expanded ? (
          <ChevronUp className="w-4 h-4 shrink-0" aria-hidden="true" />
        ) : (
          <ChevronDown className="w-4 h-4 shrink-0" aria-hidden="true" />
        )}
      </button>

      {expanded && (
        <div
          className="mt-3 flex gap-3 overflow-x-auto pb-2 snap-x snap-mandatory sm:grid sm:grid-cols-3 sm:overflow-visible"
          aria-label={`${appName} screenshots`}
        >
          {validUrls.map((url, idx) => (
            <button
              key={url}
              type="button"
              onClick={() => setLightboxIdx(idx)}
              aria-label={`Open ${appName} screenshot ${idx + 1} full screen`}
              className="snap-start shrink-0 w-[160px] sm:w-auto aspect-[9/16] max-h-[300px] rounded-2xl overflow-hidden bg-[var(--surface-container-highest)] border border-[var(--outline-variant)]/50 hover:border-[var(--primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)] transition-colors cursor-zoom-in"
            >
              <img
                src={url}
                alt={`${appName} screenshot ${idx + 1}`}
                loading="lazy"
                referrerPolicy="no-referrer"
                onError={() => markBroken(url)}
                className="w-full h-full object-cover object-top"
              />
            </button>
          ))}
        </div>
      )}

      {activeLightboxUrl && lightboxIdx !== null && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`${appName} screenshot viewer`}
          onClick={() => setLightboxIdx(null)}
          className="fixed inset-0 z-50 bg-black/90 flex items-center justify-center p-4 pt-[calc(1rem+env(safe-area-inset-top))] pb-[calc(1rem+env(safe-area-inset-bottom))]"
        >
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setLightboxIdx(null);
            }}
            aria-label="Close screenshot viewer"
            className="absolute top-[calc(1rem+env(safe-area-inset-top))] right-4 min-h-[44px] min-w-[44px] rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>

          {validUrls.length > 1 && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setLightboxIdx((lightboxIdx - 1 + validUrls.length) % validUrls.length);
              }}
              aria-label="Previous screenshot"
              className="absolute left-3 sm:left-6 top-1/2 -translate-y-1/2 min-h-[44px] min-w-[44px] rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center cursor-pointer"
            >
              <ChevronLeft className="w-6 h-6" />
            </button>
          )}

          <img
            src={activeLightboxUrl}
            alt={`${appName} screenshot ${lightboxIdx + 1}`}
            referrerPolicy="no-referrer"
            onClick={(e) => e.stopPropagation()}
            className="max-h-[82vh] max-w-[90vw] rounded-2xl object-contain shadow-2xl"
          />

          {validUrls.length > 1 && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setLightboxIdx((lightboxIdx + 1) % validUrls.length);
              }}
              aria-label="Next screenshot"
              className="absolute right-3 sm:right-6 top-1/2 -translate-y-1/2 min-h-[44px] min-w-[44px] rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center cursor-pointer"
            >
              <ChevronRight className="w-6 h-6" />
            </button>
          )}

          <p className="absolute bottom-[calc(1rem+env(safe-area-inset-bottom))] left-1/2 -translate-x-1/2 text-xs font-medium text-white/85 tabular-nums">
            {lightboxIdx + 1} / {validUrls.length}
          </p>
        </div>
      )}
    </div>
  );
}
