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

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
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

function sanitizeJsonString(text: string): string {
  const trimmed = text.trim();
  const fencedMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  if (fencedMatch && fencedMatch[1]) {
    return fencedMatch[1].trim();
  }
  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    return trimmed.slice(firstBrace, lastBrace + 1);
  }
  return trimmed;
}

const GITHUB_HEADERS: Record<string, string> = {
  'User-Agent': 'md3e-app-finder/1.0',
  Accept: 'application/vnd.github+json',
};

async function fetchJsonWithTimeout<T>(
  url: string,
  headers: Record<string, string> = {},
  timeoutMs = 7000
): Promise<T | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { headers, signal: controller.signal });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchTextWithTimeout(
  url: string,
  headers: Record<string, string> = {},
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

interface LiveCandidate {
  source: 'github' | 'fdroid';
  name: string;
  owner: string;
  fullName?: string;
  description: string;
  repoUrl?: string;
  fdroidUrl?: string;
  releaseUrl?: string;
  apkUrl?: string;
  latestVersion?: string;
  lastUpdated?: string;
  licenseSpdx?: string;
  stars?: number;
  topics: string[];
  packageName?: string;
  minSdk?: number;
  readmeSnippet?: string;
  usesComposeHint?: boolean;
  md3Hint?: boolean;
}

function parseMinSdk(gradleText: string): number | undefined {
  const patterns = [
    /\bminSdk\s*(?:=|\s)\s*(\d{2})\b/,
    /\bminSdkVersion\s*(?:=|\(|\s)\s*(\d{2})\b/,
    /\bminSdk\s*=\s*libs\.versions\.minSdk/i,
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

async function gatherLiveCandidates(
  category: string,
  mustHaveFeatures: string,
  sendEvent: (event: string, data: unknown) => void
): Promise<{
  candidates: LiveCandidate[];
  queriesUsed: string[];
  sources: Array<{ title: string; url: string }>;
}> {
  const cleanCat = category.trim();
  const cleanMust = mustHaveFeatures
    .split(/[,;]+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 2)
    .join(' ');

  const ghQueries = [
    `android ${cleanCat} "material 3" OR "material you" OR "md3"`,
    `android ${cleanCat} compose material3 ${cleanMust}`.trim(),
    `android ${cleanCat} fdroid OR "dynamic color"`.trim(),
  ];
  const fdroidQuery = `https://search.f-droid.org/api/search_apps?q=${encodeURIComponent(cleanCat)}`;

  const queriesUsed = [
    ...ghQueries.map((q) => `GitHub: ${q}`),
    `F-Droid: ${cleanCat}`,
  ];

  for (const q of queriesUsed) {
    sendEvent('search_query', { query: q });
  }

  sendEvent('status', {
    phase: 'searching',
    message: `Querying GitHub repositories and F-Droid index for "${cleanCat}" apps…`,
  });

  const [ghResults, fdroidResult] = await Promise.all([
    Promise.all(
      ghQueries.map((q) =>
        fetchJsonWithTimeout<GitHubSearchResponse>(
          `https://api.github.com/search/repositories?q=${encodeURIComponent(q)}&sort=stars&order=desc&per_page=8`,
          GITHUB_HEADERS
        )
      )
    ),
    fetchJsonWithTimeout<FDroidSearchResponse>(fdroidQuery, { 'User-Agent': 'md3e-app-finder/1.0' }),
  ]);

  const repoMap = new Map<string, GitHubRepoItem>();
  for (const res of ghResults) {
    for (const item of res?.items ?? []) {
      if (!item.full_name || item.archived) continue;
      // Skip non-Android pure web/template/library repos when obvious
      const text = `${item.name} ${item.description ?? ''} ${(item.topics ?? []).join(' ')}`.toLowerCase();
      if (/\b(awesome-|library|sdk|sample|template|icon-pack|flutter|react-native|kmp-sample)\b/.test(text) && !/\bapp\b/.test(text)) {
        continue;
      }
      if (!repoMap.has(item.full_name)) {
        repoMap.set(item.full_name, item);
      }
    }
  }

  // Prioritize active Kotlin/Java Android repos mentioning Material 3 / Compose
  const rankedRepos = Array.from(repoMap.values())
    .sort((a, b) => {
      const scoreRepo = (r: GitHubRepoItem) => {
        let score = Math.log10((r.stargazers_count ?? 1) + 1) * 12;
        const blob = `${r.name} ${r.description ?? ''} ${(r.topics ?? []).join(' ')}`.toLowerCase();
        if (/material[\s-]*(you|3|expressive)|md3|monet/.test(blob)) score += 18;
        if (/compose|jetpack/.test(blob)) score += 12;
        if (/fdroid|f-droid|foss|open[\s-]*source/.test(blob)) score += 6;
        if (/kotlin|java/i.test(r.language ?? '')) score += 8;
        if (cleanMust) {
          const words = cleanMust.toLowerCase().split(/\s+/).filter((w) => w.length > 2);
          for (const w of words) {
            if (blob.includes(w)) score += 10;
          }
        }
        const pushedYear = r.pushed_at ? new Date(r.pushed_at).getFullYear() : 2020;
        if (pushedYear >= 2025) score += 8;
        else if (pushedYear < 2023) score -= 12;
        return score;
      };
      return scoreRepo(b) - scoreRepo(a);
    })
    .slice(0, 10);

  sendEvent('status', {
    phase: 'searching',
    message: `Inspecting latest releases, build.gradle minSdk, and F-Droid metadata for ${rankedRepos.length} candidates…`,
  });

  const sourcesMap = new Map<string, { title: string; url: string }>();

  const enrichedGh: LiveCandidate[] = await Promise.all(
    rankedRepos.map(async (repo) => {
      const branch = repo.default_branch || 'main';
      const rawBase = `https://raw.githubusercontent.com/${repo.full_name}/${branch}`;

      const [latestRelease, gradleKts, gradleGroovy, readmeText] = await Promise.all([
        fetchJsonWithTimeout<GitHubRelease>(
          `https://api.github.com/repos/${repo.full_name}/releases/latest`,
          GITHUB_HEADERS,
          5000
        ),
        fetchTextWithTimeout(`${rawBase}/app/build.gradle.kts`, GITHUB_HEADERS, 4500),
        fetchTextWithTimeout(`${rawBase}/app/build.gradle`, GITHUB_HEADERS, 4500),
        fetchTextWithTimeout(`${rawBase}/README.md`, GITHUB_HEADERS, 4500),
      ]);

      const gradle = gradleKts || gradleGroovy || '';
      const minSdk = gradle ? parseMinSdk(gradle) : undefined;
      const packageName = gradle ? parseApplicationId(gradle) : undefined;

      // Verify F-Droid listing if packageName discovered
      let fdroidUrl: string | undefined;
      if (packageName) {
        const fdPkg = await fetchJsonWithTimeout<FDroidPackageInfo>(
          `https://f-droid.org/api/v1/packages/${encodeURIComponent(packageName)}`,
          { 'User-Agent': 'md3e-app-finder/1.0' },
          3500
        );
        if (fdPkg?.packageName) {
          fdroidUrl = `https://f-droid.org/packages/${fdPkg.packageName}/`;
          sourcesMap.set(fdroidUrl, { title: `F-Droid: ${repo.name}`, url: fdroidUrl });
        }
      }

      const apkAsset = latestRelease?.assets?.find((a) =>
        typeof a.name === 'string' && /\.apk$/i.test(a.name) && isSafeHttpUrl(a.browser_download_url)
      );

      if (isSafeHttpUrl(repo.html_url)) {
        sourcesMap.set(repo.html_url, {
          title: `GitHub: ${repo.full_name}`,
          url: repo.html_url,
        });
      }

      const releaseUrl =
        isSafeHttpUrl(latestRelease?.html_url)
          ? latestRelease!.html_url
          : `${repo.html_url}/releases`;

      const readmeSnippet = readmeText
        ? readmeText
            .replace(/!\[.*?\]\(.*?\)/g, '')
            .replace(/<[^>]+>/g, ' ')
            .replace(/\s+/g, ' ')
            .trim()
            .slice(0, 900)
        : undefined;

      const combinedHint = `${repo.description ?? ''} ${(repo.topics ?? []).join(' ')} ${gradle} ${readmeSnippet ?? ''}`.toLowerCase();

      return {
        source: 'github',
        name: repo.name,
        owner: repo.owner?.login || repo.full_name.split('/')[0],
        fullName: repo.full_name,
        description: repo.description || '',
        repoUrl: repo.html_url,
        fdroidUrl,
        releaseUrl,
        apkUrl: apkAsset?.browser_download_url,
        latestVersion: latestRelease?.tag_name || undefined,
        lastUpdated: formatMonthYear(latestRelease?.published_at || repo.pushed_at || repo.updated_at),
        licenseSpdx:
          repo.license?.spdx_id && repo.license.spdx_id !== 'NOASSERTION'
            ? repo.license.spdx_id
            : repo.license?.name || undefined,
        stars: repo.stargazers_count ?? 0,
        topics: repo.topics ?? [],
        packageName,
        minSdk,
        readmeSnippet,
        usesComposeHint: /compose|androidx\.compose/.test(combinedHint),
        md3Hint: /material[\s-]*(3|you|expressive)|md3|monet|dynamic\s*colou?r/.test(combinedHint),
      };
    })
  );

  // Add top F-Droid direct search matches not already in sources
  const fdroidCandidates: LiveCandidate[] = [];
  for (const item of (fdroidResult?.apps ?? []).slice(0, 6)) {
    if (!item.name || !isSafeHttpUrl(item.url)) continue;
    const pkgMatch = item.url.match(/\/packages\/([^/?#]+)/);
    const pkg = pkgMatch?.[1];
    if (pkg && enrichedGh.some((c) => c.packageName === pkg)) continue;
    sourcesMap.set(item.url, { title: `F-Droid: ${item.name}`, url: item.url });
    fdroidCandidates.push({
      source: 'fdroid',
      name: item.name,
      owner: 'F-Droid',
      description: item.summary || '',
      fdroidUrl: item.url,
      packageName: pkg,
      licenseSpdx: 'FOSS (F-Droid verified)',
      topics: ['f-droid'],
    });
  }

  return {
    candidates: [...enrichedGh, ...fdroidCandidates],
    queriesUsed,
    sources: Array.from(sourcesMap.values()).slice(0, 16),
  };
}

const RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    topPickName: {
      type: 'string',
      description: 'Exact name of the single ranked #1 app that best balances true Material Design 3 Expressive design with the deepest feature set under the chosen filters.',
    },
    topPickRationale: {
      type: 'string',
      description: '2-3 concise sentences explaining why this single app beats the other candidates on MD3E authenticity, feature depth, and strict filter compliance.',
    },
    apps: {
      type: 'array',
      description: 'Up to 5 ranked Android apps matching all active filters, ordered 1 (best) to 5.',
      items: {
        type: 'object',
        properties: {
          rank: { type: 'integer' },
          name: { type: 'string' },
          developer: { type: 'string' },
          packageName: { type: 'string' },
          summary: { type: 'string' },
          licenseType: { type: 'string', enum: ['FOSS', 'Free Proprietary'] },
          licenseName: { type: 'string' },
          isOpenSource: { type: 'boolean' },
          repoUrl: { type: 'string' },
          minAndroidVersion: { type: 'string' },
          minSdk: { type: 'integer' },
          latestVersion: { type: 'string' },
          lastUpdated: { type: 'string' },
          usesJetpackCompose: { type: 'boolean' },
          zeroAdsZeroTrackers: { type: 'boolean' },
          md3eElements: {
            type: 'array',
            items: { type: 'string' },
          },
          md3eHighlightNote: { type: 'string' },
          features: {
            type: 'array',
            items: { type: 'string' },
          },
          pros: {
            type: 'array',
            items: { type: 'string' },
          },
          cons: {
            type: 'array',
            items: { type: 'string' },
          },
          downloadLinks: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                label: { type: 'string' },
                type: {
                  type: 'string',
                  enum: ['github', 'fdroid', 'izzyondroid', 'playstore', 'gitlab', 'website', 'other'],
                },
                url: { type: 'string' },
              },
              required: ['label', 'type', 'url'],
            },
          },
          verificationNote: { type: 'string' },
        },
        required: [
          'rank',
          'name',
          'developer',
          'packageName',
          'summary',
          'licenseType',
          'licenseName',
          'isOpenSource',
          'minAndroidVersion',
          'minSdk',
          'latestVersion',
          'lastUpdated',
          'usesJetpackCompose',
          'zeroAdsZeroTrackers',
          'md3eElements',
          'md3eHighlightNote',
          'features',
          'pros',
          'cons',
          'downloadLinks',
          'verificationNote',
        ],
      },
    },
    excludedNotes: {
      type: 'array',
      items: { type: 'string' },
    },
  },
  required: ['topPickName', 'topPickRationale', 'apps', 'excludedNotes'],
};

app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

app.post('/api/research', async (req, res) => {
  const body = req.body ?? {};
  const category = typeof body.category === 'string' ? body.category.trim().slice(0, 120) : '';
  const licenseMode =
    body.licenseMode === 'include-free-non-foss' ? 'include-free-non-foss' : 'strict-foss';
  const androidSupport = body.androidSupport === 'any' ? 'any' : 'strict-api-30';
  const mustHaveFeatures =
    typeof body.mustHaveFeatures === 'string' ? body.mustHaveFeatures.trim().slice(0, 260) : '';

  if (!category) {
    res.status(400).json({ error: 'Please enter an Android app category or field to research.' });
    return;
  }

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  // Track genuine client disconnect on response stream (NOT req.on('close'), which fires right after express.json reads the body)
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
    const ai = getGeminiClient();

    // Fetch live verified repository and F-Droid data in parallel (works reliably without search-grounding quota limits)
    const { candidates, queriesUsed, sources } = await gatherLiveCandidates(
      category,
      mustHaveFeatures,
      sendEvent
    );

    if (clientClosed) return;

    sendEvent('status', {
      phase: 'synthesizing',
      message: 'Evaluating Material 3 Expressive components, verifying minSdk and license rules…',
    });

    const licenseInstruction =
      licenseMode === 'strict-foss'
        ? `STRICT FOSS ONLY: Every single app MUST be truly open-source (OSI/FSF-approved license such as GPL-3.0, AGPL-3.0, Apache-2.0, MIT, MPL-2.0, BSD) with public source code on GitHub, GitLab, Codeberg, or F-Droid. EXCLUDE all closed-source, proprietary, freemium, or source-available-only apps.`
        : `INCLUDE FREE NON-FOSS: Open-source FOSS apps are strongly preferred, and closed-source apps are allowed ONLY if they are 100% free with zero ads and zero trackers.`;

    const androidInstruction =
      androidSupport === 'strict-api-30'
        ? `STRICT ANDROID 11+ SUPPORT: Every single app MUST have verified minSdk <= 30 (Android 11 / API 30 or older, e.g. Android 8/API 26, Android 9/API 28, Android 10/API 29, Android 11/API 30). EXCLUDE any candidate whose minSdk is >= 31 (Android 12+) and list it in excludedNotes.`
        : `ANY ANDROID VERSION: Android 12+ / 13+ / 14+ exclusive apps (minSdk >= 31) are allowed alongside older-SDK apps.`;

    const mustHaveInstruction = mustHaveFeatures
      ? `MUST-HAVE FEATURES: Prioritize apps that support: "${mustHaveFeatures}".`
      : `MUST-HAVE FEATURES: None specified — maximize depth of power-user features.`;

    const systemInstruction = `You are a meticulous Android software researcher specializing in Material Design 3 Expressive (MD3E), Material You (Monet), Jetpack Compose, F-Droid, IzzyOnDroid, and open-source Android apps.
You will be given LIVE data fetched directly from GitHub API, build.gradle(.kts) files, GitHub Releases, README excerpts, and F-Droid search results.
Prefer and preserve exact verified URLs (repoUrl, releaseUrl, apkUrl, fdroidUrl), verified packageName, verified minSdk, verified latestVersion, and verified licenseSpdx from the provided live candidate data.
You may also include up to 2 well-known real Android apps in the "${category}" category that strongly fit Material 3 Expressive / Material You (e.g., Breezy Weather, Pixel/FOSS classics, etc.) ONLY if they genuinely satisfy all active filters and you are confident of their exact license and minSdk — clearly mark verification notes honestly.`;

    const candidateSummary = candidates
      .slice(0, 14)
      .map((c, i) =>
        JSON.stringify({
          idx: i + 1,
          source: c.source,
          name: c.name,
          owner: c.owner,
          fullName: c.fullName,
          description: c.description,
          stars: c.stars,
          licenseSpdx: c.licenseSpdx,
          minSdkVerifiedFromGradle: c.minSdk,
          packageName: c.packageName,
          latestVersion: c.latestVersion,
          lastUpdated: c.lastUpdated,
          usesComposeHint: c.usesComposeHint,
          md3Hint: c.md3Hint,
          topics: c.topics.slice(0, 8),
          repoUrl: c.repoUrl,
          fdroidUrl: c.fdroidUrl,
          releaseUrl: c.releaseUrl,
          apkUrl: c.apkUrl,
          readmeSnippet: c.readmeSnippet,
        })
      )
      .join('\n');

    const prompt = `Rank the top 5 most feature-rich Android apps in the category: "${category}" built with Material Design 3 Expressive (MD3E) or Material You.

LIVE FETCHED CANDIDATES (GitHub API + build.gradle + Releases + F-Droid):
${candidateSummary || '(No automated repo matches returned — rely on verified well-known real apps in this category.)'}

FILTER RULES (strictly enforce):
1. ${licenseInstruction}
2. ${androidInstruction}
3. ${mustHaveInstruction}

PRIORITIZATION:
- Actively maintained projects with real releases.
- Authentic Jetpack Compose + Material 3 / Material 3 Expressive elements (wavy progress indicators, expressive sliders, dynamic color / Monet theming, floating toolbars, split buttons, predictive back).
- Deepest power-user feature set.
- Direct APK download links (GitHub Releases, F-Droid, IzzyOnDroid, or official store page). Use exact apkUrl / releaseUrl / fdroidUrl from the live candidate list when available.

Return valid JSON matching the schema.`;

    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      input: prompt,
      system_instruction: systemInstruction,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: RESPONSE_SCHEMA,
      },
      generation_config: {
        thinking_level: 'low',
      },
      store: false,
    });

    if (clientClosed) return;

    const fullText = interaction.output_text?.trim() ?? '';
    if (!fullText) {
      sendEvent('error', {
        message: 'No research output was returned. Please try again with a slightly broader category.',
      });
      res.end();
      return;
    }

    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(sanitizeJsonString(fullText));
    } catch {
      sendEvent('error', {
        message: 'Unable to parse the research report. Please retry the search.',
      });
      res.end();
      return;
    }

    const rawApps = Array.isArray(parsed.apps) ? parsed.apps : [];
    const excludedNotes: string[] = Array.isArray(parsed.excludedNotes)
      ? parsed.excludedNotes
          .filter((n): n is string => typeof n === 'string' && n.trim().length > 0)
          .slice(0, 6)
      : [];

    // Strict server-side filter enforcement
    const verifiedApps = rawApps
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
      .filter((item) => {
        const name = typeof item.name === 'string' ? item.name.trim() : 'Unknown app';
        if (licenseMode === 'strict-foss') {
          const isOpen = item.isOpenSource === true || item.licenseType === 'FOSS';
          if (!isOpen) {
            excludedNotes.push(`${name} filtered out (not verified as strictly open-source FOSS).`);
            return false;
          }
        } else if (item.zeroAdsZeroTrackers === false && item.isOpenSource !== true) {
          excludedNotes.push(`${name} filtered out (reported ads or trackers).`);
          return false;
        }
        if (androidSupport === 'strict-api-30') {
          const minSdk = typeof item.minSdk === 'number' ? item.minSdk : 99;
          if (minSdk > 30) {
            excludedNotes.push(
              `${name} filtered out (requires API ${minSdk}, newer than Android 11 / API 30).`
            );
            return false;
          }
        }
        return true;
      })
      .slice(0, 5)
      .map((item, idx) => {
        const downloadLinks = Array.isArray(item.downloadLinks)
          ? item.downloadLinks
              .filter(
                (l): l is { label: string; type: string; url: string } =>
                  Boolean(
                    l &&
                      typeof l === 'object' &&
                      isSafeHttpUrl((l as Record<string, unknown>).url)
                  )
              )
              .map((l) => ({
                label: String(l.label || 'Download').trim(),
                type: ([
                  'github',
                  'fdroid',
                  'izzyondroid',
                  'playstore',
                  'gitlab',
                  'website',
                  'other',
                ].includes(l.type)
                  ? l.type
                  : 'other') as
                  | 'github'
                  | 'fdroid'
                  | 'izzyondroid'
                  | 'playstore'
                  | 'gitlab'
                  | 'website'
                  | 'other',
                url: l.url.trim(),
              }))
          : [];

        const repoUrl = isSafeHttpUrl(item.repoUrl) ? item.repoUrl.trim() : undefined;

        return {
          rank: idx + 1,
          name: String(item.name || '').trim(),
          developer: String(item.developer || 'Community').trim(),
          packageName: String(item.packageName || '').trim(),
          summary: String(item.summary || '').trim(),
          licenseType: (item.licenseType === 'Free Proprietary' ? 'Free Proprietary' : 'FOSS') as
            | 'FOSS'
            | 'Free Proprietary',
          licenseName: String(
            item.licenseName || (item.isOpenSource ? 'Open Source' : 'Freeware')
          ).trim(),
          isOpenSource: Boolean(item.isOpenSource ?? item.licenseType === 'FOSS'),
          repoUrl,
          minAndroidVersion: String(item.minAndroidVersion || 'Unknown').trim(),
          minSdk: typeof item.minSdk === 'number' && Number.isFinite(item.minSdk) ? item.minSdk : 0,
          latestVersion: String(item.latestVersion || 'Latest').trim(),
          lastUpdated: String(item.lastUpdated || 'Active').trim(),
          usesJetpackCompose: Boolean(item.usesJetpackCompose),
          zeroAdsZeroTrackers: item.zeroAdsZeroTrackers !== false,
          md3eElements: Array.isArray(item.md3eElements)
            ? item.md3eElements
                .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
                .slice(0, 8)
            : [],
          md3eHighlightNote: String(item.md3eHighlightNote || '').trim(),
          features: Array.isArray(item.features)
            ? item.features
                .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
                .slice(0, 12)
            : [],
          pros: Array.isArray(item.pros)
            ? item.pros
                .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
                .slice(0, 6)
            : [],
          cons: Array.isArray(item.cons)
            ? item.cons
                .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
                .slice(0, 6)
            : [],
          downloadLinks,
          verificationNote: String(item.verificationNote || '').trim(),
        };
      });

    if (verifiedApps.length === 0) {
      sendEvent('error', {
        message:
          'No apps strictly passed all selected filters (e.g., FOSS + Android 11 / API 30). Try switching to Any Android Version or Include Free Non-FOSS, or broadening the must-have features.',
      });
      res.end();
      return;
    }

    const topPickMatch = verifiedApps.find(
      (a) => a.name.toLowerCase() === String(parsed.topPickName || '').trim().toLowerCase()
    );
    const topPick = topPickMatch ?? verifiedApps[0];

    // Combine fetched source URLs with verified app links
    const combinedSources = new Map<string, { title: string; url: string }>();
    for (const s of sources) {
      combinedSources.set(s.url, s);
    }
    for (const a of verifiedApps) {
      if (a.repoUrl && !combinedSources.has(a.repoUrl)) {
        combinedSources.set(a.repoUrl, { title: `${a.name} Source`, url: a.repoUrl });
      }
      for (const l of a.downloadLinks) {
        if (!combinedSources.has(l.url)) {
          combinedSources.set(l.url, { title: `${a.name} — ${l.label}`, url: l.url });
        }
      }
    }

    const resultPayload = {
      id: crypto.randomUUID(),
      timestamp: new Date().toISOString(),
      query: {
        category,
        licenseMode,
        androidSupport,
        mustHaveFeatures,
      },
      topPickName: topPick.name,
      topPickRationale:
        String(parsed.topPickRationale || '').trim() ||
        `${topPick.name} delivers the strongest combination of Material 3 Expressive design and power-user functionality under your active filters.`,
      apps: verifiedApps,
      excludedNotes: Array.from(new Set(excludedNotes)).slice(0, 6),
      searchQueriesUsed: queriesUsed,
      sources: Array.from(combinedSources.values()).slice(0, 16),
    };

    sendEvent('result', resultPayload);
    res.end();
  } catch (err: unknown) {
    const rawMsg = err instanceof Error ? err.message : 'Unexpected server error while researching apps.';
    let userMessage = rawMsg;
    if (/API_KEY_INVALID|PERMISSION_DENIED|403/i.test(rawMsg)) {
      userMessage = 'API access was rejected. Please verify the GEMINI_API_KEY in Settings > Secrets.';
    } else if (/RESOURCE_EXHAUSTED|429/i.test(rawMsg)) {
      userMessage =
        'Rate limit or quota reached on the attached API key. Wait a moment and retry, or select a billing-enabled key in Settings > Secrets.';
    } else if (/not configured/i.test(rawMsg)) {
      userMessage = 'GEMINI_API_KEY is missing in Settings > Secrets.';
    }
    sendEvent('error', { message: userMessage });
    res.end();
  }
});

const EVALUATE_REPO_SCHEMA = {
  type: 'object',
  properties: {
    evaluatedApp: {
      type: 'object',
      properties: {
        name: { type: 'string' },
        developer: { type: 'string' },
        packageName: { type: 'string' },
        summary: { type: 'string' },
        licenseType: { type: 'string', enum: ['FOSS', 'Free Proprietary'] },
        licenseName: { type: 'string' },
        isOpenSource: { type: 'boolean' },
        repoUrl: { type: 'string' },
        minAndroidVersion: { type: 'string' },
        minSdk: { type: 'integer' },
        latestVersion: { type: 'string' },
        lastUpdated: { type: 'string' },
        usesJetpackCompose: { type: 'boolean' },
        zeroAdsZeroTrackers: { type: 'boolean' },
        md3eElements: {
          type: 'array',
          items: { type: 'string' },
        },
        md3eHighlightNote: { type: 'string' },
        features: {
          type: 'array',
          items: { type: 'string' },
        },
        pros: {
          type: 'array',
          items: { type: 'string' },
        },
        cons: {
          type: 'array',
          items: { type: 'string' },
        },
        downloadLinks: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              label: { type: 'string' },
              type: {
                type: 'string',
                enum: ['github', 'fdroid', 'izzyondroid', 'playstore', 'gitlab', 'website', 'other'],
              },
              url: { type: 'string' },
            },
            required: ['label', 'type', 'url'],
          },
        },
        verificationNote: { type: 'string' },
      },
      required: [
        'name',
        'developer',
        'packageName',
        'summary',
        'licenseType',
        'licenseName',
        'isOpenSource',
        'minAndroidVersion',
        'minSdk',
        'latestVersion',
        'lastUpdated',
        'usesJetpackCompose',
        'zeroAdsZeroTrackers',
        'md3eElements',
        'md3eHighlightNote',
        'features',
        'pros',
        'cons',
        'downloadLinks',
        'verificationNote',
      ],
    },
    insertedRank: {
      type: 'integer',
      description: '1-based rank where this newly evaluated app belongs among the combined list (1 = best overall, up to existingApps.length + 1).',
    },
    rankExplanation: {
      type: 'string',
      description: '2 concise sentences explaining why this app earned this exact rank compared to the existing apps in the list (MD3E polish, feature depth, maintenance, and compatibility).',
    },
    topPickName: {
      type: 'string',
      description: 'Name of the #1 app after inserting and ranking the new app.',
    },
    topPickRationale: {
      type: 'string',
      description: '2-3 concise sentences explaining why the new (or existing) #1 app leads the updated list.',
    },
    filterViolations: {
      type: 'array',
      items: { type: 'string' },
      description: 'Empty array if all active filters pass. Otherwise concise factual messages stating each violated rule (e.g., minSdk 31 > 30, proprietary license, etc.).',
    },
  },
  required: [
    'evaluatedApp',
    'insertedRank',
    'rankExplanation',
    'topPickName',
    'topPickRationale',
    'filterViolations',
  ],
};

function parseAllowedGitRepo(
  rawInput: string
): { provider: 'github' | 'gitlab'; pathSlug: string; normalizedUrl: string } | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;

  // Support shorthand owner/repo (defaults to GitHub)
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
    // Strip trailing GitLab route segments like /-/releases or /-/tree/main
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

  return null;
}

app.post('/api/evaluate-repo', async (req, res) => {
  const body = req.body ?? {};
  const rawRepoUrl = typeof body.repoUrl === 'string' ? body.repoUrl.trim().slice(0, 300) : '';
  const query = body.query && typeof body.query === 'object' ? body.query : {};
  const category = typeof query.category === 'string' ? query.category.trim().slice(0, 120) : 'Android';
  const licenseMode =
    query.licenseMode === 'include-free-non-foss' ? 'include-free-non-foss' : 'strict-foss';
  const androidSupport = query.androidSupport === 'any' ? 'any' : 'strict-api-30';
  const mustHaveFeatures =
    typeof query.mustHaveFeatures === 'string' ? query.mustHaveFeatures.trim().slice(0, 260) : '';
  const existingApps: Array<Record<string, unknown>> = Array.isArray(body.existingApps)
    ? body.existingApps
        .filter((a: unknown): a is Record<string, unknown> => Boolean(a && typeof a === 'object'))
        .slice(0, 12)
    : [];

  const parsedRepo = parseAllowedGitRepo(rawRepoUrl);
  if (!parsedRepo) {
    res.status(400).json({
      error:
        'Please paste a valid GitHub or GitLab repository link (e.g., https://github.com/owner/repo or https://gitlab.com/owner/repo).',
    });
    return;
  }

  try {
    const ai = getGeminiClient();

    let repoMeta: Record<string, unknown> = {
      provider: parsedRepo.provider,
      repoUrl: parsedRepo.normalizedUrl,
    };
    let minSdkVerified: number | undefined;
    let packageNameVerified: string | undefined;
    let fdroidUrl: string | undefined;
    let apkUrl: string | undefined;
    let releaseUrl: string | undefined;
    let licenseSpdx: string | undefined;
    let latestVersion: string | undefined;
    let lastUpdated: string | undefined;
    let readmeSnippet: string | undefined;
    let repoName = parsedRepo.pathSlug.split('/').pop() || parsedRepo.pathSlug;
    let ownerName = parsedRepo.pathSlug.split('/')[0] || 'Community';

    if (parsedRepo.provider === 'github') {
      const repoInfo = await fetchJsonWithTimeout<GitHubRepoItem>(
        `https://api.github.com/repos/${parsedRepo.pathSlug}`,
        GITHUB_HEADERS,
        7000
      );
      if (!repoInfo) {
        res.status(404).json({
          error: `Could not access GitHub repository "${parsedRepo.pathSlug}". Check that the URL is spelled correctly and the repository is public.`,
        });
        return;
      }

      const branch = repoInfo.default_branch || 'main';
      const rawBase = `https://raw.githubusercontent.com/${repoInfo.full_name}/${branch}`;

      const [latestRelease, gradleKts, gradleGroovy, rootGradleKts, readmeText] = await Promise.all([
        fetchJsonWithTimeout<GitHubRelease>(
          `https://api.github.com/repos/${repoInfo.full_name}/releases/latest`,
          GITHUB_HEADERS,
          6000
        ),
        fetchTextWithTimeout(`${rawBase}/app/build.gradle.kts`, GITHUB_HEADERS, 5000),
        fetchTextWithTimeout(`${rawBase}/app/build.gradle`, GITHUB_HEADERS, 5000),
        fetchTextWithTimeout(`${rawBase}/build.gradle.kts`, GITHUB_HEADERS, 4500),
        fetchTextWithTimeout(`${rawBase}/README.md`, GITHUB_HEADERS, 5500),
      ]);

      const gradleCombined = [gradleKts, gradleGroovy, rootGradleKts].filter(Boolean).join('\n');
      minSdkVerified = gradleCombined ? parseMinSdk(gradleCombined) : undefined;
      packageNameVerified = gradleCombined ? parseApplicationId(gradleCombined) : undefined;

      repoName = repoInfo.name;
      ownerName = repoInfo.owner?.login || ownerName;
      licenseSpdx =
        repoInfo.license?.spdx_id && repoInfo.license.spdx_id !== 'NOASSERTION'
          ? repoInfo.license.spdx_id
          : repoInfo.license?.name || undefined;
      latestVersion = latestRelease?.tag_name || undefined;
      lastUpdated = formatMonthYear(latestRelease?.published_at || repoInfo.pushed_at || repoInfo.updated_at);
      releaseUrl = isSafeHttpUrl(latestRelease?.html_url)
        ? latestRelease!.html_url
        : `${repoInfo.html_url}/releases`;

      const apkAsset = latestRelease?.assets?.find(
        (a) => typeof a.name === 'string' && /\.apk$/i.test(a.name) && isSafeHttpUrl(a.browser_download_url)
      );
      apkUrl = apkAsset?.browser_download_url;

      readmeSnippet = readmeText
        ? readmeText
            .replace(/!\[.*?\]\(.*?\)/g, '')
            .replace(/<[^>]+>/g, ' ')
            .replace(/\s+/g, ' ')
            .trim()
            .slice(0, 2600)
        : undefined;

      repoMeta = {
        provider: 'github',
        fullName: repoInfo.full_name,
        name: repoName,
        owner: ownerName,
        repoUrl: repoInfo.html_url,
        description: repoInfo.description || '',
        stars: repoInfo.stargazers_count ?? 0,
        language: repoInfo.language || '',
        topics: repoInfo.topics ?? [],
        licenseSpdx,
        archived: Boolean(repoInfo.archived),
        minSdkVerifiedFromGradle: minSdkVerified,
        packageNameVerifiedFromGradle: packageNameVerified,
        latestVersion,
        lastUpdated,
        releaseUrl,
        apkUrl,
        readmeSnippet,
        usesComposeHint: /compose|androidx\.compose/i.test(`${gradleCombined} ${readmeSnippet ?? ''}`),
        md3Hint: /material[\s-]*(3|you|expressive)|md3|monet|dynamic\s*colou?r/i.test(
          `${repoInfo.description ?? ''} ${(repoInfo.topics ?? []).join(' ')} ${gradleCombined} ${readmeSnippet ?? ''}`
        ),
      };
    } else {
      const encodedSlug = encodeURIComponent(parsedRepo.pathSlug);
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

      const proj = await fetchJsonWithTimeout<GitLabProject>(
        `https://gitlab.com/api/v4/projects/${encodedSlug}?license=true`,
        { 'User-Agent': 'md3e-app-finder/1.0' },
        7000
      );
      if (!proj) {
        res.status(404).json({
          error: `Could not access GitLab repository "${parsedRepo.pathSlug}". Check that the URL is spelled correctly and the repository is public.`,
        });
        return;
      }

      const branch = encodeURIComponent(proj.default_branch || 'main');
      const [releases, gradleKts, gradleGroovy, readmeText] = await Promise.all([
        fetchJsonWithTimeout<GitLabRelease[]>(
          `https://gitlab.com/api/v4/projects/${encodedSlug}/releases?per_page=1`,
          { 'User-Agent': 'md3e-app-finder/1.0' },
          5500
        ),
        fetchTextWithTimeout(
          `https://gitlab.com/api/v4/projects/${encodedSlug}/repository/files/app%2Fbuild.gradle.kts/raw?ref=${branch}`,
          { 'User-Agent': 'md3e-app-finder/1.0' },
          5000
        ),
        fetchTextWithTimeout(
          `https://gitlab.com/api/v4/projects/${encodedSlug}/repository/files/app%2Fbuild.gradle/raw?ref=${branch}`,
          { 'User-Agent': 'md3e-app-finder/1.0' },
          5000
        ),
        fetchTextWithTimeout(
          `https://gitlab.com/api/v4/projects/${encodedSlug}/repository/files/README.md/raw?ref=${branch}`,
          { 'User-Agent': 'md3e-app-finder/1.0' },
          5500
        ),
      ]);

      const gradleCombined = [gradleKts, gradleGroovy].filter(Boolean).join('\n');
      minSdkVerified = gradleCombined ? parseMinSdk(gradleCombined) : undefined;
      packageNameVerified = gradleCombined ? parseApplicationId(gradleCombined) : undefined;

      repoName = proj.name || repoName;
      ownerName = proj.namespace?.name || ownerName;
      licenseSpdx = proj.license?.name || proj.license?.key || undefined;
      const latestRel = releases?.[0];
      latestVersion = latestRel?.tag_name || undefined;
      lastUpdated = formatMonthYear(latestRel?.released_at || proj.last_activity_at);
      releaseUrl = isSafeHttpUrl(latestRel?._links?.self)
        ? latestRel!._links!.self
        : `${parsedRepo.normalizedUrl}/-/releases`;

      readmeSnippet = readmeText
        ? readmeText
            .replace(/!\[.*?\]\(.*?\)/g, '')
            .replace(/<[^>]+>/g, ' ')
            .replace(/\s+/g, ' ')
            .trim()
            .slice(0, 2600)
        : undefined;

      repoMeta = {
        provider: 'gitlab',
        fullName: proj.path_with_namespace || parsedRepo.pathSlug,
        name: repoName,
        owner: ownerName,
        repoUrl: proj.web_url || parsedRepo.normalizedUrl,
        description: proj.description || '',
        stars: proj.star_count ?? 0,
        topics: proj.topics ?? [],
        licenseSpdx,
        archived: Boolean(proj.archived),
        minSdkVerifiedFromGradle: minSdkVerified,
        packageNameVerifiedFromGradle: packageNameVerified,
        latestVersion,
        lastUpdated,
        releaseUrl,
        readmeSnippet,
        usesComposeHint: /compose|androidx\.compose/i.test(`${gradleCombined} ${readmeSnippet ?? ''}`),
        md3Hint: /material[\s-]*(3|you|expressive)|md3|monet|dynamic\s*colou?r/i.test(
          `${proj.description ?? ''} ${(proj.topics ?? []).join(' ')} ${gradleCombined} ${readmeSnippet ?? ''}`
        ),
      };
    }

    // Check F-Droid listing if package name found
    if (packageNameVerified) {
      const fdPkg = await fetchJsonWithTimeout<FDroidPackageInfo>(
        `https://f-droid.org/api/v1/packages/${encodeURIComponent(packageNameVerified)}`,
        { 'User-Agent': 'md3e-app-finder/1.0' },
        3500
      );
      if (fdPkg?.packageName) {
        fdroidUrl = `https://f-droid.org/packages/${fdPkg.packageName}/`;
        repoMeta.fdroidUrl = fdroidUrl;
      }
    }

    const existingDigest = existingApps.map((a, idx) => ({
      rank: Number(a.rank) || idx + 1,
      name: String(a.name || ''),
      developer: String(a.developer || ''),
      licenseType: String(a.licenseType || ''),
      minSdk: typeof a.minSdk === 'number' ? a.minSdk : 0,
      usesJetpackCompose: Boolean(a.usesJetpackCompose),
      md3eElements: Array.isArray(a.md3eElements) ? a.md3eElements.slice(0, 5) : [],
      featuresCount: Array.isArray(a.features) ? a.features.length : 0,
      summary: String(a.summary || ''),
    }));

    const maxRank = existingApps.length + 1;

    const systemInstruction = `You are a meticulous Android app analyst evaluating a single user-submitted Git repository against an existing ranked list of Material Design 3 Expressive (MD3E) apps under active user filters.
Use the live fetched repository metadata, build.gradle(.kts) minSdk, license SPDX, release info, F-Droid verification, and README snippet as your primary source of truth.
Do not invent fake URLs, fake minSdk values, or fake features not supported by the repository data.
Be completely honest in filterViolations if the repo violates Strict FOSS Only or Strict Android 11+ (minSdk <= 30) filters.`;

    const prompt = `Evaluate this newly submitted Git repository and rank it fairly against the existing ranked "${category}" list.

SUBMITTED REPOSITORY LIVE DATA:
${JSON.stringify(repoMeta, null, 2)}

ACTIVE FILTERS:
- Category: ${category}
- License Rule: ${
      licenseMode === 'strict-foss'
        ? 'STRICT FOSS ONLY (must have open-source OSI/FSF license with public source code)'
        : 'Include Free Non-FOSS (closed-source allowed only if 100% free, zero ads, zero trackers)'
    }
- Android Support Rule: ${
      androidSupport === 'strict-api-30'
        ? 'STRICT ANDROID 11+ SUPPORT (minSdk MUST be 30 or lower)'
        : 'Any Android Version allowed'
    }
- Must-Have Features: ${mustHaveFeatures || 'None specified'}

EXISTING RANKED APPS IN THIS LIST (1 to ${existingApps.length}):
${JSON.stringify(existingDigest, null, 2)}

TASK:
1. Build a complete evaluatedApp profile using exact verified fields (name, developer, packageName, minSdk, licenseName, latestVersion, lastUpdated, downloadLinks including exact apkUrl/releaseUrl/fdroidUrl if present).
2. Decide insertedRank (integer between 1 and ${maxRank}) representing where this app legitimately ranks when compared on MD3E authenticity, Jetpack Compose usage, power-user features, maintenance activity, and filter fit.
3. Explain clearly in rankExplanation why it placed at that rank relative to the neighboring apps.
4. Update topPickName and topPickRationale accurately for the combined list.
5. List any violated active filters honestly in filterViolations (leave [] if it passes all active filters).

Return valid JSON matching the schema.`;

    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      input: prompt,
      system_instruction: systemInstruction,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: EVALUATE_REPO_SCHEMA,
      },
      generation_config: {
        thinking_level: 'low',
      },
      store: false,
    });

    const fullText = interaction.output_text?.trim() ?? '';
    if (!fullText) {
      res.status(502).json({ error: 'The model returned an empty evaluation. Please retry.' });
      return;
    }

    const parsed = JSON.parse(sanitizeJsonString(fullText)) as Record<string, unknown>;
    const rawApp = (parsed.evaluatedApp ?? {}) as Record<string, unknown>;

    // Build verified direct links list prioritizing real fetched URLs
    const linkMap = new Map<string, { label: string; type: 'github' | 'fdroid' | 'izzyondroid' | 'playstore' | 'gitlab' | 'website' | 'other'; url: string }>();
    if (apkUrl && isSafeHttpUrl(apkUrl)) {
      linkMap.set(apkUrl, { label: 'Direct APK', type: parsedRepo.provider, url: apkUrl });
    }
    if (releaseUrl && isSafeHttpUrl(releaseUrl) && !linkMap.has(releaseUrl)) {
      linkMap.set(releaseUrl, {
        label: parsedRepo.provider === 'github' ? 'GitHub Releases' : 'GitLab Releases',
        type: parsedRepo.provider,
        url: releaseUrl,
      });
    }
    if (fdroidUrl && isSafeHttpUrl(fdroidUrl) && !linkMap.has(fdroidUrl)) {
      linkMap.set(fdroidUrl, { label: 'F-Droid', type: 'fdroid', url: fdroidUrl });
    }
    if (Array.isArray(rawApp.downloadLinks)) {
      for (const l of rawApp.downloadLinks) {
        if (l && typeof l === 'object' && isSafeHttpUrl((l as Record<string, unknown>).url)) {
          const url = String((l as Record<string, unknown>).url).trim();
          if (!linkMap.has(url)) {
            const rawType = String((l as Record<string, unknown>).type || 'other');
            const type = (['github', 'fdroid', 'izzyondroid', 'playstore', 'gitlab', 'website', 'other'].includes(rawType)
              ? rawType
              : 'other') as 'github' | 'fdroid' | 'izzyondroid' | 'playstore' | 'gitlab' | 'website' | 'other';
            linkMap.set(url, {
              label: String((l as Record<string, unknown>).label || 'Download').trim(),
              type,
              url,
            });
          }
        }
      }
    }

    const finalMinSdk =
      typeof minSdkVerified === 'number'
        ? minSdkVerified
        : typeof rawApp.minSdk === 'number' && Number.isFinite(rawApp.minSdk)
        ? rawApp.minSdk
        : 0;

    const finalIsOpenSource = Boolean(
      rawApp.isOpenSource ?? (rawApp.licenseType === 'FOSS' || Boolean(licenseSpdx))
    );

    // Deterministic server-side filter violation audit combined with model findings
    const filterViolations = new Set<string>(
      Array.isArray(parsed.filterViolations)
        ? parsed.filterViolations.filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
        : []
    );

    if (licenseMode === 'strict-foss' && !finalIsOpenSource) {
      filterViolations.add('Not verified as strictly open-source (FOSS) with an OSI/FSF license.');
    }
    if (androidSupport === 'strict-api-30' && finalMinSdk > 30) {
      filterViolations.add(
        `Verified minSdk is API ${finalMinSdk}, which requires Android 12 or newer (exceeds Strict Android 11+ / API 30).`
      );
    }

    const rawRank = typeof parsed.insertedRank === 'number' ? Math.round(parsed.insertedRank) : maxRank;
    const insertedRank = Math.max(1, Math.min(maxRank, rawRank));
    const rankExplanation = String(parsed.rankExplanation || '').trim();

    const evaluatedApp = {
      rank: insertedRank,
      name: String(rawApp.name || repoName).trim(),
      developer: String(rawApp.developer || ownerName).trim(),
      packageName: String(packageNameVerified || rawApp.packageName || '').trim(),
      summary: String(rawApp.summary || repoMeta.description || '').trim(),
      licenseType: (finalIsOpenSource ? 'FOSS' : 'Free Proprietary') as 'FOSS' | 'Free Proprietary',
      licenseName: String(licenseSpdx || rawApp.licenseName || (finalIsOpenSource ? 'Open Source' : 'Unlicensed / Proprietary')).trim(),
      isOpenSource: finalIsOpenSource,
      repoUrl: parsedRepo.normalizedUrl,
      minAndroidVersion: String(rawApp.minAndroidVersion || (finalMinSdk > 0 ? `API ${finalMinSdk}+` : 'Unknown')).trim(),
      minSdk: finalMinSdk,
      latestVersion: String(latestVersion || rawApp.latestVersion || 'Latest').trim(),
      lastUpdated: String(lastUpdated || rawApp.lastUpdated || 'Active').trim(),
      usesJetpackCompose: Boolean(rawApp.usesJetpackCompose),
      zeroAdsZeroTrackers: rawApp.zeroAdsZeroTrackers !== false,
      md3eElements: Array.isArray(rawApp.md3eElements)
        ? rawApp.md3eElements.filter((s): s is string => typeof s === 'string' && s.trim().length > 0).slice(0, 8)
        : [],
      md3eHighlightNote: String(rawApp.md3eHighlightNote || '').trim(),
      features: Array.isArray(rawApp.features)
        ? rawApp.features.filter((s): s is string => typeof s === 'string' && s.trim().length > 0).slice(0, 12)
        : [],
      pros: Array.isArray(rawApp.pros)
        ? rawApp.pros.filter((s): s is string => typeof s === 'string' && s.trim().length > 0).slice(0, 6)
        : [],
      cons: Array.isArray(rawApp.cons)
        ? rawApp.cons.filter((s): s is string => typeof s === 'string' && s.trim().length > 0).slice(0, 6)
        : [],
      downloadLinks: Array.from(linkMap.values()),
      verificationNote:
        String(rawApp.verificationNote || '').trim() ||
        `Inspected live from ${parsedRepo.normalizedUrl}${
          typeof minSdkVerified === 'number' ? `; minSdk ${minSdkVerified} read from build.gradle` : ''
        }.`,
      userSubmitted: true,
      rankExplanation,
    };

    const newSources: Array<{ title: string; url: string }> = [
      { title: `${parsedRepo.provider === 'github' ? 'GitHub' : 'GitLab'}: ${evaluatedApp.name}`, url: parsedRepo.normalizedUrl },
    ];
    if (fdroidUrl) {
      newSources.push({ title: `F-Droid: ${evaluatedApp.name}`, url: fdroidUrl });
    }

    res.json({
      evaluatedApp,
      insertedRank,
      rankExplanation,
      topPickName: String(parsed.topPickName || evaluatedApp.name).trim(),
      topPickRationale: String(parsed.topPickRationale || '').trim(),
      filterViolations: Array.from(filterViolations),
      sources: newSources,
    });
  } catch (err: unknown) {
    const rawMsg = err instanceof Error ? err.message : 'Unable to evaluate repository right now.';
    let userMessage = rawMsg;
    if (/API_KEY_INVALID|PERMISSION_DENIED|403/i.test(rawMsg)) {
      userMessage = 'API access was rejected. Please verify GEMINI_API_KEY in Settings > Secrets.';
    } else if (/RESOURCE_EXHAUSTED|429/i.test(rawMsg)) {
      userMessage =
        'Rate limit or quota reached on the attached API key. Wait a moment and retry.';
    }
    res.status(500).json({ error: userMessage });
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
