import { ArrowRight, ChevronDown, Search } from 'lucide-react';
import {
  ANDROID_VERSION_OPTIONS,
  MATERIAL_TYPE_OPTIONS,
  type LicenseMode,
  type ResearchQuery,
} from '../types.ts';

interface FilterFormProps {
  query: ResearchQuery;
  onChange: (next: ResearchQuery) => void;
  onSubmit: () => void;
  isLoading: boolean;
  compact?: boolean;
}

const SUGGESTED_CATEGORIES = [
  'Weather',
  'Clock',
  'File Manager',
  'Music Player',
  'Package Manager',
  'Gallery',
  'Notes',
];

const QUICK_ANDROID_SDKS = [0, 26, 28, 29, 30, 31];

const FEATURE_SUGGESTIONS = [
  'Shizuku support',
  'Home-screen widgets',
  'Direct APK download',
  'Offline-first',
  'Backup & restore',
];

export function FilterForm({
  query,
  onChange,
  onSubmit,
  isLoading,
  compact = false,
}: FilterFormProps) {
  const handleAppendFeature = (feature: string) => {
    const current = query.mustHaveFeatures.trim();
    if (current.toLowerCase().includes(feature.toLowerCase())) return;
    onChange({
      ...query,
      mustHaveFeatures: current ? `${current}, ${feature}` : feature,
    });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!query.category.trim() || isLoading) return;
    onSubmit();
  };

  return (
    <form
      onSubmit={handleSubmit}
      className={`rounded-[24px] sm:rounded-[28px] bg-[var(--surface-container-low)] border border-[var(--outline-variant)]/50 ${
        compact ? 'p-4 sm:p-6' : 'p-4 sm:p-8'
      }`}
    >
      {/* Category Input */}
      <div>
        <label
          htmlFor="app-category-input"
          className="block text-sm font-semibold text-[var(--on-surface)]"
        >
          App category or field
        </label>
        <p className="mt-0.5 text-xs text-[var(--on-surface-variant)]">
          Enter any Android app category to research across GitHub, F-Droid, and IzzyOnDroid.
        </p>
        <div className="mt-3 relative">
          <Search
            className="w-5 h-5 text-[var(--on-surface-variant)] absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            id="app-category-input"
            type="text"
            required
            value={query.category}
            onChange={(e) => onChange({ ...query, category: e.target.value })}
            placeholder="e.g., Weather, File Manager, Music Player"
            className="w-full min-h-[52px] pl-12 pr-4 rounded-2xl bg-[var(--surface-container-lowest)] text-[var(--on-surface)] placeholder:text-[var(--outline)] border border-[var(--outline-variant)]/70 focus:border-[var(--primary)] focus:outline-none focus:ring-2 focus:ring-[var(--primary)]/25 text-base transition-colors m3-ease"
          />
        </div>

        {/* Quick-pick interactive category buttons */}
        <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Popular categories">
          {SUGGESTED_CATEGORIES.map((cat) => {
            const active = query.category.trim().toLowerCase() === cat.toLowerCase();
            return (
              <button
                key={cat}
                type="button"
                onClick={() => onChange({ ...query, category: cat })}
                className={`min-h-[40px] sm:min-h-[36px] px-3.5 rounded-full text-[13px] sm:text-xs font-medium whitespace-nowrap shrink-0 transition-colors m3-ease cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)] ${
                  active
                    ? 'bg-[var(--primary-container)] text-[var(--on-primary-container)] font-semibold'
                    : 'bg-[var(--surface-container-high)] text-[var(--on-surface-variant)] hover:bg-[var(--secondary-container)] hover:text-[var(--on-secondary-container)]'
                }`}
              >
                {cat}
              </button>
            );
          })}
        </div>
      </div>

      {/* Material Design Type Selector */}
      <div className="mt-7 pt-6 border-t border-[var(--outline-variant)]/40">
        <span className="block text-sm font-semibold text-[var(--on-surface)]">
          Material Design type
        </span>
        <p className="mt-0.5 text-xs text-[var(--on-surface-variant)]">
          Focus on Material You palettes, standard Material 3, or Material 3 Expressive components.
        </p>
        <div
          className="mt-2.5 grid grid-cols-1 sm:grid-cols-2 gap-2 p-1.5 rounded-2xl bg-[var(--surface-container-high)]"
          role="radiogroup"
          aria-label="Material Design type"
        >
          {MATERIAL_TYPE_OPTIONS.map((opt) => {
            const selected = query.materialType === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => onChange({ ...query, materialType: opt.value })}
                className={`min-h-[54px] px-4 py-2.5 rounded-xl text-left transition-all m3-ease cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)] ${
                  selected
                    ? 'bg-[var(--surface-container-lowest)] text-[var(--on-surface)] shadow-sm'
                    : 'text-[var(--on-surface-variant)] hover:text-[var(--on-surface)]'
                }`}
              >
                <span className="block text-sm font-semibold leading-snug">
                  {opt.title}
                </span>
                <span className="block mt-0.5 text-xs text-[var(--on-surface-variant)] leading-snug">
                  {opt.desc}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* License Preference Segmented Control */}
      <div className="mt-6">
        <span className="block text-sm font-semibold text-[var(--on-surface)]">
          License preference
        </span>
        <div
          className="mt-2.5 grid grid-cols-1 sm:grid-cols-2 gap-2 p-1.5 rounded-2xl bg-[var(--surface-container-high)]"
          role="radiogroup"
          aria-label="License preference"
        >
          {(
            [
              {
                value: 'strict-foss' as LicenseMode,
                title: 'Strict FOSS only',
                desc: 'Public code on GitHub, GitLab, or F-Droid',
              },
              {
                value: 'include-free-non-foss' as LicenseMode,
                title: 'Include free non-FOSS',
                desc: 'Closed-source allowed if 100% free, zero ads & trackers',
              },
            ] as const
          ).map((opt) => {
            const selected = query.licenseMode === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => onChange({ ...query, licenseMode: opt.value })}
                className={`min-h-[56px] px-4 py-3 rounded-xl text-left transition-all m3-ease cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)] ${
                  selected
                    ? 'bg-[var(--surface-container-lowest)] text-[var(--on-surface)] shadow-sm'
                    : 'text-[var(--on-surface-variant)] hover:text-[var(--on-surface)]'
                }`}
              >
                <span className="block text-sm font-semibold leading-snug">
                  {opt.title}
                </span>
                <span className="block mt-0.5 text-xs text-[var(--on-surface-variant)] leading-snug">
                  {opt.desc}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Minimum Android Version Selector */}
      <div className="mt-6">
        <label
          htmlFor="min-android-select"
          className="block text-sm font-semibold text-[var(--on-surface)]"
        >
          Minimum Android version
        </label>
        <p className="mt-0.5 text-xs text-[var(--on-surface-variant)]">
          Filter to apps that run on your Android version or older (app minSdk ≤ selected API).
        </p>

        <div className="mt-2.5 relative">
          <select
            id="min-android-select"
            value={query.minAndroidSdk}
            onChange={(e) => onChange({ ...query, minAndroidSdk: Number(e.target.value) })}
            className="w-full min-h-[48px] pl-4 pr-10 rounded-2xl bg-[var(--surface-container-lowest)] text-[var(--on-surface)] border border-[var(--outline-variant)]/70 focus:border-[var(--primary)] focus:outline-none focus:ring-2 focus:ring-[var(--primary)]/25 text-base font-medium appearance-none transition-colors m3-ease cursor-pointer"
          >
            {ANDROID_VERSION_OPTIONS.map((opt) => (
              <option key={opt.sdk} value={opt.sdk}>
                {opt.label}
              </option>
            ))}
          </select>
          <ChevronDown
            className="w-4 h-4 text-[var(--on-surface-variant)] absolute right-4 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
        </div>

        <div className="mt-2.5 flex flex-wrap gap-2" role="group" aria-label="Quick Android version picks">
          {QUICK_ANDROID_SDKS.map((sdk) => {
            const opt = ANDROID_VERSION_OPTIONS.find((o) => o.sdk === sdk);
            if (!opt) return null;
            const active = query.minAndroidSdk === sdk;
            return (
              <button
                key={sdk}
                type="button"
                onClick={() => onChange({ ...query, minAndroidSdk: sdk })}
                className={`min-h-[40px] sm:min-h-[34px] px-3.5 rounded-full text-[13px] sm:text-xs font-medium whitespace-nowrap shrink-0 transition-colors m3-ease cursor-pointer tabular-nums ${
                  active
                    ? 'bg-[var(--primary-container)] text-[var(--on-primary-container)] font-semibold'
                    : 'bg-[var(--surface-container-high)] text-[var(--on-surface-variant)] hover:bg-[var(--secondary-container)] hover:text-[var(--on-secondary-container)]'
                }`}
              >
                {opt.sdk === 0 ? 'Any' : `Android ${opt.shortLabel}`}
              </button>
            );
          })}
        </div>
      </div>

      {/* Must-Have Features */}
      <div className="mt-6 pt-6 border-t border-[var(--outline-variant)]/40">
        <label
          htmlFor="must-have-input"
          className="block text-sm font-semibold text-[var(--on-surface)]"
        >
          Must-have features{' '}
          <span className="font-normal text-[var(--on-surface-variant)]">(optional)</span>
        </label>
        <input
          id="must-have-input"
          type="text"
          value={query.mustHaveFeatures}
          onChange={(e) => onChange({ ...query, mustHaveFeatures: e.target.value })}
          placeholder="e.g., Shizuku support, home-screen widgets, direct APK download"
          className="mt-2.5 w-full min-h-[48px] px-4 rounded-2xl bg-[var(--surface-container-lowest)] text-[var(--on-surface)] placeholder:text-[var(--outline)] border border-[var(--outline-variant)]/70 focus:border-[var(--primary)] focus:outline-none focus:ring-2 focus:ring-[var(--primary)]/25 text-base transition-colors m3-ease"
        />
        <div className="mt-2.5 flex flex-wrap gap-2" role="group" aria-label="Add feature requirement">
          {FEATURE_SUGGESTIONS.map((feat) => (
            <button
              key={feat}
              type="button"
              onClick={() => handleAppendFeature(feat)}
              className="min-h-[40px] sm:min-h-[34px] px-3.5 rounded-full text-[13px] sm:text-xs font-medium bg-[var(--surface-container-high)] text-[var(--on-surface-variant)] hover:bg-[var(--secondary-container)] hover:text-[var(--on-secondary-container)] whitespace-nowrap shrink-0 transition-colors m3-ease cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)]"
            >
              + {feat}
            </button>
          ))}
        </div>
      </div>

      {/* Submit CTA */}
      <div className="mt-7">
        <button
          type="submit"
          disabled={!query.category.trim() || isLoading}
          className="w-full min-h-[52px] px-6 rounded-full bg-[var(--primary)] text-[var(--on-primary)] hover:bg-[var(--primary-hover)] disabled:opacity-50 disabled:cursor-not-allowed font-semibold text-sm sm:text-base flex items-center justify-center gap-2 transition-all m3-ease active:scale-[0.99] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)]"
        >
          <span>{isLoading ? 'Researching…' : 'Find Apps'}</span>
          <ArrowRight className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>
    </form>
  );
}
