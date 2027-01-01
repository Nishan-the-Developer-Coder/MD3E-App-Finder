import { useState } from 'react';
import { ArrowLeft, ArrowRight, Check, ChevronDown, Search } from 'lucide-react';
import {
  ANDROID_VERSION_OPTIONS,
  MATERIAL_TYPE_OPTIONS,
  formatLicenseModeShort,
  formatMaterialTypeLabel,
  formatMinAndroidLabel,
  type LicenseMode,
  type ResearchQuery,
} from '../types.ts';

interface FilterFormProps {
  query: ResearchQuery;
  onChange: (next: ResearchQuery) => void;
  onSubmit: () => void;
  isLoading: boolean;
  compact?: boolean;
  personalizationNote?: string;
}

type FormStep = 1 | 2 | 3;

const STEPS: Array<{ id: FormStep; label: string }> = [
  { id: 1, label: 'Category' },
  { id: 2, label: 'Filters' },
  { id: 3, label: 'Extra features' },
];

const SUGGESTED_CATEGORIES = [
  'Weather',
  'Clock',
  'File Manager',
  'Music Player',
  'Package Manager',
  'Gallery',
  'Notes',
  'Browser',
  'Calendar',
  'Launcher',
];

const QUICK_ANDROID_SDKS = [0, 26, 28, 29, 30, 31];

const FEATURE_SUGGESTIONS = [
  'Shizuku support',
  'Home-screen widgets',
  'Direct APK download',
  'Offline-first',
  'Backup & restore',
  'No trackers',
  'Tablet / foldable UI',
  'Themed icon',
];

export function FilterForm({
  query,
  onChange,
  onSubmit,
  isLoading,
  compact = false,
  personalizationNote,
}: FilterFormProps) {
  const [step, setStep] = useState<FormStep>(1);

  const hasCategory = query.category.trim().length > 0;

  const handleAppendFeature = (feature: string) => {
    const current = query.mustHaveFeatures.trim();
    if (current.toLowerCase().includes(feature.toLowerCase())) return;
    onChange({
      ...query,
      mustHaveFeatures: current ? `${current}, ${feature}` : feature,
    });
  };

  const canJumpTo = (target: FormStep): boolean => {
    if (target === 1) return true;
    return hasCategory;
  };

  const handleNext = () => {
    if (step === 1) {
      if (!hasCategory) return;
      setStep(2);
    } else if (step === 2) {
      setStep(3);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isLoading) return;
    if (step === 1) {
      if (hasCategory) setStep(2);
      return;
    }
    if (step === 2) {
      setStep(3);
      return;
    }
    if (!hasCategory) {
      setStep(1);
      return;
    }
    onSubmit();
  };

  const licenseLabel = formatLicenseModeShort(query.licenseMode);

  return (
    <form
      onSubmit={handleSubmit}
      className={`rounded-[24px] sm:rounded-[28px] bg-[var(--surface-container-low)] border border-[var(--outline-variant)]/50 ${
        compact ? 'p-4 sm:p-6' : 'p-4 sm:p-8'
      }`}
    >
      {personalizationNote && (
        <p className="mb-4 text-xs text-[var(--on-secondary-container)] bg-[var(--secondary-container)]/55 rounded-2xl px-3.5 py-2 leading-snug">
          <span className="font-semibold">Personalized for you:</span> {personalizationNote}
        </p>
      )}
      {/* 3-Step Guided Stepper: Category → Filters → Extra features */}
      <nav aria-label="Search steps" className="mb-6">
        <ol className="grid grid-cols-3 gap-2">
          {STEPS.map((s) => {
            const active = step === s.id;
            const completed = step > s.id || (s.id === 1 && hasCategory && step !== 1);
            const reachable = canJumpTo(s.id);
            return (
              <li key={s.id}>
                <button
                  type="button"
                  disabled={!reachable}
                  onClick={() => reachable && setStep(s.id)}
                  aria-current={active ? 'step' : undefined}
                  className={`w-full min-h-[44px] px-2 sm:px-3 py-2 rounded-2xl flex items-center justify-center gap-1.5 sm:gap-2 text-xs sm:text-sm font-medium transition-colors m3-ease ${
                    active
                      ? 'bg-[var(--primary-container)] text-[var(--on-primary-container)] font-semibold'
                      : completed
                      ? 'bg-[var(--secondary-container)]/70 text-[var(--on-secondary-container)] cursor-pointer hover:bg-[var(--secondary-container)]'
                      : reachable
                      ? 'bg-[var(--surface-container)] text-[var(--on-surface-variant)] cursor-pointer hover:text-[var(--on-surface)]'
                      : 'bg-[var(--surface-container)]/60 text-[var(--outline)] cursor-not-allowed'
                  }`}
                >
                  <span
                    className={`w-5 h-5 rounded-full flex items-center justify-center text-[11px] font-bold shrink-0 tabular-nums ${
                      active
                        ? 'bg-[var(--primary)] text-[var(--on-primary)]'
                        : completed
                        ? 'bg-[var(--on-secondary-container)]/15 text-[var(--on-secondary-container)]'
                        : 'bg-[var(--surface-container-high)] text-[var(--on-surface-variant)]'
                    }`}
                  >
                    {completed && !active ? (
                      <Check className="w-3 h-3" strokeWidth={3} aria-hidden="true" />
                    ) : (
                      s.id
                    )}
                  </span>
                  <span className="truncate">{s.label}</span>
                </button>
              </li>
            );
          })}
        </ol>
      </nav>

      {/* STEP 1: Category */}
      {step === 1 && (
        <div>
          <label
            htmlFor="app-category-input"
            className="block text-base sm:text-lg font-bold text-[var(--on-surface)] tracking-tight"
          >
            What kind of Android app are you looking for?
          </label>
          <p className="mt-1 text-xs sm:text-sm text-[var(--on-surface-variant)]">
            Enter a category first — we will search Google Search, GitHub, F-Droid, IzzyOnDroid, and Google Play.
          </p>
          <div className="mt-4 relative">
            <Search
              className="w-5 h-5 text-[var(--on-surface-variant)] absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              id="app-category-input"
              type="text"
              required
              autoFocus
              value={query.category}
              onChange={(e) => onChange({ ...query, category: e.target.value })}
              placeholder="e.g., Weather, File Manager, Music Player"
              className="w-full min-h-[54px] pl-12 pr-4 rounded-2xl bg-[var(--surface-container-lowest)] text-[var(--on-surface)] placeholder:text-[var(--outline)] border border-[var(--outline-variant)]/70 focus:border-[var(--primary)] focus:outline-none focus:ring-2 focus:ring-[var(--primary)]/25 text-base transition-colors m3-ease"
            />
          </div>

          <div className="mt-3.5 flex flex-wrap gap-2" role="group" aria-label="Popular categories">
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

          <div className="mt-7 flex items-center justify-end">
            <button
              type="button"
              disabled={!hasCategory}
              onClick={handleNext}
              className="w-full sm:w-auto min-h-[52px] px-7 rounded-full bg-[var(--primary)] text-[var(--on-primary)] hover:bg-[var(--primary-hover)] disabled:opacity-50 disabled:cursor-not-allowed font-semibold text-sm sm:text-base inline-flex items-center justify-center gap-2 transition-all m3-ease active:scale-[0.99] cursor-pointer"
            >
              <span>Next: Filters</span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {/* STEP 2: Filters */}
      {step === 2 && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base sm:text-lg font-bold text-[var(--on-surface)] tracking-tight">
                Choose your filters
              </h2>
              <p className="mt-0.5 text-xs text-[var(--on-surface-variant)]">
                Searching for{' '}
                <button
                  type="button"
                  onClick={() => setStep(1)}
                  className="font-semibold text-[var(--primary)] hover:underline cursor-pointer"
                >
                  {query.category}
                </button>
              </p>
            </div>
          </div>

          {/* Material Design Type Selector */}
          <div>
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
          <div>
            <span className="block text-sm font-semibold text-[var(--on-surface)]">
              License preference
            </span>
            <div
              className="mt-2.5 grid grid-cols-1 sm:grid-cols-3 gap-2 p-1.5 rounded-2xl bg-[var(--surface-container-high)]"
              role="radiogroup"
              aria-label="License preference"
            >
              {(
                [
                  {
                    value: 'strict-foss' as LicenseMode,
                    title: 'Strict FOSS only',
                    desc: 'OSI/FSF & F-Droid approved licenses only',
                  },
                  {
                    value: 'include-source-available' as LicenseMode,
                    title: 'FOSS + Source-Available',
                    desc: 'Public GitHub/GitLab repos incl. CC BY-NC & custom',
                  },
                  {
                    value: 'include-free-non-foss' as LicenseMode,
                    title: 'Include free non-FOSS',
                    desc: 'Also allow free Play Store apps with no ads/trackers',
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
          <div>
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

          <div className="pt-2 flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-between gap-2.5">
            <button
              type="button"
              onClick={() => setStep(1)}
              className="min-h-[48px] px-5 rounded-full bg-[var(--surface-container-high)] text-[var(--on-surface)] hover:bg-[var(--surface-container-highest)] text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" aria-hidden="true" />
              <span>Back</span>
            </button>
            <button
              type="button"
              onClick={handleNext}
              className="min-h-[52px] px-7 rounded-full bg-[var(--primary)] text-[var(--on-primary)] hover:bg-[var(--primary-hover)] font-semibold text-sm sm:text-base inline-flex items-center justify-center gap-2 transition-all m3-ease active:scale-[0.99] cursor-pointer"
            >
              <span>Next: Extra features</span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {/* STEP 3: Extra features */}
      {step === 3 && (
        <div className="space-y-5">
          <div>
            <h2 className="text-base sm:text-lg font-bold text-[var(--on-surface)] tracking-tight">
              Any extra features you want?
            </h2>
            <p className="mt-1 text-xs sm:text-sm text-[var(--on-surface-variant)]">
              Optional — add must-have features or leave blank to find the best overall apps.
            </p>
          </div>

          {/* Compact summary of previous choices */}
          <div className="rounded-2xl bg-[var(--surface-container)] px-4 py-3 text-xs text-[var(--on-surface-variant)] flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="font-semibold text-[var(--on-surface)]">{query.category}</span>
            <span aria-hidden="true">·</span>
            <span>{formatMaterialTypeLabel(query.materialType)}</span>
            <span aria-hidden="true">·</span>
            <span>{licenseLabel}</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">{formatMinAndroidLabel(query.minAndroidSdk)}</span>
          </div>

          <div>
            <label htmlFor="must-have-input" className="sr-only">
              Extra or must-have features (optional)
            </label>
            <input
              id="must-have-input"
              type="text"
              autoFocus
              value={query.mustHaveFeatures}
              onChange={(e) => onChange({ ...query, mustHaveFeatures: e.target.value })}
              placeholder="e.g., Shizuku support, home-screen widgets, offline-first"
              className="w-full min-h-[52px] px-4 rounded-2xl bg-[var(--surface-container-lowest)] text-[var(--on-surface)] placeholder:text-[var(--outline)] border border-[var(--outline-variant)]/70 focus:border-[var(--primary)] focus:outline-none focus:ring-2 focus:ring-[var(--primary)]/25 text-base transition-colors m3-ease"
            />
            <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Add feature requirement">
              {FEATURE_SUGGESTIONS.map((feat) => {
                const alreadyAdded = query.mustHaveFeatures
                  .toLowerCase()
                  .includes(feat.toLowerCase());
                return (
                  <button
                    key={feat}
                    type="button"
                    onClick={() => handleAppendFeature(feat)}
                    className={`min-h-[40px] sm:min-h-[34px] px-3.5 rounded-full text-[13px] sm:text-xs font-medium whitespace-nowrap shrink-0 transition-colors m3-ease cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)] ${
                      alreadyAdded
                        ? 'bg-[var(--primary-container)] text-[var(--on-primary-container)] font-semibold'
                        : 'bg-[var(--surface-container-high)] text-[var(--on-surface-variant)] hover:bg-[var(--secondary-container)] hover:text-[var(--on-secondary-container)]'
                    }`}
                  >
                    {alreadyAdded ? `✓ ${feat}` : `+ ${feat}`}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="pt-2 flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-between gap-2.5">
            <button
              type="button"
              onClick={() => setStep(2)}
              className="min-h-[48px] px-5 rounded-full bg-[var(--surface-container-high)] text-[var(--on-surface)] hover:bg-[var(--surface-container-highest)] text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" aria-hidden="true" />
              <span>Back</span>
            </button>
            <button
              type="submit"
              disabled={!hasCategory || isLoading}
              className="min-h-[52px] px-8 rounded-full bg-[var(--primary)] text-[var(--on-primary)] hover:bg-[var(--primary-hover)] disabled:opacity-50 disabled:cursor-not-allowed font-semibold text-sm sm:text-base inline-flex items-center justify-center gap-2 transition-all m3-ease active:scale-[0.99] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)]"
            >
              <Search className="w-4 h-4" aria-hidden="true" />
              <span>{isLoading ? 'Researching…' : 'Find Apps'}</span>
            </button>
          </div>
        </div>
      )}
    </form>
  );
}
