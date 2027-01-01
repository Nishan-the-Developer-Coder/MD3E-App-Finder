import {
  formatMaterialTypeLabel,
  formatMinAndroidLabel,
  type AppRecommendation,
  type ResearchResult,
  type SavedAppEntry,
} from '../types.ts';

export function hasDynamicColorSupport(app: AppRecommendation): boolean {
  const combined = [
    ...app.md3eElements,
    app.md3eHighlightNote,
    ...app.features,
    ...app.pros,
  ]
    .join(' ')
    .toLowerCase();
  return /dynamic\s*colou?r|monet|material\s*you|wallpaper\s*(theme|colou?r|palette)|themed\s*icon/.test(
    combined
  );
}

export function getUniqueFeatures(
  target: AppRecommendation,
  selected: AppRecommendation[]
): string[] {
  const normalize = (s: string) =>
    s
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length > 3);

  const otherWordSets = selected
    .filter((item) => item.packageName !== target.packageName || item.name !== target.name)
    .map((item) => new Set(item.features.flatMap((f) => normalize(f))));

  return target.features.filter((feature) => {
    const words = normalize(feature);
    if (words.length === 0) return true;
    const sharedAcrossOthers = otherWordSets.some((set) => {
      const overlap = words.filter((w) => set.has(w)).length;
      return overlap / words.length >= 0.65;
    });
    return !sharedAcrossOthers;
  });
}

function formatLicenseLabel(mode: ResearchResult['query']['licenseMode']): string {
  if (mode === 'strict-foss') return 'Strict FOSS Only (Open-source)';
  if (mode === 'include-source-available') return 'FOSS + Source-Available (Public repos)';
  return 'Include Free Non-FOSS (Zero ads & trackers)';
}

function formatAndroidLabel(query: ResearchResult['query']): string {
  const sdk =
    typeof query.minAndroidSdk === 'number'
      ? query.minAndroidSdk
      : query.androidSupport === 'any'
      ? 0
      : 30;
  return formatMinAndroidLabel(sdk);
}

function sanitizeFilename(input: string): string {
  const slug = input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return slug || 'apps';
}

export function generateResearchMarkdown(result: ResearchResult): string {
  const lines: string[] = [];
  const dateStr = new Date(result.timestamp).toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });

  lines.push(`# MD3E App Finder: ${result.query.category}`);
  lines.push('');
  lines.push(`- **Generated:** ${dateStr}`);
  lines.push(`- **Material Design Type:** ${formatMaterialTypeLabel(result.query.materialType)}`);
  lines.push(`- **License Filter:** ${formatLicenseLabel(result.query.licenseMode)}`);
  lines.push(`- **Minimum Android:** ${formatAndroidLabel(result.query)}`);
  if (result.query.mustHaveFeatures.trim()) {
    lines.push(`- **Must-Have Features:** ${result.query.mustHaveFeatures.trim()}`);
  }
  lines.push('');

  lines.push('## Top Pick Highlight');
  lines.push('');
  lines.push(`### ${result.topPickName}`);
  lines.push('');
  lines.push(result.topPickRationale);
  lines.push('');

  lines.push('## Quick Summary List');
  lines.push('');
  lines.push('| Rank | App | License | Min Android | Dynamic Color | Key MD3E Elements |');
  lines.push('| --- | --- | --- | --- | --- | --- |');
  for (const app of result.apps) {
    const minStr = app.minSdk > 0 ? `${app.minAndroidVersion} (API ${app.minSdk})` : app.minAndroidVersion;
    const dynColor = hasDynamicColorSupport(app) ? 'Yes' : 'Not confirmed';
    const md3e = app.md3eElements.slice(0, 3).join(', ') || 'Material 3';
    lines.push(
      `| ${app.rank} | **${app.name}** | ${app.licenseType} (${app.licenseName}) | ${minStr} | ${dynColor} | ${md3e} |`
    );
  }
  lines.push('');

  lines.push('## Detailed App Cards');
  lines.push('');
  for (const app of result.apps) {
    lines.push(`### ${app.rank}. ${app.name}`);
    lines.push('');
    const meta: string[] = [
      `**Developer:** ${app.developer}`,
      `**License:** ${app.licenseType} (${app.licenseName})`,
      `**Min Android:** ${app.minAndroidVersion}${app.minSdk > 0 ? ` (API ${app.minSdk})` : ''}`,
      `**Latest:** ${app.latestVersion} (${app.lastUpdated})`,
    ];
    if (app.packageName) meta.push(`**Package:** \`${app.packageName}\``);
    lines.push(meta.join(' · '));
    lines.push('');
    lines.push(app.summary);
    lines.push('');
    if (app.md3eHighlightNote) {
      lines.push(`**Material 3 Expressive Audit:** ${app.md3eHighlightNote}`);
      lines.push('');
    }
    if (app.md3eElements.length > 0) {
      lines.push(`**Key MD3E Elements:** ${app.md3eElements.join(', ')}`);
      lines.push('');
    }
    if (app.features.length > 0) {
      lines.push('**Features**');
      for (const f of app.features) {
        lines.push(`- ${f}`);
      }
      lines.push('');
    }
    if (app.pros.length > 0) {
      lines.push('**Pros**');
      for (const p of app.pros) {
        lines.push(`- ${p}`);
      }
      lines.push('');
    }
    if (app.cons.length > 0) {
      lines.push('**Cons**');
      for (const c of app.cons) {
        lines.push(`- ${c}`);
      }
      lines.push('');
    }
    if (app.downloadLinks.length > 0 || app.repoUrl) {
      lines.push('**Direct Links**');
      for (const link of app.downloadLinks) {
        lines.push(`- [${link.label}](${link.url})`);
      }
      if (app.repoUrl && !app.downloadLinks.some((l) => l.url === app.repoUrl)) {
        lines.push(`- [Source Repository](${app.repoUrl})`);
      }
      lines.push('');
    }
    if (app.verificationNote) {
      lines.push(`*Verification:* ${app.verificationNote}`);
      lines.push('');
    }
    lines.push('---');
    lines.push('');
  }

  if (result.excludedNotes.length > 0) {
    lines.push('## Excluded by Active Filters');
    lines.push('');
    for (const note of result.excludedNotes) {
      lines.push(`- ${note}`);
    }
    lines.push('');
  }

  if (result.sources.length > 0) {
    lines.push('## Verified Sources');
    lines.push('');
    for (const src of result.sources) {
      lines.push(`- [${src.title}](${src.url})`);
    }
    lines.push('');
  }

  return lines.join('\n').trim() + '\n';
}

export function generateFavoritesMarkdown(entries: SavedAppEntry[]): string {
  const lines: string[] = [];
  lines.push('# MD3E App Finder — Saved Favorites');
  lines.push('');
  lines.push(`Total saved apps: ${entries.length}`);
  lines.push('');

  for (const entry of entries) {
    const app = entry.app;
    lines.push(`## ${app.name} (${entry.category})`);
    lines.push('');
    lines.push(
      `**License:** ${app.licenseType} (${app.licenseName}) · **Min Android:** ${app.minAndroidVersion}${
        app.minSdk > 0 ? ` (API ${app.minSdk})` : ''
      } · **Dynamic Color:** ${hasDynamicColorSupport(app) ? 'Yes' : 'Not confirmed'}`
    );
    lines.push('');
    lines.push(app.summary);
    lines.push('');
    if (app.md3eElements.length > 0) {
      lines.push(`**MD3E Elements:** ${app.md3eElements.join(', ')}`);
      lines.push('');
    }
    if (app.features.length > 0) {
      lines.push('**Key Features**');
      for (const f of app.features) {
        lines.push(`- ${f}`);
      }
      lines.push('');
    }
    if (app.downloadLinks.length > 0) {
      lines.push('**Links**');
      for (const link of app.downloadLinks) {
        lines.push(`- [${link.label}](${link.url})`);
      }
      lines.push('');
    }
    lines.push('---');
    lines.push('');
  }

  return lines.join('\n').trim() + '\n';
}

export function triggerMarkdownDownload(filename: string, content: string): void {
  const safeName = sanitizeFilename(filename) + '.md';
  const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = safeName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
