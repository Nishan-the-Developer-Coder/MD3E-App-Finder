import type {
  AppRecommendation,
  PriorityId,
  PriorityWeight,
} from '../types.ts';
import { hasDynamicColorSupport } from './exportMarkdown.ts';

export interface PriorityDefinition {
  id: PriorityId;
  label: string;
  shortHint: string;
}

export const PRIORITY_DEFINITIONS: PriorityDefinition[] = [
  { id: 'md3e', label: 'MD3E & Compose', shortHint: 'Material 3 Expressive components and Jetpack Compose UI' },
  { id: 'dynamic-color', label: 'Dynamic Color', shortHint: 'Wallpaper-based Monet theming support' },
  { id: 'android-11', label: 'Android 11+', shortHint: 'Verified minSdk 30 or lower compatibility' },
  { id: 'features', label: 'Feature depth', shortHint: 'Richest verified set of power-user features' },
  { id: 'active', label: 'Active updates', shortHint: 'Recent releases and ongoing maintenance' },
  { id: 'foss', label: 'Strict FOSS', shortHint: 'Verified open-source license and public repo' },
  { id: 'direct-apk', label: 'Direct APK / F-Droid', shortHint: 'Easy sideload via APK asset or F-Droid listing' },
  { id: 'widgets', label: 'Widgets', shortHint: 'Home-screen widget support mentioned' },
  { id: 'offline-light', label: 'Offline / lightweight', shortHint: 'Offline use, low bloat, or fast performance' },
  { id: 'privacy', label: 'Zero trackers', shortHint: 'Privacy-first with no ads or tracking claims' },
];

export interface PriorityPreset {
  id: string;
  label: string;
  priorities: Partial<Record<PriorityId, PriorityWeight>>;
}

export const PRIORITY_PRESETS: PriorityPreset[] = [
  {
    id: 'balanced',
    label: 'Balanced',
    priorities: {
      md3e: 'prefer',
      'dynamic-color': 'prefer',
      features: 'prefer',
      active: 'prefer',
      foss: 'prefer',
    },
  },
  {
    id: 'max-md3e',
    label: 'Max MD3E polish',
    priorities: {
      md3e: 'must',
      'dynamic-color': 'must',
      active: 'prefer',
    },
  },
  {
    id: 'android-11',
    label: 'Older Android 11',
    priorities: {
      'android-11': 'must',
      foss: 'prefer',
      'direct-apk': 'prefer',
      'offline-light': 'prefer',
    },
  },
  {
    id: 'privacy-foss',
    label: 'Privacy & FOSS',
    priorities: {
      foss: 'must',
      privacy: 'must',
      'direct-apk': 'prefer',
    },
  },
  {
    id: 'widgets-offline',
    label: 'Widgets & offline',
    priorities: {
      widgets: 'must',
      'offline-light': 'prefer',
      features: 'prefer',
    },
  },
];

export interface CandidateWithMeta {
  app: AppRecommendation;
  category?: string;
  inCurrentList: boolean;
}

export interface ScoredMatch {
  app: AppRecommendation;
  category?: string;
  inCurrentList: boolean;
  score: number;
  maxPossible: number;
  matchPercent: number;
  matchedReasons: string[];
  missedMustHaves: string[];
  tradeoffs: string[];
  keywordHits: string[];
}

export interface MatcherOutput {
  bestPick: ScoredMatch | null;
  runnerUps: ScoredMatch[];
  allRanked: ScoredMatch[];
  headlineReason: string;
}

function fullSearchableText(app: AppRecommendation): string {
  return [
    app.name,
    app.developer,
    app.summary,
    app.md3eHighlightNote,
    app.verificationNote,
    ...app.md3eElements,
    ...app.features,
    ...app.pros,
    ...app.cons,
  ]
    .join(' ')
    .toLowerCase();
}

function evaluateSingleCriterion(
  app: AppRecommendation,
  criterion: PriorityId,
  blob: string
): { ratio: number; hitText?: string; missText?: string } {
  switch (criterion) {
    case 'md3e': {
      const hasExpressive = /expressive|md3e|wavy|floating toolbar|button group/.test(blob);
      if (hasExpressive && app.usesJetpackCompose) {
        return { ratio: 1, hitText: 'Material 3 Expressive with Jetpack Compose' };
      }
      if (app.usesJetpackCompose && app.md3eElements.length >= 2) {
        return { ratio: 0.85, hitText: 'Jetpack Compose with multiple M3 components' };
      }
      if (app.usesJetpackCompose || hasExpressive) {
        return { ratio: 0.65, hitText: 'Partial Compose / Material 3 adoption' };
      }
      if (app.md3eElements.length > 0) {
        return { ratio: 0.4, hitText: 'Material 3 theming hints' };
      }
      return { ratio: 0, missText: 'No explicit MD3E or Compose signals found' };
    }
    case 'dynamic-color': {
      if (hasDynamicColorSupport(app)) {
        return { ratio: 1, hitText: 'Dynamic Color (Monet) theming supported' };
      }
      return { ratio: 0, missText: 'Dynamic Color (Monet) not confirmed in repo' };
    }
    case 'android-11': {
      if (app.minSdk > 0 && app.minSdk <= 30) {
        return { ratio: 1, hitText: `Supports ${app.minAndroidVersion} (API ${app.minSdk} ≤ 30)` };
      }
      if (app.minSdk === 0) {
        return { ratio: 0.35, missText: 'minSdk could not be verified automatically' };
      }
      return { ratio: 0, missText: `Requires ${app.minAndroidVersion} (API ${app.minSdk} > 30)` };
    }
    case 'features': {
      const count = app.features.length;
      if (count >= 6) return { ratio: 1, hitText: `${count} documented features` };
      if (count >= 4) return { ratio: 0.75, hitText: `${count} documented features` };
      if (count >= 2) return { ratio: 0.45, hitText: `${count} documented features` };
      return { ratio: 0.2, missText: 'Fewer documented feature details in README' };
    }
    case 'active': {
      const yearMatch = app.lastUpdated.match(/(20\d{2})/);
      const year = yearMatch ? Number(yearMatch[1]) : 0;
      const currentYear = new Date().getFullYear();
      if (year >= currentYear) {
        return { ratio: 1, hitText: `Updated ${app.lastUpdated}` };
      }
      if (year === currentYear - 1) {
        return { ratio: 0.75, hitText: `Updated ${app.lastUpdated}` };
      }
      if (year === currentYear - 2) {
        return { ratio: 0.4, missText: `Older release (${app.lastUpdated})` };
      }
      return { ratio: 0.2, missText: `Release activity unclear (${app.lastUpdated})` };
    }
    case 'foss': {
      if (app.isOpenSource || app.licenseType === 'FOSS') {
        return { ratio: 1, hitText: `Verified FOSS (${app.licenseName})` };
      }
      return { ratio: 0, missText: `Non-FOSS license (${app.licenseName})` };
    }
    case 'direct-apk': {
      const hasApk = app.downloadLinks.some((l) => /apk/i.test(l.label));
      const hasFdroid = app.downloadLinks.some((l) => l.type === 'fdroid');
      if (hasApk && hasFdroid) {
        return { ratio: 1, hitText: 'Direct APK and F-Droid available' };
      }
      if (hasApk) return { ratio: 0.9, hitText: 'Direct APK release available' };
      if (hasFdroid) return { ratio: 0.85, hitText: 'Listed on F-Droid' };
      if (app.downloadLinks.some((l) => /release/i.test(l.label))) {
        return { ratio: 0.55, hitText: 'Releases page available (check APK asset)' };
      }
      return { ratio: 0, missText: 'No direct APK or F-Droid link verified' };
    }
    case 'widgets': {
      if (/\bwidget|glance|home[\s-]*screen/.test(blob)) {
        return { ratio: 1, hitText: 'Home-screen widgets mentioned' };
      }
      return { ratio: 0, missText: 'No widget support listed' };
    }
    case 'offline-light': {
      if (/offline|lightweight|minimal|fast|local[\s-]*first|no internet|battery/.test(blob)) {
        return { ratio: 1, hitText: 'Offline / lightweight focus noted' };
      }
      return { ratio: 0.15, missText: 'Offline or lightweight focus not highlighted' };
    }
    case 'privacy': {
      if (/no ads|zero ads|ad[- ]free|no tracker|zero tracker|privacy|no telemetry|offline/.test(blob) || (app.isOpenSource && app.zeroAdsZeroTrackers)) {
        return { ratio: 1, hitText: 'FOSS / zero ads & trackers signal' };
      }
      return { ratio: 0.2, missText: 'Privacy / tracker claims not verified' };
    }
  }
}

export function runPriorityMatch(
  pool: CandidateWithMeta[],
  priorities: Partial<Record<PriorityId, PriorityWeight>>,
  customKeywords: string
): MatcherOutput {
  if (pool.length === 0) {
    return { bestPick: null, runnerUps: [], allRanked: [], headlineReason: '' };
  }

  const activeEntries = (Object.entries(priorities) as Array<[PriorityId, PriorityWeight | undefined]>)
    .filter((pair): pair is [PriorityId, PriorityWeight] => pair[1] === 'prefer' || pair[1] === 'must');

  const keywords = customKeywords
    .split(/[,;]+/)
    .map((k) => k.trim())
    .filter((k) => k.length >= 2)
    .slice(0, 8);

  // If no priorities or keywords selected, fall back to balanced default evaluation
  const effectiveEntries: Array<[PriorityId, PriorityWeight]> =
    activeEntries.length > 0 || keywords.length > 0
      ? activeEntries
      : [
          ['md3e', 'prefer'],
          ['dynamic-color', 'prefer'],
          ['features', 'prefer'],
          ['active', 'prefer'],
          ['foss', 'prefer'],
        ];

  const scored: ScoredMatch[] = pool.map((item) => {
    const app = item.app;
    const blob = fullSearchableText(app);
    let score = 0;
    let maxPossible = 0;
    const matchedReasons: string[] = [];
    const missedMustHaves: string[] = [];
    const tradeoffs: string[] = [];
    const keywordHits: string[] = [];

    for (const [id, weight] of effectiveEntries) {
      const pts = weight === 'must' ? 2.5 : 1;
      maxPossible += pts;
      const evalRes = evaluateSingleCriterion(app, id, blob);
      score += pts * evalRes.ratio;
      if (evalRes.hitText) {
        matchedReasons.push(evalRes.hitText);
      }
      if (evalRes.missText) {
        if (weight === 'must') {
          missedMustHaves.push(evalRes.missText);
        } else {
          tradeoffs.push(evalRes.missText);
        }
      }
    }

    for (const kw of keywords) {
      maxPossible += 2;
      const low = kw.toLowerCase();
      if (blob.includes(low)) {
        score += 2;
        keywordHits.push(kw);
        matchedReasons.push(`Matches "${kw}"`);
      } else {
        const words = low.split(/\s+/).filter((w) => w.length > 2);
        const hits = words.filter((w) => blob.includes(w)).length;
        if (words.length > 0 && hits > 0) {
          score += (hits / words.length) * 1.4;
          keywordHits.push(kw);
          matchedReasons.push(`Partially matches "${kw}"`);
        } else {
          tradeoffs.push(`"${kw}" not listed in repo data`);
        }
      }
    }

    // Small deterministic tie-breaker favoring original live rank & verified metadata
    const tieBreaker = Math.max(0, 0.25 - (app.rank - 1) * 0.04);
    const finalScore = score + tieBreaker;
    const matchPercent =
      maxPossible > 0 ? Math.min(100, Math.round((Math.min(score, maxPossible) / maxPossible) * 100)) : 100;

    // Surface honest repo cons as extra trade-offs if we have room
    for (const con of app.cons.slice(0, 2)) {
      if (tradeoffs.length < 4 && !tradeoffs.includes(con)) {
        tradeoffs.push(con);
      }
    }

    return {
      app,
      category: item.category,
      inCurrentList: item.inCurrentList,
      score: finalScore,
      maxPossible,
      matchPercent,
      matchedReasons: Array.from(new Set(matchedReasons)).slice(0, 6),
      missedMustHaves,
      tradeoffs: Array.from(new Set(tradeoffs)).slice(0, 4),
      keywordHits,
    };
  });

  // Penalize apps missing Must-have criteria below apps meeting all Must-haves
  scored.sort((a, b) => {
    if (a.missedMustHaves.length !== b.missedMustHaves.length) {
      return a.missedMustHaves.length - b.missedMustHaves.length;
    }
    return b.score - a.score;
  });

  const bestPick = scored[0] ?? null;
  const runnerUps = scored.slice(1, 5);

  let headlineReason = '';
  if (bestPick) {
    if (runnerUps.length > 0) {
      const gap = bestPick.matchPercent - runnerUps[0].matchPercent;
      if (bestPick.missedMustHaves.length === 0 && runnerUps[0].missedMustHaves.length > 0) {
        headlineReason = `${bestPick.app.name} satisfies every must-have priority you selected, whereas ${runnerUps[0].app.name} misses ${runnerUps[0].missedMustHaves[0].toLowerCase()}.`;
      } else if (gap >= 10) {
        headlineReason = `${bestPick.app.name} leads with a ${bestPick.matchPercent}% match against your selected priorities — ${gap} points ahead of ${runnerUps[0].app.name}.`;
      } else {
        headlineReason = `${bestPick.app.name} edges out ${runnerUps[0].app.name} (${bestPick.matchPercent}% vs. ${runnerUps[0].matchPercent}%) based on your active priority weights.`;
      }
    } else {
      headlineReason = `${bestPick.app.name} matches ${bestPick.matchPercent}% of your selected priorities.`;
    }
  }

  return { bestPick, runnerUps, allRanked: scored, headlineReason };
}
