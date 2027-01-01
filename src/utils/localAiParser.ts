import type { AiSuggestResponse, LicenseMode, MaterialType } from '../types.ts';

const KNOWN_CATEGORIES: Array<{ label: string; patterns: RegExp }> = [
  { label: 'Music Player', patterns: /\b(music|audio|mp3|player|playlist|songs?|flac|soundcloud|spotify)\b/i },
  { label: 'Weather', patterns: /\b(weather|forecast|radar|rain|temperature|aqi)\b/i },
  { label: 'File Manager', patterns: /\b(file manager|files|explorer|storage|archive|zip)\b/i },
  { label: 'Clock', patterns: /\b(clock|alarm|timer|stopwatch|world clock)\b/i },
  { label: 'Notes', patterns: /\b(notes?|markdown|todo|tasks?|journal|diary|memo)\b/i },
  { label: 'Gallery', patterns: /\b(gallery|photos?|images?|pictures?)\b/i },
  { label: 'Calendar', patterns: /\b(calendar|events?|schedule|agenda)\b/i },
  { label: 'Podcast', patterns: /\b(podcasts?|rss|feeds?)\b/i },
  { label: 'Video Player', patterns: /\b(video|youtube|media player|movies?)\b/i },
  { label: 'Browser', patterns: /\b(browser|web|privacy browser)\b/i },
  { label: 'Launcher', patterns: /\b(launcher|home screen)\b/i },
  { label: 'Calculator', patterns: /\b(calculator|calc|converter|units?)\b/i },
  { label: 'Password Manager', patterns: /\b(password|keepass|vault|2fa|totp|authenticator)\b/i },
  { label: 'SMS & Messaging', patterns: /\b(sms|messaging|chat|messenger)\b/i },
  { label: 'Package Manager', patterns: /\b(package manager|apk|installer|updater|obtainium|fdroid)\b/i },
  { label: 'Camera', patterns: /\b(camera|scanner|qr)\b/i },
  { label: 'Reader', patterns: /\b(epub|pdf|ebook|book reader|manga|comics?)\b/i },
  { label: 'Habit Tracker', patterns: /\b(habits?|fitness|workout|tracker)\b/i },
  { label: 'Maps & Navigation', patterns: /\b(maps?|navigation|gps|transit|hiking)\b/i },
  { label: 'Voice Recorder', patterns: /\b(recorder|voice memo|audio record)\b/i },
];

const ANDROID_VERSION_MAP: Record<string, number> = {
  '5': 21,
  '5.0': 21,
  '6': 23,
  '6.0': 23,
  '7': 24,
  '7.0': 24,
  '8': 26,
  '8.0': 26,
  '8.1': 27,
  '9': 28,
  '9.0': 28,
  '10': 29,
  '11': 30,
  '12': 31,
  '13': 33,
  '14': 34,
  '15': 35,
};

const FEATURE_KEYWORDS: Array<{ label: string; regex: RegExp }> = [
  { label: 'Home-screen widgets', regex: /\bwidgets?\b/i },
  { label: 'Offline-first', regex: /\boffline\b/i },
  { label: 'Shizuku support', regex: /\bshizuku\b/i },
  { label: 'Direct APK download', regex: /\b(apk|sideload)\b/i },
  { label: 'Backup & restore', regex: /\b(backup|restore|export|sync)\b/i },
  { label: 'Lyrics', regex: /\blyrics?\b/i },
  { label: 'AMOLED dark theme', regex: /\bamoled\b/i },
  { label: 'Equalizer', regex: /\b(equalizer|eq|audio effects)\b/i },
  { label: 'Radar maps', regex: /\bradar\b/i },
  { label: 'Markdown support', regex: /\bmarkdown\b/i },
  { label: 'Cloud sync', regex: /\b(webdav|cloud sync|nextcloud)\b/i },
  { label: 'Wavy progress indicator', regex: /\bwavy\b/i },
  { label: 'Floating toolbar', regex: /\bfloating\b/i },
];

export function parsePromptLocally(prompt: string): AiSuggestResponse {
  const text = prompt.trim();
  let category = '';

  for (const entry of KNOWN_CATEGORIES) {
    if (entry.patterns.test(text)) {
      category = entry.label;
      break;
    }
  }

  if (!category) {
    const cleaned = text
      .replace(
        /\b(find|show|give|me|best|good|top|need|want|looking for|an?|the|android|app|apps|with|and|for|that|supports?|material|you|expressive|md3e?|m3|foss|open[- ]source|free|non[- ]foss|proprietary|no ads|zero ads|ad[- ]free|offline|lightweight|widgets?|shizuku|dark|amoled|on|under|older|minimum|min|api|sdk|dynamic|color|monet)\b/gi,
        ' '
      )
      .replace(/\b\d+(\.\d+)?\+?\b/g, ' ')
      .replace(/[^a-zA-Z\s-]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    const words = cleaned.split(' ').filter((w) => w.length >= 3).slice(0, 2);
    category = words.length > 0 ? words.map((w) => w[0].toUpperCase() + w.slice(1)).join(' ') : 'Weather';
  }

  let materialType: MaterialType = 'any';
  if (/\b(expressive|md3e|m3e|wavy|floating toolbar|spring motion)\b/i.test(text)) {
    materialType = 'material-3-expressive';
  } else if (/\b(material\s*you|monet|dynamic\s*colou?r)\b/i.test(text)) {
    materialType = 'material-you';
  } else if (/\b(material\s*3|material3|md3|\bm3\b)\b/i.test(text)) {
    materialType = 'material-3';
  }

  const licenseMode: LicenseMode =
    /\b(non[- ]?foss|closed[- ]?source|proprietary|include free|play store|any license)\b/i.test(text)
      ? 'include-free-non-foss'
      : /\b(source[- ]?available|non[- ]?commercial|cc\s*by[- ]?nc)\b/i.test(text)
      ? 'include-source-available'
      : 'strict-foss';

  let minAndroidSdk = 0;
  const androidMatch = text.match(/\bandroid\s*(\d{1,2}(?:\.\d)?)/i);
  const apiMatch = text.match(/\b(?:api|sdk)\s*(?:<=|≤|under|max|of)?\s*(\d{2})\b/i);
  if (androidMatch?.[1] && ANDROID_VERSION_MAP[androidMatch[1]]) {
    minAndroidSdk = ANDROID_VERSION_MAP[androidMatch[1]];
  } else if (apiMatch?.[1]) {
    const val = Number(apiMatch[1]);
    if (val >= 19 && val <= 35) minAndroidSdk = val;
  } else if (/\bany android\b/i.test(text)) {
    minAndroidSdk = 0;
  } else if (/\b(older|budget|low[- ]end)\b/i.test(text)) {
    minAndroidSdk = 28;
  }

  const features: string[] = [];
  for (const fk of FEATURE_KEYWORDS) {
    if (fk.regex.test(text)) features.push(fk.label);
  }

  return {
    category,
    materialType,
    licenseMode,
    minAndroidSdk,
    mustHaveFeatures: features.slice(0, 4).join(', '),
    rationale: `Filled filters locally for ${category}${
      materialType !== 'any' ? ` (${materialType.replace(/-/g, ' ')})` : ''
    }${minAndroidSdk > 0 ? `, API ≤ ${minAndroidSdk}` : ''}.`,
    source: 'local',
  };
}
