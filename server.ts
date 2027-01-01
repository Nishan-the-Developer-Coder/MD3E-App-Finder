import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import dotenv from 'dotenv';
import { GoogleGenAI } from '@google/genai';

dotenv.config();

const app = express();
app.use(express.json({ limit: '1mb' }));

const PORT = Number(process.env.PORT) || 3000;
const isProduction = process.env.NODE_ENV === 'production';

let sharedGeminiClient: GoogleGenAI | null = null;
function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  if (!sharedGeminiClient) {
    sharedGeminiClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return sharedGeminiClient;
}

type MaterialType = 'any' | 'material-you' | 'material-3' | 'material-3-expressive';

function parseMaterialType(raw: unknown): MaterialType {
  if (
    raw === 'material-you' ||
    raw === 'material-3' ||
    raw === 'material-3-expressive' ||
    raw === 'any'
  ) {
    return raw;
  }
  return 'any';
}

function parseMinAndroidSdk(body: Record<string, unknown>): number {
  if (typeof body.minAndroidSdk === 'number' && Number.isFinite(body.minAndroidSdk)) {
    const val = Math.round(body.minAndroidSdk);
    if (val === 0) return 0;
    if (val >= 19 && val <= 36) return val;
  }
  if (body.androidSupport === 'any') return 0;
  if (body.androidSupport === 'strict-api-30') return 30;
  return 30;
}

// Optional server-side token raises GitHub API rate limit from 60 -> 5,000 req/hr for public forks
const GITHUB_HEADERS: Record<string, string> = {
  'User-Agent': 'md3e-app-finder/1.0',
  Accept: 'application/vnd.github+json',
  ...(process.env.GITHUB_TOKEN
    ? { Authorization: `Bearer ${process.env.GITHUB_TOKEN.trim()}` }
    : {}),
};

const DEFAULT_HEADERS: Record<string, string> = {
  'User-Agent': 'md3e-app-finder/1.0',
};

// Lightweight in-memory TTL cache to protect public GitHub/F-Droid rate limits under traffic
interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const SEARCH_CACHE_TTL_MS = 15 * 60 * 1000; // 15 minutes
const REPO_CACHE_TTL_MS = 30 * 60 * 1000; // 30 minutes
const MAX_CACHE_ENTRIES = 120;

const searchCache = new Map<string, CacheEntry<ResearchResultPayload>>();
const repoCache = new Map<string, CacheEntry<LiveCandidate>>();

function getCached<T>(map: Map<string, CacheEntry<T>>, key: string): T | null {
  const entry = map.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    map.delete(key);
    return null;
  }
  return entry.value;
}

function setCached<T>(map: Map<string, CacheEntry<T>>, key: string, value: T, ttlMs: number): void {
  if (map.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = map.keys().next().value;
    if (oldestKey) map.delete(oldestKey);
  }
  map.set(key, { value, expiresAt: Date.now() + ttlMs });
}

class RateLimitError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RateLimitError';
  }
}

function isSafeHttpUrl(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

async function fetchJsonWithTimeout<T>(
  url: string,
  headers: Record<string, string> = DEFAULT_HEADERS,
  timeoutMs = 7000
): Promise<{ data: T | null; status: number; rateLimited: boolean }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { headers, signal: controller.signal });
    const remaining = res.headers.get('x-ratelimit-remaining');
    const rateLimited =
      res.status === 429 || (res.status === 403 && remaining === '0');
    if (!res.ok) {
      return { data: null, status: res.status, rateLimited };
    }
    return { data: (await res.json()) as T, status: res.status, rateLimited: false };
  } catch {
    return { data: null, status: 0, rateLimited: false };
  } finally {
    clearTimeout(timer);
  }
}

async function fetchTextWithTimeout(
  url: string,
  headers: Record<string, string> = DEFAULT_HEADERS,
  timeoutMs = 5500
): Promise<string | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { headers, signal: controller.signal });
    if (!res.ok) return null;
    return await res.text();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

interface GitHubRepoItem {
  full_name: string;
  name: string;
  owner?: { login?: string };
  html_url: string;
  description?: string | null;
  stargazers_count?: number;
  updated_at?: string;
  pushed_at?: string;
  archived?: boolean;
  default_branch?: string;
  license?: { spdx_id?: string | null; name?: string | null } | null;
  topics?: string[];
  language?: string | null;
}

interface GitHubSearchResponse {
  items?: GitHubRepoItem[];
}

interface GitHubRelease {
  tag_name?: string;
  published_at?: string;
  html_url?: string;
  assets?: Array<{ name?: string; browser_download_url?: string }>;
}

interface FDroidSearchResponse {
  apps?: Array<{ name?: string; summary?: string; url?: string }>;
}

interface FDroidPackageInfo {
  packageName?: string;
  packages?: Array<{ versionName?: string; versionCode?: number }>;
}

interface DownloadLinkPayload {
  label: string;
  type: 'github' | 'fdroid' | 'izzyondroid' | 'playstore' | 'gitlab' | 'website' | 'other';
  url: string;
}

type LicenseMode = 'strict-foss' | 'include-source-available' | 'include-free-non-foss';
type LicenseType = 'FOSS' | 'Source-Available' | 'Free Proprietary';

interface AppRecommendationPayload {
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
  downloadLinks: DownloadLinkPayload[];
  verificationNote: string;
  screenshots?: string[];
  userSubmitted?: boolean;
  rankExplanation?: string;
}

interface ResearchResultPayload {
  id: string;
  timestamp: string;
  query: {
    category: string;
    licenseMode: LicenseMode;
    materialType: MaterialType;
    minAndroidSdk: number;
    mustHaveFeatures: string;
  };
  topPickName: string;
  topPickRationale: string;
  apps: AppRecommendationPayload[];
  excludedNotes: string[];
  searchQueriesUsed: string[];
  sources: Array<{ title: string; url: string }>;
}

interface LiveCandidate {
  provider: 'github' | 'gitlab' | 'fdroid' | 'playstore';
  name: string;
  displayName: string;
  owner: string;
  fullName?: string;
  description: string;
  repoUrl?: string;
  fdroidUrl?: string;
  izzyUrl?: string;
  playStoreUrl?: string;
  releaseUrl?: string;
  apkUrl?: string;
  latestVersion?: string;
  lastUpdated?: string;
  pushedAt?: string;
  licenseSpdx?: string;
  licenseType: LicenseType;
  isOpenSource: boolean;
  stars: number;
  archived: boolean;
  topics: string[];
  language?: string;
  packageName?: string;
  minSdk?: number;
  minSdkSource?: 'gradle' | 'readme';
  gradleText: string;
  readmeText: string;
  screenshots?: string[];
}

const API_TO_ANDROID: Record<number, string> = {
  19: 'Android 4.4+',
  21: 'Android 5.0+',
  22: 'Android 5.1+',
  23: 'Android 6.0+',
  24: 'Android 7.0+',
  25: 'Android 7.1+',
  26: 'Android 8.0+',
  27: 'Android 8.1+',
  28: 'Android 9.0+',
  29: 'Android 10+',
  30: 'Android 11+',
  31: 'Android 12+',
  32: 'Android 12L+',
  33: 'Android 13+',
  34: 'Android 14+',
  35: 'Android 15+',
  36: 'Android 16+',
};

function sdkToAndroidLabel(minSdk: number): string {
  if (minSdk <= 0) return 'Unverified';
  return API_TO_ANDROID[minSdk] ?? `API ${minSdk}+`;
}

// Strict OSI / FSF / F-Droid accepted FOSS license patterns
const FOSS_LICENSE_REGEX =
  /\b(GPL|AGPL|LGPL|APACHE|MIT|BSD|MPL|ISC|EPL|UNLICENSE|WTFPL|CC0|ZLIB|BSL[- ]?1\.0|EUPL|CDDL|CPOL|ARTISTIC)\b/i;

function parseLicenseMode(raw: unknown): LicenseMode {
  if (raw === 'include-free-non-foss') return 'include-free-non-foss';
  if (raw === 'include-source-available') return 'include-source-available';
  return 'strict-foss';
}

function passesLicenseMode(licenseType: LicenseType, mode: LicenseMode): boolean {
  if (mode === 'strict-foss') return licenseType === 'FOSS';
  if (mode === 'include-source-available') {
    return licenseType === 'FOSS' || licenseType === 'Source-Available';
  }
  return true;
}

function checkIsOpenSourceLicense(spdx?: string, source?: string): boolean {
  if (source === 'fdroid') return true;
  if (!spdx) return false;
  if (
    /noassertion|proprietary|commercial|non[- ]?commercial|by[- ]?nc|source[- ]available|all rights reserved|custom|bsl[- ]?1\.1|business source|sspl|polyform|commons clause|elastic[- ]?2|fsl|fair source/i.test(
      spdx
    )
  ) {
    return false;
  }
  return FOSS_LICENSE_REGEX.test(spdx);
}

function extractLicenseFromText(rawText: string): {
  licenseName: string;
  licenseType: LicenseType;
  isOpenSource: boolean;
} | null {
  const text = rawText.slice(0, 2600);
  if (!text.trim()) return null;

  // Check restrictive / source-available licenses BEFORE broad FOSS tokens
  const ccMatch = text.match(
    /\bCC[\s_-]*BY[\s_-]*NC(?:[\s_-]*(SA|ND))?(?:[\s_-]*(\d\.\d))?\b/i
  );
  if (ccMatch) {
    const suffix = ccMatch[1] ? `-${ccMatch[1].toUpperCase()}` : '';
    const ver = ccMatch[2] ? ` ${ccMatch[2]}` : '';
    return {
      licenseName: `CC BY-NC${suffix}${ver}`,
      licenseType: 'Source-Available',
      isOpenSource: false,
    };
  }
  const ccFullMatch = text.match(
    /Creative Commons Attribution[\s-]*NonCommercial(?:[\s-]*(ShareAlike|NoDerivatives|NoDerivs))?(?:\s+(\d\.\d))?/i
  );
  if (ccFullMatch) {
    const mod = ccFullMatch[1]
      ? /share/i.test(ccFullMatch[1])
        ? '-SA'
        : '-ND'
      : '';
    const ver = ccFullMatch[2] ? ` ${ccFullMatch[2]}` : ' 4.0';
    return {
      licenseName: `CC BY-NC${mod}${ver}`,
      licenseType: 'Source-Available',
      isOpenSource: false,
    };
  }
  if (/polyform\s+noncommercial/i.test(text)) {
    return { licenseName: 'PolyForm Noncommercial', licenseType: 'Source-Available', isOpenSource: false };
  }
  if (/polyform\s+small\s+business/i.test(text)) {
    return { licenseName: 'PolyForm Small Business', licenseType: 'Source-Available', isOpenSource: false };
  }
  if (/business source license|\bBSL[- ]?1\.1\b/i.test(text)) {
    return { licenseName: 'BSL-1.1', licenseType: 'Source-Available', isOpenSource: false };
  }
  if (/server side public license|\bSSPL\b/i.test(text)) {
    return { licenseName: 'SSPL', licenseType: 'Source-Available', isOpenSource: false };
  }
  if (/elastic license\s*2/i.test(text)) {
    return { licenseName: 'Elastic-2.0', licenseType: 'Source-Available', isOpenSource: false };
  }
  if (/commons clause/i.test(text)) {
    return { licenseName: 'Commons Clause', licenseType: 'Source-Available', isOpenSource: false };
  }
  if (/fair source license|\bFSL[- ]?1\.\d\b/i.test(text)) {
    return { licenseName: 'FSL (Fair Source)', licenseType: 'Source-Available', isOpenSource: false };
  }
  if (/\bnon[- ]commercial\b|\bno commercial use\b|\bcommercial use.+not allowed\b/i.test(text)) {
    return { licenseName: 'Non-Commercial (Source-Available)', licenseType: 'Source-Available', isOpenSource: false };
  }
  if (/\bsource[- ]available\b/i.test(text)) {
    return { licenseName: 'Source-Available', licenseType: 'Source-Available', isOpenSource: false };
  }
  if (/\ball rights reserved\b/i.test(text)) {
    return { licenseName: 'All Rights Reserved', licenseType: 'Source-Available', isOpenSource: false };
  }

  // Standard OSI / FSF FOSS licenses
  const fossPatterns: Array<[RegExp, string]> = [
    [/\bAGPL[- ]?3(?:\.0)?\b|GNU Affero General Public License.*3/i, 'AGPL-3.0'],
    [/\bGPL[- ]?3(?:\.0)?\b|GNU General Public License.*version 3/i, 'GPL-3.0'],
    [/\bGPL[- ]?2(?:\.0)?\b|GNU General Public License.*version 2/i, 'GPL-2.0'],
    [/\bLGPL[- ]?3(?:\.0)?\b|GNU Lesser General Public License.*3/i, 'LGPL-3.0'],
    [/\bLGPL[- ]?2\.1\b|GNU Lesser General Public License.*2\.1/i, 'LGPL-2.1'],
    [/\bApache[- ]2\.0\b|Apache License.*Version 2\.0/i, 'Apache-2.0'],
    [/\bMPL[- ]?2\.0\b|Mozilla Public License.*2\.0/i, 'MPL-2.0'],
    [/\bMIT License\b|\bPermission is hereby granted, free of charge\b/i, 'MIT'],
    [/\bBSD[- ]3[- ]Clause\b/i, 'BSD-3-Clause'],
    [/\bBSD[- ]2[- ]Clause\b/i, 'BSD-2-Clause'],
    [/\bISC License\b/i, 'ISC'],
    [/\bEPL[- ]?2\.0\b|Eclipse Public License.*2\.0/i, 'EPL-2.0'],
    [/\bCC0[- ]1\.0\b|Creative Commons Zero/i, 'CC0-1.0'],
    [/\bUnlicense\b|public domain dedication/i, 'Unlicense'],
    [/\bEUPL[- ]?1\.2\b/i, 'EUPL-1.2'],
    [/\bBSL[- ]?1\.0\b|Boost Software License/i, 'BSL-1.0'],
    [/\bWTFPL\b/i, 'WTFPL'],
    [/\bZlib License\b/i, 'Zlib'],
  ];
  for (const [pat, name] of fossPatterns) {
    if (pat.test(text)) {
      return { licenseName: name, licenseType: 'FOSS', isOpenSource: true };
    }
  }
  return null;
}

function extractLicenseSectionFromReadme(readme: string): string {
  const parts: string[] = [];
  const badgeMatch = readme.match(/shields\.io\/badge\/license[-_]([^)?&\s]+)/i);
  if (badgeMatch?.[1]) {
    try {
      parts.push(decodeURIComponent(badgeMatch[1]).replace(/--/g, '-').replace(/[-_]+/g, ' '));
    } catch {
      parts.push(badgeMatch[1]);
    }
  }
  const headingMatch = readme.match(/^#{1,3}\s+licen[cs]e\b[\s\S]{0,600}/im);
  if (headingMatch?.[0]) {
    parts.push(headingMatch[0]);
  }
  return parts.join('\n');
}

function detectRepoLicense(
  rawSpdx: string | undefined,
  licenseFileText: string,
  readmeText: string,
  provider: 'github' | 'gitlab'
): { licenseName: string; licenseType: LicenseType; isOpenSource: boolean } {
  const cleaned = rawSpdx?.trim() || '';
  const isAmbiguous = !cleaned || /^(noassertion|other|unknown)$/i.test(cleaned);

  if (!isAmbiguous) {
    if (checkIsOpenSourceLicense(cleaned, provider)) {
      return { licenseName: cleaned, licenseType: 'FOSS', isOpenSource: true };
    }
    const parsedFromSpdx = extractLicenseFromText(cleaned);
    if (parsedFromSpdx) return parsedFromSpdx;
    return {
      licenseName: cleaned,
      licenseType: 'Source-Available',
      isOpenSource: false,
    };
  }

  // Fallback 1: actual LICENSE / COPYING file
  if (licenseFileText) {
    const fromFile = extractLicenseFromText(licenseFileText);
    if (fromFile) return fromFile;
  }

  // Fallback 2: README license badge or ## License section
  if (readmeText) {
    const licSection = extractLicenseSectionFromReadme(readmeText);
    if (licSection) {
      const fromReadme = extractLicenseFromText(licSection);
      if (fromReadme) return fromReadme;
    }
  }

  // Public GitHub/GitLab repo without a recognized OSI/FSF license is Source-Available, not closed proprietary
  return {
    licenseName: cleaned && !/^noassertion$/i.test(cleaned) ? `${cleaned} (verify LICENSE)` : 'Custom / Unspecified',
    licenseType: 'Source-Available',
    isOpenSource: false,
  };
}

async function fetchRepoLicenseText(rawBase: string, headers: Record<string, string>): Promise<string> {
  const candidates = ['LICENSE', 'LICENSE.md', 'LICENSE.txt', 'COPYING'];
  for (const file of candidates) {
    const text = await fetchTextWithTimeout(`${rawBase}/${file}`, headers, 3500);
    if (text && text.trim().length >= 20) return text;
  }
  return '';
}

function parseMinSdk(gradleText: string): number | undefined {
  const patterns = [
    /\bminSdk\s*(?:=|\s)\s*["']?(\d{2})["']?/,
    /\bminSdkVersion\s*(?:=|\(|\s)\s*["']?(\d{2})["']?/,
    /\bmin[-_]sdk\s*=\s*["']?(\d{2})["']?/i,
    /\bandroid[-_]?min[-_]?sdk(?:[-_]?version)?\s*=\s*["']?(\d{2})["']?/i,
    /\bMIN_SDK(?:_VERSION)?\s*=\s*(\d{2})\b/,
  ];
  for (const pat of patterns) {
    const match = gradleText.match(pat);
    if (match && match[1]) {
      const val = Number(match[1]);
      if (val >= 14 && val <= 36) return val;
    }
  }
  return undefined;
}

function parseMinSdkFromReadme(readmeText: string): number | undefined {
  if (!readmeText) return undefined;
  const patterns = [
    /alt=["'][^"']*\bAPI[\s_-]*(\d{2})\+?/i,
    /shields\.io\/badge\/API(?:%20|[-_\s])+(\d{2})/i,
    /\bminSdk(?:Version)?\s*[:=]\s*["']?(\d{2})\b/i,
    /\bminimum\s+android\s+version[^.\n]{0,30}\bAPI\s*(\d{2})\b/i,
    /\brequires?\s+android[^.\n]{0,25}\bAPI\s*(\d{2})\b/i,
    /\bAndroid\s+\d+(?:\.\d+)?\+?\s*\(\s*API\s*(\d{2})\+?\s*\)/i,
  ];
  for (const pat of patterns) {
    const match = readmeText.match(pat);
    if (match && match[1]) {
      const val = Number(match[1]);
      if (val >= 14 && val <= 36) return val;
    }
  }
  return undefined;
}

function parseApplicationId(gradleText: string): string | undefined {
  const match =
    gradleText.match(/\bapplicationId\s*(?:=|\s)\s*["']([a-zA-Z0-9._-]+)["']/) ||
    gradleText.match(/\bnamespace\s*(?:=|\s)\s*["']([a-zA-Z0-9._-]+)["']/);
  return match?.[1];
}

function formatMonthYear(iso?: string): string | undefined {
  if (!iso) return undefined;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return undefined;
  return d.toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
}

function humanizeRepoName(raw: string): string {
  const cleaned = raw.replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!cleaned) return raw;
  return cleaned
    .split(' ')
    .map((w) => (w.length <= 2 ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1)))
    .join(' ');
}

const GENERIC_README_HEADINGS = new Set([
  'download',
  'downloads',
  'features',
  'feature',
  'about',
  'overview',
  'installation',
  'install',
  'getting started',
  'usage',
  'screenshots',
  'screenshot',
  'license',
  'licence',
  'contributing',
  'contribute',
  'help',
  'table of contents',
  'contents',
  'changelog',
  'releases',
  'roadmap',
  'faq',
  'credits',
  'acknowledgements',
  'acknowledgments',
  'build',
  'building',
  'requirements',
  'privacy',
  'privacy policy',
  'donate',
  'donation',
  'support',
  'links',
  'wiki',
  'translations',
  'translation',
  'contact',
  'contact us',
  'todo',
  'notes',
  'disclaimer',
  'warning',
  'status',
  'preview',
  'demo',
  'gallery',
  'documentation',
  'docs',
  'api',
  'architecture',
  'tech stack',
  'built with',
  'dependencies',
  'community',
  'sponsors',
  'star history',
  'source code',
  'development',
  'pre-requisite',
  'prerequisite',
  'prerequisites',
  'setup',
  'introduction',
  'intro',
  'motivation',
  'goal',
  'goals',
  'testing',
  'tests',
  'security',
  'code of conduct',
  'how it works',
  'how to build',
  'how to use',
  'notice',
  'important',
  'background',
]);

function cleanHeadingCandidate(raw: string): string {
  return raw
    .replace(/!\[.*?\]\(.*?\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/<[^>]+>/g, '')
    .replace(/[\p{Emoji_Presentation}\p{Extended_Pictographic}]/gu, '')
    .replace(/[^\w\s&+'().-]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function isValidAppTitleHeading(cleaned: string, rawBeforeStrip: string): boolean {
  if (cleaned.length < 2 || cleaned.length > 42) return false;
  if (rawBeforeStrip.includes(':') || rawBeforeStrip.includes('/')) return false;
  const words = cleaned.split(/\s+/).filter(Boolean);
  if (words.length === 0 || words.length > 4) return false;
  const low = cleaned.toLowerCase();
  if (GENERIC_README_HEADINGS.has(low)) return false;
  if (/\b(architectural|decisions?|documentation|screenshots?|installation|contributing|changelog)\b/.test(low)) {
    return false;
  }
  return true;
}

function extractReadmeDisplayName(readme: string, fallback: string): string {
  if (readme) {
    const headChunk = readme.slice(0, 2500);
    const headingRegex = /<h1[^>]*>([\s\S]*?)<\/h1>|^#\s+([^\n#]+)/gim;
    let match: RegExpExecArray | null;
    while ((match = headingRegex.exec(headChunk)) !== null) {
      const raw = (match[1] ?? match[2] ?? '').trim();
      if (!raw) continue;
      const cleaned = cleanHeadingCandidate(raw);
      if (isValidAppTitleHeading(cleaned, raw)) {
        return cleaned;
      }
    }
  }
  return humanizeRepoName(fallback);
}

const CATEGORY_STOP_WORDS = new Set([
  'app',
  'apps',
  'android',
  'best',
  'free',
  'foss',
  'open',
  'source',
  'the',
  'for',
  'with',
  'and',
  'from',
  'using',
  'md3',
  'md3e',
  'material',
  'you',
  'expressive',
  'modern',
  'clean',
  'simple',
  'client',
]);

function extractCategoryTokens(category: string): string[] {
  const tokens = category
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 3 && !CATEGORY_STOP_WORDS.has(t));
  return Array.from(new Set(tokens));
}

function computeCategoryRelevance(
  item: { name: string; fullName?: string; description: string; topics: string[] },
  tokens: string[]
): { matched: boolean; score: number; nameHit: boolean } {
  if (tokens.length === 0) {
    return { matched: true, score: 0, nameHit: false };
  }
  const nameText = `${item.name} ${item.fullName ?? ''}`.toLowerCase();
  const topicText = item.topics.join(' ').toLowerCase();
  const descText = item.description.toLowerCase();

  let matchedCount = 0;
  let score = 0;
  let nameHit = false;

  for (const token of tokens) {
    const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const wordRe = new RegExp(`(^|[^a-z0-9])${escaped}(s|es|ing)?([^a-z0-9]|$)`, 'i');
    const inName = wordRe.test(nameText) || nameText.includes(token);
    const inTopics = wordRe.test(topicText) || topicText.includes(token);
    const inDesc = wordRe.test(descText);

    if (inName || inTopics || inDesc) {
      matchedCount += 1;
      if (inName) {
        score += 36;
        nameHit = true;
      }
      if (inTopics) score += 24;
      if (inDesc) score += 14;
    }
  }

  if (matchedCount === tokens.length && tokens.length > 1) {
    score += 22;
  }

  return {
    matched: matchedCount > 0,
    score,
    nameHit,
  };
}

function extractReadmeFeatures(readme: string, description: string): string[] {
  const features: string[] = [];
  const seen = new Set<string>();

  const pushFeature = (raw: string) => {
    const cleaned = raw
      .replace(/!\[.*?\]\(.*?\)/g, '')
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .replace(/<[^>]+>/g, '')
      .replace(/[*_`~]/g, '')
      .replace(/^[\p{Emoji_Presentation}\p{Extended_Pictographic}\s•·\-*]+/u, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (cleaned.length < 10 || cleaned.length > 135) return;
    if (
      /\b(gradle|git clone|npm |yarn |screenshot|download|contributing|pull request|sponsor|donate|ko-fi|buy me a coffee|paypal|license|gpl|apache|mit license|f-droid|izzyondroid|google play|github releases|telegram|discord|reddit|translation|weblate|crowdin|changelog|todo|roadmap)\b/i.test(
        cleaned
      )
    ) {
      return;
    }
    const norm = cleaned.toLowerCase().slice(0, 40);
    if (seen.has(norm)) return;
    seen.add(norm);
    features.push(cleaned);
  };

  // Prefer bullets under a Features section if present
  const featureSectionMatch = readme.match(
    /(?:^|\n)#{1,3}\s+[^\n]*feature[^\n]*\n([\s\S]{0,2200}?)(?=\n#{1,3}\s+|$)/i
  );
  const scanTarget = featureSectionMatch?.[1] || readme;
  const lines = scanTarget.split('\n');
  for (const line of lines) {
    if (/^\s*[-*•]\s+/.test(line)) {
      pushFeature(line);
      if (features.length >= 8) break;
    }
  }

  // Fallback to sentence splitting from description / intro if few bullets found
  if (features.length < 3 && description) {
    for (const part of description.split(/[.,;|]/)) {
      pushFeature(part);
      if (features.length >= 6) break;
    }
  }

  return features;
}

function detectMd3eSignals(candidate: LiveCandidate): {
  usesJetpackCompose: boolean;
  elements: string[];
  highlightNote: string;
} {
  const blob = [
    candidate.displayName,
    candidate.description,
    candidate.topics.join(' '),
    candidate.gradleText,
    candidate.readmeText,
  ]
    .join('\n')
    .toLowerCase();

  const usesJetpackCompose =
    /androidx\.compose|compose\.material3|jetpack[\s-]*compose|\bcompose\b/.test(blob);

  const elements: string[] = [];
  const addIf = (regex: RegExp, label: string) => {
    if (regex.test(blob) && !elements.includes(label)) {
      elements.push(label);
    }
  };

  addIf(/material[\s-]*3[\s-]*expressive|\bmd3e\b|expressive\s+motion|expressive\s+component/, 'Material 3 Expressive');
  addIf(/dynamic[\s-]*colou?r|\bmonet\b|material[\s-]*you|wallpaper[\s-]*(theme|colou?r)/, 'Dynamic Color (Monet)');
  addIf(/wavy[\s-]*(progress|indicator|slider)|loadingindicator/, 'Wavy progress indicator');
  addIf(/floating[\s-]*(toolbar|action|bar)/, 'Floating toolbar');
  addIf(/expressive[\s-]*slider|slider/, 'Material 3 sliders');
  addIf(/split[\s-]*button|button[\s-]*group|segmented[\s-]*button/, 'Expressive button groups');
  addIf(/predictive[\s-]*back/, 'Predictive back gestures');
  addIf(/themed[\s-]*icon|monochrome[\s-]*icon/, 'Themed icons');
  addIf(/edge[\s-]*to[\s-]*edge/, 'Edge-to-edge layout');
  addIf(/\bwidget|glance\b|appwidget/, 'Home-screen widgets');
  addIf(/material[\s-]*3|\bmd3\b|m3\b|material3/, 'Material 3 theming');
  addIf(/amoled|pure\s*black|dark\s*(mode|theme)/, 'Dark & AMOLED themes');
  addIf(/navigation[\s-]*(bar|rail|drawer)/, 'Adaptive navigation');

  if (usesJetpackCompose && elements.length === 0) {
    elements.push('Jetpack Compose UI');
  }

  let highlightNote = '';
  if (elements.includes('Material 3 Expressive')) {
    highlightNote = usesJetpackCompose
      ? 'Explicitly references Material 3 Expressive components built on Jetpack Compose.'
      : 'Explicitly references Material 3 Expressive styling and theming.';
  } else if (usesJetpackCompose && elements.includes('Dynamic Color (Monet)')) {
    highlightNote = 'Built with Jetpack Compose and dynamic Material You (Monet) color theming.';
  } else if (usesJetpackCompose) {
    highlightNote = 'Built with Jetpack Compose UI; inspect screenshots or latest release notes for expressive motion.';
  } else if (elements.includes('Dynamic Color (Monet)') || elements.includes('Material 3 theming')) {
    highlightNote = 'Implements Material You / Material 3 theming with Android native components.';
  } else {
    highlightNote = 'Limited explicit Material 3 Expressive documentation detected in the repository README.';
  }

  return {
    usesJetpackCompose,
    elements: elements.slice(0, 6),
    highlightNote,
  };
}

const SKIP_SCREENSHOT_RE =
  /(shields\.io|badgen\.net|badge|coveralls|jitpack|weblate|ko-fi|buymeacoffee|liberapay|patreon|opencollective|paypal|star-history|trendshift|get-it-on|fdroid-badge|google-play-badge|izzyondroid|fossdroid|sponsor|donate|crowdin|transifex|codecov|workflow|travis-ci|circleci|sonarcloud|codacy|f-droid\.org\/assets|play\.google\.com\/intl|actions\/workflows|\.svg(?:[?#]|$)|(?:^|[/._-])(icon|logo|ic_launcher|banner|avatar|favicon|wordmark|header|badge|button|get[-_]?it[-_]?on|feature[-_]?graphic)(?:[/._-]|$))/i;

function normalizeCandidateImageUrl(raw: string, rawBase?: string): string | null {
  const cleaned = decodeHtmlEntities(raw.trim()).replace(/[),.;]+$/, '');
  if (!cleaned || cleaned.startsWith('data:') || cleaned.startsWith('#')) return null;

  let resolved = cleaned;
  if (/^\/\//.test(resolved)) {
    resolved = `https:${resolved}`;
  } else if (!/^https?:\/\//i.test(resolved)) {
    if (!rawBase) return null;
    const rel = resolved.replace(/^\.?\//, '');
    resolved = `${rawBase.replace(/\/+$/, '')}/${rel}`;
  }

  // Upgrade GitHub blob image links to raw URLs so <img> tags load cleanly
  const ghBlobMatch = resolved.match(
    /^https?:\/\/github\.com\/([^/]+\/[^/]+)\/blob\/([^?#]+)(?:\?.*)?$/i
  );
  if (ghBlobMatch) {
    resolved = `https://raw.githubusercontent.com/${ghBlobMatch[1]}/${ghBlobMatch[2]}`;
  }

  if (!/^https:\/\//i.test(resolved)) return null;
  if (SKIP_SCREENSHOT_RE.test(resolved)) return null;
  return resolved;
}

function dedupeCapScreenshots(urls: string[], max = 6): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const url of urls) {
    const key = url.split('#')[0];
    if (!seen.has(key)) {
      seen.add(key);
      out.push(url);
      if (out.length >= max) break;
    }
  }
  return out;
}

function extractScreenshotsFromReadme(readme: string, rawBase: string): string[] {
  if (!readme) return [];
  const found: string[] = [];

  // Prioritize images inside a Screenshots / Preview section if present
  const sectionMatch = readme.match(
    /^#{1,4}\s*(?:screenshots?|previews?|gallery|ui\s+preview)[^\n]*\n([\s\S]{0,6000}?)(?=\n#{1,3}\s|$)/im
  );
  const sources = sectionMatch?.[1] ? [sectionMatch[1], readme] : [readme];

  for (const text of sources) {
    for (const m of text.matchAll(/!\[[^\]]*\]\(\s*([^)\s]+)(?:\s+["'][^"']*["'])?\s*\)/g)) {
      if (m[1]) {
        const u = normalizeCandidateImageUrl(m[1], rawBase);
        if (u) found.push(u);
      }
    }
    for (const m of text.matchAll(/<img[^>]+src=["']([^"']+)["'][^>]*>/gi)) {
      if (m[1]) {
        const u = normalizeCandidateImageUrl(m[1], rawBase);
        if (u) found.push(u);
      }
    }
    if (dedupeCapScreenshots(found).length >= 6) break;
  }

  return dedupeCapScreenshots(found);
}

function extractScreenshotsFromFDroidHtml(html: string): string[] {
  if (!html) return [];
  const found: string[] = [];
  for (const m of html.matchAll(
    /(?:https:\/\/f-droid\.org)?(\/repo\/[^"'\s)]+phoneScreenshots\/[^"'\s)]+\.(?:png|jpe?g|webp))/gi
  )) {
    const path = m[1];
    if (path) {
      const full = `https://f-droid.org${path}`;
      if (!SKIP_SCREENSHOT_RE.test(full)) {
        found.push(full);
      }
    }
  }
  return dedupeCapScreenshots(found);
}

function extractScreenshotsFromPlayStoreHtml(html: string): string[] {
  if (!html) return [];
  const found: string[] = [];
  for (const m of html.matchAll(/<img\b[^>]*alt=["']Screenshot\b[^"']*["'][^>]*>/gi)) {
    const tag = m[0];
    const srcsetMatch = tag.match(/srcset=["']([^"']+)["']/i);
    let picked = '';
    if (srcsetMatch?.[1]) {
      // Pick the largest entry (often last, e.g. 2x)
      const candidates = srcsetMatch[1]
        .split(',')
        .map((s) => s.trim().split(/\s+/)[0])
        .filter((u) => /^https:\/\/play-lh\.googleusercontent\.com\/[A-Za-z0-9_-]+/i.test(u));
      if (candidates.length > 0) {
        picked = candidates[candidates.length - 1];
      }
    }
    if (!picked) {
      const srcMatch = tag.match(/src=["'](https:\/\/play-lh\.googleusercontent\.com\/[A-Za-z0-9_-]+[^"']*)["']/i);
      if (srcMatch?.[1]) picked = srcMatch[1];
    }
    if (picked && !SKIP_SCREENSHOT_RE.test(picked)) {
      found.push(decodeHtmlEntities(picked));
    }
  }
  return dedupeCapScreenshots(found);
}

function buildDownloadLinks(candidate: LiveCandidate): DownloadLinkPayload[] {
  const links: DownloadLinkPayload[] = [];
  const seen = new Set<string>();
  const push = (label: string, type: DownloadLinkPayload['type'], url?: string) => {
    if (!url || !isSafeHttpUrl(url) || seen.has(url)) return;
    seen.add(url);
    links.push({ label, type, url });
  };

  if (candidate.apkUrl) {
    push('Direct APK', candidate.provider === 'gitlab' ? 'gitlab' : 'github', candidate.apkUrl);
  }
  if (candidate.releaseUrl) {
    push(
      candidate.provider === 'gitlab' ? 'GitLab Releases' : 'GitHub Releases',
      candidate.provider === 'gitlab' ? 'gitlab' : 'github',
      candidate.releaseUrl
    );
  }
  if (candidate.fdroidUrl) {
    push('F-Droid', 'fdroid', candidate.fdroidUrl);
  }
  if (candidate.izzyUrl) {
    push('IzzyOnDroid', 'izzyondroid', candidate.izzyUrl);
  }
  if (candidate.playStoreUrl) {
    push('Google Play', 'playstore', candidate.playStoreUrl);
  }
  if (candidate.repoUrl) {
    push('Source Code', candidate.provider === 'gitlab' ? 'gitlab' : 'github', candidate.repoUrl);
  }
  return links;
}

function scoreCandidate(
  c: LiveCandidate,
  md3: { usesJetpackCompose: boolean; elements: string[] },
  features: string[],
  mustHaveFeatures: string,
  licenseMode: LicenseMode,
  minAndroidSdk: number,
  materialType: MaterialType = 'any',
  category = ''
): number {
  let score = 0;

  if (category.trim()) {
    const rel = computeCategoryRelevance(
      {
        name: `${c.displayName} ${c.name}`,
        fullName: c.fullName,
        description: c.description,
        topics: c.topics,
      },
      extractCategoryTokens(category)
    );
    score += rel.score;
  }

  // Authentic Material Design generation weighting
  const hasExpressive = md3.elements.includes('Material 3 Expressive');
  const hasMonet = md3.elements.includes('Dynamic Color (Monet)');
  const hasM3 = md3.elements.includes('Material 3 theming');

  if (hasExpressive) score += materialType === 'material-3-expressive' ? 52 : 32;
  if (hasMonet) score += materialType === 'material-you' ? 42 : 18;
  if (hasM3) score += materialType === 'material-3' ? 36 : 10;
  if (md3.elements.includes('Wavy progress indicator')) score += materialType === 'material-3-expressive' ? 18 : 10;
  if (md3.elements.includes('Floating toolbar')) score += materialType === 'material-3-expressive' ? 14 : 8;
  if (md3.elements.includes('Expressive button groups')) score += materialType === 'material-3-expressive' ? 12 : 7;
  if (md3.elements.includes('Predictive back gestures')) score += 5;
  if (md3.usesJetpackCompose) score += materialType === 'material-3' || materialType === 'material-3-expressive' ? 22 : 16;

  // Feature depth & community adoption
  score += Math.min(features.length * 3, 18);
  score += Math.log10(c.stars + 1) * 11;

  // Distribution & FOSS verification
  if (c.isOpenSource) score += 10;
  else if (c.licenseType === 'Source-Available') score += 5;
  if (c.apkUrl) score += 10;
  if (c.fdroidUrl) score += 9;
  if (c.minSdk && c.minSdk > 0) score += 4;
  if (minAndroidSdk > 0 && c.minSdk && c.minSdk <= minAndroidSdk) score += 8;
  if (licenseMode === 'strict-foss' && c.isOpenSource) score += 5;

  // Active maintenance recency
  if (c.pushedAt) {
    const monthsAgo = (Date.now() - new Date(c.pushedAt).getTime()) / (1000 * 60 * 60 * 24 * 30.4);
    if (monthsAgo <= 3) score += 14;
    else if (monthsAgo <= 9) score += 10;
    else if (monthsAgo <= 18) score += 4;
    else if (monthsAgo > 24) score -= 10;
  }
  if (c.archived) score -= 35;

  // Must-have features boost
  if (mustHaveFeatures.trim()) {
    const terms = mustHaveFeatures
      .toLowerCase()
      .split(/[,;]+/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 2);
    const searchable = `${c.displayName} ${c.description} ${c.readmeText} ${c.topics.join(' ')} ${features.join(' ')}`.toLowerCase();
    for (const term of terms) {
      if (searchable.includes(term)) {
        score += 18;
      } else {
        const words = term.split(/\s+/).filter((w) => w.length > 2);
        const hits = words.filter((w) => searchable.includes(w)).length;
        if (words.length > 0 && hits > 0) {
          score += (hits / words.length) * 12;
        }
      }
    }
  }

  return Math.round(score * 10) / 10;
}

function buildAppProfile(
  candidate: LiveCandidate,
  rank: number,
  mustHaveFeatures: string
): { app: AppRecommendationPayload; matchedMustHaves: string[] } {
  const md3 = detectMd3eSignals(candidate);
  const features = extractReadmeFeatures(candidate.readmeText, candidate.description);
  const minSdk = candidate.minSdk ?? 0;

  const matchedMustHaves: string[] = [];
  if (mustHaveFeatures.trim()) {
    const searchable = `${candidate.displayName} ${candidate.description} ${candidate.readmeText} ${candidate.topics.join(' ')} ${features.join(' ')}`.toLowerCase();
    for (const term of mustHaveFeatures.split(/[,;]+/).map((s) => s.trim()).filter(Boolean)) {
      if (searchable.includes(term.toLowerCase())) {
        matchedMustHaves.push(term);
      }
    }
  }

  const pros: string[] = [];
  if (md3.elements.includes('Material 3 Expressive')) {
    pros.push('Documents Material 3 Expressive UI components');
  } else if (md3.usesJetpackCompose && md3.elements.includes('Dynamic Color (Monet)')) {
    pros.push('Jetpack Compose UI with Dynamic Color (Monet) support');
  } else if (md3.usesJetpackCompose) {
    pros.push('Modern Jetpack Compose codebase');
  }
  if (candidate.isOpenSource) {
    pros.push(`Open-source (${candidate.licenseSpdx || 'FOSS'}) with public source code`);
  } else if (candidate.licenseType === 'Source-Available') {
    pros.push(`Source-available (${candidate.licenseSpdx || 'Custom'}) — public code to inspect or fork`);
  }
  if (candidate.apkUrl) {
    pros.push('Direct APK asset available on latest release');
  }
  if (candidate.fdroidUrl) {
    pros.push('Verified F-Droid package listing');
  }
  if (minSdk > 0 && minSdk <= 30) {
    pros.push(`Runs on ${sdkToAndroidLabel(minSdk)} (API ${minSdk} ≤ 30)`);
  }
  if (candidate.stars >= 500) {
    pros.push(`Strong community adoption (${candidate.stars.toLocaleString()} GitHub stars)`);
  }
  if (matchedMustHaves.length > 0) {
    pros.push(`Matches requested: ${matchedMustHaves.join(', ')}`);
  }

  const cons: string[] = [];
  if (candidate.archived) {
    cons.push('Repository is archived and no longer actively maintained');
  } else if (candidate.pushedAt) {
    const monthsAgo = (Date.now() - new Date(candidate.pushedAt).getTime()) / (1000 * 60 * 60 * 24 * 30.4);
    if (monthsAgo > 12) {
      cons.push(`Last repository push was ${candidate.lastUpdated || 'over a year ago'}`);
    }
  }
  if (!candidate.apkUrl) {
    cons.push('No direct .apk asset found on the latest release endpoint');
  }
  if (!candidate.fdroidUrl) {
    cons.push('Not automatically matched on F-Droid API v1');
  }
  if (minSdk === 0) {
    cons.push('minSdk could not be parsed automatically from build.gradle, TOML, or README badges');
  } else if (minSdk > 30) {
    cons.push(`Requires ${sdkToAndroidLabel(minSdk)} (API ${minSdk}), excluding Android 11 and older`);
  }
  if (!md3.usesJetpackCompose) {
    cons.push('No explicit Jetpack Compose dependency detected');
  }
  if (features.length < 3) {
    cons.push('Sparse feature bullet list in README — inspect repository for full scope');
  }

  const summary =
    candidate.description.trim() ||
    (features[0] ? `${features[0]}.` : `Open-source Android project by ${candidate.owner}.`);

  const verificationParts: string[] = [];
  if (candidate.provider === 'github' && candidate.fullName) {
    verificationParts.push(`Live GitHub API (${candidate.fullName}, ${candidate.stars.toLocaleString()} stars)`);
  } else if (candidate.provider === 'gitlab' && candidate.fullName) {
    verificationParts.push(`Live GitLab API (${candidate.fullName})`);
  } else if (candidate.provider === 'playstore') {
    verificationParts.push(`Google Play Store (${candidate.packageName || 'details'})`);
  } else {
    verificationParts.push('Live F-Droid listing');
  }
  if (minSdk > 0) {
    verificationParts.push(
      candidate.minSdkSource === 'readme'
        ? `API ${minSdk}+ read from README badge`
        : `minSdk ${minSdk} read from build config`
    );
  }
  if (candidate.licenseSpdx) verificationParts.push(`license ${candidate.licenseSpdx}`);
  if (candidate.fdroidUrl) verificationParts.push('F-Droid verified');

  return {
    app: {
      rank,
      name: candidate.displayName,
      developer: candidate.owner,
      packageName: candidate.packageName || '',
      summary,
      licenseType: candidate.licenseType,
      licenseName:
        candidate.licenseSpdx ||
        (candidate.licenseType === 'FOSS'
          ? 'Open Source'
          : candidate.licenseType === 'Source-Available'
          ? 'Source-Available'
          : 'Unverified'),
      isOpenSource: candidate.isOpenSource,
      repoUrl: candidate.repoUrl,
      minAndroidVersion: sdkToAndroidLabel(minSdk),
      minSdk,
      latestVersion: candidate.latestVersion || 'Latest',
      lastUpdated: candidate.lastUpdated || 'Active',
      usesJetpackCompose: md3.usesJetpackCompose,
      zeroAdsZeroTrackers: candidate.isOpenSource,
      md3eElements: md3.elements,
      md3eHighlightNote: md3.highlightNote,
      features: features.length > 0 ? features : [summary],
      pros: pros.slice(0, 5),
      cons: cons.slice(0, 4),
      downloadLinks: buildDownloadLinks(candidate),
      verificationNote: verificationParts.join(' · '),
      ...(candidate.screenshots && candidate.screenshots.length > 0
        ? { screenshots: candidate.screenshots }
        : {}),
    },
    matchedMustHaves,
  };
}

function buildTopPickRationale(
  topApp: AppRecommendationPayload,
  category: string,
  mustHaveFeatures: string
): string {
  const highlights: string[] = [];
  if (topApp.md3eElements.length > 0) {
    highlights.push(topApp.md3eElements.slice(0, 3).join(', '));
  }
  if (topApp.usesJetpackCompose) {
    highlights.push('Jetpack Compose');
  }
  const compat =
    topApp.minSdk > 0 ? `${topApp.minAndroidVersion} (API ${topApp.minSdk})` : topApp.minAndroidVersion;
  const dist = topApp.downloadLinks.map((l) => l.label).slice(0, 2).join(' and ');

  return `${topApp.name} leads this live ${category} ranking by combining ${
    highlights.length > 0 ? highlights.join(' with ') : 'Material 3 styling'
  }, verified ${topApp.licenseType} (${topApp.licenseName}) licensing, and ${compat} compatibility.${
    dist ? ` Direct distribution is available via ${dist}.` : ''
  }${mustHaveFeatures.trim() ? ` Evaluated against your "${mustHaveFeatures.trim()}" requirement.` : ''}`;
}

async function enrichGitHubRepo(repo: GitHubRepoItem): Promise<LiveCandidate> {
  const cacheKey = `gh:${repo.full_name.toLowerCase()}`;
  const cached = getCached(repoCache, cacheKey);
  if (cached) return cached;

  const branch = repo.default_branch || 'main';
  const rawBase = `https://raw.githubusercontent.com/${repo.full_name}/${branch}`;

  const [latestReleaseRes, gradleKts, gradleGroovy, libsToml, rootGradleKts, rootGradleGroovy, readmeText] =
    await Promise.all([
      fetchJsonWithTimeout<GitHubRelease>(
        `https://api.github.com/repos/${repo.full_name}/releases/latest`,
        GITHUB_HEADERS,
        5000
      ),
      fetchTextWithTimeout(`${rawBase}/app/build.gradle.kts`, GITHUB_HEADERS, 4500),
      fetchTextWithTimeout(`${rawBase}/app/build.gradle`, GITHUB_HEADERS, 4500),
      fetchTextWithTimeout(`${rawBase}/gradle/libs.versions.toml`, GITHUB_HEADERS, 4500),
      fetchTextWithTimeout(`${rawBase}/build.gradle.kts`, GITHUB_HEADERS, 4000),
      fetchTextWithTimeout(`${rawBase}/build.gradle`, GITHUB_HEADERS, 4000),
      fetchTextWithTimeout(`${rawBase}/README.md`, GITHUB_HEADERS, 4500),
    ]);

  const appGradleText = [gradleKts, gradleGroovy].filter(Boolean).join('\n');
  const gradleText = [appGradleText, libsToml, rootGradleKts, rootGradleGroovy].filter(Boolean).join('\n');
  const gradleMinSdk = gradleText ? parseMinSdk(gradleText) : undefined;
  const readmeMinSdk = gradleMinSdk === undefined ? parseMinSdkFromReadme(readmeText || '') : undefined;
  const minSdk = gradleMinSdk ?? readmeMinSdk;
  const minSdkSource: 'gradle' | 'readme' | undefined =
    gradleMinSdk !== undefined ? 'gradle' : readmeMinSdk !== undefined ? 'readme' : undefined;
  const packageName = appGradleText
    ? parseApplicationId(appGradleText)
    : gradleText
    ? parseApplicationId(gradleText)
    : undefined;

  let fdroidUrl: string | undefined;
  if (packageName) {
    const fdRes = await fetchJsonWithTimeout<FDroidPackageInfo>(
      `https://f-droid.org/api/v1/packages/${encodeURIComponent(packageName)}`,
      DEFAULT_HEADERS,
      3500
    );
    if (fdRes.data?.packageName) {
      fdroidUrl = `https://f-droid.org/packages/${fdRes.data.packageName}/`;
    }
  }

  const latestRelease = latestReleaseRes.data;
  const apkAsset = latestRelease?.assets?.find(
    (a) => typeof a.name === 'string' && /\.apk$/i.test(a.name) && isSafeHttpUrl(a.browser_download_url)
  );
  const rawGitHubLicense =
    repo.license?.spdx_id && repo.license.spdx_id !== 'NOASSERTION'
      ? repo.license.spdx_id
      : repo.license?.name || undefined;
  const needsLicenseFetch =
    !rawGitHubLicense || /^(noassertion|other|unknown)$/i.test(rawGitHubLicense.trim());
  const licenseFileText = needsLicenseFetch
    ? await fetchRepoLicenseText(rawBase, GITHUB_HEADERS)
    : '';
  const detectedLicense = detectRepoLicense(
    rawGitHubLicense,
    licenseFileText,
    readmeText || '',
    'github'
  );

  const candidate: LiveCandidate = {
    provider: 'github',
    name: repo.name,
    displayName: extractReadmeDisplayName(readmeText || '', repo.name),
    owner: repo.owner?.login || repo.full_name.split('/')[0],
    fullName: repo.full_name,
    description: repo.description || '',
    repoUrl: repo.html_url,
    fdroidUrl,
    releaseUrl: isSafeHttpUrl(latestRelease?.html_url)
      ? latestRelease!.html_url
      : `${repo.html_url}/releases`,
    apkUrl: apkAsset?.browser_download_url,
    latestVersion: latestRelease?.tag_name || undefined,
    lastUpdated: formatMonthYear(latestRelease?.published_at || repo.pushed_at || repo.updated_at),
    pushedAt: latestRelease?.published_at || repo.pushed_at || repo.updated_at,
    licenseSpdx: detectedLicense.licenseName,
    licenseType: detectedLicense.licenseType,
    isOpenSource: detectedLicense.isOpenSource,
    stars: repo.stargazers_count ?? 0,
    archived: Boolean(repo.archived),
    topics: repo.topics ?? [],
    language: repo.language || undefined,
    packageName,
    minSdk,
    minSdkSource,
    gradleText,
    readmeText: readmeText || '',
    screenshots: extractScreenshotsFromReadme(readmeText || '', rawBase),
  };

  setCached(repoCache, cacheKey, candidate, REPO_CACHE_TTL_MS);
  return candidate;
}

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    mode: 'live-apis-with-optional-gemini-home-assistant',
    aiAvailable: Boolean(process.env.GEMINI_API_KEY?.trim()),
  });
});

app.post('/api/ai-suggest', async (req, res) => {
  const prompt =
    typeof req.body?.prompt === 'string' ? req.body.prompt.trim().slice(0, 400) : '';
  if (!prompt) {
    res.status(400).json({ error: 'Describe the Android app you are looking for first.' });
    return;
  }

  const ai = getGeminiClient();
  if (!ai) {
    res.status(503).json({
      error:
        'AI smart fill is not configured on this server (missing GEMINI_API_KEY). Use local parsing or adjust the filters manually.',
    });
    return;
  }

  try {
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      input: `Convert this Android app search request into structured filters for MD3E App Finder:\n"${prompt}"`,
      system_instruction:
        'You map natural-language Android app discovery requests to structured search filters. ' +
        'For category, output a short 1-3 word Android app category (e.g. "Music Player", "Weather", "File Manager", "Notes"). ' +
        'For materialType, pick "material-3-expressive" when expressive motion/wavy indicators/floating toolbars/MD3E are requested, ' +
        '"material-you" when Monet/dynamic color/wallpaper themes are requested, "material-3" when general M3/Compose is requested, or "any" otherwise. ' +
        'For licenseMode, default to "strict-foss" unless the user asks for source-available/non-commercial repos ("include-source-available") or closed-source/proprietary/Play Store apps ("include-free-non-foss"). ' +
        'For minAndroidSdk, return the Android API level matching the user device (21=5.0, 23=6.0, 24=7.0, 26=8.0, 28=9.0, 29=10, 30=11, 31=12, 33=13, 34=14, 35=15) or 0 for any Android version. ' +
        'Keep mustHaveFeatures as a short comma-separated string (max 4 items) or empty string. ' +
        'Keep rationale to one crisp, plain sentence explaining the chosen filters.',
      generation_config: {
        thinking_level: 'minimal',
      },
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            category: { type: 'string' },
            materialType: {
              type: 'string',
              enum: ['any', 'material-you', 'material-3', 'material-3-expressive'],
            },
            licenseMode: {
              type: 'string',
              enum: ['strict-foss', 'include-source-available', 'include-free-non-foss'],
            },
            minAndroidSdk: { type: 'integer' },
            mustHaveFeatures: { type: 'string' },
            rationale: { type: 'string' },
          },
          required: [
            'category',
            'materialType',
            'licenseMode',
            'minAndroidSdk',
            'mustHaveFeatures',
            'rationale',
          ],
        },
      },
    });

    const rawText = interaction.output_text?.trim();
    if (!rawText) {
      res.status(502).json({ error: 'Gemini returned an empty response. Please try again.' });
      return;
    }

    const parsed = JSON.parse(rawText) as Record<string, unknown>;
    const rawSdk = typeof parsed.minAndroidSdk === 'number' ? Math.round(parsed.minAndroidSdk) : 0;
    const minAndroidSdk = rawSdk >= 19 && rawSdk <= 35 ? rawSdk : 0;

    res.json({
      category:
        typeof parsed.category === 'string' && parsed.category.trim()
          ? parsed.category.trim().slice(0, 80)
          : 'Weather',
      materialType: parseMaterialType(parsed.materialType),
      licenseMode: parseLicenseMode(parsed.licenseMode),
      minAndroidSdk,
      mustHaveFeatures:
        typeof parsed.mustHaveFeatures === 'string'
          ? parsed.mustHaveFeatures.trim().slice(0, 200)
          : '',
      rationale:
        typeof parsed.rationale === 'string' && parsed.rationale.trim()
          ? parsed.rationale.trim().slice(0, 220)
          : 'Applied filters tailored to your request.',
      source: 'gemini',
    });
  } catch (err: unknown) {
    const rawMsg = err instanceof Error ? err.message : String(err);
    const lower = rawMsg.toLowerCase();
    if (lower.includes('429') || lower.includes('quota') || lower.includes('resource_exhausted')) {
      res.status(429).json({
        error:
          'Gemini quota limit reached. You can check your key in Settings > Secrets, or click "Parse locally instead" below to fill filters offline.',
      });
      return;
    }
    if (lower.includes('403') || lower.includes('api_key_invalid') || lower.includes('permission_denied')) {
      res.status(403).json({
        error:
          'Gemini API key could not be validated. Please check Settings > Secrets, or use the local parser below.',
      });
      return;
    }
    res.status(502).json({
      error: `AI smart fill failed (${rawMsg.slice(0, 140)}). You can retry or parse locally instead.`,
    });
  }
});

interface GoogleGroundedDiscovery {
  citedSources: Array<{ title: string; url: string }>;
  appLinks: ParsedAppSource[];
  note?: string;
}

async function searchAppsWithGoogleGrounding(params: {
  category: string;
  materialType: MaterialType;
  licenseMode: LicenseMode;
  minAndroidSdk: number;
  mustHaveFeatures: string;
}): Promise<GoogleGroundedDiscovery> {
  const ai = getGeminiClient();
  if (!ai) {
    return { citedSources: [], appLinks: [] };
  }

  const materialDesc =
    params.materialType === 'material-3-expressive'
      ? 'Material 3 Expressive (MD3E, expressive motion, wavy indicators, floating toolbars)'
      : params.materialType === 'material-you'
      ? 'Material You (Monet dynamic color theming)'
      : params.materialType === 'material-3'
      ? 'Material 3 / Jetpack Compose'
      : 'Material 3, Material You, or Material 3 Expressive';

  const licenseDesc =
    params.licenseMode === 'strict-foss'
      ? 'strictly open-source (FOSS) apps hosted on GitHub, GitLab, F-Droid, or IzzyOnDroid'
      : params.licenseMode === 'include-source-available'
      ? 'FOSS or source-available public-repository apps hosted on GitHub, GitLab, F-Droid, or IzzyOnDroid (no closed-source proprietary apps)'
      : 'FOSS, source-available, or free ad-free zero-tracker apps on GitHub, GitLab, F-Droid, IzzyOnDroid, or Google Play Store';

  const androidDesc =
    params.minAndroidSdk > 0
      ? `Compatible with ${sdkToAndroidLabel(params.minAndroidSdk)} (minSdk <= ${params.minAndroidSdk}) or older if known.`
      : 'Any Android version.';

  const promptLines = [
    `Find up to 10 real, currently active Android apps in the "${params.category}" category matching:`,
    `- Design: ${materialDesc}`,
    `- License/Distribution: ${licenseDesc}`,
    `- Android compatibility: ${androidDesc}`,
    ...(params.mustHaveFeatures.trim()
      ? [`- Extra features: ${params.mustHaveFeatures.trim()}`]
      : []),
    '',
    'For each app, include its exact direct URL (github.com/owner/repo, gitlab.com/..., f-droid.org/packages/..., apt.izzysoft.de/fdroid/index/apk/..., or play.google.com/store/apps/details?id=...).',
    'Prioritize real, well-maintained apps over blog posts or libraries.',
  ];

  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const interaction = await Promise.race([
      ai.interactions.create({
        model: 'gemini-helium',
        input: promptLines.join('\n'),
        tools: [{ type: 'google_search' }],
        generation_config: { thinking_level: 'low' },
        store: false,
      }),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('Google Search request timed out')), 18000);
      }),
    ]);

    const citedSources: Array<{ title: string; url: string }> = [];
    const seenUrls = new Set<string>();
    const addCitation = (url: string, title?: string) => {
      if (!isSafeHttpUrl(url) || seenUrls.has(url)) return;
      seenUrls.add(url);
      citedSources.push({ title: (title || url).slice(0, 120), url });
    };

    for (const step of interaction.steps ?? []) {
      if (step.type === 'model_output') {
        for (const block of step.content ?? []) {
          if (block.type === 'text') {
            for (const ann of block.annotations ?? []) {
              if (ann.type === 'url_citation' && ann.url) {
                addCitation(ann.url, ann.title);
              }
            }
          }
        }
      }
    }

    const rawText = interaction.output_text || '';
    const candidateUrls = new Set<string>();
    for (const m of rawText.matchAll(/https?:\/\/[^\s)>"'\]]+/gi)) {
      candidateUrls.add(m[0].replace(/[.,;:!?]+$/, ''));
    }
    for (const src of citedSources) {
      candidateUrls.add(src.url);
    }

    const seenAppKeys = new Set<string>();
    const appLinks: ParsedAppSource[] = [];
    for (const u of candidateUrls) {
      const parsed = parseAllowedAppSource(u);
      if (!parsed) continue;
      // Skip non-app GitHub/GitLab top-level pages or noisy paths
      if (
        (parsed.provider === 'github' || parsed.provider === 'gitlab') &&
        /\/(topics|search|explore|features|issues|wiki|settings|orgs)$/i.test(parsed.pathSlug)
      ) {
        continue;
      }
      const key = `${parsed.provider}:${parsed.pathSlug.toLowerCase()}`;
      if (seenAppKeys.has(key)) continue;
      seenAppKeys.add(key);
      appLinks.push(parsed);
      if (appLinks.length >= 8) break;
    }

    return { citedSources, appLinks };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      citedSources: [],
      appLinks: [],
      note: `Google Search step skipped (${msg.slice(0, 120)})`,
    };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

interface ServerPersonalization {
  signalWeights: Record<string, number>;
  preferredTerms: string[];
  avoidTerms: string[];
  appAdjustments: Record<string, number>;
}

const ALLOWED_PERS_SIGNALS = new Set([
  'md3e',
  'dynamic-color',
  'compose',
  'older-android',
  'features',
  'foss',
  'direct-apk',
  'active',
  'widgets',
  'offline-light',
  'privacy',
]);

function parsePersonalization(raw: unknown): ServerPersonalization | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const signalWeights: Record<string, number> = {};
  if (obj.signalWeights && typeof obj.signalWeights === 'object') {
    for (const [k, v] of Object.entries(obj.signalWeights as Record<string, unknown>)) {
      if (ALLOWED_PERS_SIGNALS.has(k) && typeof v === 'number' && Number.isFinite(v) && v !== 0) {
        signalWeights[k] = Math.max(-24, Math.min(24, Math.round(v)));
      }
    }
  }
  const cleanTerms = (arr: unknown): string[] =>
    Array.isArray(arr)
      ? arr
          .filter((x): x is string => typeof x === 'string')
          .map((s) => s.trim().toLowerCase().slice(0, 32))
          .filter((s) => s.length >= 2)
          .slice(0, 16)
      : [];
  const preferredTerms = cleanTerms(obj.preferredTerms);
  const avoidTerms = cleanTerms(obj.avoidTerms);
  const appAdjustments: Record<string, number> = {};
  if (obj.appAdjustments && typeof obj.appAdjustments === 'object') {
    const entries = Object.entries(obj.appAdjustments as Record<string, unknown>).slice(0, 40);
    for (const [k, v] of entries) {
      if (typeof v === 'number' && Number.isFinite(v) && v !== 0) {
        appAdjustments[k.toLowerCase().slice(0, 120)] = Math.max(-25, Math.min(25, Math.round(v)));
      }
    }
  }
  const hasAny =
    Object.keys(signalWeights).length > 0 ||
    preferredTerms.length > 0 ||
    avoidTerms.length > 0 ||
    Object.keys(appAdjustments).length > 0;
  return hasAny ? { signalWeights, preferredTerms, avoidTerms, appAdjustments } : null;
}

function computePersonalizationBonus(
  candidate: LiveCandidate,
  md3: ReturnType<typeof detectMd3eSignals>,
  features: string[],
  pers: ServerPersonalization | null
): number {
  if (!pers) return 0;
  let bonus = 0;
  const blob = `${candidate.displayName} ${candidate.description} ${candidate.readmeText} ${md3.elements.join(' ')} ${features.join(' ')}`.toLowerCase();
  const yearMatch = (candidate.lastUpdated || '').match(/(20\d{2})/);
  const year = yearMatch ? Number(yearMatch[1]) : 0;
  const currentYear = new Date().getFullYear();

  const sig: Record<string, boolean> = {
    md3e: md3.elements.includes('Material 3 Expressive'),
    'dynamic-color': md3.elements.includes('Dynamic Color (Monet)'),
    compose: md3.usesJetpackCompose,
    'older-android': typeof candidate.minSdk === 'number' && candidate.minSdk > 0 && candidate.minSdk <= 30,
    features: features.length >= 5,
    foss: candidate.isOpenSource,
    'direct-apk': Boolean(candidate.apkUrl || candidate.fdroidUrl),
    active: year >= currentYear - 1,
    widgets: /\bwidget|glance\b/.test(blob),
    'offline-light': /offline|lightweight|minimal|fast|local[\s-]*first/.test(blob),
    privacy: candidate.isOpenSource || /no ads|zero ads|ad[- ]free|no tracker|privacy/.test(blob),
  };

  for (const [k, w] of Object.entries(pers.signalWeights)) {
    if (sig[k]) bonus += w;
  }

  const key = (candidate.packageName || candidate.displayName).toLowerCase().trim();
  if (pers.appAdjustments[key]) bonus += pers.appAdjustments[key];
  const nameKey = candidate.displayName.toLowerCase().trim();
  if (nameKey !== key && pers.appAdjustments[nameKey]) bonus += pers.appAdjustments[nameKey];

  for (const term of pers.preferredTerms) {
    if (blob.includes(term)) bonus += 6;
  }
  for (const term of pers.avoidTerms) {
    if (blob.includes(term)) bonus -= 6;
  }
  return bonus;
}

app.post('/api/research', async (req, res) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const category = typeof body.category === 'string' ? body.category.trim().slice(0, 120) : '';
  const licenseMode = parseLicenseMode(body.licenseMode);
  const materialType = parseMaterialType(body.materialType);
  const minAndroidSdk = parseMinAndroidSdk(body);
  const mustHaveFeatures: string =
    typeof body.mustHaveFeatures === 'string' ? body.mustHaveFeatures.trim().slice(0, 260) : '';
  const personalization = parsePersonalization(body.personalization);

  if (!category) {
    res.status(400).json({ error: 'Please enter an Android app category or field to research.' });
    return;
  }

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  let clientClosed = false;
  res.on('close', () => {
    if (!res.writableEnded) {
      clientClosed = true;
    }
  });

  const sendEvent = (event: string, data: unknown) => {
    if (clientClosed || res.writableEnded) return;
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  try {
    const persSig = personalization ? JSON.stringify(personalization) : '';
    const cacheKey = `${category.toLowerCase()}|${licenseMode}|${materialType}|${minAndroidSdk}|${mustHaveFeatures.toLowerCase()}|${persSig}`;
    const cachedResult = getCached(searchCache, cacheKey);
    if (cachedResult) {
      sendEvent('status', {
        phase: 'synthesizing',
        message: `Loaded fresh cached results for "${category}"…`,
      });
      for (const q of cachedResult.searchQueriesUsed) {
        sendEvent('search_query', { query: q });
      }
      sendEvent('result', {
        ...cachedResult,
        id: crypto.randomUUID(),
        timestamp: new Date().toISOString(),
      });
      res.end();
      return;
    }

    const categoryTokens = extractCategoryTokens(category);
    const cleanMust = mustHaveFeatures
      .split(/[,;]+/)
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 2)
      .join(' ');

    const materialQueryGroup =
      materialType === 'material-3-expressive'
        ? `("material 3 expressive" OR md3e OR material3)`
        : materialType === 'material-you'
        ? `("material you" OR monet OR "dynamic color")`
        : materialType === 'material-3'
        ? `(material3 OR "material 3" OR md3)`
        : `(material3 OR "material 3" OR "material you" OR md3)`;

    // Two properly parenthesized queries conserve unauthenticated GitHub Search API quota (10 req/min/IP)
    const ghQueries = [
      `${category} android ${materialQueryGroup}`,
      `${category} android compose ${cleanMust}`.trim(),
    ];

    const hasGemini = Boolean(getGeminiClient());
    const googleSearchQueryLabel = [
      category,
      'android',
      materialType === 'any' ? 'material 3' : materialType.replace(/-/g, ' '),
      licenseMode === 'strict-foss'
        ? 'FOSS'
        : licenseMode === 'include-source-available'
        ? 'FOSS OR source-available github'
        : 'free ad-free',
      cleanMust,
    ]
      .filter(Boolean)
      .join(' ');

    const queriesUsed = [
      ...(hasGemini ? [`Google Search: ${googleSearchQueryLabel}`] : []),
      ...ghQueries.map((q) => `GitHub: ${q}`),
      `F-Droid: ${category}`,
    ];

    for (const q of queriesUsed) {
      sendEvent('search_query', { query: q });
    }

    sendEvent('status', {
      phase: 'searching',
      message: hasGemini
        ? `Running Google Search alongside GitHub and F-Droid for "${category}" apps…`
        : `Searching GitHub repositories and F-Droid index for "${category}" apps…`,
    });

    const [ghResponses, fdroidRes, googleRes] = await Promise.all([
      Promise.all(
        ghQueries.map((q) =>
          fetchJsonWithTimeout<GitHubSearchResponse>(
            `https://api.github.com/search/repositories?q=${encodeURIComponent(q)}&sort=stars&order=desc&per_page=10`,
            GITHUB_HEADERS
          )
        )
      ),
      fetchJsonWithTimeout<FDroidSearchResponse>(
        `https://search.f-droid.org/api/search_apps?q=${encodeURIComponent(category)}`,
        DEFAULT_HEADERS
      ),
      hasGemini
        ? searchAppsWithGoogleGrounding({
            category,
            materialType,
            licenseMode,
            minAndroidSdk,
            mustHaveFeatures,
          })
        : Promise.resolve<GoogleGroundedDiscovery>({ citedSources: [], appLinks: [] }),
    ]);

    const anyRateLimited = ghResponses.some((r) => r.rateLimited);
    const repoMap = new Map<string, GitHubRepoItem>();
    for (const resItem of ghResponses) {
      for (const item of resItem.data?.items ?? []) {
        if (!item.full_name || item.archived) continue;
        const blob = `${item.name} ${item.description ?? ''} ${(item.topics ?? []).join(' ')}`.toLowerCase();
        if (
          /\b(awesome-|library|sdk|sample|template|icon-pack|flutter|react-native|kmp-sample)\b/.test(blob) &&
          !/\bapp\b/.test(blob)
        ) {
          continue;
        }
        if (!repoMap.has(item.full_name)) {
          repoMap.set(item.full_name, item);
        }
      }
    }

    if (anyRateLimited && repoMap.size === 0 && (fdroidRes.data?.apps ?? []).length === 0) {
      throw new RateLimitError(
        'Public GitHub search rate limit reached temporarily. Please wait a minute and retry (or configure an optional server GITHUB_TOKEN for high-traffic forks).'
      );
    }

    const preRankedRepos = Array.from(repoMap.values())
      .map((repo) => {
        const rel = computeCategoryRelevance(
          {
            name: repo.name,
            fullName: repo.full_name,
            description: repo.description ?? '',
            topics: repo.topics ?? [],
          },
          categoryTokens
        );
        return { repo, rel };
      })
      .filter(({ rel }) => rel.matched)
      .sort((a, b) => {
        const preScore = (entry: { repo: GitHubRepoItem; rel: { score: number; nameHit: boolean } }) => {
          const r = entry.repo;
          let score = entry.rel.score + Math.log10((r.stargazers_count ?? 1) + 1) * 12;
          const blob = `${r.name} ${r.description ?? ''} ${(r.topics ?? []).join(' ')}`.toLowerCase();
          if (/material[\s-]*(you|3|expressive)|md3|monet/.test(blob)) score += 18;
          if (/compose|jetpack/.test(blob)) score += 12;
          if (/fdroid|f-droid|foss|open[\s-]*source/.test(blob)) score += 6;
          if (/kotlin|java/i.test(r.language ?? '')) score += 8;
          const pushedYear = r.pushed_at ? new Date(r.pushed_at).getFullYear() : 2020;
          if (pushedYear >= 2025) score += 8;
          else if (pushedYear < 2023) score -= 12;
          return score;
        };
        return preScore(b) - preScore(a);
      })
      .map(({ repo }) => repo)
      .slice(0, 12);

    if (clientClosed) return;

    sendEvent('status', {
      phase: 'searching',
      message: `Verifying releases, build.gradle minSdk, licenses, and F-Droid links for ${preRankedRepos.length} candidates…`,
    });

    const enrichedGh = await Promise.all(preRankedRepos.map((repo) => enrichGitHubRepo(repo)));

    const sourcesMap = new Map<string, { title: string; url: string }>();
    const candidates: LiveCandidate[] = [...enrichedGh];

    for (const c of enrichedGh) {
      if (c.repoUrl) sourcesMap.set(c.repoUrl, { title: `GitHub: ${c.fullName || c.name}`, url: c.repoUrl });
      if (c.fdroidUrl) sourcesMap.set(c.fdroidUrl, { title: `F-Droid: ${c.displayName}`, url: c.fdroidUrl });
    }

    // Add F-Droid search results matching category tokens and not already represented by GitHub repos
    for (const item of (fdroidRes.data?.apps ?? []).slice(0, 10)) {
      if (!item.name || !isSafeHttpUrl(item.url)) continue;
      const pkgMatch = item.url.match(/\/packages\/([^/?#]+)/);
      const pkg = pkgMatch?.[1];
      if (pkg && candidates.some((c) => c.packageName === pkg)) continue;
      const fdRel = computeCategoryRelevance(
        { name: item.name, fullName: pkg, description: item.summary || '', topics: [] },
        categoryTokens
      );
      if (!fdRel.matched) continue;
      sourcesMap.set(item.url, { title: `F-Droid: ${item.name}`, url: item.url });
      candidates.push({
        provider: 'fdroid',
        name: item.name,
        displayName: item.name,
        owner: 'F-Droid',
        description: item.summary || '',
        fdroidUrl: item.url,
        packageName: pkg,
        licenseSpdx: 'FOSS (F-Droid)',
        isOpenSource: true,
        licenseType: 'FOSS',
        stars: 0,
        archived: false,
        topics: ['f-droid', 'foss'],
        gradleText: '',
        readmeText: item.summary || '',
      });
    }

    // Add Google Search grounded citations & resolve discovered app links in parallel
    for (const src of googleRes.citedSources) {
      if (!sourcesMap.has(src.url)) {
        sourcesMap.set(src.url, { title: src.title, url: src.url });
      }
    }

    if (googleRes.appLinks.length > 0 && !clientClosed) {
      const existingKeys = new Set<string>();
      for (const c of candidates) {
        if (c.fullName) existingKeys.add(`${c.provider}:${c.fullName.toLowerCase()}`);
        if (c.packageName) existingKeys.add(`pkg:${c.packageName.toLowerCase()}`);
      }
      const newGoogleLinks = googleRes.appLinks
        .filter((link) => {
          if (link.provider === 'github' || link.provider === 'gitlab') {
            return !existingKeys.has(`${link.provider}:${link.pathSlug.toLowerCase()}`);
          }
          return !existingKeys.has(`pkg:${link.pathSlug.toLowerCase()}`);
        })
        .slice(0, 6);

      if (newGoogleLinks.length > 0) {
        sendEvent('status', {
          phase: 'searching',
          message: `Verifying ${newGoogleLinks.length} apps discovered via Google Search…`,
        });
        const resolvedGoogle = await Promise.allSettled(
          newGoogleLinks.map(async (parsed) => {
            if (parsed.provider === 'github' || parsed.provider === 'gitlab') {
              const r = await resolveGitHubOrGitLabCandidate(
                parsed.provider,
                parsed.pathSlug,
                parsed.normalizedUrl
              );
              return r.candidate ?? null;
            }
            if (parsed.provider === 'fdroid') {
              return resolveFDroidCandidate(parsed.pathSlug, parsed.izzyUrl);
            }
            return resolvePlayStoreCandidate(parsed.pathSlug, parsed.normalizedUrl);
          })
        );

        for (const outcome of resolvedGoogle) {
          if (outcome.status !== 'fulfilled' || !outcome.value) continue;
          const gc = outcome.value;
          const dupPkg = gc.packageName && candidates.some((c) => c.packageName === gc.packageName);
          const dupName = gc.fullName && candidates.some((c) => c.fullName?.toLowerCase() === gc.fullName?.toLowerCase());
          if (dupPkg || dupName) continue;
          candidates.push(gc);
          if (gc.repoUrl) sourcesMap.set(gc.repoUrl, { title: `${gc.provider === 'gitlab' ? 'GitLab' : 'GitHub'}: ${gc.fullName || gc.displayName}`, url: gc.repoUrl });
          if (gc.fdroidUrl) sourcesMap.set(gc.fdroidUrl, { title: `F-Droid: ${gc.displayName}`, url: gc.fdroidUrl });
          if (gc.playStoreUrl) sourcesMap.set(gc.playStoreUrl, { title: `Google Play: ${gc.displayName}`, url: gc.playStoreUrl });
        }
      }
    }

    if (clientClosed) return;

    sendEvent('status', {
      phase: 'synthesizing',
      message: 'Applying strict license & Android compatibility filters and ranking matches…',
    });

    const excludedNotes: string[] = [];
    const scoredPassing: Array<{ candidate: LiveCandidate; score: number }> = [];

    for (const c of candidates) {
      if (!passesLicenseMode(c.licenseType, licenseMode)) {
        const modeLabel =
          licenseMode === 'strict-foss' ? 'Strict FOSS Only' : 'FOSS + Source-Available';
        excludedNotes.push(
          `${c.displayName} excluded (${c.licenseType}: ${c.licenseSpdx || 'unverified'} — ${modeLabel}).`
        );
        continue;
      }
      if (minAndroidSdk > 0 && typeof c.minSdk === 'number' && c.minSdk > minAndroidSdk) {
        excludedNotes.push(
          `${c.displayName} excluded (requires ${sdkToAndroidLabel(c.minSdk)} / API ${c.minSdk}, above your API ${minAndroidSdk} limit).`
        );
        continue;
      }
      const md3 = detectMd3eSignals(c);
      if (materialType !== 'any') {
        const hasExpressive = md3.elements.includes('Material 3 Expressive');
        const hasYou = md3.elements.includes('Dynamic Color (Monet)');
        const hasM3 = md3.elements.includes('Material 3 theming') || md3.usesJetpackCompose;
        const matchesMaterial =
          materialType === 'material-3-expressive'
            ? hasExpressive || (md3.usesJetpackCompose && (hasM3 || hasYou))
            : materialType === 'material-you'
            ? hasYou
            : hasM3 || hasExpressive;
        if (!matchesMaterial) {
          excludedNotes.push(
            `${c.displayName} excluded (no verified ${materialType.replace(/-/g, ' ')} signals in repo).`
          );
          continue;
        }
      }
      const features = extractReadmeFeatures(c.readmeText, c.description);
      const score =
        scoreCandidate(
          c,
          md3,
          features,
          mustHaveFeatures,
          licenseMode,
          minAndroidSdk,
          materialType,
          category
        ) + computePersonalizationBonus(c, md3, features, personalization);
      scoredPassing.push({ candidate: c, score });
    }

    // Prefer candidates with verified minSdk <= minAndroidSdk when a device limit is active
    scoredPassing.sort((a, b) => {
      if (minAndroidSdk > 0) {
        const aVerified =
          typeof a.candidate.minSdk === 'number' && a.candidate.minSdk <= minAndroidSdk ? 1 : 0;
        const bVerified =
          typeof b.candidate.minSdk === 'number' && b.candidate.minSdk <= minAndroidSdk ? 1 : 0;
        if (aVerified !== bVerified) return bVerified - aVerified;
      }
      return b.score - a.score;
    });

    const topCandidates = scoredPassing.slice(0, 8);
    if (topCandidates.length === 0) {
      sendEvent('error', {
        message:
          'No live apps from Google Search, GitHub, or F-Droid matched all active filters. Try raising the minimum Android version, switching Material Design type to Any Material, or broadening the category.',
      });
      res.end();
      return;
    }

    const apps: AppRecommendationPayload[] = topCandidates.map((entry, idx) =>
      buildAppProfile(entry.candidate, idx + 1, mustHaveFeatures).app
    );

    const topPick = apps[0];
    const resultPayload: ResearchResultPayload = {
      id: crypto.randomUUID(),
      timestamp: new Date().toISOString(),
      query: {
        category,
        licenseMode,
        materialType,
        minAndroidSdk,
        mustHaveFeatures,
      },
      topPickName: topPick.name,
      topPickRationale: buildTopPickRationale(topPick, category, mustHaveFeatures),
      apps,
      excludedNotes: Array.from(
        new Set([...excludedNotes, ...(googleRes.note ? [googleRes.note] : [])])
      ).slice(0, 8),
      searchQueriesUsed: queriesUsed,
      sources: Array.from(sourcesMap.values()).slice(0, 24),
    };

    setCached(searchCache, cacheKey, resultPayload, SEARCH_CACHE_TTL_MS);
    sendEvent('result', resultPayload);
    res.end();
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : 'Unable to complete live repository search.';
    sendEvent('error', { message });
    res.end();
  }
});

type AppSourceProvider = 'github' | 'gitlab' | 'fdroid' | 'playstore';

interface ParsedAppSource {
  provider: AppSourceProvider;
  pathSlug: string;
  normalizedUrl: string;
  izzyUrl?: string;
}

const VALID_PKG_RE = /^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z0-9_]+)+$/;

function parseAllowedAppSource(rawInput: string): ParsedAppSource | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;

  // Bare owner/repo shorthand -> GitHub
  if (/^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/.test(trimmed)) {
    const clean = trimmed.replace(/\.git$/i, '');
    return {
      provider: 'github',
      pathSlug: clean,
      normalizedUrl: `https://github.com/${clean}`,
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed.startsWith('http') ? trimmed : `https://${trimmed}`);
  } catch {
    return null;
  }

  const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
  const segments = parsed.pathname
    .split('/')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => s.replace(/\.git$/i, ''));

  if (host === 'github.com' && segments.length >= 2) {
    const pathSlug = `${segments[0]}/${segments[1]}`;
    return {
      provider: 'github',
      pathSlug,
      normalizedUrl: `https://github.com/${pathSlug}`,
    };
  }

  if (host === 'gitlab.com' && segments.length >= 2) {
    const dashIdx = segments.indexOf('-');
    const repoParts = dashIdx !== -1 ? segments.slice(0, dashIdx) : segments;
    if (repoParts.length < 2) return null;
    const pathSlug = repoParts.join('/');
    return {
      provider: 'gitlab',
      pathSlug,
      normalizedUrl: `https://gitlab.com/${pathSlug}`,
    };
  }

  // F-Droid package links: f-droid.org/packages/<pkg> or f-droid.org/<lang>/packages/<pkg>
  if (host === 'f-droid.org' || host === 'fdroid.org') {
    const pkgIdx = segments.indexOf('packages');
    const pkg = pkgIdx !== -1 ? segments[pkgIdx + 1] : '';
    if (pkg && VALID_PKG_RE.test(pkg)) {
      return {
        provider: 'fdroid',
        pathSlug: pkg,
        normalizedUrl: `https://f-droid.org/packages/${pkg}/`,
      };
    }
    return null;
  }

  // IzzyOnDroid F-Droid repo links: apt.izzysoft.de/fdroid/index/apk/<pkg>
  if (host === 'apt.izzysoft.de') {
    const apkIdx = segments.indexOf('apk');
    const pkg = apkIdx !== -1 ? segments[apkIdx + 1] : '';
    if (pkg && VALID_PKG_RE.test(pkg)) {
      return {
        provider: 'fdroid',
        pathSlug: pkg,
        normalizedUrl: `https://f-droid.org/packages/${pkg}/`,
        izzyUrl: `https://apt.izzysoft.de/fdroid/index/apk/${pkg}`,
      };
    }
    return null;
  }

  // Google Play Store links: play.google.com/store/apps/details?id=<pkg>
  if (host === 'play.google.com') {
    const id = (parsed.searchParams.get('id') || '').trim();
    if (id && VALID_PKG_RE.test(id)) {
      return {
        provider: 'playstore',
        pathSlug: id,
        normalizedUrl: `https://play.google.com/store/apps/details?id=${encodeURIComponent(id)}`,
      };
    }
    return null;
  }

  return null;
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, dec) => String.fromCharCode(Number(dec)))
    .replace(/\s+/g, ' ')
    .trim();
}

function androidVersionStringToSdk(text: string): number | undefined {
  const m = text.match(/\b(\d{1,2})(?:\.(\d))?/);
  if (!m) return undefined;
  const major = Number(m[1]);
  const minor = m[2] ? Number(m[2]) : 0;
  const map: Record<string, number> = {
    '4.4': 19,
    '5.0': 21,
    '5.1': 22,
    '6.0': 23,
    '7.0': 24,
    '7.1': 25,
    '8.0': 26,
    '8.1': 27,
    '9.0': 28,
    '10.0': 29,
    '11.0': 30,
    '12.0': 31,
    '13.0': 33,
    '14.0': 34,
    '15.0': 35,
  };
  return map[`${major}.${minor}`] ?? map[`${major}.0`];
}

function extractMetaTag(html: string, name: string): string {
  const patterns = [
    new RegExp(`<meta[^>]+(?:property|name)=["']${name}["'][^>]+content=["']([^"']+)["']`, 'i'),
    new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${name}["']`, 'i'),
  ];
  for (const re of patterns) {
    const m = html.match(re);
    if (m?.[1]) return decodeHtmlEntities(m[1]);
  }
  return '';
}

async function resolveGitHubOrGitLabCandidate(
  provider: 'github' | 'gitlab',
  pathSlug: string,
  normalizedUrl: string
): Promise<{ candidate: LiveCandidate | null; rateLimited?: boolean; error?: string }> {
  if (provider === 'github') {
    const cacheKey = `gh:${pathSlug.toLowerCase()}`;
    const cached = getCached(repoCache, cacheKey);
    if (cached) return { candidate: cached };
    const repoRes = await fetchJsonWithTimeout<GitHubRepoItem>(
      `https://api.github.com/repos/${pathSlug}`,
      GITHUB_HEADERS,
      7000
    );
    if (repoRes.rateLimited) {
      return {
        candidate: null,
        rateLimited: true,
        error:
          'Public GitHub rate limit reached temporarily. Please wait a minute and retry (or set an optional GITHUB_TOKEN on the server).',
      };
    }
    if (!repoRes.data) {
      return {
        candidate: null,
        error: `Could not access GitHub repository "${pathSlug}". Check that the link is correct and the repository is public.`,
      };
    }
    const candidate = await enrichGitHubRepo(repoRes.data);
    return { candidate };
  }

  const cacheKey = `gl:${pathSlug.toLowerCase()}`;
  const cached = getCached(repoCache, cacheKey);
  if (cached) return { candidate: cached };

  interface GitLabProject {
    name?: string;
    path_with_namespace?: string;
    namespace?: { name?: string };
    web_url?: string;
    description?: string;
    star_count?: number;
    default_branch?: string;
    last_activity_at?: string;
    topics?: string[];
    archived?: boolean;
    license?: { key?: string; name?: string } | null;
  }
  interface GitLabRelease {
    tag_name?: string;
    released_at?: string;
    _links?: { self?: string };
  }

  const encodedSlug = encodeURIComponent(pathSlug);
  const projRes = await fetchJsonWithTimeout<GitLabProject>(
    `https://gitlab.com/api/v4/projects/${encodedSlug}?license=true`,
    DEFAULT_HEADERS,
    7000
  );
  if (!projRes.data) {
    return {
      candidate: null,
      error: `Could not access GitLab repository "${pathSlug}". Check that the link is correct and the repository is public.`,
    };
  }
  const proj = projRes.data;
  const branch = encodeURIComponent(proj.default_branch || 'main');

  const [releasesRes, gradleKts, gradleGroovy, libsToml, rootGradleKts, rootGradleGroovy, readmeText] =
    await Promise.all([
      fetchJsonWithTimeout<GitLabRelease[]>(
        `https://gitlab.com/api/v4/projects/${encodedSlug}/releases?per_page=1`,
        DEFAULT_HEADERS,
        5500
      ),
      fetchTextWithTimeout(
        `https://gitlab.com/api/v4/projects/${encodedSlug}/repository/files/app%2Fbuild.gradle.kts/raw?ref=${branch}`,
        DEFAULT_HEADERS,
        5000
      ),
      fetchTextWithTimeout(
        `https://gitlab.com/api/v4/projects/${encodedSlug}/repository/files/app%2Fbuild.gradle/raw?ref=${branch}`,
        DEFAULT_HEADERS,
        5000
      ),
      fetchTextWithTimeout(
        `https://gitlab.com/api/v4/projects/${encodedSlug}/repository/files/gradle%2Flibs.versions.toml/raw?ref=${branch}`,
        DEFAULT_HEADERS,
        4500
      ),
      fetchTextWithTimeout(
        `https://gitlab.com/api/v4/projects/${encodedSlug}/repository/files/build.gradle.kts/raw?ref=${branch}`,
        DEFAULT_HEADERS,
        4000
      ),
      fetchTextWithTimeout(
        `https://gitlab.com/api/v4/projects/${encodedSlug}/repository/files/build.gradle/raw?ref=${branch}`,
        DEFAULT_HEADERS,
        4000
      ),
      fetchTextWithTimeout(
        `https://gitlab.com/api/v4/projects/${encodedSlug}/repository/files/README.md/raw?ref=${branch}`,
        DEFAULT_HEADERS,
        5500
      ),
    ]);

  const appGradleText = [gradleKts, gradleGroovy].filter(Boolean).join('\n');
  const gradleText = [appGradleText, libsToml, rootGradleKts, rootGradleGroovy]
    .filter(Boolean)
    .join('\n');
  const gradleMinSdk = gradleText ? parseMinSdk(gradleText) : undefined;
  const readmeMinSdk =
    gradleMinSdk === undefined ? parseMinSdkFromReadme(readmeText || '') : undefined;
  const minSdk = gradleMinSdk ?? readmeMinSdk;
  const minSdkSource: 'gradle' | 'readme' | undefined =
    gradleMinSdk !== undefined
      ? 'gradle'
      : readmeMinSdk !== undefined
      ? 'readme'
      : undefined;
  const packageName = appGradleText
    ? parseApplicationId(appGradleText)
    : gradleText
    ? parseApplicationId(gradleText)
    : undefined;
  let fdroidUrl: string | undefined;
  if (packageName) {
    const fdRes = await fetchJsonWithTimeout<FDroidPackageInfo>(
      `https://f-droid.org/api/v1/packages/${encodeURIComponent(packageName)}`,
      DEFAULT_HEADERS,
      3500
    );
    if (fdRes.data?.packageName) {
      fdroidUrl = `https://f-droid.org/packages/${fdRes.data.packageName}/`;
    }
  }

  const latestRel = releasesRes.data?.[0];
  const rawGitLabLicense = proj.license?.name || proj.license?.key || undefined;

  const rawBase = `https://gitlab.com/${proj.path_with_namespace || pathSlug}/-/raw/${
    proj.default_branch || 'main'
  }`;
  const needsLicenseFetch =
    !rawGitLabLicense || /^(noassertion|other|unknown)$/i.test(rawGitLabLicense.trim());
  const licenseFileText = needsLicenseFetch
    ? await fetchRepoLicenseText(rawBase, DEFAULT_HEADERS)
    : '';
  const detectedLicense = detectRepoLicense(
    rawGitLabLicense,
    licenseFileText,
    readmeText || '',
    'gitlab'
  );

  const candidate: LiveCandidate = {
    provider: 'gitlab',
    name: proj.name || pathSlug.split('/').pop() || pathSlug,
    displayName: extractReadmeDisplayName(readmeText || '', proj.name || pathSlug.split('/').pop() || ''),
    owner: proj.namespace?.name || pathSlug.split('/')[0],
    fullName: proj.path_with_namespace || pathSlug,
    description: proj.description || '',
    repoUrl: proj.web_url || normalizedUrl,
    fdroidUrl,
    releaseUrl: isSafeHttpUrl(latestRel?._links?.self)
      ? latestRel!._links!.self
      : `${normalizedUrl}/-/releases`,
    latestVersion: latestRel?.tag_name || undefined,
    lastUpdated: formatMonthYear(latestRel?.released_at || proj.last_activity_at),
    pushedAt: latestRel?.released_at || proj.last_activity_at,
    licenseSpdx: detectedLicense.licenseName,
    licenseType: detectedLicense.licenseType,
    isOpenSource: detectedLicense.isOpenSource,
    stars: proj.star_count ?? 0,
    archived: Boolean(proj.archived),
    topics: proj.topics ?? [],
    packageName,
    minSdk,
    minSdkSource,
    gradleText,
    readmeText: readmeText || '',
    screenshots: extractScreenshotsFromReadme(readmeText || '', rawBase),
  };
  setCached(repoCache, cacheKey, candidate, REPO_CACHE_TTL_MS);
  return { candidate };
}

async function resolveFDroidCandidate(
  pkg: string,
  izzyUrl?: string
): Promise<LiveCandidate | null> {
  const cacheKey = `fd:${pkg.toLowerCase()}`;
  const cached = getCached(repoCache, cacheKey);
  if (cached) return { ...cached, izzyUrl: izzyUrl || cached.izzyUrl };

  const [apiRes, htmlText] = await Promise.all([
    fetchJsonWithTimeout<FDroidPackageInfo>(
      `https://f-droid.org/api/v1/packages/${encodeURIComponent(pkg)}`,
      DEFAULT_HEADERS,
      6000
    ),
    fetchTextWithTimeout(
      `https://f-droid.org/en/packages/${encodeURIComponent(pkg)}/`,
      DEFAULT_HEADERS,
      6000
    ),
  ]);

  const foundOnFdroid = Boolean(apiRes.data?.packageName || (htmlText && !/404\s+Not\s+Found/i.test(htmlText.slice(0, 600))));
  if (!foundOnFdroid && !izzyUrl) return null;

  const html = htmlText || '';
  const fdroidUrl = apiRes.data?.packageName || html ? `https://f-droid.org/packages/${pkg}/` : undefined;

  const fdroidScreenshots = extractScreenshotsFromFDroidHtml(html);

  // Check if F-Droid links to a GitHub/GitLab source repository so we can enrich full minSdk/README/MD3E signals
  const sourceLinkMatch = html.match(/href=["'](https?:\/\/(?:github|gitlab)\.com\/[^"'?#]+)["'][^>]*>\s*Source Code/i);
  const linkedRepoUrl = sourceLinkMatch?.[1];
  if (linkedRepoUrl) {
    const parsedLinked = parseAllowedAppSource(linkedRepoUrl);
    if (parsedLinked && (parsedLinked.provider === 'github' || parsedLinked.provider === 'gitlab')) {
      const enriched = await resolveGitHubOrGitLabCandidate(
        parsedLinked.provider,
        parsedLinked.pathSlug,
        parsedLinked.normalizedUrl
      );
      if (enriched.candidate) {
        const mergedShots = dedupeCapScreenshots([
          ...fdroidScreenshots,
          ...(enriched.candidate.screenshots ?? []),
        ]);
        const merged: LiveCandidate = {
          ...enriched.candidate,
          packageName: enriched.candidate.packageName || pkg,
          fdroidUrl: fdroidUrl || enriched.candidate.fdroidUrl,
          izzyUrl: izzyUrl || enriched.candidate.izzyUrl,
          latestVersion:
            enriched.candidate.latestVersion || apiRes.data?.packages?.[0]?.versionName || undefined,
          screenshots: mergedShots,
        };
        setCached(repoCache, cacheKey, merged, REPO_CACHE_TTL_MS);
        return merged;
      }
    }
  }

  // Fallback to pure F-Droid / IzzyOnDroid metadata
  const ogTitle = extractMetaTag(html, 'og:title');
  const titleClean = ogTitle ? ogTitle.replace(/\s*\|\s*F-Droid.*$/i, '').trim() : '';
  const summaryMatch = html.match(/class=["']package-summary["'][^>]*>([\s\S]*?)<\/div>/i);
  const descMatch = html.match(/class=["']package-description["'][^>]*>([\s\S]*?)<\/div>/i);
  const licenseMatch = html.match(/License:\s*<\/strong>\s*([^<\n]+)/i) || html.match(/href=["'][^"']*licenses[^"']*["'][^>]*>([^<]+)</i);
  const authorMatch = html.match(/class=["']package-author["'][^>]*>[\s\S]*?<a[^>]*>([^<]+)<\/a>/i);
  const summary = summaryMatch?.[1]
    ? decodeHtmlEntities(summaryMatch[1].replace(/<[^>]+>/g, ''))
    : extractMetaTag(html, 'og:description');
  const descriptionHtml = descMatch?.[1]
    ? decodeHtmlEntities(descMatch[1].replace(/<[^>]+>/g, ' '))
    : '';
  const minSdkFromHtml =
    html.match(/requires\s+Android\s+(\d+(?:\.\d)?)/i)?.[1]
      ? androidVersionStringToSdk(html.match(/requires\s+Android\s+(\d+(?:\.\d)?)/i)![1])
      : undefined;
  const latestVersion = apiRes.data?.packages?.[0]?.versionName || undefined;
  const licenseSpdx = licenseMatch?.[1] ? decodeHtmlEntities(licenseMatch[1]) : 'FOSS';

  const candidate: LiveCandidate = {
    provider: 'fdroid',
    name: titleClean || pkg.split('.').pop() || pkg,
    displayName: titleClean || pkg.split('.').pop() || pkg,
    owner: authorMatch?.[1] ? decodeHtmlEntities(authorMatch[1]) : 'F-Droid contributor',
    description: summary || `Open-source Android package (${pkg}) distributed on F-Droid.`,
    repoUrl: linkedRepoUrl,
    fdroidUrl,
    izzyUrl,
    latestVersion,
    lastUpdated: 'F-Droid',
    licenseSpdx,
    licenseType: 'FOSS',
    isOpenSource: true,
    stars: 0,
    archived: false,
    topics: [],
    packageName: pkg,
    minSdk: minSdkFromHtml,
    minSdkSource: minSdkFromHtml ? 'readme' : undefined,
    gradleText: '',
    readmeText: `${summary}\n${descriptionHtml}`,
    screenshots: fdroidScreenshots,
  };
  setCached(repoCache, cacheKey, candidate, REPO_CACHE_TTL_MS);
  return candidate;
}

async function resolvePlayStoreCandidate(
  pkg: string,
  playStoreUrl: string
): Promise<LiveCandidate | null> {
  const cacheKey = `ps:${pkg.toLowerCase()}`;
  const cached = getCached(repoCache, cacheKey);
  if (cached) return cached;

  // Run F-Droid lookup in parallel so FOSS apps on Play Store get full open-source enrichment automatically
  const [fdroidCandidate, htmlText] = await Promise.all([
    resolveFDroidCandidate(pkg).catch(() => null),
    fetchTextWithTimeout(
      `https://play.google.com/store/apps/details?id=${encodeURIComponent(pkg)}&hl=en&gl=US`,
      {
        ...DEFAULT_HEADERS,
        'Accept-Language': 'en-US,en;q=0.9',
      },
      7500
    ),
  ]);

  const playScreenshots = htmlText ? extractScreenshotsFromPlayStoreHtml(htmlText) : [];

  if (fdroidCandidate) {
    const mergedShots = dedupeCapScreenshots([
      ...(fdroidCandidate.screenshots ?? []),
      ...playScreenshots,
    ]);
    const merged: LiveCandidate = {
      ...fdroidCandidate,
      playStoreUrl,
      screenshots: mergedShots,
    };
    setCached(repoCache, cacheKey, merged, REPO_CACHE_TTL_MS);
    return merged;
  }

  if (!htmlText || /requested URL was not found/i.test(htmlText.slice(0, 2000))) {
    return null;
  }

  const ogTitle = extractMetaTag(htmlText, 'og:title');
  const title = ogTitle
    ? ogTitle.replace(/\s*-\s*Apps on Google Play$/i, '').trim()
    : pkg.split('.').pop() || pkg;
  const ogDesc = extractMetaTag(htmlText, 'og:description');
  const devMatch =
    htmlText.match(/\/store\/apps\/dev(?:eloper)?\?id=[^"'\\]+[^>]*>([^<]{2,60})<\/a>/i) ||
    htmlText.match(/"author"\s*:\s*\{[^}]*"name"\s*:\s*"([^"]{2,60})"/i);
  const requiresAndroidMatch =
    htmlText.match(/Requires Android["'\s,:\]<>a-z0-9/=-]{0,80}?(\d{1,2}(?:\.\d)?)\s*(?:and up|\+)/i) ||
    htmlText.match(/Android\s+(\d{1,2}(?:\.\d)?)\s+and up/i);
  const updatedMatch = htmlText.match(/Updated on["'\s,:\]<>a-z0-9/=-]{0,80}?([A-Z][a-z]{2}\s+\d{1,2},\s+\d{4})/i);
  const minSdk = requiresAndroidMatch?.[1] ? androidVersionStringToSdk(requiresAndroidMatch[1]) : undefined;
  const hasAds = /\bContains ads\b/i.test(htmlText);
  const hasInApp = /\bIn-app purchases\b/i.test(htmlText);

  const ldJsonDescMatch = htmlText.match(/"description"\s*:\s*"((?:\\.|[^"\\]){20,1600})"/);
  let richDesc = ogDesc;
  if (!richDesc && ldJsonDescMatch?.[1]) {
    try {
      richDesc = JSON.parse(`"${ldJsonDescMatch[1]}"`) as string;
    } catch {
      richDesc = ldJsonDescMatch[1];
    }
  }

  const notes: string[] = [];
  if (hasAds) notes.push('Play Store listing mentions "Contains ads"');
  if (hasInApp) notes.push('Play Store listing mentions in-app purchases');

  const candidate: LiveCandidate = {
    provider: 'playstore',
    name: title,
    displayName: title,
    owner: devMatch?.[1] ? decodeHtmlEntities(devMatch[1]) : 'Google Play developer',
    description: richDesc || `Android app (${pkg}) listed on Google Play Store.`,
    playStoreUrl,
    latestVersion: 'Play Store latest',
    lastUpdated: updatedMatch?.[1] || 'Google Play',
    licenseSpdx: 'Proprietary (Play Store)',
    licenseType: 'Free Proprietary',
    isOpenSource: false,
    stars: 0,
    archived: false,
    topics: [],
    packageName: pkg,
    minSdk,
    minSdkSource: minSdk ? 'readme' : undefined,
    gradleText: '',
    readmeText: `${title}\n${richDesc}\n${notes.join('\n')}`,
    screenshots: playScreenshots,
  };
  setCached(repoCache, cacheKey, candidate, REPO_CACHE_TTL_MS);
  return candidate;
}

function estimateExistingAppScore(
  raw: Record<string, unknown>,
  mustHaveFeatures: string,
  licenseMode: LicenseMode,
  minAndroidSdk: number,
  materialType: MaterialType = 'any'
): number {
  let score = 0;
  const md3e = Array.isArray(raw.md3eElements)
    ? raw.md3eElements.map((s: unknown) => String(s).toLowerCase())
    : [];
  const features = Array.isArray(raw.features) ? raw.features.map((s: unknown) => String(s)) : [];
  const joinedMd3 = md3e.join(' ');
  const summary = String(raw.summary || '').toLowerCase();
  const minSdk = typeof raw.minSdk === 'number' ? raw.minSdk : 0;
  const isFoss = raw.licenseType === 'FOSS' || raw.isOpenSource === true;
  const isSourceAvailable = raw.licenseType === 'Source-Available';

  if (/expressive/.test(joinedMd3)) score += materialType === 'material-3-expressive' ? 52 : 32;
  if (/dynamic colou?r|monet/.test(joinedMd3)) score += materialType === 'material-you' ? 42 : 18;
  if (/material 3/.test(joinedMd3)) score += materialType === 'material-3' ? 36 : 10;
  if (/wavy/.test(joinedMd3)) score += materialType === 'material-3-expressive' ? 18 : 10;
  if (/floating/.test(joinedMd3)) score += materialType === 'material-3-expressive' ? 14 : 8;
  if (raw.usesJetpackCompose) {
    score += materialType === 'material-3' || materialType === 'material-3-expressive' ? 22 : 16;
  }

  score += Math.min(features.length * 3, 18);
  score += 18; // baseline adoption parity when star count is absent on stored cards
  if (isFoss) score += 10;
  else if (isSourceAvailable) score += 5;
  if (licenseMode === 'strict-foss' && isFoss) score += 5;
  if (minAndroidSdk > 0 && minSdk > 0 && minSdk <= minAndroidSdk) score += 8;
  if (minSdk > 0) score += 4;

  const links = Array.isArray(raw.downloadLinks) ? raw.downloadLinks : [];
  if (links.some((l) => /apk/i.test(String((l as Record<string, unknown>)?.label || '')))) score += 10;
  if (links.some((l) => /f-droid/i.test(String((l as Record<string, unknown>)?.label || '')))) score += 9;

  if (mustHaveFeatures.trim()) {
    const searchable = `${raw.name || ''} ${summary} ${features.join(' ')} ${joinedMd3}`.toLowerCase();
    for (const term of mustHaveFeatures.split(/[,;]+/).map((s) => s.trim().toLowerCase()).filter(Boolean)) {
      if (searchable.includes(term)) score += 18;
    }
  }

  return Math.round(score * 10) / 10;
}

app.post('/api/evaluate-repo', async (req, res) => {
  const body = req.body ?? {};
  const rawRepoUrl = typeof body.repoUrl === 'string' ? body.repoUrl.trim().slice(0, 300) : '';
  const query = body.query && typeof body.query === 'object' ? (body.query as Record<string, unknown>) : {};
  const category = typeof query.category === 'string' ? query.category.trim().slice(0, 120) : 'Android';
  const licenseMode = parseLicenseMode(query.licenseMode);
  const materialType = parseMaterialType(query.materialType);
  const minAndroidSdk = parseMinAndroidSdk(query);
  const mustHaveFeatures =
    typeof query.mustHaveFeatures === 'string' ? query.mustHaveFeatures.trim().slice(0, 260) : '';
  const existingApps: Array<Record<string, unknown>> = Array.isArray(body.existingApps)
    ? body.existingApps
        .filter((a: unknown): a is Record<string, unknown> => Boolean(a && typeof a === 'object'))
        .slice(0, 12)
    : [];

  const parsedSource = parseAllowedAppSource(rawRepoUrl);
  if (!parsedSource) {
    res.status(400).json({
      error:
        'Please paste a valid GitHub, GitLab, F-Droid, IzzyOnDroid, or Google Play Store link.',
    });
    return;
  }

  try {
    let candidate: LiveCandidate | null = null;

    if (parsedSource.provider === 'github' || parsedSource.provider === 'gitlab') {
      const resolved = await resolveGitHubOrGitLabCandidate(
        parsedSource.provider,
        parsedSource.pathSlug,
        parsedSource.normalizedUrl
      );
      if (resolved.rateLimited) {
        res.status(429).json({ error: resolved.error });
        return;
      }
      if (!resolved.candidate) {
        res.status(404).json({ error: resolved.error || 'Repository not found.' });
        return;
      }
      candidate = resolved.candidate;
    } else if (parsedSource.provider === 'fdroid') {
      candidate = await resolveFDroidCandidate(parsedSource.pathSlug, parsedSource.izzyUrl);
      if (!candidate) {
        res.status(404).json({
          error: `Could not find F-Droid package "${parsedSource.pathSlug}". Check the link and try again.`,
        });
        return;
      }
    } else {
      candidate = await resolvePlayStoreCandidate(parsedSource.pathSlug, parsedSource.normalizedUrl);
      if (!candidate) {
        res.status(404).json({
          error: `Could not load Google Play listing for "${parsedSource.pathSlug}". Verify the package link is public.`,
        });
        return;
      }
    }

    const md3 = detectMd3eSignals(candidate);
    const features = extractReadmeFeatures(candidate.readmeText, candidate.description);
    const submittedScore = scoreCandidate(
      candidate,
      md3,
      features,
      mustHaveFeatures,
      licenseMode,
      minAndroidSdk,
      materialType
    );

    const filterViolations: string[] = [];
    if (!passesLicenseMode(candidate.licenseType, licenseMode)) {
      filterViolations.push(
        `License "${candidate.licenseSpdx || 'Unspecified'}" (${candidate.licenseType}) does not match your current license filter.`
      );
    }
    if (minAndroidSdk > 0 && typeof candidate.minSdk === 'number' && candidate.minSdk > minAndroidSdk) {
      filterViolations.push(
        `Verified minSdk is API ${candidate.minSdk} (${sdkToAndroidLabel(candidate.minSdk)}), which exceeds your minimum Android limit (API ≤ ${minAndroidSdk}).`
      );
    }

    // Compare deterministically against existing list items
    let insertedRank = 1;
    for (const raw of existingApps) {
      const existingScore = estimateExistingAppScore(
        raw,
        mustHaveFeatures,
        licenseMode,
        minAndroidSdk,
        materialType
      );
      if (existingScore > submittedScore) {
        insertedRank += 1;
      }
    }
    insertedRank = Math.max(1, Math.min(existingApps.length + 1, insertedRank));

    const { app: builtApp, matchedMustHaves } = buildAppProfile(
      candidate,
      insertedRank,
      mustHaveFeatures
    );

    const reasons: string[] = [];
    if (md3.elements.length > 0) reasons.push(`signals ${md3.elements.slice(0, 3).join(', ')}`);
    if (md3.usesJetpackCompose) reasons.push('uses Jetpack Compose');
    if (candidate.stars > 0) reasons.push(`has ${candidate.stars.toLocaleString()} stars`);
    if (builtApp.downloadLinks.some((l) => l.label === 'Direct APK')) reasons.push('ships direct APK assets');
    if (candidate.fdroidUrl) reasons.push('is listed on F-Droid');
    if (candidate.playStoreUrl) reasons.push('is listed on Google Play');
    if (matchedMustHaves.length > 0) reasons.push(`matches ${matchedMustHaves.join(', ')}`);

    const rankExplanation = `Placed at Rank #${insertedRank} out of ${existingApps.length + 1} via live metadata scoring — ${
      reasons.length > 0 ? reasons.join(', ') : 'evaluated from store/repo metadata, license, and compatibility'
    }.`;

    const evaluatedApp: AppRecommendationPayload = {
      ...builtApp,
      userSubmitted: true,
      rankExplanation,
    };

    const existingTopName = existingApps[0]?.name ? String(existingApps[0].name) : evaluatedApp.name;
    const topPickName = insertedRank === 1 ? evaluatedApp.name : existingTopName;
    const topPickRationale =
      insertedRank === 1
        ? buildTopPickRationale(evaluatedApp, category, mustHaveFeatures)
        : '';

    const sourceLabel =
      candidate.provider === 'gitlab'
        ? 'GitLab'
        : candidate.provider === 'github'
        ? 'GitHub'
        : candidate.provider === 'playstore'
        ? 'Google Play'
        : 'F-Droid';

    const sources: Array<{ title: string; url: string }> = [
      {
        title: `${sourceLabel}: ${evaluatedApp.name}`,
        url: candidate.repoUrl || candidate.playStoreUrl || candidate.fdroidUrl || parsedSource.normalizedUrl,
      },
    ];
    if (candidate.fdroidUrl && !sources.some((s) => s.url === candidate.fdroidUrl)) {
      sources.push({ title: `F-Droid: ${evaluatedApp.name}`, url: candidate.fdroidUrl });
    }
    if (candidate.playStoreUrl && !sources.some((s) => s.url === candidate.playStoreUrl)) {
      sources.push({ title: `Google Play: ${evaluatedApp.name}`, url: candidate.playStoreUrl });
    }

    res.json({
      evaluatedApp,
      insertedRank,
      rankExplanation,
      topPickName,
      topPickRationale,
      filterViolations,
      sources,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unable to evaluate app link right now.';
    res.status(500).json({ error: message });
  }
});

async function startServer() {
  if (isProduction) {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build output not found. Run npm run build first.');
      }
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`MD3E App Finder server listening on http://localhost:${PORT}`);
  });
}

startServer();
