import type { AppRecommendation } from '../types.ts';

export interface AppSourceIdentity {
  /** Short identifier: `owner/repo` for OSS Git repos, publisher name for Play Store, or developer/package fallback. */
  label: string;
  /** Compact prefix tag shown in Compare rows & chips to disambiguate same-named apps. */
  displayTag: string;
  kind: 'oss-repo' | 'playstore' | 'fdroid' | 'developer';
}

/**
 * Extracts `owner/repo` (or nested `group/sub/repo` for GitLab) from a GitHub or GitLab URL.
 */
export function extractRepoSlug(url?: string): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase();
    const segments = parsed.pathname
      .replace(/\.git$/i, '')
      .split('/')
      .filter(Boolean);

    if (host === 'github.com' || host.endsWith('.github.com')) {
      if (segments.length >= 2) {
        return `${segments[0]}/${segments[1]}`;
      }
      return null;
    }

    if (host === 'gitlab.com' || host.includes('gitlab')) {
      const dashIdx = segments.indexOf('-');
      const repoParts = dashIdx !== -1 ? segments.slice(0, dashIdx) : segments;
      if (repoParts.length >= 2) {
        return repoParts.join('/');
      }
      return null;
    }

    return null;
  } catch {
    return null;
  }
}

/**
 * Builds a collision-resistant key for React rendering and deduplication
 * even when two apps share the exact same display name.
 */
export function getAppUniqueKey(app: AppRecommendation): string {
  const pkg = app.packageName?.trim().toLowerCase();
  if (pkg) return `pkg:${pkg}`;
  const slug = extractRepoSlug(app.repoUrl)?.toLowerCase();
  if (slug) return `repo:${slug}`;
  const firstUrl = app.downloadLinks[0]?.url?.trim().toLowerCase();
  if (firstUrl) return `url:${firstUrl}`;
  const dev = app.developer?.trim().toLowerCase() || '';
  return `name:${app.name.trim().toLowerCase()}::${dev}`;
}

/**
 * Returns the OSS repo `owner/repo` when available, otherwise the Play Store publisher
 * or F-Droid developer so users can always distinguish apps with identical names.
 */
export function getAppSourceIdentity(app: AppRecommendation): AppSourceIdentity {
  const repoSlugFromField = extractRepoSlug(app.repoUrl);
  const gitLink = app.downloadLinks.find(
    (l) => l.type === 'github' || l.type === 'gitlab'
  );
  const repoSlug = repoSlugFromField ?? extractRepoSlug(gitLink?.url);

  if (repoSlug) {
    return {
      label: repoSlug,
      displayTag: repoSlug,
      kind: 'oss-repo',
    };
  }

  const hasPlayStore = app.downloadLinks.some((l) => l.type === 'playstore');
  const developer = app.developer?.trim();
  const packageName = app.packageName?.trim();

  if (hasPlayStore || !app.isOpenSource) {
    const publisher = developer || packageName || 'Play Store';
    return {
      label: publisher,
      displayTag: `Play · ${publisher}`,
      kind: 'playstore',
    };
  }

  const hasFdroid = app.downloadLinks.some(
    (l) => l.type === 'fdroid' || l.type === 'izzyondroid'
  );
  if (hasFdroid) {
    const label = developer || packageName || 'F-Droid';
    return {
      label,
      displayTag: `F-Droid · ${label}`,
      kind: 'fdroid',
    };
  }

  const fallback = developer || packageName || '';
  return {
    label: fallback,
    displayTag: fallback,
    kind: 'developer',
  };
}

/**
 * Compact display label combining app name with its owner/repo or publisher.
 */
export function formatDisambiguatedAppName(app: AppRecommendation): string {
  const tag = getAppSourceIdentity(app).displayTag;
  if (!tag) return app.name;
  return `${app.name} (${tag})`;
}
