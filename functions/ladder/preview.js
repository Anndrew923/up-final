import { SCORE_AXIS_MAX, SIX_AXIS_METRICS } from "../shared/constants.js";

/**
 * Mirror `resolvePreviewRadarMetric` in client `leaderboardPreviewContract.ts`.
 * null = specialty-only / branch shard — must not write `radarScores.*`
 * (Plan B: `cardio_5km`, `explosive_sprint`, arm size, per-lift strength, etc.).
 */
export function resolvePreviewRadarMetric(metric) {
  switch (metric) {
    case "strength_totalFive":
      return "strength";
    case "cardio":
      return "cardio";
    case "explosive_composite":
      return "explosivePower";
    case "muscleMass":
      return "muscleMass";
    case "bodyFat_ffmi":
      return "bodyFat";
    case "gripStrength":
      return "gripStrength";
    default:
      return null;
  }
}

function clampScore(value) {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(SCORE_AXIS_MAX, value));
}

/**
 * Merge cloud + incoming preview radar without inventing zeros.
 * WHY: Firestore nested `radarScores` is whole-field replaced on set(merge) —
 * writing missing axes as 0 would wipe previously published positive scores.
 */
export function mergePreviewRadarScoresForWrite(incoming, existing) {
  const out = {};
  if (existing && typeof existing === "object") {
    for (const m of SIX_AXIS_METRICS) {
      const e = Number(existing[m]);
      if (!Number.isFinite(e)) continue;
      const clamped = clampScore(e);
      if (clamped > 0) out[m] = clamped;
    }
  }
  if (incoming && typeof incoming === "object") {
    for (const m of SIX_AXIS_METRICS) {
      const v = clampScore(Number(incoming[m] ?? 0));
      if (v > 0) out[m] = v;
    }
  }
  return out;
}

/**
 * Preview `radarScores` payload — preserves existing positive axes, overlays local positives.
 * @param {Record<string, unknown>} mergedScores
 * @param {Record<string, unknown> | null | undefined} existing
 */
export function buildFullRadarScoresMap(mergedScores, existing) {
  return mergePreviewRadarScoresForWrite(mergedScores, existing);
}

export function ladderPreviewProfileFields(profile) {
  if (!profile || typeof profile !== "object") return {};
  const allowed = [
    "gender",
    "ageBucket",
    "jobCategory",
    "countryCode",
    "city",
    "district",
    "weeklyTrainingHours",
    "trainingYears",
    "isAnonymousInLadder",
    "age",
    "heightCm",
    "weightKg",
    "heightBucket",
    "weightBucket",
    "region",
    "regionScope",
  ];
  const out = {};
  for (const key of allowed) {
    if (key in profile) out[key] = profile[key];
  }
  return out;
}
