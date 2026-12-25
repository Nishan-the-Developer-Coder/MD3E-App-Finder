import type {
  AppRecommendation,
  DownloadLink,
  GroundedSource,
  MaterialType,
  ResearchQuery,
  ResearchResult,
} from '../types.ts';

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
  /\b(GPL|AGPL|LGPL|APACHE|MIT|BSD|MPL|ISC|EPL|UNLICENSE|WTFPL|CC0|ZLIB|BSL|EUPL)\b/i;

function sdkLabel(sdk: number): string {
  return sdk > 0 ? API_TO_ANDROID[sdk] ?? `API ${sdk}+` : 'Unverified';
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
  const hasExpressive = /material[\s-]*3[\s-]*expressive|\bmd3e\b|wavy[\s-]*(progress|indicator)|floating[\s-]*toolbar|expressive\s+motion/.test(low);
  const hasMaterialYou = /dynamic[\s-]*colou?r|\bmonet\b|material[\s-]*you|wallpaper[\s-]*(theme|colou?r)/.test(low);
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

/**
 * Direct client-side fallback used when the app is deployed as a static site
 * (e.g. GitHub Pages) without the Express /api server.
 */
export async function runStaticLiveSearch(query: ResearchQuery): Promise<ResearchResult> {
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
      const [gradle, toml, readme] = await Promise.all([
        fetch(`${rawBase}/app/build.gradle.kts`).then((r) => (r.ok ? r.text() : '')).catch(() => ''),
        fetch(`${rawBase}/gradle/libs.versions.toml`).then((r) => (r.ok ? r.text() : '')).catch(() => ''),
        fetch(`${rawBase}/README.md`).then((r) => (r.ok ? r.text() : '')).catch(() => ''),
      ]);
      const spdx =
        repo.license?.spdx_id && repo.license.spdx_id !== 'NOASSERTION'
          ? repo.license.spdx_id
          : repo.license?.name || '';
      const isFoss = Boolean(spdx && FOSS_RE.test(spdx));
      const minSdk = parseMinSdk(`${gradle}\n${toml}\n${readme}`) ?? 0;
      const sig = parseMaterialSignals(`${repo.description ?? ''} ${(repo.topics ?? []).join(' ')} ${gradle} ${readme}`);
      const pkgMatch = gradle.match(/applicationId\s*(?:=|\s)\s*["']([a-zA-Z0-9._-]+)["']/);
      return { repo, spdx, isFoss, minSdk, sig, packageName: pkgMatch?.[1] ?? '' };
    })
  );

  const passing = enriched.filter((e) => {
    if (query.licenseMode === 'strict-foss' && !e.isFoss) {
      excludedNotes.push(`${e.repo.name} excluded (non-FOSS or unverified license).`);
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
    return {
      rank: idx + 1,
      name: humanize(e.repo.name),
      developer: e.repo.owner?.login || e.repo.full_name.split('/')[0],
      packageName: e.packageName,
      summary: e.repo.description || `Open-source Android app by ${e.repo.owner?.login || 'community'}.`,
      licenseType: e.isFoss ? 'FOSS' : 'Free Proprietary',
      licenseName: e.spdx || 'Unverified',
      isOpenSource: e.isFoss,
      repoUrl: e.repo.html_url,
      minAndroidVersion: sdkLabel(e.minSdk),
      minSdk: e.minSdk,
      latestVersion: 'Latest',
      lastUpdated: e.repo.pushed_at ? new Date(e.repo.pushed_at).toLocaleDateString('en-US', { month: 'short', year: 'numeric' }) : 'Active',
      usesJetpackCompose: e.sig.compose,
      zeroAdsZeroTrackers: e.isFoss,
      md3eElements: e.sig.elements,
      md3eHighlightNote: e.sig.hasExpressive
        ? 'References Material 3 Expressive components.'
        : e.sig.hasMaterialYou
        ? 'Supports Material You / Dynamic Color.'
        : 'Uses Material 3 / Jetpack Compose styling.',
      features: e.repo.description ? [e.repo.description] : [],
      pros: [
        ...(e.isFoss ? [`Open-source (${e.spdx})`] : []),
        ...(e.minSdk > 0 ? [`Supports ${sdkLabel(e.minSdk)}`] : []),
        ...(e.sig.compose ? ['Built with Jetpack Compose'] : []),
      ],
      cons: e.minSdk === 0 ? ['minSdk could not be parsed from Gradle/README'] : [],
      downloadLinks: links,
      verificationNote: `Direct GitHub API (static site mode) · ${e.repo.full_name} (${(e.repo.stargazers_count ?? 0).toLocaleString()} stars)`,
    };
  });

  const sources: GroundedSource[] = apps.map((a) => ({
    title: `GitHub: ${a.name}`,
    url: a.repoUrl || '',
  })).filter((s) => s.url);

  return {
    id: crypto.randomUUID(),
    timestamp: new Date().toISOString(),
    query,
    topPickName: apps[0].name,
    topPickRationale: `${apps[0].name} leads your ${query.category} search via live GitHub metadata with ${apps[0].licenseType} (${apps[0].licenseName}) licensing.`,
    apps,
    excludedNotes: excludedNotes.slice(0, 6),
    searchQueriesUsed: [`GitHub (browser): ${ghQuery}`],
    sources,
  };
}
