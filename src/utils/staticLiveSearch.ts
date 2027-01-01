import type {
  AppRecommendation,
  DownloadLink,
  GroundedSource,
  LicenseMode,
  LicenseType,
  MaterialType,
  ResearchQuery,
  ResearchResult,
} from '../types.ts';
import {
  applyPersonalizationToApps,
  type PersonalizationProfile,
} from './personalization.ts';

const API_TO_ANDROID: Record<number, string> = {
  19: 'Android 4.4+',
  21: 'Android 5.0+',
  22: 'Android 5.1+',
  23: 'Android 6.0+',
  24: 'Android 7.0+',
  26: 'Android 8.0+',
  27: 'Android 8.1+',
  28: 'Android 9.0+',
  29: 'Android 10+',
  30: 'Android 11+',
  31: 'Android 12+',
  33: 'Android 13+',
  34: 'Android 14+',
  35: 'Android 15+',
};

const FOSS_RE =
  /\b(GPL|AGPL|LGPL|APACHE|MIT|BSD|MPL|ISC|EPL|UNLICENSE|WTFPL|CC0|ZLIB|BSL[- ]?1\.0|EUPL|CDDL|ARTISTIC)\b/i;

function passesLicenseModeStatic(licenseType: LicenseType, mode: LicenseMode): boolean {
  if (mode === 'strict-foss') return licenseType === 'FOSS';
  if (mode === 'include-source-available') {
    return licenseType === 'FOSS' || licenseType === 'Source-Available';
  }
  return true;
}

function isStrictFossSpdx(spdx: string): boolean {
  if (!spdx) return false;
  if (
    /noassertion|proprietary|commercial|non[- ]?commercial|by[- ]?nc|source[- ]available|all rights reserved|custom|bsl[- ]?1\.1|business source|sspl|polyform|commons clause|elastic[- ]?2|fsl|fair source/i.test(
      spdx
    )
  ) {
    return false;
  }
  return FOSS_RE.test(spdx);
}

function extractLicenseStatic(rawText: string): {
  licenseName: string;
  licenseType: LicenseType;
  isOpenSource: boolean;
} | null {
  const text = rawText.slice(0, 2600);
  if (!text.trim()) return null;

  const ccMatch = text.match(
    /\bCC[\s_-]*BY[\s_-]*NC(?:[\s_-]*(SA|ND))?(?:[\s_-]*(\d\.\d))?\b/i
  );
  if (ccMatch) {
    const suffix = ccMatch[1] ? `-${ccMatch[1].toUpperCase()}` : '';
    const ver = ccMatch[2] ? ` ${ccMatch[2]}` : '';
    return { licenseName: `CC BY-NC${suffix}${ver}`, licenseType: 'Source-Available', isOpenSource: false };
  }
  const ccFullMatch = text.match(
    /Creative Commons Attribution[\s-]*NonCommercial(?:[\s-]*(ShareAlike|NoDerivatives|NoDerivs))?(?:\s+(\d\.\d))?/i
  );
  if (ccFullMatch) {
    const mod = ccFullMatch[1] ? (/share/i.test(ccFullMatch[1]) ? '-SA' : '-ND') : '';
    const ver = ccFullMatch[2] ? ` ${ccFullMatch[2]}` : ' 4.0';
    return { licenseName: `CC BY-NC${mod}${ver}`, licenseType: 'Source-Available', isOpenSource: false };
  }
  if (/polyform\s+noncommercial/i.test(text)) {
    return { licenseName: 'PolyForm Noncommercial', licenseType: 'Source-Available', isOpenSource: false };
  }
  if (/business source license|\bBSL[- ]?1\.1\b/i.test(text)) {
    return { licenseName: 'BSL-1.1', licenseType: 'Source-Available', isOpenSource: false };
  }
  if (/server side public license|\bSSPL\b/i.test(text)) {
    return { licenseName: 'SSPL', licenseType: 'Source-Available', isOpenSource: false };
  }
  if (/commons clause/i.test(text)) {
    return { licenseName: 'Commons Clause', licenseType: 'Source-Available', isOpenSource: false };
  }
  if (/\bnon[- ]commercial\b|\bno commercial use\b/i.test(text)) {
    return { licenseName: 'Non-Commercial (Source-Available)', licenseType: 'Source-Available', isOpenSource: false };
  }
  if (/\bsource[- ]available\b/i.test(text)) {
    return { licenseName: 'Source-Available', licenseType: 'Source-Available', isOpenSource: false };
  }
  if (/\ball rights reserved\b/i.test(text)) {
    return { licenseName: 'All Rights Reserved', licenseType: 'Source-Available', isOpenSource: false };
  }

  const fossPatterns: Array<[RegExp, string]> = [
    [/\bAGPL[- ]?3(?:\.0)?\b|GNU Affero General Public License.*3/i, 'AGPL-3.0'],
    [/\bGPL[- ]?3(?:\.0)?\b|GNU General Public License.*version 3/i, 'GPL-3.0'],
    [/\bGPL[- ]?2(?:\.0)?\b|GNU General Public License.*version 2/i, 'GPL-2.0'],
    [/\bLGPL[- ]?3(?:\.0)?\b|GNU Lesser General Public License.*3/i, 'LGPL-3.0'],
    [/\bApache[- ]2\.0\b|Apache License.*Version 2\.0/i, 'Apache-2.0'],
    [/\bMPL[- ]?2\.0\b|Mozilla Public License.*2\.0/i, 'MPL-2.0'],
    [/\bMIT License\b|\bPermission is hereby granted, free of charge\b/i, 'MIT'],
    [/\bBSD[- ]3[- ]Clause\b/i, 'BSD-3-Clause'],
    [/\bBSD[- ]2[- ]Clause\b/i, 'BSD-2-Clause'],
    [/\bISC License\b/i, 'ISC'],
    [/\bEPL[- ]?2\.0\b/i, 'EPL-2.0'],
    [/\bCC0[- ]1\.0\b|Creative Commons Zero/i, 'CC0-1.0'],
    [/\bUnlicense\b/i, 'Unlicense'],
    [/\bBSL[- ]?1\.0\b|Boost Software License/i, 'BSL-1.0'],
  ];
  for (const [pat, name] of fossPatterns) {
    if (pat.test(text)) return { licenseName: name, licenseType: 'FOSS', isOpenSource: true };
  }
  return null;
}

function detectRepoLicenseStatic(
  rawSpdx: string,
  licenseFileText: string,
  readme: string
): { licenseName: string; licenseType: LicenseType; isOpenSource: boolean } {
  const cleaned = rawSpdx.trim();
  const isAmbiguous = !cleaned || /^(noassertion|other|unknown)$/i.test(cleaned);
  if (!isAmbiguous) {
    if (isStrictFossSpdx(cleaned)) {
      return { licenseName: cleaned, licenseType: 'FOSS', isOpenSource: true };
    }
    return extractLicenseStatic(cleaned) ?? {
      licenseName: cleaned,
      licenseType: 'Source-Available',
      isOpenSource: false,
    };
  }
  if (licenseFileText) {
    const fromFile = extractLicenseStatic(licenseFileText);
    if (fromFile) return fromFile;
  }
  const badgeMatch = readme.match(/shields\.io\/badge\/license[-_]([^)?&\s]+)/i);
  const headingMatch = readme.match(/^#{1,3}\s+licen[cs]e\b[\s\S]{0,600}/im);
  const readmeBits: string[] = [];
  if (badgeMatch?.[1]) {
    try {
      readmeBits.push(decodeURIComponent(badgeMatch[1]).replace(/--/g, '-').replace(/[-_]+/g, ' '));
    } catch {
      readmeBits.push(badgeMatch[1]);
    }
  }
  if (headingMatch?.[0]) readmeBits.push(headingMatch[0]);
  if (readmeBits.length > 0) {
    const fromReadme = extractLicenseStatic(readmeBits.join('\n'));
    if (fromReadme) return fromReadme;
  }
  return {
    licenseName: cleaned && !/^noassertion$/i.test(cleaned) ? `${cleaned} (verify LICENSE)` : 'Custom / Unspecified',
    licenseType: 'Source-Available',
    isOpenSource: false,
  };
}

async function fetchLicenseFileStatic(rawBase: string): Promise<string> {
  for (const name of ['LICENSE', 'LICENSE.md', 'LICENSE.txt', 'COPYING']) {
    try {
      const res = await fetch(`${rawBase}/${name}`);
      if (res.ok) {
        const text = await res.text();
        if (text.trim().length >= 20) return text;
      }
    } catch {
      // ignore
    }
  }
  return '';
}

function sdkLabel(sdk: number): string {
  return sdk > 0 ? API_TO_ANDROID[sdk] ?? `API ${sdk}+` : 'Unverified';
}

function safeRandomId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `res-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Returns true when running on GitHub Pages (*.github.io) so the browser
 * skips POST /api/* calls that would otherwise emit noisy 404/405 console errors.
 */
export function isGitHubPagesHost(): boolean {
  if (typeof window === 'undefined') return false;
  const host = window.location.hostname.toLowerCase();
  return host.endsWith('.github.io');
}

function parseMinSdk(text: string): number | undefined {
  const patterns = [
    /\bminSdk\s*(?:=|\s)\s*["']?(\d{2})["']?/,
    /\bminSdkVersion\s*(?:=|\(|\s)\s*["']?(\d{2})["']?/,
    /\bmin[-_]sdk\s*=\s*["']?(\d{2})["']?/i,
    /alt=["'][^"']*\bAPI[\s_-]*(\d{2})\+?/i,
    /shields\.io\/badge\/API(?:%20|[-_\s])+(\d{2})/i,
  ];
  for (const pat of patterns) {
    const m = text.match(pat);
    if (m?.[1]) {
      const val = Number(m[1]);
      if (val >= 14 && val <= 36) return val;
    }
  }
  return undefined;
}

function parseMaterialSignals(blob: string): {
  elements: string[];
  compose: boolean;
  hasExpressive: boolean;
  hasMaterialYou: boolean;
  hasMaterial3: boolean;
} {
  const low = blob.toLowerCase();
  const compose = /androidx\.compose|compose\.material3|jetpack[\s-]*compose|\bcompose\b/.test(low);
  const hasExpressive =
    /material[\s-]*3[\s-]*expressive|\bmd3e\b|wavy[\s-]*(progress|indicator)|floating[\s-]*toolbar|expressive\s+motion/.test(
      low
    );
  const hasMaterialYou =
    /dynamic[\s-]*colou?r|\bmonet\b|material[\s-]*you|wallpaper[\s-]*(theme|colou?r)/.test(low);
  const hasMaterial3 = /material[\s-]*3|\bmd3\b|material3/.test(low) || hasExpressive;

  const elements: string[] = [];
  if (hasExpressive) elements.push('Material 3 Expressive');
  if (hasMaterialYou) elements.push('Dynamic Color (Monet)');
  if (/wavy[\s-]*(progress|indicator)/.test(low)) elements.push('Wavy progress indicator');
  if (/floating[\s-]*toolbar/.test(low)) elements.push('Floating toolbar');
  if (/predictive[\s-]*back/.test(low)) elements.push('Predictive back gestures');
  if (/\bwidget|glance\b/.test(low)) elements.push('Home-screen widgets');
  if (hasMaterial3 && !elements.includes('Material 3 theming')) elements.push('Material 3 theming');

  return { elements: elements.slice(0, 5), compose, hasExpressive, hasMaterialYou, hasMaterial3 };
}

function matchesMaterialType(
  sig: ReturnType<typeof parseMaterialSignals>,
  type: MaterialType
): boolean {
  if (type === 'any') return true;
  if (type === 'material-3-expressive') return sig.hasExpressive;
  if (type === 'material-you') return sig.hasMaterialYou;
  if (type === 'material-3') return sig.hasMaterial3 || sig.compose;
  return true;
}

interface GHItem {
  name: string;
  full_name: string;
  owner?: { login?: string };
  html_url: string;
  description?: string | null;
  stargazers_count?: number;
  pushed_at?: string;
  archived?: boolean;
  default_branch?: string;
  topics?: string[];
  license?: { spdx_id?: string | null; name?: string | null } | null;
}

function humanize(name: string): string {
  return name
    .replace(/[-_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .map((w) => (w.length <= 2 ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1)))
    .join(' ');
}

function isValidAppTitleHeading(title: string): boolean {
  const low = title.toLowerCase();
  if (title.length < 2 || title.length > 48) return false;
  if (title.includes('/') || title.includes('http')) return false;
  if (/^(download|features|screenshots?|license|building|install|installation|contributing|about|overview|table of contents|readme|usage|credits|faq|changelog|architectural|decisions|design|warning|note)$/i.test(low)) {
    return false;
  }
  return true;
}

function extractDisplayName(readme: string, repoName: string): string {
  const htmlMatch = readme.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
  if (htmlMatch?.[1]) {
    const cleaned = htmlMatch[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
    if (isValidAppTitleHeading(cleaned)) return cleaned;
  }
  const mdMatch = readme.match(/^#\s+([^\n#]+)$/m);
  if (mdMatch?.[1]) {
    const cleaned = mdMatch[1]
      .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      .replace(/[*_`~]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (isValidAppTitleHeading(cleaned)) return cleaned;
  }
  return humanize(repoName);
}

function extractFeatureBullets(readme: string, description: string | null | undefined): string[] {
  const features: string[] = [];
  const sectionMatch = readme.match(/^#{2,3}\s+features?[^\n]*\n([\s\S]{0,1800}?)(?=\n#{1,3}\s|\n---|$)/im);
  if (sectionMatch?.[1]) {
    const lines = sectionMatch[1].split('\n');
    for (const line of lines) {
      const m = line.match(/^\s*[-*•]\s+(.+)/);
      if (!m?.[1]) continue;
      const clean = m[1]
        .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
        .replace(/[*_`]/g, '')
        .trim();
      if (clean.length >= 6 && clean.length <= 140) {
        features.push(clean);
      }
      if (features.length >= 6) break;
    }
  }
  if (features.length === 0 && description?.trim()) {
    features.push(description.trim());
  }
  return features;
}

const SKIP_SCREENSHOT_RE =
  /(shields\.io|badgen\.net|badge|coveralls|jitpack|weblate|ko-fi|buymeacoffee|liberapay|patreon|opencollective|paypal|star-history|trendshift|get-it-on|fdroid-badge|google-play-badge|izzyondroid|fossdroid|sponsor|donate|crowdin|transifex|codecov|workflow|travis-ci|circleci|sonarcloud|codacy|actions\/workflows|\.svg(?:[?#]|$)|(?:^|[/._-])(icon|logo|ic_launcher|banner|avatar|favicon|wordmark|header|badge|button|get[-_]?it[-_]?on|feature[-_]?graphic)(?:[/._-]|$))/i;

function extractScreenshotsFromReadme(readme: string, rawBase: string): string[] {
  if (!readme) return [];
  const found: string[] = [];
  const sectionMatch = readme.match(
    /^#{1,4}\s*(?:screenshots?|previews?|gallery|ui\s+preview)[^\n]*\n([\s\S]{0,6000}?)(?=\n#{1,3}\s|$)/im
  );
  const sources = sectionMatch?.[1] ? [sectionMatch[1], readme] : [readme];

  const normalize = (raw: string): string | null => {
    const cleaned = raw.trim().replace(/[),.;]+$/, '');
    if (!cleaned || cleaned.startsWith('data:') || cleaned.startsWith('#')) return null;
    let url = cleaned;
    if (/^\/\//.test(url)) {
      url = `https:${url}`;
    } else if (!/^https?:\/\//i.test(url)) {
      url = `${rawBase.replace(/\/+$/, '')}/${url.replace(/^\.?\//, '')}`;
    }
    const ghBlob = url.match(/^https?:\/\/github\.com\/([^/]+\/[^/]+)\/blob\/([^?#]+)(?:\?.*)?$/i);
    if (ghBlob) {
      url = `https://raw.githubusercontent.com/${ghBlob[1]}/${ghBlob[2]}`;
    }
    if (!/^https:\/\//i.test(url) || SKIP_SCREENSHOT_RE.test(url)) return null;
    return url;
  };

  for (const text of sources) {
    for (const m of text.matchAll(/!\[[^\]]*\]\(\s*([^)\s]+)(?:\s+["'][^"']*["'])?\s*\)/g)) {
      if (m[1]) {
        const u = normalize(m[1]);
        if (u) found.push(u);
      }
    }
    for (const m of text.matchAll(/<img[^>]+src=["']([^"']+)["'][^>]*>/gi)) {
      if (m[1]) {
        const u = normalize(m[1]);
        if (u) found.push(u);
      }
    }
    if (found.length >= 12) break;
  }

  const seen = new Set<string>();
  const out: string[] = [];
  for (const url of found) {
    const key = url.split('#')[0];
    if (!seen.has(key)) {
      seen.add(key);
      out.push(url);
      if (out.length >= 6) break;
    }
  }
  return out;
}

const VALID_PKG_RE = /^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z0-9_]+)+$/;

export function parseAppSourceInput(
  raw: string
): { host: 'github' | 'gitlab' | 'fdroid' | 'playstore'; fullName: string; normalizedUrl: string; izzyUrl?: string } | null {
  const trimmed = raw.trim().replace(/\.git$/i, '').replace(/\/+$/, '');
  if (!trimmed) return null;

  const ghShort = trimmed.match(/^([a-zA-Z0-9_.-]+)\/([a-zA-Z0-9_.-]+)$/);
  if (ghShort) {
    return {
      host: 'github',
      fullName: `${ghShort[1]}/${ghShort[2]}`,
      normalizedUrl: `https://github.com/${ghShort[1]}/${ghShort[2]}`,
    };
  }

  try {
    const url = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
    const host = url.hostname.toLowerCase().replace(/^www\./, '');
    const parts = url.pathname.split('/').filter(Boolean);
    if (host === 'github.com' && parts.length >= 2) {
      const slug = `${parts[0]}/${parts[1]}`;
      return { host: 'github', fullName: slug, normalizedUrl: `https://github.com/${slug}` };
    }
    if (host === 'gitlab.com' && parts.length >= 2) {
      const dashIdx = parts.indexOf('-');
      const repoParts = dashIdx !== -1 ? parts.slice(0, dashIdx) : parts;
      if (repoParts.length < 2) return null;
      const slug = repoParts.join('/');
      return { host: 'gitlab', fullName: slug, normalizedUrl: `https://gitlab.com/${slug}` };
    }
    if (host === 'f-droid.org' || host === 'fdroid.org') {
      const idx = parts.indexOf('packages');
      const pkg = idx !== -1 ? parts[idx + 1] : '';
      if (pkg && VALID_PKG_RE.test(pkg)) {
        return {
          host: 'fdroid',
          fullName: pkg,
          normalizedUrl: `https://f-droid.org/packages/${pkg}/`,
        };
      }
      return null;
    }
    if (host === 'apt.izzysoft.de') {
      const idx = parts.indexOf('apk');
      const pkg = idx !== -1 ? parts[idx + 1] : '';
      if (pkg && VALID_PKG_RE.test(pkg)) {
        return {
          host: 'fdroid',
          fullName: pkg,
          normalizedUrl: `https://f-droid.org/packages/${pkg}/`,
          izzyUrl: `https://apt.izzysoft.de/fdroid/index/apk/${pkg}`,
        };
      }
      return null;
    }
    if (host === 'play.google.com') {
      const id = (url.searchParams.get('id') || '').trim();
      if (id && VALID_PKG_RE.test(id)) {
        return {
          host: 'playstore',
          fullName: id,
          normalizedUrl: `https://play.google.com/store/apps/details?id=${encodeURIComponent(id)}`,
        };
      }
      return null;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Direct client-side fallback used when the app is deployed as a static site
 * (e.g. GitHub Pages) without the Express /api server.
 */
export async function runStaticLiveSearch(
  query: ResearchQuery,
  personalization?: PersonalizationProfile
): Promise<ResearchResult> {
  const matPhrase =
    query.materialType === 'material-3-expressive'
      ? '("material 3 expressive" OR md3e OR compose)'
      : query.materialType === 'material-you'
      ? '("material you" OR monet OR "dynamic color")'
      : query.materialType === 'material-3'
      ? '(material3 OR "material 3" OR md3)'
      : '(material3 OR "material 3" OR "material you" OR compose)';

  const ghQuery = `${query.category} android ${matPhrase}`;
  const res = await fetch(
    `https://api.github.com/search/repositories?q=${encodeURIComponent(ghQuery)}&sort=stars&order=desc&per_page=10`,
    { headers: { Accept: 'application/vnd.github+json' } }
  );

  if (!res.ok) {
    throw new Error(
      res.status === 403 || res.status === 429
        ? 'GitHub public search rate limit reached. Please wait a minute and try again.'
        : `GitHub API returned HTTP ${res.status}.`
    );
  }

  const data = (await res.json()) as { items?: GHItem[] };
  const catTokens = query.category
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 3 && !['app', 'apps', 'android', 'foss', 'free'].includes(t));

  const items = (data.items ?? []).filter((repo) => {
    if (repo.archived) return false;
    if (catTokens.length === 0) return true;
    const blob = `${repo.name} ${repo.full_name} ${repo.description ?? ''} ${(repo.topics ?? []).join(' ')}`.toLowerCase();
    return catTokens.some((t) => blob.includes(t));
  });

  const excludedNotes: string[] = [];
  const enriched = await Promise.all(
    items.slice(0, 8).map(async (repo) => {
      const branch = repo.default_branch || 'main';
      const rawBase = `https://raw.githubusercontent.com/${repo.full_name}/${branch}`;
      const [gradleKts, gradleGroovy, toml, readme] = await Promise.all([
        fetch(`${rawBase}/app/build.gradle.kts`).then((r) => (r.ok ? r.text() : '')).catch(() => ''),
        fetch(`${rawBase}/app/build.gradle`).then((r) => (r.ok ? r.text() : '')).catch(() => ''),
        fetch(`${rawBase}/gradle/libs.versions.toml`).then((r) => (r.ok ? r.text() : '')).catch(() => ''),
        fetch(`${rawBase}/README.md`).then((r) => (r.ok ? r.text() : '')).catch(() => ''),
      ]);
      const gradle = `${gradleKts}\n${gradleGroovy}`;
      const rawSpdx =
        repo.license?.spdx_id && repo.license.spdx_id !== 'NOASSERTION'
          ? repo.license.spdx_id
          : repo.license?.name || '';
      const needsLic = !rawSpdx || /^(noassertion|other|unknown)$/i.test(rawSpdx.trim());
      const licFile = needsLic ? await fetchLicenseFileStatic(rawBase) : '';
      const detected = detectRepoLicenseStatic(rawSpdx, licFile, readme);
      const minSdk = parseMinSdk(`${gradle}\n${toml}\n${readme}`) ?? 0;
      const sig = parseMaterialSignals(`${repo.description ?? ''} ${(repo.topics ?? []).join(' ')} ${gradle} ${readme}`);
      const pkgMatch = gradle.match(/applicationId\s*(?:=|\s)\s*["']([a-zA-Z0-9._-]+)["']/);
      return {
        repo,
        rawBase,
        readme,
        spdx: detected.licenseName,
        licenseType: detected.licenseType,
        isFoss: detected.isOpenSource,
        minSdk,
        sig,
        packageName: pkgMatch?.[1] ?? '',
      };
    })
  );

  const passing = enriched.filter((e) => {
    if (!passesLicenseModeStatic(e.licenseType, query.licenseMode)) {
      excludedNotes.push(`${e.repo.name} excluded (${e.licenseType}: ${e.spdx}).`);
      return false;
    }
    if (query.minAndroidSdk > 0 && e.minSdk > query.minAndroidSdk) {
      excludedNotes.push(`${e.repo.name} excluded (minSdk ${e.minSdk} > API ${query.minAndroidSdk}).`);
      return false;
    }
    if (!matchesMaterialType(e.sig, query.materialType)) {
      excludedNotes.push(`${e.repo.name} excluded (no strong ${query.materialType} signals).`);
      return false;
    }
    return true;
  });

  const chosen = (passing.length > 0 ? passing : enriched.slice(0, 5)).slice(0, 5);
  if (chosen.length === 0) {
    throw new Error('No matching repositories found on GitHub. Try broadening your category or filters.');
  }

  const apps: AppRecommendation[] = chosen.map((e, idx) => {
    const links: DownloadLink[] = [
      { label: 'GitHub Releases', type: 'github', url: `${e.repo.html_url}/releases` },
      { label: 'Source Code', type: 'github', url: e.repo.html_url },
    ];
    const displayName = extractDisplayName(e.readme, e.repo.name);
    const features = extractFeatureBullets(e.readme, e.repo.description);
    const screenshots = extractScreenshotsFromReadme(e.readme, e.rawBase);
    return {
      rank: idx + 1,
      name: displayName,
      developer: e.repo.owner?.login || e.repo.full_name.split('/')[0],
      packageName: e.packageName,
      summary: e.repo.description || `Open-source Android app by ${e.repo.owner?.login || 'community'}.`,
      licenseType: e.licenseType,
      licenseName: e.spdx || 'Unverified',
      isOpenSource: e.isFoss,
      repoUrl: e.repo.html_url,
      minAndroidVersion: sdkLabel(e.minSdk),
      minSdk: e.minSdk,
      latestVersion: 'Latest',
      lastUpdated: e.repo.pushed_at
        ? new Date(e.repo.pushed_at).toLocaleDateString('en-US', { month: 'short', year: 'numeric' })
        : 'Active',
      usesJetpackCompose: e.sig.compose,
      zeroAdsZeroTrackers: e.isFoss,
      md3eElements: e.sig.elements,
      md3eHighlightNote: e.sig.hasExpressive
        ? 'References Material 3 Expressive components.'
        : e.sig.hasMaterialYou
        ? 'Supports Material You / Dynamic Color.'
        : 'Uses Material 3 / Jetpack Compose styling.',
      features,
      pros: [
        ...(e.isFoss ? [`Open-source (${e.spdx})`] : []),
        ...(e.minSdk > 0 ? [`Supports ${sdkLabel(e.minSdk)}`] : []),
        ...(e.sig.compose ? ['Built with Jetpack Compose'] : []),
      ],
      cons: e.minSdk === 0 ? ['minSdk could not be parsed from Gradle/README'] : [],
      downloadLinks: links,
      verificationNote: `Direct GitHub API (static site mode) · ${e.repo.full_name} (${(e.repo.stargazers_count ?? 0).toLocaleString()} stars)`,
      ...(screenshots.length > 0 ? { screenshots } : {}),
    };
  });

  const rankedApps = personalization
    ? applyPersonalizationToApps(apps, personalization)
    : apps;

  const sources: GroundedSource[] = rankedApps
    .map((a) => ({
      title: `GitHub: ${a.name}`,
      url: a.repoUrl || '',
    }))
    .filter((s) => s.url);

  return {
    id: safeRandomId(),
    timestamp: new Date().toISOString(),
    query,
    topPickName: rankedApps[0].name,
    topPickRationale: `${rankedApps[0].name} leads your ${query.category} search via live GitHub metadata with ${rankedApps[0].licenseType} (${rankedApps[0].licenseName}) licensing.`,
    apps: rankedApps,
    excludedNotes: excludedNotes.slice(0, 6),
    searchQueriesUsed: [`GitHub (browser): ${ghQuery}`],
    sources,
  };
}

export interface StaticEvaluateRepoResponse {
  evaluatedApp: AppRecommendation;
  insertedRank: number;
  rankExplanation: string;
  topPickName: string;
  topPickRationale: string;
  filterViolations: string[];
  sources: GroundedSource[];
}

function scoreAppSimple(app: AppRecommendation, query: ResearchQuery): number {
  let score = 0;
  if (app.isOpenSource) score += 20;
  else if (app.licenseType === 'Source-Available') score += 10;
  if (app.usesJetpackCompose) score += 15;
  score += Math.min(20, app.md3eElements.length * 5);
  if (query.materialType === 'material-3-expressive' && app.md3eElements.some((e) => /expressive|wavy|floating/i.test(e))) {
    score += 20;
  }
  if (query.materialType === 'material-you' && app.md3eElements.some((e) => /dynamic color|monet/i.test(e))) {
    score += 18;
  }
  if (query.minAndroidSdk > 0 && app.minSdk > 0 && app.minSdk <= query.minAndroidSdk) {
    score += 15;
  }
  if (query.mustHaveFeatures.trim()) {
    const terms = query.mustHaveFeatures
      .toLowerCase()
      .split(/[,;/]+/)
      .map((t) => t.trim())
      .filter((t) => t.length >= 2);
    const hay = `${app.summary} ${app.features.join(' ')} ${app.md3eElements.join(' ')}`.toLowerCase();
    for (const term of terms) {
      if (hay.includes(term)) score += 6;
    }
  }
  score += Math.min(12, app.features.length * 2);
  return score;
}

/**
 * Direct client-side app evaluator used on static hosts (GitHub Pages)
 * where POST /api/evaluate-repo is unavailable. Supports GitHub, GitLab, F-Droid, IzzyOnDroid, and Play Store links.
 */
export async function evaluateRepoStatic(
  repoUrl: string,
  query: ResearchQuery,
  existingApps: AppRecommendation[]
): Promise<StaticEvaluateRepoResponse> {
  const parsed = parseAppSourceInput(repoUrl);
  if (!parsed) {
    throw new Error('Enter a valid GitHub, GitLab, F-Droid, IzzyOnDroid, or Google Play Store link.');
  }

  // Handle F-Droid / IzzyOnDroid / Play Store on static hosts via F-Droid API v1
  if (parsed.host === 'fdroid' || parsed.host === 'playstore') {
    const pkg = parsed.fullName;
    let fdroidVersion = '';
    let foundOnFdroid = false;
    try {
      const fdRes = await fetch(`https://f-droid.org/api/v1/packages/${encodeURIComponent(pkg)}`);
      if (fdRes.ok) {
        const fdJson = (await fdRes.json()) as {
          packageName?: string;
          packages?: Array<{ versionName?: string }>;
        };
        if (fdJson.packageName) {
          foundOnFdroid = true;
          fdroidVersion = fdJson.packages?.[0]?.versionName || '';
        }
      }
    } catch {
      // Static browser network restriction fallback
    }

    const isFoss = parsed.host === 'fdroid' || foundOnFdroid;
    const shortName = humanize(pkg.split('.').pop() || pkg);
    const downloadLinks: DownloadLink[] = [];
    if (foundOnFdroid || parsed.host === 'fdroid') {
      downloadLinks.push({
        label: 'F-Droid',
        type: 'fdroid',
        url: `https://f-droid.org/packages/${pkg}/`,
      });
    }
    if (parsed.izzyUrl) {
      downloadLinks.push({ label: 'IzzyOnDroid', type: 'izzyondroid', url: parsed.izzyUrl });
    }
    if (parsed.host === 'playstore') {
      downloadLinks.push({ label: 'Google Play', type: 'playstore', url: parsed.normalizedUrl });
    }

    const evaluatedApp: AppRecommendation = {
      rank: existingApps.length + 1,
      name: shortName,
      developer: pkg.split('.').slice(0, 2).join('.') || 'Developer',
      packageName: pkg,
      summary:
        parsed.host === 'playstore' && !foundOnFdroid
          ? `Google Play package (${pkg}). Full Play Store metadata parsing requires the live Node server; basic link added for side-by-side comparison.`
          : `Open-source Android package (${pkg}) available via F-Droid.`,
      licenseType: isFoss ? 'FOSS' : 'Free Proprietary',
      licenseName: isFoss ? 'FOSS (F-Droid)' : 'Proprietary (Play Store)',
      isOpenSource: isFoss,
      minAndroidVersion: 'Unverified',
      minSdk: 0,
      latestVersion: fdroidVersion || (parsed.host === 'playstore' ? 'Play Store latest' : 'Latest'),
      lastUpdated: foundOnFdroid ? 'F-Droid' : parsed.host === 'playstore' ? 'Google Play' : 'Unverified',
      usesJetpackCompose: false,
      zeroAdsZeroTrackers: isFoss,
      md3eElements: [],
      md3eHighlightNote:
        'Connect the GitHub or GitLab source repository for deep Jetpack Compose, Material 3, and minSdk inspection.',
      features: [
        isFoss ? 'Verified F-Droid open-source package' : 'Google Play Store distribution',
        ...(fdroidVersion ? [`Latest F-Droid version: ${fdroidVersion}`] : []),
      ],
      pros: [
        ...(isFoss ? ['Open-source package distributed via F-Droid'] : []),
        ...(parsed.host === 'playstore' ? ['Convenient Google Play installation & updates'] : []),
      ],
      cons: [
        'minSdk and Material 3 code signals could not be scraped directly in static browser mode',
        ...(!isFoss ? ['Closed-source Play Store listing'] : []),
      ],
      downloadLinks,
      verificationNote:
        parsed.host === 'playstore'
          ? `Google Play link (${pkg})${foundOnFdroid ? ' · Also verified on F-Droid' : ' · Static browser mode'}`
          : `F-Droid API v1 (${pkg})`,
    };

    const filterViolations: string[] = [];
    if (!passesLicenseModeStatic(evaluatedApp.licenseType, query.licenseMode)) {
      filterViolations.push(`Google Play app "${pkg}" (${evaluatedApp.licenseType}) does not match your license filter.`);
    }

    const submittedScore = scoreAppSimple(evaluatedApp, query);
    let insertedRank = 1;
    for (const app of existingApps) {
      if (scoreAppSimple(app, query) >= submittedScore) insertedRank += 1;
    }
    insertedRank = Math.max(1, Math.min(existingApps.length + 1, insertedRank));
    evaluatedApp.rank = insertedRank;

    const topPickName = insertedRank === 1 ? evaluatedApp.name : existingApps[0]?.name || evaluatedApp.name;
    return {
      evaluatedApp,
      insertedRank,
      rankExplanation: `Placed at Rank #${insertedRank} using ${
        foundOnFdroid ? 'F-Droid API verification' : 'store link metadata (static site mode)'
      }.`,
      topPickName,
      topPickRationale: `${topPickName} leads based on verified license and available feature signals.`,
      filterViolations,
      sources: [{ title: `${parsed.host === 'playstore' ? 'Google Play' : 'F-Droid'}: ${evaluatedApp.name}`, url: parsed.normalizedUrl }],
    };
  }

  let repoName = parsed.fullName.split('/')[1];
  let developer = parsed.fullName.split('/')[0];
  let htmlUrl = parsed.normalizedUrl;
  let description = '';
  let spdx = '';
  let stars = 0;
  let pushedAt = '';
  let defaultBranch = 'main';
  let topics: string[] = [];
  let latestVersion = 'Latest';
  let apkUrl = '';

  if (parsed.host === 'github') {
    const res = await fetch(`https://api.github.com/repos/${parsed.fullName}`, {
      headers: { Accept: 'application/vnd.github+json' },
    });
    if (!res.ok) {
      throw new Error(
        res.status === 404
          ? 'Repository not found on GitHub. Check that it is public.'
          : res.status === 403 || res.status === 429
          ? 'GitHub API rate limit reached. Please wait a minute and try again.'
          : `GitHub API returned HTTP ${res.status}.`
      );
    }
    const repo = (await res.json()) as GHItem;
    repoName = repo.name || repoName;
    developer = repo.owner?.login || developer;
    htmlUrl = repo.html_url || htmlUrl;
    description = repo.description || '';
    stars = repo.stargazers_count ?? 0;
    pushedAt = repo.pushed_at || '';
    defaultBranch = repo.default_branch || 'main';
    topics = repo.topics ?? [];
    spdx =
      repo.license?.spdx_id && repo.license.spdx_id !== 'NOASSERTION'
        ? repo.license.spdx_id
        : repo.license?.name || '';

    try {
      const relRes = await fetch(`https://api.github.com/repos/${parsed.fullName}/releases/latest`, {
        headers: { Accept: 'application/vnd.github+json' },
      });
      if (relRes.ok) {
        const rel = (await relRes.json()) as {
          tag_name?: string;
          assets?: Array<{ name?: string; browser_download_url?: string }>;
        };
        if (rel.tag_name) latestVersion = rel.tag_name;
        const apkAsset = rel.assets?.find((a) => a.name?.toLowerCase().endsWith('.apk'));
        if (apkAsset?.browser_download_url) apkUrl = apkAsset.browser_download_url;
      }
    } catch {
      // Optional release check
    }
  } else {
    const encoded = encodeURIComponent(parsed.fullName);
    const res = await fetch(`https://gitlab.com/api/v4/projects/${encoded}`);
    if (!res.ok) {
      throw new Error(
        res.status === 404
          ? 'Repository not found on GitLab. Check that it is public.'
          : `GitLab API returned HTTP ${res.status}.`
      );
    }
    const proj = (await res.json()) as {
      name?: string;
      web_url?: string;
      description?: string;
      star_count?: number;
      last_activity_at?: string;
      default_branch?: string;
      topics?: string[];
      license?: { name?: string };
    };
    repoName = proj.name || repoName;
    htmlUrl = proj.web_url || htmlUrl;
    description = proj.description || '';
    stars = proj.star_count ?? 0;
    pushedAt = proj.last_activity_at || '';
    defaultBranch = proj.default_branch || 'main';
    topics = proj.topics ?? [];
    spdx = proj.license?.name || '';
  }

  const rawBase =
    parsed.host === 'github'
      ? `https://raw.githubusercontent.com/${parsed.fullName}/${defaultBranch}`
      : `https://gitlab.com/${parsed.fullName}/-/raw/${defaultBranch}`;

  const [gradleKts, gradleGroovy, toml, readme] = await Promise.all([
    fetch(`${rawBase}/app/build.gradle.kts`).then((r) => (r.ok ? r.text() : '')).catch(() => ''),
    fetch(`${rawBase}/app/build.gradle`).then((r) => (r.ok ? r.text() : '')).catch(() => ''),
    fetch(`${rawBase}/gradle/libs.versions.toml`).then((r) => (r.ok ? r.text() : '')).catch(() => ''),
    fetch(`${rawBase}/README.md`).then((r) => (r.ok ? r.text() : '')).catch(() => ''),
  ]);

  const gradle = `${gradleKts}\n${gradleGroovy}`;
  const needsLic = !spdx || /^(noassertion|other|unknown)$/i.test(spdx.trim());
  const licFile = needsLic ? await fetchLicenseFileStatic(rawBase) : '';
  const detectedLicense = detectRepoLicenseStatic(spdx, licFile, readme);
  const isFoss = detectedLicense.isOpenSource;
  const minSdk = parseMinSdk(`${gradle}\n${toml}\n${readme}`) ?? 0;
  const sig = parseMaterialSignals(`${description} ${topics.join(' ')} ${gradle} ${readme}`);
  const pkgMatch = gradle.match(/applicationId\s*(?:=|\s)\s*["']([a-zA-Z0-9._-]+)["']/);
  const displayName = extractDisplayName(readme, repoName);
  const features = extractFeatureBullets(readme, description);
  const screenshots = extractScreenshotsFromReadme(readme, rawBase);

  const downloadLinks: DownloadLink[] = [];
  if (apkUrl) {
    downloadLinks.push({ label: 'Direct APK', type: 'github', url: apkUrl });
  }
  downloadLinks.push({
    label: parsed.host === 'github' ? 'GitHub Releases' : 'GitLab Releases',
    type: parsed.host === 'github' ? 'github' : 'gitlab',
    url: `${htmlUrl}/${parsed.host === 'github' ? 'releases' : '-/releases'}`,
  });
  downloadLinks.push({
    label: 'Source Code',
    type: parsed.host === 'github' ? 'github' : 'gitlab',
    url: htmlUrl,
  });

  const evaluatedApp: AppRecommendation = {
    rank: existingApps.length + 1,
    name: displayName,
    developer,
    packageName: pkgMatch?.[1] ?? '',
    summary: description || `Android repository hosted on ${parsed.host === 'github' ? 'GitHub' : 'GitLab'}.`,
    licenseType: detectedLicense.licenseType,
    licenseName: detectedLicense.licenseName,
    isOpenSource: isFoss,
    repoUrl: htmlUrl,
    minAndroidVersion: sdkLabel(minSdk),
    minSdk,
    latestVersion,
    lastUpdated: pushedAt
      ? new Date(pushedAt).toLocaleDateString('en-US', { month: 'short', year: 'numeric' })
      : 'Active',
    usesJetpackCompose: sig.compose,
    zeroAdsZeroTrackers: isFoss,
    md3eElements: sig.elements,
    md3eHighlightNote: sig.hasExpressive
      ? 'References Material 3 Expressive components.'
      : sig.hasMaterialYou
      ? 'Supports Material You / Dynamic Color.'
      : sig.compose
      ? 'Built with Jetpack Compose / Material 3 styling.'
      : 'Material 3 styling signals not clearly detected in README or Gradle.',
    features,
    pros: [
      ...(isFoss
        ? [`Open-source (${detectedLicense.licenseName})`]
        : detectedLicense.licenseType === 'Source-Available'
        ? [`Source-available (${detectedLicense.licenseName}) — public code to inspect or fork`]
        : []),
      ...(minSdk > 0 ? [`Supports ${sdkLabel(minSdk)}`] : []),
      ...(sig.compose ? ['Built with Jetpack Compose'] : []),
      ...(apkUrl ? ['Direct APK asset available in latest release'] : []),
    ],
    cons: [
      ...(minSdk === 0 ? ['minSdk could not be parsed from Gradle or README'] : []),
      ...(!isFoss
        ? [
            detectedLicense.licenseType === 'Source-Available'
              ? `Source-available license (${detectedLicense.licenseName}), not strict OSI/F-Droid FOSS`
              : 'License is unverified or non-FOSS',
          ]
        : []),
    ],
    downloadLinks,
    verificationNote: `Direct ${parsed.host === 'github' ? 'GitHub' : 'GitLab'} API (static site mode) · ${parsed.fullName} (${stars.toLocaleString()} stars) · license ${detectedLicense.licenseName}`,
    ...(screenshots.length > 0 ? { screenshots } : {}),
  };

  const filterViolations: string[] = [];
  if (!passesLicenseModeStatic(detectedLicense.licenseType, query.licenseMode)) {
    filterViolations.push(
      `License "${detectedLicense.licenseName}" (${detectedLicense.licenseType}) does not match your current license filter.`
    );
  }
  if (query.minAndroidSdk > 0 && minSdk > query.minAndroidSdk) {
    filterViolations.push(
      `Requires ${sdkLabel(minSdk)} (API ${minSdk}), newer than your max API ${query.minAndroidSdk} filter.`
    );
  }
  if (!matchesMaterialType(sig, query.materialType)) {
    filterViolations.push(`Did not detect explicit ${query.materialType.replace(/-/g, ' ')} signals.`);
  }

  const submittedScore = scoreAppSimple(evaluatedApp, query);
  let insertedRank = 1;
  for (const app of existingApps) {
    if (scoreAppSimple(app, query) >= submittedScore) {
      insertedRank += 1;
    }
  }
  insertedRank = Math.max(1, Math.min(existingApps.length + 1, insertedRank));
  evaluatedApp.rank = insertedRank;

  const rankExplanation = `Ranked #${insertedRank} using browser-side checks (${isFoss ? 'FOSS' : 'unverified license'}, ${
    sig.compose ? 'Jetpack Compose' : 'native views'
  }, ${sig.elements.length} Material signals${minSdk > 0 ? `, API ${minSdk}` : ''}).`;

  const topPickName = insertedRank === 1 ? evaluatedApp.name : existingApps[0]?.name || evaluatedApp.name;
  const topPickRationale =
    insertedRank === 1
      ? `${evaluatedApp.name} moved to #1 based on its license, Material signals, and compatibility checks.`
      : `${topPickName} remains the top pick while ${evaluatedApp.name} joins at Rank #${insertedRank}.`;

  return {
    evaluatedApp,
    insertedRank,
    rankExplanation,
    topPickName,
    topPickRationale,
    filterViolations,
    sources: [{ title: `${parsed.host === 'github' ? 'GitHub' : 'GitLab'}: ${evaluatedApp.name}`, url: htmlUrl }],
  };
}

/**
 * Shared client helper used by both AddRepoCard and ComparerView.
 * Uses POST /api/evaluate-repo on the Express server and falls back seamlessly on GitHub Pages / static hosts.
 */
export async function fetchAppFromLink(
  link: string,
  query: ResearchQuery,
  existingApps: AppRecommendation[]
): Promise<StaticEvaluateRepoResponse> {
  const trimmed = link.trim();
  if (isGitHubPagesHost()) {
    return evaluateRepoStatic(trimmed, query, existingApps);
  }

  try {
    const response = await fetch('/api/evaluate-repo', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        repoUrl: trimmed,
        query,
        existingApps,
      }),
    });

    const contentType = response.headers.get('content-type') || '';
    const isStaticMissingApi =
      response.status === 404 ||
      response.status === 405 ||
      !contentType.includes('application/json');

    if (isStaticMissingApi) {
      return evaluateRepoStatic(trimmed, query, existingApps);
    }

    const data = await response.json();
    if (!response.ok) {
      throw new Error(
        typeof data.error === 'string'
          ? data.error
          : `Could not evaluate app link (${response.status}).`
      );
    }

    return data as StaticEvaluateRepoResponse;
  } catch (err: unknown) {
    if (err instanceof TypeError) {
      return evaluateRepoStatic(trimmed, query, existingApps);
    }
    throw err;
  }
}
