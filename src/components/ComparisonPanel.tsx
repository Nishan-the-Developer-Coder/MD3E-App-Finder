import { Check, ExternalLink, Minus, X } from 'lucide-react';
import type { AppRecommendation } from '../types.ts';
import { getAppSourceIdentity, getAppUniqueKey } from '../utils/appIdentity.ts';
import { getUniqueFeatures, hasDynamicColorSupport } from '../utils/exportMarkdown.ts';

interface ComparisonPanelProps {
  apps: AppRecommendation[];
  onRemoveApp: (app: AppRecommendation) => void;
  onClearAll: () => void;
  onClose: () => void;
}

function AppRowLabel({ app, index }: { app: AppRecommendation; index: number }) {
  const source = getAppSourceIdentity(app);
  return (
    <div className="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5 min-w-0">
      <span className="font-mono text-[11px] font-semibold text-[var(--primary)] tabular-nums shrink-0">
        #{index + 1}
      </span>
      <span className="text-xs font-semibold text-[var(--on-surface)] truncate">
        {app.name}
      </span>
      {source.displayTag && (
        <span className="text-[11px] font-mono text-[var(--on-surface-variant)] truncate max-w-full">
          {source.displayTag}
        </span>
      )}
    </div>
  );
}

export function ComparisonPanel({
  apps,
  onRemoveApp,
  onClearAll,
  onClose,
}: ComparisonPanelProps) {
  if (apps.length < 2) return null;

  return (
    <section
      id="comparison-panel"
      aria-label="App comparison"
      className="rounded-[24px] sm:rounded-[28px] bg-[var(--surface-container-low)] border border-[var(--outline-variant)]/60 p-4 sm:p-7"
    >
      <div className="flex items-start justify-between gap-4 pb-5 border-b border-[var(--outline-variant)]/40">
        <div>
          <p className="text-xs font-medium text-[var(--primary)]">Side-by-side comparison</p>
          <h2 className="mt-1 text-xl font-bold text-[var(--on-surface)] tracking-tight">
            Comparing {apps.length} apps
          </h2>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={onClearAll}
            className="min-h-[40px] px-3 rounded-full text-xs font-medium text-[var(--on-surface-variant)] hover:bg-[var(--surface-container-high)] hover:text-[var(--on-surface)] transition-colors m3-ease whitespace-nowrap cursor-pointer"
          >
            Clear
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close comparison"
            className="min-h-[44px] min-w-[44px] rounded-full flex items-center justify-center text-[var(--on-surface-variant)] hover:bg-[var(--surface-container-high)] hover:text-[var(--on-surface)] transition-colors m3-ease cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Selected App Quick Remove Row */}
      <div className="mt-4 flex flex-wrap gap-2">
        {apps.map((app, idx) => {
          const source = getAppSourceIdentity(app);
          return (
            <button
              key={getAppUniqueKey(app)}
              type="button"
              onClick={() => onRemoveApp(app)}
              className="min-h-[40px] sm:min-h-[36px] px-3.5 rounded-full bg-[var(--secondary-container)] text-[var(--on-secondary-container)] text-xs font-medium inline-flex items-center gap-1.5 hover:opacity-90 transition-opacity cursor-pointer max-w-full"
              title={`Remove ${app.name}${source.displayTag ? ` (${source.displayTag})` : ''} from comparison`}
            >
              <span className="font-mono text-[11px] font-bold tabular-nums opacity-75 shrink-0">
                #{idx + 1}
              </span>
              <span className="truncate">{app.name}</span>
              {source.displayTag && (
                <span className="font-mono text-[11px] opacity-75 truncate">
                  · {source.displayTag}
                </span>
              )}
              <X className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            </button>
          );
        })}
      </div>

      {/* Attribute-by-Attribute Mobile-Friendly Stack (zero horizontal scroll) */}
      <div className="mt-6 divide-y divide-[var(--outline-variant)]/40">
        {/* Source / Owner / Publisher */}
        <ComparisonRow title="Source owner / publisher">
          {apps.map((app, idx) => {
            const source = getAppSourceIdentity(app);
            return (
              <div
                key={getAppUniqueKey(app)}
                className="flex flex-col gap-0.5 py-2 sm:py-0 min-w-0"
              >
                <AppRowLabel app={app} index={idx} />
                <span className="text-sm font-semibold text-[var(--on-surface)] break-all">
                  {source.kind === 'oss-repo'
                    ? source.label
                    : app.developer || source.label || 'Unknown publisher'}
                </span>
                <span className="text-xs text-[var(--on-surface-variant)] font-mono break-all">
                  {source.kind === 'oss-repo'
                    ? app.developer && app.developer.toLowerCase() !== source.label.split('/')[0]?.toLowerCase()
                      ? `OSS repo · ${app.developer}${app.packageName ? ` · ${app.packageName}` : ''}`
                      : `OSS repo${app.packageName ? ` · ${app.packageName}` : ''}`
                    : source.kind === 'playstore'
                    ? `Play Store publisher${app.packageName ? ` · ${app.packageName}` : ''}`
                    : app.packageName || (source.kind === 'fdroid' ? 'F-Droid listing' : 'App listing')}
                </span>
              </div>
            );
          })}
        </ComparisonRow>

        {/* Minimum SDK & Android Version */}
        <ComparisonRow title="Minimum Android & SDK">
          {apps.map((app, idx) => {
            const android11Safe = app.minSdk > 0 && app.minSdk <= 30;
            return (
              <div
                key={getAppUniqueKey(app)}
                className="flex flex-col gap-0.5 py-2 sm:py-0 min-w-0"
              >
                <AppRowLabel app={app} index={idx} />
                <span className="text-sm font-semibold text-[var(--on-surface)] tabular-nums">
                  {app.minAndroidVersion}
                  {app.minSdk > 0 && (
                    <span className="ml-1.5 font-mono text-xs font-normal text-[var(--on-surface-variant)]">
                      API {app.minSdk}
                    </span>
                  )}
                </span>
                <span className="text-xs text-[var(--on-surface-variant)]">
                  {app.minSdk === 0
                    ? 'Verify release notes'
                    : android11Safe
                    ? 'Runs on Android 11 and older'
                    : 'Requires Android 12 or newer'}
                </span>
              </div>
            );
          })}
        </ComparisonRow>

        {/* License Type */}
        <ComparisonRow title="License type">
          {apps.map((app, idx) => (
            <div
              key={getAppUniqueKey(app)}
              className="flex flex-col gap-0.5 py-2 sm:py-0 min-w-0"
            >
              <AppRowLabel app={app} index={idx} />
              <span className="text-sm font-semibold text-[var(--on-surface)]">
                {app.licenseType}
              </span>
              <span className="text-xs text-[var(--on-surface-variant)]">
                {app.licenseName}
                {app.zeroAdsZeroTrackers ? ' · Zero ads & trackers' : ''}
              </span>
            </div>
          ))}
        </ComparisonRow>

        {/* Dynamic Color Support */}
        <ComparisonRow title="Dynamic color (Monet) & Compose">
          {apps.map((app, idx) => {
            const dynColor = hasDynamicColorSupport(app);
            return (
              <div
                key={getAppUniqueKey(app)}
                className="flex flex-col gap-1 py-2 sm:py-0 min-w-0"
              >
                <AppRowLabel app={app} index={idx} />
                <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--on-surface)]">
                  {dynColor ? (
                    <Check className="w-4 h-4 text-[var(--primary)] shrink-0" aria-hidden="true" />
                  ) : (
                    <Minus className="w-4 h-4 text-[var(--outline)] shrink-0" aria-hidden="true" />
                  )}
                  <span>{dynColor ? 'Dynamic color supported' : 'Not explicitly listed'}</span>
                </span>
                <span className="text-xs text-[var(--on-surface-variant)]">
                  {app.usesJetpackCompose ? 'Jetpack Compose UI' : 'Android Views / Hybrid UI'}
                </span>
              </div>
            );
          })}
        </ComparisonRow>

        {/* Key MD3E Elements */}
        <ComparisonRow title="Material 3 Expressive elements">
          {apps.map((app, idx) => (
            <div
              key={getAppUniqueKey(app)}
              className="flex flex-col gap-1 py-2 sm:py-0 min-w-0"
            >
              <AppRowLabel app={app} index={idx} />
              <p className="text-sm text-[var(--on-surface)] leading-relaxed">
                {app.md3eElements.join(' · ') || 'Material 3 styling'}
              </p>
            </div>
          ))}
        </ComparisonRow>

        {/* Unique Features */}
        <ComparisonRow title="Unique features among selected">
          {apps.map((app, idx) => {
            const unique = getUniqueFeatures(app, apps);
            const displayList = unique.length > 0 ? unique.slice(0, 5) : app.features.slice(0, 3);
            return (
              <div
                key={getAppUniqueKey(app)}
                className="flex flex-col gap-1.5 py-2 sm:py-0 min-w-0"
              >
                <AppRowLabel app={app} index={idx} />
                <ul className="space-y-1 text-sm text-[var(--on-surface)] leading-snug">
                  {displayList.map((feat) => (
                    <li key={feat} className="flex items-start gap-2">
                      <span
                        aria-hidden="true"
                        className="mt-2 w-1 h-1 rounded-full bg-[var(--primary)] shrink-0"
                      />
                      <span>{feat}</span>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </ComparisonRow>

        {/* Latest Release & Download */}
        <ComparisonRow title="Latest release & download">
          {apps.map((app, idx) => {
            const primaryLink = app.downloadLinks[0] || (app.repoUrl ? { label: 'Source', url: app.repoUrl } : null);
            return (
              <div
                key={getAppUniqueKey(app)}
                className="flex flex-col gap-1 py-2 sm:py-0 min-w-0"
              >
                <AppRowLabel app={app} index={idx} />
                <span className="text-sm text-[var(--on-surface)] tabular-nums">
                  {app.latestVersion}
                  <span className="text-[var(--on-surface-variant)]"> · {app.lastUpdated}</span>
                </span>
                {primaryLink && (
                  <a
                    href={primaryLink.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--primary)] hover:underline mt-0.5 w-fit"
                  >
                    <span>{primaryLink.label}</span>
                    <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                  </a>
                )}
              </div>
            );
          })}
        </ComparisonRow>
      </div>
    </section>
  );
}

function ComparisonRow({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="py-5 first:pt-2 last:pb-0">
      <h3 className="text-xs font-semibold text-[var(--on-surface-variant)] mb-3">
        {title}
      </h3>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-5 divide-y sm:divide-y-0 divide-[var(--outline-variant)]/30">
        {children}
      </div>
    </div>
  );
}
