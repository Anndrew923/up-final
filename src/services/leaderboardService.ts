import {
  collection,
  getCountFromServer,
  getDoc,
  deleteField,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  setDoc,
  startAfter,
  where,
  type DocumentSnapshot,
  type Firestore,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import { LEADERBOARD_SHARD_OVERALL } from '../logic/core/assessmentLeaderboardShards';
import { hasProAccess, shouldBlockFirebase } from '../logic/core/entitlement';
import { isValidLeaderboardShardId, type LeaderboardShardId } from '../logic/core/ladderShards';
import {
  buildFullRadarScoresMapForFirestore,
  LEADERBOARD_PREVIEW_SCHEMA_VERSION,
  mergePreviewRadarScoresForWrite,
  resolvePreviewRadarMetric,
} from '../logic/core/leaderboardPreviewContract';
import { scoresEqualForLadderWrite } from '../logic/core/ladderScoreCompare';
import { hasLadderIdentityReady } from '../logic/core/ladderUploadPolicy';
import { buildLeaderboardProfileProjection } from '../logic/core/leaderboardProfileProjection';
import type { EntitlementState } from '../types/entitlement';
import { SIX_AXIS_METRICS, type ScoreMap, type SixAxisMetric } from '../types/scoring';
import {
  LADDER_AGE_BUCKETS,
  LADDER_COUNTRY_CODES,
  LADDER_HEIGHT_BUCKETS,
  LADDER_JOB_CATEGORIES,
  LADDER_WEIGHT_BUCKETS,
  type LadderProfileProjection,
} from '../types/ladderProfile';
import {
  logLeaderboardFirestoreError,
  prepareLeaderboardFirestoreRead,
  resolveLeaderboardFirestoreErrorReason,
  type LeaderboardFirestoreErrorReason,
  type LeaderboardReadFailureReason,
} from './leaderboardFirestoreSession';
import { getCurrentFirebaseUser, getFirestoreDb } from './firebaseClient';
import { ensureLadderAvatarHttpsForProSync } from './ladderAvatarStorageService';
import {
  getLeaderboardIdentityPayload,
  normalizeLadderDisplayName,
  resolveLeaderboardAvatarUrlForCloud,
  sanitizeAvatarUrlForLeaderboard,
} from './ladderIdentityService';
import { getMergedScoresSnapshotForRadar } from './mergedLocalScoresSnapshot';
import { loadPhysicalProfile } from './localStorageService';
import {
  ENTRIES_SUBCOLLECTION,
  LEADERBOARDS_COLLECTION,
  LEADERBOARD_PREVIEWS_COLLECTION,
} from './firestorePaths';
import { isLadderCallableWritesEnabled } from '../config/ladderCallable';
import { LEADERBOARD_UPLOADS_PER_HOUR } from '../logic/core/ladderUploadPolicy';
import { callLadderSubmitShard, callLadderSyncPreview } from './ladderCallableService';
import { checkUploadRateLimit, consumeUploadQuota } from './rateLimitService';
import {
  clearLeaderboardCache,
  LEADERBOARD_CATALOG_CACHE_PAGE,
  LEADERBOARD_CATALOG_SWR_MAX_AGE_MS,
  LEADERBOARD_CATALOG_TTL_MS,
  LEADERBOARD_LIST_SWR_MAX_AGE_MS,
  LEADERBOARD_LIST_TTL_MS,
  lookupLeaderboardCache,
  setCachedLeaderboard,
  type LeaderboardEntry,
} from './leaderboardCacheService';
import {
  invalidateMyLeaderboardEntryCache,
  LEADERBOARD_MY_ENTRY_TTL_MS,
  lookupMyLeaderboardEntryCache,
  seedMyLeaderboardEntryFromRows,
  setMyLeaderboardEntryCache,
} from './myLeaderboardEntryCache';

export {
  invalidateMyLeaderboardEntryCache,
  LEADERBOARD_MY_ENTRY_TTL_MS,
} from './myLeaderboardEntryCache';

function seedMyEntryFromLeaderboardRows(
  metric: LeaderboardShardId,
  items: readonly LeaderboardEntry[]
): void {
  seedMyLeaderboardEntryFromRows({
    metric,
    uid: getCurrentFirebaseUser()?.uid,
    items,
  });
}

/**
 * WHY: Filter-mode ranks/jumps need a client-side slice; cap keeps Firestore reads bounded.
 * Users ranked beyond this window may show global rank but filtered rank/jump can be approximate.
 */
export const LEADERBOARD_CATALOG_MAX_ENTRIES = 500;

/**
 * WHY: Store page startAfter document cursor in session cache to prevent cumulative
 * N-page re-queries on deeper pagination, reducing Firestore reads.
 */
const pageEndCursors = new Map<string, DocumentSnapshot>();
const catalogRevalidateInFlight = new Set<string>();
const listRevalidateInFlight = new Set<string>();

function pageCursorKey(metric: string, pageSize: number, page: number): string {
  return `${metric}::${pageSize}::${page}`;
}

function rememberPageEndCursor(
  metric: string,
  pageSize: number,
  page: number,
  snap: DocumentSnapshot | QueryDocumentSnapshot | undefined
): void {
  if (!snap?.exists()) return;
  pageEndCursors.set(pageCursorKey(metric, pageSize, page), snap);
}

function clearPageEndCursors(metric?: string): void {
  if (!metric) {
    pageEndCursors.clear();
    return;
  }
  Array.from(pageEndCursors.keys()).forEach((key) => {
    if (key.startsWith(`${metric}::`)) pageEndCursors.delete(key);
  });
}

/**
 * Clears memory + disk list/catalog cache, page cursors, and my-entry TTL slots.
 * WHY: Score/identity writes must drop both board pages and the remount my-entry cache together.
 */
export function clearLeaderboardReadCaches(metric?: string): void {
  clearLeaderboardCache(metric);
  clearPageEndCursors(metric);
  invalidateMyLeaderboardEntryCache(metric ? { metric } : undefined);
}

/** Re-export for callers that only import from `leaderboardService`. */
export type { LeaderboardShardId };

export interface SubmitLeaderboardInput {
  uid: string;
  /** Firestore segment `leaderboards/{metric}/entries` — see `logic/core/ladderShards.ts`. */
  metric: LeaderboardShardId;
  score: number;
  displayName: string;
  avatarUrl?: string;
  profile?: Partial<LadderProfileProjection>;
}

/** Batch uploads: defer preview to one consolidated write after the loop. */
export interface SubmitLeaderboardOptions {
  skipPreviewUpdate?: boolean;
  skipOverallPreviewSync?: boolean;
  /** Set when caller already ran `ensureLadderAvatarHttpsForProSync` (batch sync-all). */
  skipAvatarStorageEnsure?: boolean;
}

export interface SubmitLeaderboardResult {
  ok: boolean;
  reason?:
    | 'pro-required'
    | 'rate-limited'
    | 'invalid-input'
    | 'unknown'
    | 'unchanged'
    | 'avatar-patched'
    | 'identity-patched'
    | 'avatar-upload-failed';
  updated?: boolean;
  /** Portrait merge on score-equal (server). */
  avatarPatched?: boolean;
  /** Nickname / anonymous fan-out on score-equal (server). */
  identityPatched?: boolean;
  /** Prior `scoreBest` when known (read-before-write or memory store). */
  previousScore?: number | null;
  /** Score written to the ladder row (`scoreBest` field in Firestore). */
  submittedScore?: number | null;
  /** When `previousScore` is known: new value is strictly higher. */
  improved?: boolean;
  /** After a successful write or a rate-limit denial — rolling hourly cap per shard. */
  rateLimitRemaining?: number;
  rateLimitResetAt?: string;
  limitPerHour?: number;
}

/** @see leaderboardFirestoreSession — re-exported for callers importing from leaderboardService. */
export type { LeaderboardFirestoreErrorReason, LeaderboardReadFailureReason };
export { logLeaderboardFirestoreError, resolveLeaderboardFirestoreErrorReason };

export interface ListLeaderboardResult {
  ok: boolean;
  reason?: LeaderboardReadFailureReason;
  items?: LeaderboardEntry[];
  fromCache?: boolean;
  /** True when serving stale cache while a background revalidate may be running. */
  stale?: boolean;
}

export interface GetMyLeaderboardEntryResult {
  ok: boolean;
  reason?: LeaderboardReadFailureReason;
  item?: LeaderboardEntry | null;
  fromCache?: boolean;
}

export interface GetRankByScoreBestResult {
  ok: boolean;
  reason?: LeaderboardReadFailureReason;
  rank?: number | null;
  fromCache?: boolean;
}

const memoryDb = new Map<string, Map<string, LeaderboardEntry>>();
const memoryPreviewDb = new Map<string, Record<string, unknown>>();
const GLOBAL_RANK_CACHE_TTL_MS = 30_000;
const globalRankCacheMemory = new Map<string, { rank: number; cachedAt: number }>();

function buildGlobalRankCacheKey(
  uid: string,
  metric: LeaderboardShardId,
  scoreBest: number
): string {
  return `${uid}::${metric}::${scoreBest}`;
}

function buildUploadQuotaSnapshot(
  uid: string,
  rateKey: string
): Pick<SubmitLeaderboardResult, 'rateLimitRemaining' | 'rateLimitResetAt' | 'limitPerHour'> {
  const status = checkUploadRateLimit({ uid, key: rateKey });
  return {
    rateLimitRemaining: status.remaining,
    rateLimitResetAt: status.resetAt,
    limitPerHour: LEADERBOARD_UPLOADS_PER_HOUR,
  };
}

function buildUnchangedSubmitResult(params: {
  uid: string;
  rateKey: string;
  previousScore: number;
  submittedScore: number;
}): SubmitLeaderboardResult {
  return {
    ok: true,
    reason: 'unchanged',
    updated: false,
    previousScore: params.previousScore,
    submittedScore: params.submittedScore,
    improved: false,
    ...buildUploadQuotaSnapshot(params.uid, params.rateKey),
  };
}

function readGlobalRankCache(key: string): number | null {
  const now = Date.now();
  const memoryCached = globalRankCacheMemory.get(key);
  if (memoryCached && now - memoryCached.cachedAt < GLOBAL_RANK_CACHE_TTL_MS) {
    return memoryCached.rank;
  }
  if (memoryCached) {
    globalRankCacheMemory.delete(key);
  }
  if (typeof window === 'undefined' || !window.sessionStorage) return null;
  try {
    const raw = window.sessionStorage.getItem(`leaderboard:global-rank:${key}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { rank?: number; cachedAt?: number };
    if (
      typeof parsed.rank === 'number' &&
      Number.isFinite(parsed.rank) &&
      typeof parsed.cachedAt === 'number' &&
      now - parsed.cachedAt < GLOBAL_RANK_CACHE_TTL_MS
    ) {
      globalRankCacheMemory.set(key, { rank: parsed.rank, cachedAt: parsed.cachedAt });
      return parsed.rank;
    }
    window.sessionStorage.removeItem(`leaderboard:global-rank:${key}`);
    return null;
  } catch {
    return null;
  }
}

function writeGlobalRankCache(key: string, rank: number): void {
  const payload = { rank, cachedAt: Date.now() };
  globalRankCacheMemory.set(key, payload);
  if (typeof window === 'undefined' || !window.sessionStorage) return;
  try {
    window.sessionStorage.setItem(`leaderboard:global-rank:${key}`, JSON.stringify(payload));
  } catch {
    // Ignore cache write failures.
  }
}

function ladderPreviewProfileFirestoreFields(
  profile: Partial<LadderProfileProjection> | undefined
): Record<string, unknown> {
  return {
    gender: profile?.gender ?? deleteField(),
    ageBucket: profile?.ageBucket ?? deleteField(),
    jobCategory: profile?.jobCategory ?? deleteField(),
    countryCode: profile?.countryCode ?? deleteField(),
    city: profile?.city ?? deleteField(),
    district: profile?.district ?? deleteField(),
    weeklyTrainingHours: profile?.weeklyTrainingHours ?? null,
    trainingYears: profile?.trainingYears ?? null,
  };
}

function getMetricStore(metric: LeaderboardShardId): Map<string, LeaderboardEntry> {
  const existing = memoryDb.get(metric);
  if (existing) return existing;
  const created = new Map<string, LeaderboardEntry>();
  memoryDb.set(metric, created);
  return created;
}

function validateInput(input: SubmitLeaderboardInput): boolean {
  return (
    Boolean(input.uid && input.displayName) &&
    Number.isFinite(input.score) &&
    input.score >= 0 &&
    isValidLeaderboardShardId(input.metric)
  );
}

function entriesCollection(db: Firestore, metric: string) {
  return collection(db, LEADERBOARDS_COLLECTION, metric, ENTRIES_SUBCOLLECTION);
}

function mapFirestoreDoc(d: QueryDocumentSnapshot): LeaderboardEntry {
  const data = d.data() as Record<string, unknown>;
  const updatedRaw = data.updatedAt;
  const updatedAt =
    typeof updatedRaw === 'string'
      ? updatedRaw
      : updatedRaw && typeof (updatedRaw as { toDate?: () => Date }).toDate === 'function'
        ? (updatedRaw as { toDate: () => Date }).toDate().toISOString()
        : new Date().toISOString();

  return {
    uid: d.id,
    displayName: String(data.displayName ?? ''),
    displayRaw:
      typeof data.displayRaw === 'number' && Number.isFinite(data.displayRaw)
        ? data.displayRaw
        : undefined,
    displayRawUnit:
      typeof data.displayRawUnit === 'string' && data.displayRawUnit.trim().length > 0
        ? data.displayRawUnit.trim()
        : undefined,
    avatarUrl:
      typeof data.avatarUrl === 'string' && data.avatarUrl.length > 0 ? data.avatarUrl : undefined,
    scoreBest: Number(data.scoreBest ?? 0),
    updatedAt,
    isPro: data.isPro === true,
    gender: data.gender === 'male' || data.gender === 'female' ? data.gender : undefined,
    age: typeof data.age === 'number' ? data.age : undefined,
    heightCm: typeof data.heightCm === 'number' ? data.heightCm : undefined,
    weightKg: typeof data.weightKg === 'number' ? data.weightKg : undefined,
    jobCategory:
      typeof data.jobCategory === 'string' &&
      LADDER_JOB_CATEGORIES.includes(data.jobCategory as (typeof LADDER_JOB_CATEGORIES)[number])
        ? (data.jobCategory as LadderProfileProjection['jobCategory'])
        : undefined,
    weeklyTrainingHours:
      typeof data.weeklyTrainingHours === 'number' ? data.weeklyTrainingHours : undefined,
    trainingYears: typeof data.trainingYears === 'number' ? data.trainingYears : undefined,
    countryCode:
      typeof data.countryCode === 'string' &&
      LADDER_COUNTRY_CODES.includes(data.countryCode as (typeof LADDER_COUNTRY_CODES)[number])
        ? (data.countryCode as LadderProfileProjection['countryCode'])
        : undefined,
    region: typeof data.region === 'string' ? data.region : undefined,
    city: typeof data.city === 'string' ? data.city : undefined,
    district: typeof data.district === 'string' ? data.district : undefined,
    isAnonymousInLadder:
      typeof data.isAnonymousInLadder === 'boolean' ? data.isAnonymousInLadder : undefined,
    ageBucket:
      typeof data.ageBucket === 'string' &&
      LADDER_AGE_BUCKETS.includes(data.ageBucket as (typeof LADDER_AGE_BUCKETS)[number])
        ? (data.ageBucket as LadderProfileProjection['ageBucket'])
        : undefined,
    heightBucket:
      typeof data.heightBucket === 'string' &&
      LADDER_HEIGHT_BUCKETS.includes(data.heightBucket as (typeof LADDER_HEIGHT_BUCKETS)[number])
        ? (data.heightBucket as LadderProfileProjection['heightBucket'])
        : undefined,
    weightBucket:
      typeof data.weightBucket === 'string' &&
      LADDER_WEIGHT_BUCKETS.includes(data.weightBucket as (typeof LADDER_WEIGHT_BUCKETS)[number])
        ? (data.weightBucket as LadderProfileProjection['weightBucket'])
        : undefined,
    regionScope:
      data.regionScope === 'country' ||
      data.regionScope === 'city' ||
      data.regionScope === 'district'
        ? data.regionScope
        : undefined,
  };
}

function withRank(entries: LeaderboardEntry[], offset = 0): LeaderboardEntry[] {
  return entries.map((item, index) => ({ ...item, rank: offset + index + 1 }));
}

async function fetchFirestoreLeaderboardCatalog(
  db: Firestore,
  metric: string
): Promise<LeaderboardEntry[]> {
  const base = entriesCollection(db, metric);
  const q = query(
    base,
    orderBy('scoreBest', 'desc'),
    limit(LEADERBOARD_CATALOG_MAX_ENTRIES)
  );
  const snap = await getDocs(q);
  if (snap.empty) return [];
  return withRank(
    snap.docs.map((x) => mapFirestoreDoc(x)),
    0
  );
}

async function resolveStartAfterCursor(
  db: Firestore,
  metric: string,
  pageSize: number,
  page: number
): Promise<DocumentSnapshot | null> {
  if (page <= 1) return null;

  const memoryCursor = pageEndCursors.get(pageCursorKey(metric, pageSize, page - 1));
  if (memoryCursor?.exists()) return memoryCursor;

  // WHY: After process kill, DocumentSnapshot is gone but disk cache still has endCursorUid —
  // one getDoc rebuilds startAfter without re-walking pages 1…N-1.
  const prevPageCache = lookupLeaderboardCache({
    metric,
    page: page - 1,
    pageSize,
    ttlMs: LEADERBOARD_LIST_TTL_MS,
    swrMaxAgeMs: LEADERBOARD_LIST_SWR_MAX_AGE_MS,
  });
  const cursorUid =
    prevPageCache?.data.endCursorUid ||
    prevPageCache?.data.items[prevPageCache.data.items.length - 1]?.uid;
  if (!cursorUid) return null;

  const cursorRef = doc(db, LEADERBOARDS_COLLECTION, metric, ENTRIES_SUBCOLLECTION, cursorUid);
  const cursorSnap = await getDoc(cursorRef);
  if (!cursorSnap.exists()) return null;
  rememberPageEndCursor(metric, pageSize, page - 1, cursorSnap);
  return cursorSnap;
}

type FetchLeaderboardPageResult =
  | { ok: true; items: LeaderboardEntry[] }
  | { ok: false; reason: 'cursor-missing' };

async function fetchFirestoreLeaderboardPage(
  db: Firestore,
  metric: string,
  page: number,
  pageSize: number
): Promise<FetchLeaderboardPageResult> {
  const base = entriesCollection(db, metric);
  const safePage = Math.max(1, Math.floor(page));

  if (safePage === 1) {
    const snap = await getDocs(query(base, orderBy('scoreBest', 'desc'), limit(pageSize)));
    if (snap.empty) return { ok: true, items: [] };
    rememberPageEndCursor(metric, pageSize, 1, snap.docs[snap.docs.length - 1]);
    return {
      ok: true,
      items: withRank(
        snap.docs.map((x) => mapFirestoreDoc(x)),
        0
      ),
    };
  }

  const cursor = await resolveStartAfterCursor(db, metric, pageSize, safePage);
  if (!cursor) {
    // WHY: Refuse N-walk and do not cache a fake empty page (would poison TTL/SWR).
    return { ok: false, reason: 'cursor-missing' };
  }

  const snap = await getDocs(
    query(base, orderBy('scoreBest', 'desc'), startAfter(cursor), limit(pageSize))
  );
  if (snap.empty) return { ok: true, items: [] };
  rememberPageEndCursor(metric, pageSize, safePage, snap.docs[snap.docs.length - 1]);
  const offset = (safePage - 1) * pageSize;
  return {
    ok: true,
    items: withRank(
      snap.docs.map((x) => mapFirestoreDoc(x)),
      offset
    ),
  };
}

function cacheLeaderboardPage(params: {
  metric: string;
  page: number;
  pageSize: number;
  items: LeaderboardEntry[];
}): void {
  const endCursorUid = params.items[params.items.length - 1]?.uid;
  setCachedLeaderboard({
    metric: params.metric,
    page: params.page,
    pageSize: params.pageSize,
    items: params.items,
    endCursorUid,
    cachedAt: new Date().toISOString(),
  });
}

function scheduleListRevalidate(params: {
  entitlement: EntitlementState;
  metric: LeaderboardShardId;
  page: number;
  pageSize: number;
}): void {
  const key = `${params.metric}:${params.page}:${params.pageSize}`;
  if (listRevalidateInFlight.has(key)) return;
  if (shouldBlockFirebase(params.entitlement, 'leaderboard-read')) return;
  const db = getFirestoreDb();
  if (!db) return;
  listRevalidateInFlight.add(key);
  void (async () => {
    try {
      if (shouldBlockFirebase(params.entitlement, 'leaderboard-read')) return;
      await prepareLeaderboardFirestoreRead();
      const fetched = await fetchFirestoreLeaderboardPage(
        db,
        params.metric,
        params.page,
        params.pageSize
      );
      if (!fetched.ok) return;
      cacheLeaderboardPage({
        metric: params.metric,
        page: params.page,
        pageSize: params.pageSize,
        items: fetched.items,
      });
    } catch (err) {
      logLeaderboardFirestoreError('list SWR revalidate', err);
    } finally {
      listRevalidateInFlight.delete(key);
    }
  })();
}

function scheduleCatalogRevalidate(
  entitlement: EntitlementState,
  metric: LeaderboardShardId
): void {
  if (catalogRevalidateInFlight.has(metric)) return;
  if (shouldBlockFirebase(entitlement, 'leaderboard-read')) return;
  const db = getFirestoreDb();
  if (!db) return;
  catalogRevalidateInFlight.add(metric);
  void (async () => {
    try {
      if (shouldBlockFirebase(entitlement, 'leaderboard-read')) return;
      await prepareLeaderboardFirestoreRead();
      const items = await fetchFirestoreLeaderboardCatalog(db, metric);
      setCachedLeaderboard({
        metric,
        page: LEADERBOARD_CATALOG_CACHE_PAGE,
        items,
        cachedAt: new Date().toISOString(),
      });
    } catch (err) {
      logLeaderboardFirestoreError('catalog SWR revalidate', err);
    } finally {
      catalogRevalidateInFlight.delete(metric);
    }
  })();
}

async function listLeaderboardMemory(params: {
  metric: LeaderboardShardId;
  page: number;
  pageSize: number;
}): Promise<ListLeaderboardResult> {
  const pageSize = params.pageSize ?? 20;
  const store = getMetricStore(params.metric);
  const sorted = Array.from(store.values()).sort((a, b) => b.scoreBest - a.scoreBest);
  const start = Math.max(0, params.page - 1) * pageSize;
  const items = withRank(sorted.slice(start, start + pageSize), start);
  cacheLeaderboardPage({
    metric: params.metric,
    page: params.page,
    pageSize,
    items,
  });
  seedMyEntryFromLeaderboardRows(params.metric, items);
  return { ok: true, items, fromCache: false };
}

export async function listLeaderboard(params: {
  entitlement: EntitlementState;
  metric: LeaderboardShardId;
  page: number;
  pageSize?: number;
}): Promise<ListLeaderboardResult> {
  if (shouldBlockFirebase(params.entitlement, 'leaderboard-read')) {
    return { ok: false, reason: 'pro-required' };
  }

  const pageSize = params.pageSize ?? 20;
  const cached = lookupLeaderboardCache({
    metric: params.metric,
    page: params.page,
    pageSize,
    ttlMs: LEADERBOARD_LIST_TTL_MS,
    swrMaxAgeMs: LEADERBOARD_LIST_SWR_MAX_AGE_MS,
  });
  if (cached?.freshness === 'fresh') {
    seedMyEntryFromLeaderboardRows(params.metric, cached.data.items);
    return { ok: true, items: cached.data.items, fromCache: true };
  }
  if (cached?.freshness === 'stale') {
    scheduleListRevalidate({
      entitlement: params.entitlement,
      metric: params.metric,
      page: params.page,
      pageSize,
    });
    seedMyEntryFromLeaderboardRows(params.metric, cached.data.items);
    return { ok: true, items: cached.data.items, fromCache: true, stale: true };
  }

  const db = getFirestoreDb();

  if (db) {
    try {
      await prepareLeaderboardFirestoreRead();
      const fetched = await fetchFirestoreLeaderboardPage(
        db,
        params.metric,
        params.page,
        pageSize
      );
      if (!fetched.ok) {
        return { ok: false, reason: 'unknown' };
      }
      cacheLeaderboardPage({
        metric: params.metric,
        page: params.page,
        pageSize,
        items: fetched.items,
      });
      seedMyEntryFromLeaderboardRows(params.metric, fetched.items);
      return { ok: true, items: fetched.items, fromCache: false };
    } catch (err) {
      logLeaderboardFirestoreError('listLeaderboard', err);
      return { ok: false, reason: resolveLeaderboardFirestoreErrorReason(err) };
    }
  }

  return listLeaderboardMemory({
    metric: params.metric,
    page: params.page,
    pageSize,
  });
}

async function listLeaderboardCatalogMemory(params: {
  metric: LeaderboardShardId;
}): Promise<ListLeaderboardResult> {
  const store = getMetricStore(params.metric);
  const sorted = Array.from(store.values()).sort((a, b) => b.scoreBest - a.scoreBest);
  const items = withRank(sorted.slice(0, LEADERBOARD_CATALOG_MAX_ENTRIES), 0);
  setCachedLeaderboard({
    metric: params.metric,
    page: LEADERBOARD_CATALOG_CACHE_PAGE,
    items,
    cachedAt: new Date().toISOString(),
  });
  return { ok: true, items, fromCache: false };
}

export async function listLeaderboardCatalog(params: {
  entitlement: EntitlementState;
  metric: LeaderboardShardId;
}): Promise<ListLeaderboardResult> {
  if (shouldBlockFirebase(params.entitlement, 'leaderboard-read')) {
    return { ok: false, reason: 'pro-required' };
  }

  const cached = lookupLeaderboardCache({
    metric: params.metric,
    page: LEADERBOARD_CATALOG_CACHE_PAGE,
    ttlMs: LEADERBOARD_CATALOG_TTL_MS,
    swrMaxAgeMs: LEADERBOARD_CATALOG_SWR_MAX_AGE_MS,
  });
  if (cached?.freshness === 'fresh') {
    return { ok: true, items: cached.data.items, fromCache: true };
  }
  if (cached?.freshness === 'stale') {
    // WHY: Catalog is the 500-read spike — serve stale instantly, refresh once in background.
    scheduleCatalogRevalidate(params.entitlement, params.metric);
    return { ok: true, items: cached.data.items, fromCache: true, stale: true };
  }

  const db = getFirestoreDb();
  if (db) {
    try {
      await prepareLeaderboardFirestoreRead();
      const items = await fetchFirestoreLeaderboardCatalog(db, params.metric);
      setCachedLeaderboard({
        metric: params.metric,
        page: LEADERBOARD_CATALOG_CACHE_PAGE,
        items,
        cachedAt: new Date().toISOString(),
      });
      return { ok: true, items, fromCache: false };
    } catch (err) {
      logLeaderboardFirestoreError('listLeaderboardCatalog', err);
      return { ok: false, reason: resolveLeaderboardFirestoreErrorReason(err) };
    }
  }

  return listLeaderboardCatalogMemory({ metric: params.metric });
}

export async function getMyLeaderboardEntry(params: {
  entitlement: EntitlementState;
  metric: LeaderboardShardId;
  uid: string;
}): Promise<GetMyLeaderboardEntryResult> {
  if (shouldBlockFirebase(params.entitlement, 'leaderboard-read')) {
    return { ok: false, reason: 'pro-required' };
  }
  if (!params.uid) {
    return { ok: true, item: null };
  }

  const cached = lookupMyLeaderboardEntryCache({
    uid: params.uid,
    metric: params.metric,
    ttlMs: LEADERBOARD_MY_ENTRY_TTL_MS,
  });
  if (cached) {
    return { ok: true, item: cached.item, fromCache: true };
  }

  const db = getFirestoreDb();
  if (db) {
    try {
      await prepareLeaderboardFirestoreRead();
      const ref = doc(
        db,
        LEADERBOARDS_COLLECTION,
        params.metric,
        ENTRIES_SUBCOLLECTION,
        params.uid
      );
      const snap = await getDoc(ref);
      const item = snap.exists() ? mapFirestoreDoc(snap) : null;
      setMyLeaderboardEntryCache({
        uid: params.uid,
        metric: params.metric,
        item,
      });
      return { ok: true, item, fromCache: false };
    } catch (err) {
      logLeaderboardFirestoreError('getMyLeaderboardEntry', err);
      return { ok: false, reason: resolveLeaderboardFirestoreErrorReason(err) };
    }
  }

  const store = getMetricStore(params.metric);
  const item = store.get(params.uid) ?? null;
  setMyLeaderboardEntryCache({
    uid: params.uid,
    metric: params.metric,
    item,
  });
  return { ok: true, item, fromCache: false };
}

export async function getRankByScoreBest(params: {
  entitlement: EntitlementState;
  metric: LeaderboardShardId;
  uid: string;
  scoreBest: number;
}): Promise<GetRankByScoreBestResult> {
  if (shouldBlockFirebase(params.entitlement, 'leaderboard-read')) {
    return { ok: false, reason: 'pro-required' };
  }
  if (!Number.isFinite(params.scoreBest) || params.scoreBest <= 0) {
    return { ok: true, rank: null, fromCache: false };
  }

  const cacheKey = buildGlobalRankCacheKey(params.uid, params.metric, params.scoreBest);
  const cachedRank = readGlobalRankCache(cacheKey);
  if (cachedRank !== null) {
    return { ok: true, rank: cachedRank, fromCache: true };
  }

  const db = getFirestoreDb();
  if (db) {
    try {
      await prepareLeaderboardFirestoreRead();
      const base = entriesCollection(db, params.metric);
      const countQuery = query(base, where('scoreBest', '>', params.scoreBest));
      const snap = await getCountFromServer(countQuery);
      const rank = snap.data().count + 1;
      writeGlobalRankCache(cacheKey, rank);
      return { ok: true, rank, fromCache: false };
    } catch (err) {
      logLeaderboardFirestoreError('getRankByScoreBest', err);
      return { ok: false, reason: resolveLeaderboardFirestoreErrorReason(err) };
    }
  }

  const store = getMetricStore(params.metric);
  const rank =
    Array.from(store.values()).filter(
      (row) => Number.isFinite(row.scoreBest) && row.scoreBest > params.scoreBest
    ).length + 1;
  writeGlobalRankCache(cacheKey, rank);
  return { ok: true, rank, fromCache: false };
}

function applyMemoryLeaderboardSubmit(
  uid: string,
  input: SubmitLeaderboardInput,
  options?: SubmitLeaderboardOptions,
  isPro = false
): SubmitLeaderboardResult {
  const metricStore = getMetricStore(input.metric);
  const existing = metricStore.get(uid);
  const rateKey = `leaderboard:${input.metric}`;

  if (
    existing != null &&
    Number.isFinite(existing.scoreBest) &&
    scoresEqualForLadderWrite(existing.scoreBest, input.score)
  ) {
    return buildUnchangedSubmitResult({
      uid,
      rateKey,
      previousScore: existing.scoreBest,
      submittedScore: input.score,
    });
  }

  const rateLimitStatus = checkUploadRateLimit({
    uid,
    key: rateKey,
  });
  if (!rateLimitStatus.allowed) {
    return {
      ok: false,
      reason: 'rate-limited',
      updated: false,
      previousScore: existing?.scoreBest ?? null,
      submittedScore: existing?.scoreBest ?? null,
      improved: false,
      rateLimitRemaining: rateLimitStatus.remaining,
      rateLimitResetAt: rateLimitStatus.resetAt,
      limitPerHour: LEADERBOARD_UPLOADS_PER_HOUR,
    };
  }

  const afterConsume = consumeUploadQuota({ uid, key: rateKey });
  const isAnonymousInLadder = input.profile?.isAnonymousInLadder === true;
  const row: LeaderboardEntry = {
    uid,
    displayName: isAnonymousInLadder ? 'Anonymous' : input.displayName,
    scoreBest: input.score,
    updatedAt: new Date().toISOString(),
    ...input.profile,
    // WHY: Profile projection must not clobber the denormalized Pro honor flag.
    isPro,
  };
  if (!isAnonymousInLadder) {
    const safeAvatar = sanitizeAvatarUrlForLeaderboard(input.avatarUrl);
    if (safeAvatar) row.avatarUrl = safeAvatar;
    else delete row.avatarUrl;
  } else {
    delete row.avatarUrl;
  }
  metricStore.set(uid, row);

  if (!options?.skipPreviewUpdate) {
    const previousPreview = memoryPreviewDb.get(uid) ?? {};
    const previewMetric = resolvePreviewRadarMetric(input.metric);
    const updatedAt = row.updatedAt;
    const previewRow: Record<string, unknown> = {
      ...previousPreview,
      ...input.profile,
      uid,
      displayName: row.displayName,
      avatarUrl: row.avatarUrl,
      updatedAt,
      schemaVersion: LEADERBOARD_PREVIEW_SCHEMA_VERSION,
      isPro,
    };
    if (isAnonymousInLadder) {
      previewRow.radarScores = {};
      delete previewRow.radarUpdatedAt;
    } else if (previewMetric) {
      // WHY: Same merge-protect contract as Firestore path — clamp + never invent zeros.
      previewRow.radarScores = mergePreviewRadarScoresForWrite(
        { [previewMetric]: input.score },
        readExistingPreviewRadarScores(previousPreview.radarScores)
      );
      previewRow.radarUpdatedAt = updatedAt;
    }
    memoryPreviewDb.set(uid, previewRow);

    if (input.metric === LEADERBOARD_SHARD_OVERALL && !options?.skipOverallPreviewSync) {
      try {
        applyMemoryPreviewFullSixAxis({
          uid,
          displayName: input.displayName,
          avatarUrl: input.avatarUrl,
          profile: input.profile,
          mergedScores: getMergedScoresSnapshotForRadar(),
          isPro,
        });
      } catch (e) {
        if (import.meta.env.DEV) {
          console.warn('[leaderboard] ladderScore → memory preview full radar error', e);
        }
      }
    }
  }

  clearLeaderboardReadCaches(input.metric);

  return {
    ok: true,
    updated: true,
    previousScore: existing?.scoreBest ?? null,
    submittedScore: input.score,
    improved: existing ? input.score > existing.scoreBest : true,
    rateLimitRemaining: afterConsume.remaining,
    rateLimitResetAt: afterConsume.resetAt,
    limitPerHour: LEADERBOARD_UPLOADS_PER_HOUR,
  };
}

function readExistingPreviewRadarScores(
  raw: unknown
): Partial<Record<SixAxisMetric, number>> | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const src = raw as Record<string, unknown>;
  const out: Partial<Record<SixAxisMetric, number>> = {};
  let any = false;
  for (const m of SIX_AXIS_METRICS) {
    const n = Number(src[m]);
    if (!Number.isFinite(n)) continue;
    out[m] = n;
    any = true;
  }
  return any ? out : undefined;
}

/** Test-only — inspect in-memory preview rows when Firestore is unavailable. */
export function __peekMemoryLeaderboardPreviewForTests(
  uid: string
): Record<string, unknown> | undefined {
  return memoryPreviewDb.get(uid.trim());
}

function applyMemoryPreviewFullSixAxis(options: {
  uid: string;
  displayName: string;
  avatarUrl?: string | null;
  profile?: Partial<LadderProfileProjection>;
  mergedScores: ScoreMap;
  isPro?: boolean;
}): void {
  const { uid, displayName, avatarUrl, profile, mergedScores, isPro = false } = options;
  const previousPreview = memoryPreviewDb.get(uid) ?? {};
  const rowProfile = profile ?? buildLeaderboardProfileProjection(loadPhysicalProfile()) ?? {};
  const isAnonymousInLadder = rowProfile.isAnonymousInLadder === true;
  const safeAvatar = isAnonymousInLadder
    ? undefined
    : sanitizeAvatarUrlForLeaderboard(avatarUrl ?? undefined);
  const now = new Date().toISOString();
  const existingRadar = readExistingPreviewRadarScores(previousPreview.radarScores);
  // WHY: Never wipe cloud/memory positive axes with local zeros on partial sync.
  const radarScores = isAnonymousInLadder
    ? {}
    : buildFullRadarScoresMapForFirestore(mergedScores, existingRadar);
  memoryPreviewDb.set(uid, {
    ...previousPreview,
    ...rowProfile,
    uid,
    schemaVersion: LEADERBOARD_PREVIEW_SCHEMA_VERSION,
    // WHY: Never invent a ghost nickname — callers must pass a ready identity (hard gate upstream).
    displayName: isAnonymousInLadder
      ? 'Anonymous'
      : normalizeLadderDisplayName(displayName.trim()),
    avatarUrl: safeAvatar,
    updatedAt: now,
    radarUpdatedAt: isAnonymousInLadder ? undefined : now,
    radarScores,
    isAnonymousInLadder,
    isPro,
  });
}

/**
 * After multi-shard ladder sync (or home overall upload), writes `leaderboard_previews/{uid}`
 * with a nested **`radarScores` map** (positive axes only, merged over any existing cloud positives)
 * so ladder taps stay one-doc reads without wiping prior axes on partial sync.
 */
export async function syncLeaderboardPreviewFullSixAxis(params: {
  entitlement: EntitlementState;
  uid: string;
  displayName: string;
  mergedScores: ScoreMap;
  avatarUrl?: string | null;
  profile?: Partial<LadderProfileProjection>;
  skipAvatarStorageEnsure?: boolean;
}): Promise<{
  ok: boolean;
  reason?: 'pro-required' | 'invalid-input' | 'unknown' | 'avatar-upload-failed';
}> {
  const { entitlement, uid, displayName, mergedScores, avatarUrl, profile, skipAvatarStorageEnsure } =
    params;
  if (!uid.trim()) return { ok: false, reason: 'invalid-input' };
  if (shouldBlockFirebase(entitlement, 'leaderboard-write')) {
    return { ok: false, reason: 'pro-required' };
  }

  let ensuredAvatarUrl: string | undefined;
  if (!skipAvatarStorageEnsure) {
    const avatarEnsure = await ensureLadderAvatarHttpsForProSync(entitlement);
    if (!avatarEnsure.ok) {
      return { ok: false, reason: 'avatar-upload-failed' };
    }
    ensuredAvatarUrl = avatarEnsure.avatarUrl;
  }

  const resolved = await resolveLeaderboardUid(uid);
  if (resolved.backend === 'error') {
    return { ok: false, reason: 'unknown' };
  }
  if (resolved.uid !== uid.trim()) {
    return { ok: false, reason: 'invalid-input' };
  }

  const profileProjection =
    profile ?? buildLeaderboardProfileProjection(loadPhysicalProfile()) ?? undefined;
  const identity = getLeaderboardIdentityPayload();
  const dn = normalizeLadderDisplayName(
    (displayName && displayName.trim()) || identity.displayName || ''
  );
  const isAnonymousPreview = profileProjection?.isAnonymousInLadder === true;
  // WHY: Defense-in-depth — preview writes must not publish an empty public display name.
  if (!isAnonymousPreview && !hasLadderIdentityReady(dn)) {
    return { ok: false, reason: 'invalid-input' };
  }
  const av = resolveLeaderboardAvatarUrlForCloud(avatarUrl, ensuredAvatarUrl);

  const db = getFirestoreDb();
  if (db && resolved.backend === 'firestore' && isLadderCallableWritesEnabled()) {
    try {
      const callable = await callLadderSyncPreview({
        displayName: dn,
        mergedScores,
        avatarUrl: av,
        profile: profileProjection,
      });
      if (callable) return callable;
    } catch (err) {
      if (import.meta.env.DEV) {
        console.warn('[leaderboard] ladderSyncPreview callable error', err);
      }
      return { ok: false, reason: 'unknown' };
    }
  }

  if (!db || resolved.backend === 'memory') {
    applyMemoryPreviewFullSixAxis({
      uid: resolved.uid,
      displayName: dn,
      avatarUrl: av,
      profile: profileProjection,
      mergedScores,
      isPro: hasProAccess(entitlement),
    });
    return { ok: true };
  }

  try {
    const isAnonymousInLadder = profileProjection?.isAnonymousInLadder === true;
    const previewRef = doc(db, LEADERBOARD_PREVIEWS_COLLECTION, resolved.uid);
    const nowIso = new Date().toISOString();
    const display = isAnonymousInLadder ? 'Anonymous' : dn;

    const payload: Record<string, unknown> = {
      uid: resolved.uid,
      schemaVersion: LEADERBOARD_PREVIEW_SCHEMA_VERSION,
      displayName: display,
      updatedAt: nowIso,
      radarUpdatedAt: isAnonymousInLadder ? deleteField() : nowIso,
      ...ladderPreviewProfileFirestoreFields(profileProjection),
      isAnonymousInLadder,
      avatarUrl: isAnonymousInLadder ? deleteField() : av ? av : deleteField(),
      isPro: hasProAccess(entitlement),
    };

    if (isAnonymousInLadder) {
      payload.radarScores = deleteField();
    } else {
      const existingSnap = await getDoc(previewRef);
      const existingRadar = existingSnap.exists()
        ? readExistingPreviewRadarScores(
            (existingSnap.data() as { radarScores?: unknown } | undefined)?.radarScores
          )
        : undefined;
      payload.radarScores = buildFullRadarScoresMapForFirestore(mergedScores, existingRadar);
    }

    await setDoc(previewRef, payload, { merge: true });
    return { ok: true };
  } catch (err) {
    if (import.meta.env.DEV) {
      console.warn('[leaderboard] syncLeaderboardPreviewFullSixAxis error', err);
    }
    return { ok: false, reason: 'unknown' };
  }
}

async function resolveLeaderboardUid(
  requestedUid: string
): Promise<
  { uid: string; backend: 'firestore' | 'memory' } | { backend: 'error'; reason: 'unknown' }
> {
  const db = getFirestoreDb();
  if (!db) {
    return { uid: requestedUid, backend: 'memory' };
  }

  const currentUser = getCurrentFirebaseUser();
  if (!currentUser || currentUser.isAnonymous) {
    return { backend: 'error', reason: 'unknown' };
  }
  return { uid: currentUser.uid, backend: 'firestore' };
}

export async function submitLeaderboardScore(params: {
  entitlement: EntitlementState;
  input: SubmitLeaderboardInput;
  options?: SubmitLeaderboardOptions;
}): Promise<SubmitLeaderboardResult> {
  const { entitlement, input, options } = params;
  const profileProjection =
    input.profile ?? buildLeaderboardProfileProjection(loadPhysicalProfile()) ?? undefined;
  const normalizedInput: SubmitLeaderboardInput = {
    ...input,
    profile: profileProjection,
  };
  if (shouldBlockFirebase(entitlement, 'leaderboard-write')) {
    return {
      ok: false,
      reason: 'pro-required',
      updated: false,
      previousScore: null,
      submittedScore: null,
    };
  }

  // WHY: Never hard-block score writes on Storage avatar failure — degrade portrait only.
  let ensuredAvatarUrl: string | undefined;
  if (!options?.skipAvatarStorageEnsure) {
    const avatarEnsure = await ensureLadderAvatarHttpsForProSync(entitlement);
    ensuredAvatarUrl = avatarEnsure.ok ? avatarEnsure.avatarUrl : undefined;
  }

  const identity = getLeaderboardIdentityPayload();
  const mergedForWrite: SubmitLeaderboardInput = {
    ...normalizedInput,
    displayName: normalizeLadderDisplayName(
      (normalizedInput.displayName && normalizedInput.displayName.trim()) ||
        identity.displayName ||
        ''
    ),
    avatarUrl: resolveLeaderboardAvatarUrlForCloud(
      normalizedInput.avatarUrl,
      ensuredAvatarUrl
    ),
  };

  if (!validateInput(mergedForWrite)) {
    return {
      ok: false,
      reason: 'invalid-input',
      updated: false,
      previousScore: null,
      submittedScore: null,
    };
  }

  const resolved = await resolveLeaderboardUid(mergedForWrite.uid);
  if (resolved.backend === 'error') {
    return {
      ok: false,
      reason: 'unknown',
      updated: false,
      previousScore: null,
      submittedScore: null,
    };
  }

  const uid = resolved.uid;

  const db = getFirestoreDb();

  if (db && resolved.backend === 'firestore') {
    if (isLadderCallableWritesEnabled()) {
      try {
        const callableResult = await callLadderSubmitShard({
          input: { ...mergedForWrite, uid },
          options,
        });
        if (callableResult) {
          if (
            callableResult.updated ||
            callableResult.avatarPatched ||
            callableResult.identityPatched ||
            callableResult.reason === 'avatar-patched' ||
            callableResult.reason === 'identity-patched'
          ) {
            clearLeaderboardReadCaches(mergedForWrite.metric);
          }
          return callableResult;
        }
        if (import.meta.env.DEV) {
          console.warn('[leaderboard] ladderSubmitShard callable unavailable');
        }
        return {
          ok: false,
          reason: 'unknown',
          updated: false,
          previousScore: null,
          submittedScore: null,
        };
      } catch (err) {
        if (import.meta.env.DEV) {
          console.warn('[leaderboard] ladderSubmitShard callable error', err);
        }
        return {
          ok: false,
          reason: 'unknown',
          updated: false,
          previousScore: null,
          submittedScore: null,
        };
      }
    }

    try {
      const ref = doc(
        db,
        LEADERBOARDS_COLLECTION,
        mergedForWrite.metric,
        ENTRIES_SUBCOLLECTION,
        uid
      );
      const rateKey = `leaderboard:${mergedForWrite.metric}`;

      const existingSnap = await getDoc(ref);
      const previousScore = existingSnap.exists()
        ? Number(existingSnap.data()?.scoreBest)
        : null;
      if (
        previousScore != null &&
        Number.isFinite(previousScore) &&
        scoresEqualForLadderWrite(previousScore, mergedForWrite.score)
      ) {
        return buildUnchangedSubmitResult({
          uid,
          rateKey,
          previousScore,
          submittedScore: mergedForWrite.score,
        });
      }

      const rateLimitStatus = checkUploadRateLimit({
        uid,
        key: rateKey,
      });
      if (!rateLimitStatus.allowed) {
        return {
          ok: false,
          reason: 'rate-limited',
          updated: false,
          previousScore: Number.isFinite(previousScore ?? NaN) ? previousScore : null,
          submittedScore: null,
          rateLimitRemaining: rateLimitStatus.remaining,
          rateLimitResetAt: rateLimitStatus.resetAt,
          limitPerHour: LEADERBOARD_UPLOADS_PER_HOUR,
        };
      }

      const entryIsPro = hasProAccess(entitlement);
      const payload: Record<string, unknown> = {
        displayName:
          mergedForWrite.profile?.isAnonymousInLadder === true
            ? 'Anonymous'
            : mergedForWrite.displayName,
        scoreBest: mergedForWrite.score,
        updatedAt: new Date().toISOString(),
        ...mergedForWrite.profile,
        isPro: entryIsPro,
        avatarUrl:
          mergedForWrite.profile?.isAnonymousInLadder === true
            ? deleteField()
            : mergedForWrite.avatarUrl
              ? mergedForWrite.avatarUrl
              : deleteField(),
        displayRaw: deleteField(),
        displayRawUnit: deleteField(),
      };

      await setDoc(ref, payload, { merge: true });

      if (!options?.skipPreviewUpdate) {
        const previewRef = doc(db, LEADERBOARD_PREVIEWS_COLLECTION, uid);
        const previewMetric = resolvePreviewRadarMetric(mergedForWrite.metric);
        const isAnonymousInLadder = mergedForWrite.profile?.isAnonymousInLadder === true;
        const nowIso = String(payload.updatedAt);
        const previewPayload: Record<string, unknown> = {
          uid,
          schemaVersion: LEADERBOARD_PREVIEW_SCHEMA_VERSION,
          displayName: payload.displayName,
          avatarUrl: payload.avatarUrl,
          updatedAt: payload.updatedAt,
          ...ladderPreviewProfileFirestoreFields(mergedForWrite.profile),
          isAnonymousInLadder,
          isPro: entryIsPro,
        };
        if (isAnonymousInLadder) {
          previewPayload.radarScores = deleteField();
          previewPayload.radarUpdatedAt = deleteField();
        } else if (previewMetric) {
          // WHY: Nested radarScores is whole-field replaced on merge — read-merge before write.
          const existingSnap = await getDoc(previewRef);
          const existingRadar = existingSnap.exists()
            ? readExistingPreviewRadarScores(
                (existingSnap.data() as { radarScores?: unknown } | undefined)?.radarScores
              )
            : undefined;
          previewPayload.radarScores = mergePreviewRadarScoresForWrite(
            { [previewMetric]: mergedForWrite.score },
            existingRadar
          );
          previewPayload.radarUpdatedAt = nowIso;
        }
        await setDoc(previewRef, previewPayload, { merge: true });

        if (mergedForWrite.metric === LEADERBOARD_SHARD_OVERALL && !options?.skipOverallPreviewSync) {
          try {
            const snap = await syncLeaderboardPreviewFullSixAxis({
              entitlement,
              uid,
              displayName: mergedForWrite.displayName,
              mergedScores: getMergedScoresSnapshotForRadar(),
              avatarUrl: mergedForWrite.avatarUrl,
              profile: mergedForWrite.profile,
              skipAvatarStorageEnsure: options?.skipAvatarStorageEnsure,
            });
            if (!snap.ok && import.meta.env.DEV) {
              console.warn('[leaderboard] ladderScore → preview full radar skipped', snap.reason);
            }
          } catch (e) {
            if (import.meta.env.DEV) {
              console.warn('[leaderboard] ladderScore → preview full radar error', e);
            }
          }
        }
      }

      const afterConsume = consumeUploadQuota({ uid, key: rateKey });
      clearLeaderboardReadCaches(mergedForWrite.metric);

      const improved =
        previousScore != null && Number.isFinite(previousScore)
          ? mergedForWrite.score > previousScore
          : true;

      return {
        ok: true,
        updated: true,
        previousScore: Number.isFinite(previousScore ?? NaN) ? previousScore : null,
        submittedScore: mergedForWrite.score,
        improved,
        rateLimitRemaining: afterConsume.remaining,
        rateLimitResetAt: afterConsume.resetAt,
        limitPerHour: LEADERBOARD_UPLOADS_PER_HOUR,
      };
    } catch (err) {
      if (import.meta.env.DEV) {
        console.warn('[leaderboard] submitLeaderboardScore Firestore error', err);
      }
      return {
        ok: false,
        reason: 'unknown',
        updated: false,
        previousScore: null,
        submittedScore: null,
      };
    }
  }

  return applyMemoryLeaderboardSubmit(uid, mergedForWrite, options, hasProAccess(entitlement));
}
