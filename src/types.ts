export type LicenseMode = 'strict-foss' | 'include-source-available' | 'include-free-non-foss';
export type LicenseType = 'FOSS' | 'Source-Available' | 'Free Proprietary';
export type MaterialType = 'any' | 'material-you' | 'material-3' | 'material-3-expressive';

export interface ResearchQuery {
  category: string;
  licenseMode: LicenseMode;
  materialType: MaterialType;
  /** Maximum supported minSdk / API level for the user's device (0 = any Android version). */
  minAndroidSdk: number;
  mustHaveFeatures: string;
  /** Legacy field kept optional only for migrating old localStorage history items. */
  androidSupport?: 'strict-api-30' | 'any';
}

export function formatLicenseModeLabel(mode: LicenseMode): string {
  if (mode === 'strict-foss') return 'Strict FOSS Only';
  if (mode === 'include-source-available') return 'FOSS + Source-Available';
  return 'Free Non-FOSS Included';
}

export function formatLicenseModeShort(mode: LicenseMode): string {
  if (mode === 'strict-foss') return 'Strict FOSS';
  if (mode === 'include-source-available') return 'FOSS + Source-Available';
  return 'All free';
}

export interface AndroidVersionOption {
  sdk: number;
  label: string;
  shortLabel: string;
}

export const ANDROID_VERSION_OPTIONS: AndroidVersionOption[] = [
  { sdk: 0, label: 'Any Android version', shortLabel: 'Any' },
  { sdk: 21, label: 'Android 5.0+ (API ≤ 21)', shortLabel: '5.0+' },
  { sdk: 23, label: 'Android 6.0+ (API ≤ 23)', shortLabel: '6.0+' },
  { sdk: 24, label: 'Android 7.0+ (API ≤ 24)', shortLabel: '7.0+' },
  { sdk: 26, label: 'Android 8.0+ (API ≤ 26)', shortLabel: '8.0+' },
  { sdk: 28, label: 'Android 9.0+ (API ≤ 28)', shortLabel: '9.0+' },
  { sdk: 29, label: 'Android 10+ (API ≤ 29)', shortLabel: '10+' },
  { sdk: 30, label: 'Android 11+ (API ≤ 30)', shortLabel: '11+' },
  { sdk: 31, label: 'Android 12+ (API ≤ 31)', shortLabel: '12+' },
  { sdk: 33, label: 'Android 13+ (API ≤ 33)', shortLabel: '13+' },
  { sdk: 34, label: 'Android 14+ (API ≤ 34)', shortLabel: '14+' },
  { sdk: 35, label: 'Android 15+ (API ≤ 35)', shortLabel: '15+' },
];

export const MATERIAL_TYPE_OPTIONS: Array<{
  value: MaterialType;
  title: string;
  shortLabel: string;
  desc: string;
}> = [
  {
    value: 'any',
    title: 'Any Material',
    shortLabel: 'Any Material',
    desc: 'Material You, Material 3, and Expressive',
  },
  {
    value: 'material-you',
    title: 'Material You',
    shortLabel: 'Material You',
    desc: 'Monet dynamic color and wallpaper palettes',
  },
  {
    value: 'material-3',
    title: 'Material 3',
    shortLabel: 'Material 3',
    desc: 'Modern M3 components and Compose styling',
  },
  {
    value: 'material-3-expressive',
    title: 'Material 3 Expressive',
    shortLabel: 'M3 Expressive',
    desc: 'Wavy loaders, floating bars, spring motion',
  },
];

export function formatMinAndroidLabel(minAndroidSdk: number): string {
  if (!minAndroidSdk || minAndroidSdk <= 0) return 'Any Android version';
  const match = ANDROID_VERSION_OPTIONS.find((o) => o.sdk === minAndroidSdk);
  return match ? match.label : `API ≤ ${minAndroidSdk}`;
}

export function formatMaterialTypeLabel(materialType?: MaterialType): string {
  const match = MATERIAL_TYPE_OPTIONS.find((o) => o.value === materialType);
  return match ? match.title : 'Any Material';
}

export function normalizeQuery(raw: Partial<ResearchQuery> & { category?: string }): ResearchQuery {
  const minAndroidSdk =
    typeof raw.minAndroidSdk === 'number' && raw.minAndroidSdk >= 0
      ? raw.minAndroidSdk
      : raw.androidSupport === 'any'
      ? 0
      : raw.androidSupport === 'strict-api-30'
      ? 30
      : 30;

  const validMaterials: MaterialType[] = [
    'any',
    'material-you',
    'material-3',
    'material-3-expressive',
  ];
  const materialType: MaterialType =
    raw.materialType && validMaterials.includes(raw.materialType) ? raw.materialType : 'any';

  const licenseMode: LicenseMode =
    raw.licenseMode === 'include-free-non-foss'
      ? 'include-free-non-foss'
      : raw.licenseMode === 'include-source-available'
      ? 'include-source-available'
      : 'strict-foss';

  return {
    category: typeof raw.category === 'string' ? raw.category : '',
    licenseMode,
    materialType,
    minAndroidSdk,
    mustHaveFeatures: typeof raw.mustHaveFeatures === 'string' ? raw.mustHaveFeatures : '',
  };
}

export interface AiSuggestResponse {
  category: string;
  materialType: MaterialType;
  licenseMode: LicenseMode;
  minAndroidSdk: number;
  mustHaveFeatures: string;
  rationale: string;
  source: 'gemini' | 'local';
}

export interface DownloadLink {
  label: string;
  type: 'github' | 'fdroid' | 'izzyondroid' | 'playstore' | 'gitlab' | 'website' | 'other';
  url: string;
}

export interface AppRecommendation {
  rank: number;
  name: string;
  developer: string;
  packageName: string;
  summary: string;
  licenseType: LicenseType;
  licenseName: string;
  isOpenSource: boolean;
  repoUrl?: string;
  minAndroidVersion: string;
  minSdk: number;
  latestVersion: string;
  lastUpdated: string;
  usesJetpackCompose: boolean;
  zeroAdsZeroTrackers: boolean;
  md3eElements: string[];
  md3eHighlightNote: string;
  features: string[];
  pros: string[];
  cons: string[];
  downloadLinks: DownloadLink[];
  verificationNote: string;
  screenshots?: string[];
  userSubmitted?: boolean;
  filterMismatch?: string;
  rankExplanation?: string;
}

export interface GroundedSource {
  title: string;
  url: string;
}

export interface ResearchResult {
  id: string;
  timestamp: string;
  query: ResearchQuery;
  topPickName: string;
  topPickRationale: string;
  apps: AppRecommendation[];
  excludedNotes: string[];
  searchQueriesUsed: string[];
  sources: GroundedSource[];
}

export interface SavedAppEntry {
  savedAt: string;
  category: string;
  app: AppRecommendation;
}

export type PriorityId =
  | 'md3e'
  | 'dynamic-color'
  | 'android-11'
  | 'features'
  | 'active'
  | 'foss'
  | 'direct-apk'
  | 'widgets'
  | 'offline-light'
  | 'privacy';

export type PriorityWeight = 'prefer' | 'must';
export type MatcherScope = 'current' | 'saved' | 'combined';

export interface MatcherPreferences {
  priorities: Partial<Record<PriorityId, PriorityWeight>>;
  customKeywords: string;
  scope: MatcherScope;
}
