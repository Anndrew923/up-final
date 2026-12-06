import { describe, expect, it } from 'vitest';
import {
  coupleAssessmentSyncTargetsWithOverall,
  mergeLeaderboardSyncTargetsWithSupplemental,
  pickLeaderboardSyncTargetsForAssessmentScope,
  type LeaderboardSyncTarget,
} from '../leaderboardSyncTargets';

describe('pickLeaderboardSyncTargetsForAssessmentScope', () => {
  const mixed: LeaderboardSyncTarget[] = [
    { metric: 'explosive_composite', score: 80 },
    { metric: 'explosive_vertical', score: 70 },
    { metric: 'strength', score: 60 },
    { metric: 'cardio', score: 55 },
  ];

  it('keeps only explosive shards for explosivePower scope', () => {
    const picked = pickLeaderboardSyncTargetsForAssessmentScope(mixed, 'explosivePower');
    expect(picked.map((t) => t.metric).sort()).toEqual([
      'explosive_composite',
      'explosive_vertical',
    ]);
  });

  it('keeps strength family for strength scope', () => {
    const strengthMix: LeaderboardSyncTarget[] = [
      { metric: 'strength', score: 10 },
      { metric: 'strength_bench', score: 11 },
      { metric: 'muscleMass', score: 12 },
    ];
    const picked = pickLeaderboardSyncTargetsForAssessmentScope(strengthMix, 'strength');
    expect(picked.map((t) => t.metric).sort()).toEqual(['strength', 'strength_bench']);
  });
});

describe('mergeLeaderboardSyncTargetsWithSupplemental', () => {
  it('returns base when supplemental is empty', () => {
    const base: LeaderboardSyncTarget[] = [{ metric: 'armSize', score: 40 }];
    expect(mergeLeaderboardSyncTargetsWithSupplemental(base, undefined)).toEqual(base);
    expect(mergeLeaderboardSyncTargetsWithSupplemental(base, [])).toEqual(base);
  });

  it('adds supplemental when base lacks the metric', () => {
    const merged = mergeLeaderboardSyncTargetsWithSupplemental(
      [],
      [{ metric: 'armSize', score: 42 }]
    );
    expect(merged).toEqual([{ metric: 'armSize', score: 42 }]);
  });

  it('supplemental overwrites same metric', () => {
    const merged = mergeLeaderboardSyncTargetsWithSupplemental(
      [{ metric: 'armSize', score: 40 }],
      [{ metric: 'armSize', score: 50 }]
    );
    expect(merged).toEqual([{ metric: 'armSize', score: 50 }]);
  });

  it('ignores non-positive supplemental scores', () => {
    const merged = mergeLeaderboardSyncTargetsWithSupplemental(
      [{ metric: 'armSize', score: 40 }],
      [{ metric: 'armSize', score: 0 }]
    );
    expect(merged).toEqual([{ metric: 'armSize', score: 40 }]);
  });
});

const completeSix = {
  strength: 87.85,
  explosivePower: 100,
  cardio: 82,
  muscleMass: 91.62,
  bodyFat: 100,
  gripStrength: 98.4,
};

describe('coupleAssessmentSyncTargetsWithOverall', () => {
  it('appends ladderScore when overall > 0 and six axes are complete', () => {
    const scoped: LeaderboardSyncTarget[] = [{ metric: 'bodyFat_ffmi', score: 88 }];
    const coupled = coupleAssessmentSyncTargetsWithOverall(scoped, 93.31, completeSix);
    expect(coupled).toEqual([
      { metric: 'bodyFat_ffmi', score: 88 },
      { metric: 'ladderScore', score: 93.31 },
    ]);
  });

  it('dedupes when scoped list already includes ladderScore', () => {
    const scoped: LeaderboardSyncTarget[] = [
      { metric: 'ladderScore', score: 90 },
      { metric: 'gripStrength', score: 98 },
    ];
    const coupled = coupleAssessmentSyncTargetsWithOverall(scoped, 93.31, completeSix);
    expect(coupled).toEqual([
      { metric: 'ladderScore', score: 93.31 },
      { metric: 'gripStrength', score: 98 },
    ]);
  });

  it('returns scoped unchanged when overall is not positive', () => {
    const scoped: LeaderboardSyncTarget[] = [{ metric: 'armSize', score: 40 }];
    expect(coupleAssessmentSyncTargetsWithOverall(scoped, 0, completeSix)).toEqual(scoped);
    expect(coupleAssessmentSyncTargetsWithOverall(scoped, NaN, completeSix)).toEqual(scoped);
  });

  it('returns scoped unchanged when six axes are incomplete', () => {
    const scoped: LeaderboardSyncTarget[] = [{ metric: 'explosive_composite', score: 90 }];
    expect(
      coupleAssessmentSyncTargetsWithOverall(scoped, 15, { explosivePower: 90 })
    ).toEqual(scoped);
    expect(coupleAssessmentSyncTargetsWithOverall(scoped, 15, {})).toEqual(scoped);
  });
});
