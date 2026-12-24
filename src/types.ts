export type LicenseMode = 'strict-foss' | 'include-free-non-foss';
export type AndroidSupportMode = 'strict-api-30' | 'any';

export interface ResearchQuery {
  category: string;
  licenseMode: LicenseMode;
  androidSupport: AndroidSupportMode;
  mustHaveFeatures: string;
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
  licenseType: 'FOSS' | 'Free Proprietary';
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
