import { FieldValue } from "../shared/admin.js";
import { db } from "../shared/admin.js";
import {
  ENTRIES_SUBCOLLECTION,
  LEADERBOARDS_COLLECTION,
  LEADERBOARD_PREVIEWS_COLLECTION,
  LEADERBOARD_PREVIEW_SCHEMA_VERSION,
} from "../shared/constants.js";
import { assertLadderUploadAllowed } from "../shared/ladderEntitlement.js";
import {
  checkShardRateLimit,
  loadRateLimitDoc,
  recordShardWrite,
} from "./rateLimits.js";
import {
  checkIdentityFanOutAllowed,
  recordIdentityFanOut,
} from "./identityFanOutDebounce.js";
import {
  buildFullRadarScoresMap,
  ladderPreviewProfileFields,
  mergePreviewRadarScoresForWrite,
  resolvePreviewRadarMetric,
} from "./preview.js";
import { resolveScoreEqualEntryPatch } from "./entryIdentityPatch.js";
import { scoresEqualForLadderWrite } from "./scoreCompare.js";
import {
  isValidShardId,
  tryNormalizeDisplayName,
  sanitizeAvatarUrl,
  sanitizeProfile,
  validateScore,
} from "./validate.js";
import {
  applyLadderIdentityLockToUpload,
  loadLadderIdentityLock,
} from "../shared/ladderIdentityLock.js";
import { fanOutLadderScoreToGuild } from "../guild/guildScoreFanOut.js";
import { sanitizeGuildRadarScores } from "../guild/guildRadarScores.js";

function entryRef(metric, uid) {
  return db
    .collection(LEADERBOARDS_COLLECTION)
    .doc(metric)
    .collection(ENTRIES_SUBCOLLECTION)
    .doc(uid);
}

function previewRef(uid) {
  return db.collection(LEADERBOARD_PREVIEWS_COLLECTION).doc(uid);
}

export function buildEntryPayload({ displayName, score, profile, avatarUrl, isPro }) {
  const isAnonymous = profile?.isAnonymousInLadder === true;
  const payload = {
    displayName: isAnonymous ? "Anonymous" : displayName,
    scoreBest: score,
    updatedAt: new Date().toISOString(),
    ...ladderPreviewProfileFields(profile),
    isAnonymousInLadder: Boolean(isAnonymous),
    // WHY: Must win over any accidental profile.isPro — denormalized honor flag is gate SSOT.
    isPro: isPro === true,
  };
  if (isAnonymous) {
    payload.avatarUrl = FieldValue.delete();
  } else if (avatarUrl) {
    payload.avatarUrl = avatarUrl;
  } else {
    payload.avatarUrl = FieldValue.delete();
  }
  payload.displayRaw = FieldValue.delete();
  payload.displayRawUnit = FieldValue.delete();
  return payload;
}

/**
 * Single-shard ladder write with server rate limits (transaction).
 * Returns the same shape as client `SubmitLeaderboardResult`.
 */
export async function runLadderSubmitShard(request) {
  const uid = request.auth.uid;
  if (request.auth.token?.firebase?.sign_in_provider === "anonymous") {
    const err = new Error("anonymous");
    err.code = "anonymous";
    throw err;
  }

  const identityLock = await loadLadderIdentityLock(uid);
  const data = request.data || {};
  const metric = data.metric;
  const score = Number(data.score);
  const nameResult = tryNormalizeDisplayName(data.displayName);
  if (!nameResult.ok) {
    return {
      ok: false,
      reason: nameResult.reason,
      updated: false,
      previousScore: null,
      submittedScore: null,
    };
  }
  const locked = applyLadderIdentityLockToUpload({
    displayName: nameResult.displayName,
    avatarUrl: sanitizeAvatarUrl(data.avatarUrl),
    profile: sanitizeProfile(data.profile),
    lock: identityLock,
  });
  const displayName = locked.displayName;
  const avatarUrl = locked.avatarUrl;
  const profile = locked.profile;
  const skipPreviewUpdate = data.skipPreviewUpdate === true;
  // Club C1: optional six-axis embed on ladderScore fan-out (never reads public preview doc).
  const guildRadarScores = sanitizeGuildRadarScores(
    data.radarScores ?? data.mergedScores
  );

  if (!isValidShardId(metric)) {
    return {
      ok: false,
      reason: "invalid-input",
      updated: false,
      previousScore: null,
      submittedScore: null,
    };
  }
  if (!validateScore(metric, score)) {
    return {
      ok: false,
      reason: "invalid-input",
      updated: false,
      previousScore: null,
      submittedScore: null,
    };
  }

  // WHY: Claim only after shard payload is valid — empty/invalid calls must not burn seats.
  // Single users/{uid} read shared with isPro denormalization (no N+1 on submit).
  const now = new Date();
  const userSnap = await db.collection("users").doc(uid).get();
  const userData = userSnap.data() ?? null;
  const gate = await assertLadderUploadAllowed(uid, now, {
    claimSeat: true,
    userData,
  });
  const isPro = gate.isPro === true;

  const rateKey = `leaderboard:${metric}`;
  const nowMs = now.getTime();

  const result = await db.runTransaction(async (tx) => {
    const { ref: rateRef, data: rateDoc } = await loadRateLimitDoc(uid, tx);
    const entrySnap = await tx.get(entryRef(metric, uid));

    const previousScore = entrySnap.exists
      ? Number(entrySnap.data()?.scoreBest)
      : null;

    if (
      previousScore != null &&
      Number.isFinite(previousScore) &&
      scoresEqualForLadderWrite(previousScore, score)
    ) {
      const quota = checkShardRateLimit(rateDoc, rateKey, nowMs);
      const patch = entrySnap.exists
        ? resolveScoreEqualEntryPatch(entrySnap.data(), {
            displayName,
            profile,
            avatarUrl,
            isPro,
          })
        : { needsPatch: false, identityChanged: false, avatarChanged: false };

      if (patch.needsPatch && entrySnap.exists) {
        // WHY: Score-equal identity fan-out is debounced (24h + wave grace) so sync-all
        // does not rewrite every shard on every nickname/avatar tweak.
        const fanOut = checkIdentityFanOutAllowed(rateDoc, nowMs);
        if (!fanOut.allowed) {
          return {
            outcome: "unchanged",
            previousScore,
            submittedScore: score,
            quota,
            identityFanOutDeferred: true,
          };
        }

        // WHY: Avatar uploads stay rate-limited (storage + bandwidth). Pure nickname /
        // anonymous identity fan-out must not burn the hourly shard quota or renames stall.
        if (patch.avatarChanged) {
          if (!quota.allowed) {
            return {
              outcome: "rate-limited",
              previousScore,
              submittedScore: null,
              quota,
            };
          }
          const payload = buildEntryPayload({
            displayName,
            score,
            profile,
            avatarUrl,
            isPro,
          });
          tx.set(entryRef(metric, uid), payload, { merge: true });
          const quotaAfter = recordShardWrite(rateDoc, rateKey, nowMs);
          recordIdentityFanOut(rateDoc, nowMs, { startNewWave: fanOut.startNewWave });
          tx.set(rateRef, rateDoc, { merge: true });
          return {
            outcome: "avatar-patched",
            identityPatched: patch.identityChanged,
            previousScore,
            submittedScore: score,
            quota: quotaAfter,
          };
        }

        const payload = buildEntryPayload({
          displayName,
          score,
          profile,
          avatarUrl,
          isPro,
        });
        recordIdentityFanOut(rateDoc, nowMs, { startNewWave: fanOut.startNewWave });
        tx.set(entryRef(metric, uid), payload, { merge: true });
        tx.set(rateRef, rateDoc, { merge: true });
        return {
          outcome: "identity-patched",
          identityPatched: true,
          previousScore,
          submittedScore: score,
          quota,
        };
      }

      return {
        outcome: "unchanged",
        previousScore,
        submittedScore: score,
        quota,
      };
    }

    const quotaBefore = checkShardRateLimit(rateDoc, rateKey, nowMs);
    if (!quotaBefore.allowed) {
      return {
        outcome: "rate-limited",
        previousScore: Number.isFinite(previousScore) ? previousScore : null,
        submittedScore: null,
        quota: quotaBefore,
      };
    }

    const payload = buildEntryPayload({ displayName, score, profile, avatarUrl, isPro });
    tx.set(entryRef(metric, uid), payload, { merge: true });
    const quotaAfter = recordShardWrite(rateDoc, rateKey, nowMs);
    tx.set(rateRef, rateDoc, { merge: true });

    const improved =
      previousScore != null && Number.isFinite(previousScore)
        ? score > previousScore
        : true;

    return {
      outcome: "updated",
      previousScore: Number.isFinite(previousScore) ? previousScore : null,
      submittedScore: score,
      improved,
      quota: quotaAfter,
    };
  });

  if (
    result.outcome === "unchanged" ||
    result.outcome === "avatar-patched" ||
    result.outcome === "identity-patched"
  ) {
    const avatarPatched = result.outcome === "avatar-patched";
    const identityPatched =
      result.outcome === "identity-patched" || result.identityPatched === true;
    // WHY: Score-equal nickname/avatar changes must still refresh denormalized crew rows.
    if (
      metric === "ladderScore" &&
      (result.outcome === "avatar-patched" || result.outcome === "identity-patched")
    ) {
      await fanOutLadderScoreToGuild({
        uid,
        ladderScore: score,
        displayName,
        avatarUrl,
        isAnonymous: profile?.isAnonymousInLadder === true,
        radarScores: guildRadarScores,
      });
    }
    return {
      ok: true,
      reason:
        result.outcome === "avatar-patched"
          ? "avatar-patched"
          : result.outcome === "identity-patched"
            ? "identity-patched"
            : "unchanged",
      updated: false,
      avatarPatched,
      identityPatched,
      previousScore: result.previousScore,
      submittedScore: result.submittedScore,
      improved: false,
      rateLimitRemaining: result.quota.remaining,
      rateLimitResetAt: result.quota.resetAt,
      limitPerHour: result.quota.limitPerHour,
    };
  }

  if (result.outcome === "rate-limited") {
    return {
      ok: false,
      reason: "rate-limited",
      updated: false,
      previousScore: result.previousScore,
      submittedScore: null,
      rateLimitRemaining: result.quota.remaining,
      rateLimitResetAt: result.quota.resetAt,
      limitPerHour: result.quota.limitPerHour,
    };
  }

  if (!skipPreviewUpdate) {
    await applyShardPreviewUpdate({
      uid,
      metric,
      score,
      displayName,
      avatarUrl,
      profile,
      isPro,
    });
  }

  // WHY: Crew private ladder is denormalized — update after global write succeeds.
  // Fan-out never throws; failures must not roll back this ladder submit.
  if (metric === "ladderScore") {
    await fanOutLadderScoreToGuild({
      uid,
      ladderScore: score,
      displayName,
      avatarUrl,
      isAnonymous: profile?.isAnonymousInLadder === true,
      radarScores: guildRadarScores,
    });
  }

  console.info("[ladderSubmitShard]", {
    uid,
    metric,
    outcome: "updated",
    previousScore: result.previousScore,
    submittedScore: result.submittedScore,
  });

  return {
    ok: true,
    updated: true,
    previousScore: result.previousScore,
    submittedScore: result.submittedScore,
    improved: result.improved,
    rateLimitRemaining: result.quota.remaining,
    rateLimitResetAt: result.quota.resetAt,
    limitPerHour: result.quota.limitPerHour,
  };
}

async function applyShardPreviewUpdate({
  uid,
  metric,
  score,
  displayName,
  avatarUrl,
  profile,
  isPro,
}) {
  const isAnonymous = profile?.isAnonymousInLadder === true;
  const previewMetric = resolvePreviewRadarMetric(metric);
  const nowIso = new Date().toISOString();
  const previewPayload = {
    uid,
    schemaVersion: LEADERBOARD_PREVIEW_SCHEMA_VERSION,
    displayName: isAnonymous ? "Anonymous" : displayName,
    updatedAt: nowIso,
    ...ladderPreviewProfileFields(profile),
    isAnonymousInLadder: isAnonymous,
    isPro: isPro === true,
  };

  if (isAnonymous) {
    previewPayload.avatarUrl = FieldValue.delete();
    previewPayload.radarScores = FieldValue.delete();
    previewPayload.radarUpdatedAt = FieldValue.delete();
  } else {
    previewPayload.avatarUrl = avatarUrl ? avatarUrl : FieldValue.delete();
    if (previewMetric) {
      // WHY: Nested radarScores is whole-field replaced on merge — read-merge before write.
      const existingSnap = await previewRef(uid).get();
      const existingRadar = existingSnap.exists
        ? existingSnap.data()?.radarScores
        : undefined;
      previewPayload.radarScores = mergePreviewRadarScoresForWrite(
        { [previewMetric]: score },
        existingRadar
      );
      previewPayload.radarUpdatedAt = nowIso;
    }
  }

  await previewRef(uid).set(previewPayload, { merge: true });
}

export async function runLadderSyncPreview(request) {
  const uid = request.auth.uid;
  if (request.auth.token?.firebase?.sign_in_provider === "anonymous") {
    const err = new Error("anonymous");
    err.code = "anonymous";
    throw err;
  }

  const identityLock = await loadLadderIdentityLock(uid);
  const data = request.data || {};
  const previewNameResult = tryNormalizeDisplayName(data.displayName);
  if (!previewNameResult.ok) {
    return { ok: false, reason: previewNameResult.reason };
  }
  const locked = applyLadderIdentityLockToUpload({
    displayName: previewNameResult.displayName,
    avatarUrl: sanitizeAvatarUrl(data.avatarUrl),
    profile: sanitizeProfile(data.profile),
    lock: identityLock,
  });
  const displayName = locked.displayName;
  const avatarUrl = locked.avatarUrl;
  const profile = locked.profile;
  const mergedScores = data.mergedScores;
  if (!mergedScores || typeof mergedScores !== "object") {
    return { ok: false, reason: "invalid-input" };
  }

  // WHY: Preview must not consume a free seat — only gate against a filled cap.
  const now = new Date();
  const userSnap = await db.collection("users").doc(uid).get();
  const gate = await assertLadderUploadAllowed(uid, now, {
    claimSeat: false,
    userData: userSnap.data() ?? null,
  });
  const isPro = gate.isPro === true;

  const isAnonymous = profile?.isAnonymousInLadder === true;
  const nowIso = now.toISOString();
  const payload = {
    uid,
    schemaVersion: LEADERBOARD_PREVIEW_SCHEMA_VERSION,
    displayName: isAnonymous ? "Anonymous" : displayName,
    updatedAt: nowIso,
    ...ladderPreviewProfileFields(profile),
    isAnonymousInLadder: isAnonymous,
    isPro,
  };

  if (isAnonymous) {
    payload.avatarUrl = FieldValue.delete();
    payload.radarScores = FieldValue.delete();
    payload.radarUpdatedAt = FieldValue.delete();
  } else {
    payload.avatarUrl = avatarUrl ? avatarUrl : FieldValue.delete();
    // WHY: Preserve previously published positive axes when local mergedScores is partial.
    const existingSnap = await previewRef(uid).get();
    const existingRadar = existingSnap.exists
      ? existingSnap.data()?.radarScores
      : undefined;
    payload.radarScores = buildFullRadarScoresMap(mergedScores, existingRadar);
    payload.radarUpdatedAt = nowIso;
  }

  await previewRef(uid).set(payload, { merge: true });
  console.info("[ladderSyncPreview]", { uid, outcome: "ok" });
  return { ok: true };
}
