import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  normalizeQuery,
  type AppRecommendation,
  type MatcherPreferences,
  type PriorityId,
  type PriorityWeight,
  type ResearchResult,
  type SavedAppEntry,
} from '../types.ts';
import { OperationType, db, handleFirestoreError } from './firebase.ts';

const VALID_PRIORITY_IDS: PriorityId[] = [
  'md3e',
  'dynamic-color',
  'android-11',
  'features',
  'active',
  'foss',
  'direct-apk',
  'widgets',
  'offline-light',
  'privacy',
];

function clip(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val.slice(0, maxLen);
}

function clipStringList(val: unknown, maxItems: number, maxLen = 240): string[] {
  if (!Array.isArray(val)) return [];
  return val
    .filter((item): item is string => typeof item === 'string')
    .slice(0, maxItems)
    .map((s) => s.slice(0, maxLen));
}

export function sanitizeFirestoreId(raw: string): string {
  const cleaned = raw
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 120);
  if (cleaned) return cleaned;
  return 'item_' + Math.abs(raw.split('').reduce((acc, ch) => (acc * 31 + ch.charCodeAt(0)) | 0, 0));
}

export function getAppKey(app: AppRecommendation): string {
  return (app.packageName || app.name).toLowerCase().slice(0, 200);
}

function sanitizeAppForFirestore(app: AppRecommendation): Record<string, unknown> {
  const downloadLinks = Array.isArray(app.downloadLinks)
    ? app.downloadLinks.slice(0, 10).map((link) => ({
        label: clip(link.label, 80),
        type: clip(link.type, 40) || 'other',
        url: clip(link.url, 500),
      }))
    : [];

  const out: Record<string, unknown> = {
    rank: Math.max(0, Math.min(100, Number(app.rank) || 0)),
    name: clip(app.name, 160) || 'Unknown App',
    developer: clip(app.developer, 160),
    packageName: clip(app.packageName, 200),
    summary: clip(app.summary, 1500),
    licenseType:
      app.licenseType === 'Free Proprietary'
        ? 'Free Proprietary'
        : app.licenseType === 'Source-Available'
        ? 'Source-Available'
        : 'FOSS',
    licenseName: clip(app.licenseName, 120),
    isOpenSource: Boolean(app.isOpenSource),
    minAndroidVersion: clip(app.minAndroidVersion, 60),
    minSdk: Math.max(0, Math.min(40, Number(app.minSdk) || 0)),
    latestVersion: clip(app.latestVersion, 80),
    lastUpdated: clip(app.lastUpdated, 80),
    usesJetpackCompose: Boolean(app.usesJetpackCompose),
    zeroAdsZeroTrackers: Boolean(app.zeroAdsZeroTrackers),
    md3eElements: clipStringList(app.md3eElements, 12, 120),
    md3eHighlightNote: clip(app.md3eHighlightNote, 600),
    features: clipStringList(app.features, 20, 240),
    pros: clipStringList(app.pros, 12, 240),
    cons: clipStringList(app.cons, 12, 240),
    downloadLinks,
    verificationNote: clip(app.verificationNote, 600),
  };

  if (typeof app.repoUrl === 'string' && app.repoUrl.trim()) {
    out.repoUrl = clip(app.repoUrl.trim(), 500);
  }
  if (typeof app.userSubmitted === 'boolean') {
    out.userSubmitted = app.userSubmitted;
  }
  if (typeof app.filterMismatch === 'string' && app.filterMismatch.trim()) {
    out.filterMismatch = clip(app.filterMismatch.trim(), 600);
  }
  if (typeof app.rankExplanation === 'string' && app.rankExplanation.trim()) {
    out.rankExplanation = clip(app.rankExplanation.trim(), 600);
  }

  return out;
}

function sanitizePriorities(
  raw: Partial<Record<PriorityId, PriorityWeight>>
): Record<string, PriorityWeight> {
  const out: Record<string, PriorityWeight> = {};
  for (const key of VALID_PRIORITY_IDS) {
    const val = raw[key];
    if (val === 'prefer' || val === 'must') {
      out[key] = val;
    }
  }
  return out;
}

export async function ensureUserProfile(user: User, theme: 'light' | 'dark'): Promise<void> {
  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  try {
    const snap = await getDoc(ref);
    const displayName = clip(user.displayName || 'User', 120);
    const photoURL = user.photoURL ? clip(user.photoURL, 500) : undefined;

    if (!snap.exists()) {
      const payload: Record<string, unknown> = {
        uid: user.uid,
        displayName,
        theme,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (photoURL) payload.photoURL = photoURL;
      await setDoc(ref, payload);
    } else {
      const updates: Record<string, unknown> = {
        displayName,
        theme,
        updatedAt: serverTimestamp(),
      };
      if (photoURL) updates.photoURL = photoURL;
      await updateDoc(ref, updates);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function upsertSavedApp(uid: string, entry: SavedAppEntry): Promise<void> {
  const appKey = getAppKey(entry.app);
  const docId = sanitizeFirestoreId(appKey);
  const path = `users/${uid}/savedApps/${docId}`;
  const ref = doc(db, 'users', uid, 'savedApps', docId);
  try {
    const existing = await getDoc(ref);
    const baseData = {
      ownerId: uid,
      appKey,
      category: clip(entry.category, 120),
      savedAt: clip(entry.savedAt, 64) || new Date().toISOString(),
      app: sanitizeAppForFirestore(entry.app),
      updatedAt: serverTimestamp(),
    };
    if (!existing.exists()) {
      await setDoc(ref, { ...baseData, createdAt: serverTimestamp() });
    } else {
      await updateDoc(ref, {
        appKey: baseData.appKey,
        category: baseData.category,
        savedAt: baseData.savedAt,
        app: baseData.app,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function removeSavedApp(uid: string, app: AppRecommendation): Promise<void> {
  const docId = sanitizeFirestoreId(getAppKey(app));
  const path = `users/${uid}/savedApps/${docId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'savedApps', docId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function upsertHistoryItem(uid: string, item: ResearchResult): Promise<void> {
  const docId = sanitizeFirestoreId(item.id);
  const path = `users/${uid}/history/${docId}`;
  const ref = doc(db, 'users', uid, 'history', docId);
  const normalizedQuery = normalizeQuery(item.query);

  try {
    const existing = await getDoc(ref);
    const baseData = {
      ownerId: uid,
      id: docId,
      timestamp: clip(item.timestamp, 64) || new Date().toISOString(),
      query: {
        category: clip(normalizedQuery.category, 120) || 'Android',
        licenseMode: normalizedQuery.licenseMode,
        materialType: normalizedQuery.materialType,
        minAndroidSdk: Math.max(0, Math.min(40, Number(normalizedQuery.minAndroidSdk) || 0)),
        mustHaveFeatures: clip(normalizedQuery.mustHaveFeatures, 300),
      },
      topPickName: clip(item.topPickName, 120),
      topPickRationale: clip(item.topPickRationale, 1500),
      apps: (item.apps ?? []).slice(0, 15).map((a) => sanitizeAppForFirestore(a)),
      excludedNotes: clipStringList(item.excludedNotes, 15, 300),
      searchQueriesUsed: clipStringList(item.searchQueriesUsed, 15, 260),
      sources: (item.sources ?? []).slice(0, 30).map((s) => ({
        title: clip(s.title, 160),
        url: clip(s.url, 500),
      })),
      updatedAt: serverTimestamp(),
    };

    if (!existing.exists()) {
      await setDoc(ref, { ...baseData, createdAt: serverTimestamp() });
    } else {
      await updateDoc(ref, {
        timestamp: baseData.timestamp,
        query: baseData.query,
        topPickName: baseData.topPickName,
        topPickRationale: baseData.topPickRationale,
        apps: baseData.apps,
        excludedNotes: baseData.excludedNotes,
        searchQueriesUsed: baseData.searchQueriesUsed,
        sources: baseData.sources,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function removeHistoryItem(uid: string, id: string): Promise<void> {
  const docId = sanitizeFirestoreId(id);
  const path = `users/${uid}/history/${docId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'history', docId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function clearCloudHistory(uid: string): Promise<void> {
  const colPath = `users/${uid}/history`;
  try {
    const q = query(
      collection(db, 'users', uid, 'history'),
      where('ownerId', '==', uid),
      limit(25)
    );
    const snap = await getDocs(q);
    await Promise.all(snap.docs.map((d) => deleteDoc(d.ref)));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, colPath);
  }
}

export async function upsertPreferences(
  uid: string,
  prefs: MatcherPreferences,
  theme: 'light' | 'dark'
): Promise<void> {
  const path = `users/${uid}/preferences/matcher`;
  const ref = doc(db, 'users', uid, 'preferences', 'matcher');
  try {
    const existing = await getDoc(ref);
    const baseData = {
      ownerId: uid,
      priorities: sanitizePriorities(prefs.priorities),
      customKeywords: clip(prefs.customKeywords, 300),
      scope:
        prefs.scope === 'saved' || prefs.scope === 'combined' ? prefs.scope : 'current',
      theme,
      updatedAt: serverTimestamp(),
    };
    if (!existing.exists()) {
      await setDoc(ref, { ...baseData, createdAt: serverTimestamp() });
    } else {
      await updateDoc(ref, {
        priorities: baseData.priorities,
        customKeywords: baseData.customKeywords,
        scope: baseData.scope,
        theme: baseData.theme,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

/**
 * One-time safe merge after Google sign-in:
 * uploads local bookmarks & history items that don't yet exist in Firestore.
 */
export async function mergeLocalToCloud(
  user: User,
  localSaved: SavedAppEntry[],
  localHistory: ResearchResult[],
  localPrefs: MatcherPreferences,
  localTheme: 'light' | 'dark'
): Promise<void> {
  await ensureUserProfile(user, localTheme);

  // Fetch existing cloud IDs (bounded reads)
  const savedColPath = `users/${user.uid}/savedApps`;
  const histColPath = `users/${user.uid}/history`;

  let existingSavedIds = new Set<string>();
  let existingHistoryIds = new Set<string>();

  try {
    const [savedSnap, histSnap, prefSnap] = await Promise.all([
      getDocs(
        query(collection(db, 'users', user.uid, 'savedApps'), where('ownerId', '==', user.uid), limit(100))
      ),
      getDocs(
        query(collection(db, 'users', user.uid, 'history'), where('ownerId', '==', user.uid), limit(25))
      ),
      getDoc(doc(db, 'users', user.uid, 'preferences', 'matcher')),
    ]);

    existingSavedIds = new Set(savedSnap.docs.map((d) => d.id));
    existingHistoryIds = new Set(histSnap.docs.map((d) => d.id));

    const uploads: Array<Promise<void>> = [];

    for (const entry of localSaved.slice(0, 50)) {
      const docId = sanitizeFirestoreId(getAppKey(entry.app));
      if (!existingSavedIds.has(docId)) {
        uploads.push(upsertSavedApp(user.uid, entry));
      }
    }

    for (const item of localHistory.slice(0, 15)) {
      const docId = sanitizeFirestoreId(item.id);
      if (!existingHistoryIds.has(docId)) {
        uploads.push(upsertHistoryItem(user.uid, item));
      }
    }

    if (!prefSnap.exists()) {
      uploads.push(upsertPreferences(user.uid, localPrefs, localTheme));
    }

    await Promise.all(uploads);
  } catch (error) {
    // Re-throw structured Firestore error info
    if (error instanceof Error && error.message.startsWith('{')) throw error;
    handleFirestoreError(error, OperationType.LIST, `${savedColPath}|${histColPath}`);
  }
}
