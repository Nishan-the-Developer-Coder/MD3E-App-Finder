import type { AppRecommendation, MatcherPreferences, PriorityId, PriorityWeight } from '../types.ts';
import { hasDynamicColorSupport } from './exportMarkdown.ts';

export const PERSONALIZATION_STORAGE_KEY = 'md3e-personalization-v1';

export type SignalKey =
  | 'md3e'
  | 'dynamic-color'
  | 'compose'
  | 'older-android'
  | 'features'
  | 'foss'
  | 'direct-apk'
  | 'active'
  | 'widgets'
  | 'offline-light'
  | 'privacy';

export interface ReorderReasonOption {
  id: string;
  label: string;
  signal: SignalKey;
  delta: number;
}

export const UP_REASON_OPTIONS: ReorderReasonOption[] = [
  { id: 'up-md3e', label: 'Better Material 3 / Expressive', signal: 'md3e', delta: 6 },
  { id: 'up-monet', label: 'Dynamic Color (Monet)', signal: 'dynamic-color', delta: 6 },
  { id: 'up-compose', label: 'Jetpack Compose polish', signal: 'compose', delta: 5 },
  { id: 'up-android', label: 'Runs on older Android', signal: 'older-android', delta: 6 },
  { id: 'up-features', label: 'More useful features', signal: 'features', delta: 5 },
  { id: 'up-foss', label: 'Open-source (FOSS)', signal: 'foss', delta: 6 },
  { id: 'up-apk', label: 'Direct APK / F-Droid', signal: 'direct-apk', delta: 5 },
  { id: 'up-active', label: 'Actively updated', signal: 'active', delta: 5 },
  { id: 'up-widgets', label: 'Home-screen widgets', signal: 'widgets', delta: 5 },
  { id: 'up-offline', label: 'Lightweight / offline', signal: 'offline-light', delta: 5 },
  { id: 'up-privacy', label: 'Better privacy / no ads', signal: 'privacy', delta: 6 },
];

export const DOWN_REASON_OPTIONS: ReorderReasonOption[] = [
  { id: 'dn-md3e', label: 'Weak Material 3 polish', signal: 'md3e', delta: 4 },
  { id: 'dn-monet', label: 'No Dynamic Color', signal: 'dynamic-color', delta: 4 },
  { id: 'dn-android', label: 'Needs newer Android', signal: 'older-android', delta: 5 },
  { id: 'dn-features', label: 'Missing key features', signal: 'features', delta: 4 },
  { id: 'dn-foss', label: 'Not open-source', signal: 'foss', delta: 5 },
  { id: 'dn-apk', label: 'Harder to install / no APK', signal: 'direct-apk', delta: 4 },
  { id: 'dn-active', label: 'Outdated updates', signal: 'active', delta: 5 },
  { id: 'dn-offline', label: 'Too heavy / bloated', signal: 'offline-light', delta: 4 },
  { id: 'dn-privacy', label: 'Ads / tracker concerns', signal: 'privacy', delta: 6 },
];

export interface ReorderFeedbackEntry {
  id: string;
  timestamp: string;
  appName: string;
  direction: 'up' | 'down';
  fromRank: number;
  toRank: number;
  reasons: string[];
  note: string;
}

export interface PersonalizationProfile {
  signalWeights: Partial<Record<SignalKey, number>>;
  preferredTerms: string[];
  avoidTerms: string[];
  appAdjustments: Record<string, number>;
  feedbackLog: ReorderFeedbackEntry[];
}

export interface PersonalizationPayload {
  signalWeights: Partial<Record<SignalKey, number>>;
  preferredTerms: string[];
  avoidTerms: string[];
  appAdjustments: Record<string, number>;
}

const SIGNAL_LABELS: Record<SignalKey, string> = {
  md3e: 'Material 3 Expressive',
  'dynamic-color': 'Dynamic Color',
  compose: 'Jetpack Compose',
  'older-android': 'Older Android support',
  features: 'Feature depth',
  foss: 'FOSS licensing',
  'direct-apk': 'Direct APK / F-Droid',
  active: 'Active updates',
  widgets: 'Widgets',
  'offline-light': 'Offline / lightweight',
  privacy: 'Privacy / zero ads',
};

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'have', 'more', 'less', 'very',
  'just', 'like', 'love', 'hate', 'good', 'better', 'best', 'worse', 'looks', 'feels',
  'want', 'need', 'prefer', 'avoid', 'app', 'apps', 'very', 'much', 'really', 'too', 'not',
  'has', 'its', 'but', 'than', 'nice', 'great', 'clean', 'way', 'bit', 'use', 'using',
]);

export function emptyPersonalizationProfile(): PersonalizationProfile {
  return {
    signalWeights: {},
    preferredTerms: [],
    avoidTerms: [],
    appAdjustments: {},
    feedbackLog: [],
  };
}

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

function appNormKey(app: AppRecommendation): string {
  return (app.packageName || app.name).toLowerCase().trim().slice(0, 120);
}

export function loadPersonalization(): PersonalizationProfile {
  try {
    const raw = localStorage.getItem(PERSONALIZATION_STORAGE_KEY);
    if (!raw) return emptyPersonalizationProfile();
    const parsed = JSON.parse(raw) as Partial<PersonalizationProfile>;
    return {
      signalWeights:
        parsed.signalWeights && typeof parsed.signalWeights === 'object'
          ? parsed.signalWeights
          : {},
      preferredTerms: Array.isArray(parsed.preferredTerms)
        ? parsed.preferredTerms.filter((s): s is string => typeof s === 'string').slice(0, 16)
        : [],
      avoidTerms: Array.isArray(parsed.avoidTerms)
        ? parsed.avoidTerms.filter((s): s is string => typeof s === 'string').slice(0, 16)
        : [],
      appAdjustments:
        parsed.appAdjustments && typeof parsed.appAdjustments === 'object'
          ? parsed.appAdjustments
          : {},
      feedbackLog: Array.isArray(parsed.feedbackLog) ? parsed.feedbackLog.slice(0, 25) : [],
    };
  } catch {
    return emptyPersonalizationProfile();
  }
}

export function savePersonalization(profile: PersonalizationProfile): void {
  try {
    localStorage.setItem(PERSONALIZATION_STORAGE_KEY, JSON.stringify(profile));
  } catch {
    // Ignore quota errors
  }
}

export function hasActivePersonalization(profile: PersonalizationProfile): boolean {
  return (
    Object.values(profile.signalWeights).some((v) => typeof v === 'number' && Math.abs(v) > 0) ||
    profile.preferredTerms.length > 0 ||
    profile.avoidTerms.length > 0 ||
    Object.keys(profile.appAdjustments).length > 0
  );
}

export function toPersonalizationPayload(
  profile: PersonalizationProfile
): PersonalizationPayload | undefined {
  if (!hasActivePersonalization(profile)) return undefined;
  return {
    signalWeights: profile.signalWeights,
    preferredTerms: profile.preferredTerms.slice(0, 16),
    avoidTerms: profile.avoidTerms.slice(0, 16),
    appAdjustments: profile.appAdjustments,
  };
}

function appSignals(app: AppRecommendation): Record<SignalKey, boolean> {
  const blob = [
    app.name,
    app.summary,
    app.md3eHighlightNote,
    ...app.md3eElements,
    ...app.features,
    ...app.pros,
  ]
    .join(' ')
    .toLowerCase();
  const yearMatch = app.lastUpdated.match(/(20\d{2})/);
  const year = yearMatch ? Number(yearMatch[1]) : 0;
  const currentYear = new Date().getFullYear();

  return {
    md3e: /expressive|md3e|wavy|floating toolbar|button group/.test(blob),
    'dynamic-color': hasDynamicColorSupport(app),
    compose: app.usesJetpackCompose,
    'older-android': app.minSdk > 0 && app.minSdk <= 30,
    features: app.features.length >= 5,
    foss: app.isOpenSource || app.licenseType === 'FOSS',
    'direct-apk': app.downloadLinks.some((l) => /direct apk|f-droid/i.test(l.label)),
    active: year >= currentYear - 1,
    widgets: /\bwidget|glance\b/.test(blob),
    'offline-light': /offline|lightweight|minimal|fast|local[\s-]*first/.test(blob),
    privacy:
      (app.isOpenSource && app.zeroAdsZeroTrackers) ||
      /no ads|zero ads|ad[- ]free|no tracker|zero tracker|privacy/.test(blob),
  };
}

function extractNoteTerms(note: string): string[] {
  const tokens = note
    .toLowerCase()
    .split(/[^a-z0-9-]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 3 && t.length <= 24 && !STOP_WORDS.has(t));
  return Array.from(new Set(tokens)).slice(0, 4);
}

export function recordReorderFeedback(
  profile: PersonalizationProfile,
  input: {
    movedApp: AppRecommendation;
    bypassedApps: AppRecommendation[];
    fromRank: number;
    toRank: number;
    reasonIds: string[];
    note: string;
  }
): PersonalizationProfile {
  const direction: 'up' | 'down' = input.toRank < input.fromRank ? 'up' : 'down';
  const nextWeights: Partial<Record<SignalKey, number>> = { ...profile.signalWeights };
  const nextAdjustments: Record<string, number> = { ...profile.appAdjustments };
  const preferred = new Set(profile.preferredTerms);
  const avoid = new Set(profile.avoidTerms);

  const key = appNormKey(input.movedApp);
  const prevAppAdj = nextAdjustments[key] ?? 0;
  const rankJump = Math.max(1, Math.abs(input.fromRank - input.toRank));
  nextAdjustments[key] = clamp(
    prevAppAdj + (direction === 'up' ? 6 + rankJump * 2 : -(6 + rankJump * 2)),
    -25,
    25
  );

  // Trim appAdjustments to keep localStorage compact
  const adjEntries = Object.entries(nextAdjustments);
  if (adjEntries.length > 40) {
    adjEntries.sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]));
    for (const [oldKey] of adjEntries.slice(40)) {
      delete nextAdjustments[oldKey];
    }
  }

  const catalog = direction === 'up' ? UP_REASON_OPTIONS : DOWN_REASON_OPTIONS;
  const chosenReasons: string[] = [];

  for (const id of input.reasonIds) {
    const opt = catalog.find((o) => o.id === id);
    if (!opt) continue;
    chosenReasons.push(opt.label);
    const cur = nextWeights[opt.signal] ?? 0;
    nextWeights[opt.signal] = clamp(cur + opt.delta, -24, 24);
  }

  // Subtle implicit learning comparing moved app signals against bypassed apps
  const movedSig = appSignals(input.movedApp);
  if (input.bypassedApps.length > 0 && chosenReasons.length === 0) {
    for (const bypassed of input.bypassedApps.slice(0, 3)) {
      const otherSig = appSignals(bypassed);
      for (const sig of Object.keys(movedSig) as SignalKey[]) {
        if (movedSig[sig] && !otherSig[sig]) {
          const cur = nextWeights[sig] ?? 0;
          nextWeights[sig] = clamp(cur + (direction === 'up' ? 2 : -2), -24, 24);
        } else if (!movedSig[sig] && otherSig[sig]) {
          const cur = nextWeights[sig] ?? 0;
          nextWeights[sig] = clamp(cur + (direction === 'up' ? -1 : 1), -24, 24);
        }
      }
    }
  }

  // Extract keywords from optional "Why?" text note
  const noteClean = input.note.trim().slice(0, 180);
  if (noteClean) {
    const terms = extractNoteTerms(noteClean);
    for (const t of terms) {
      if (direction === 'up') {
        preferred.add(t);
        avoid.delete(t);
      } else {
        avoid.add(t);
        preferred.delete(t);
      }
    }
  }

  const entry: ReorderFeedbackEntry = {
    id: `fb-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    timestamp: new Date().toISOString(),
    appName: input.movedApp.name,
    direction,
    fromRank: input.fromRank,
    toRank: input.toRank,
    reasons: chosenReasons,
    note: noteClean,
  };

  return {
    signalWeights: nextWeights,
    preferredTerms: Array.from(preferred).slice(-16),
    avoidTerms: Array.from(avoid).slice(-16),
    appAdjustments: nextAdjustments,
    feedbackLog: [entry, ...profile.feedbackLog].slice(0, 25),
  };
}

/**
 * Mirrors strong learned weights into the existing Firestore-synced MatcherPreferences
 * so personalization automatically carries across signed-in devices.
 */
export function syncLearnedSignalsToMatcherPrefs(
  profile: PersonalizationProfile,
  currentPrefs: MatcherPreferences
): MatcherPreferences {
  const signalToPriority: Partial<Record<SignalKey, PriorityId>> = {
    md3e: 'md3e',
    'dynamic-color': 'dynamic-color',
    'older-android': 'android-11',
    features: 'features',
    active: 'active',
    foss: 'foss',
    'direct-apk': 'direct-apk',
    widgets: 'widgets',
    'offline-light': 'offline-light',
    privacy: 'privacy',
  };

  const nextPriorities: Partial<Record<PriorityId, PriorityWeight>> = {
    ...currentPrefs.priorities,
  };

  for (const [sig, pId] of Object.entries(signalToPriority) as Array<[SignalKey, PriorityId]>) {
    const weight = profile.signalWeights[sig] ?? 0;
    if (weight >= 12) {
      nextPriorities[pId] = 'must';
    } else if (weight >= 5 && nextPriorities[pId] !== 'must') {
      nextPriorities[pId] = 'prefer';
    }
  }

  const existingKeywords = currentPrefs.customKeywords
    .split(/[,;]+/)
    .map((k) => k.trim())
    .filter(Boolean);
  const kwSet = new Set(existingKeywords.map((k) => k.toLowerCase()));
  const mergedKeywords = [...existingKeywords];
  for (const term of profile.preferredTerms.slice(-4)) {
    if (!kwSet.has(term.toLowerCase()) && mergedKeywords.length < 8) {
      mergedKeywords.push(term);
      kwSet.add(term.toLowerCase());
    }
  }

  return {
    ...currentPrefs,
    priorities: nextPriorities,
    customKeywords: mergedKeywords.join(', ').slice(0, 280),
  };
}

export function scoreAppPersonalization(
  app: AppRecommendation,
  profile: PersonalizationProfile
): number {
  let bonus = 0;
  const sig = appSignals(app);
  for (const [k, w] of Object.entries(profile.signalWeights) as Array<[SignalKey, number | undefined]>) {
    if (!w) continue;
    if (sig[k]) bonus += w;
  }

  const key = appNormKey(app);
  if (profile.appAdjustments[key]) {
    bonus += profile.appAdjustments[key];
  }

  const blob = [
    app.name,
    app.summary,
    ...app.md3eElements,
    ...app.features,
    ...app.pros,
  ]
    .join(' ')
    .toLowerCase();

  for (const term of profile.preferredTerms) {
    if (blob.includes(term.toLowerCase())) bonus += 6;
  }
  for (const term of profile.avoidTerms) {
    if (blob.includes(term.toLowerCase())) bonus -= 6;
  }

  return bonus;
}

export function applyPersonalizationToApps(
  apps: AppRecommendation[],
  profile: PersonalizationProfile
): AppRecommendation[] {
  if (!hasActivePersonalization(profile) || apps.length < 2) return apps;

  const ranked = apps.map((app, idx) => ({
    app,
    baseScore: (apps.length - idx) * 4,
    bonus: scoreAppPersonalization(app, profile),
  }));

  ranked.sort((a, b) => b.baseScore + b.bonus - (a.baseScore + a.bonus));

  return ranked.map((entry, idx) => ({
    ...entry.app,
    rank: idx + 1,
  }));
}

export function summarizePersonalization(profile: PersonalizationProfile): string {
  const topSignals = (Object.entries(profile.signalWeights) as Array<[SignalKey, number]>)
    .filter(([, w]) => w >= 3)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([k]) => SIGNAL_LABELS[k]);

  const parts: string[] = [];
  if (topSignals.length > 0) {
    parts.push(`Prioritizes ${topSignals.join(', ')}`);
  }
  if (profile.preferredTerms.length > 0) {
    parts.push(`boosts "${profile.preferredTerms.slice(-3).join('", "')}"`);
  }
  if (profile.avoidTerms.length > 0) {
    parts.push(`avoids "${profile.avoidTerms.slice(-2).join('", "')}"`);
  }
  if (parts.length === 0 && Object.keys(profile.appAdjustments).length > 0) {
    parts.push(`Learned from ${profile.feedbackLog.length || 1} ranking adjustment${profile.feedbackLog.length === 1 ? '' : 's'}`);
  }
  return parts.join(' · ');
}
