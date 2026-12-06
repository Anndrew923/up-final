import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  calculateSixAxisOverallFromMerged,
  coupleBatchTargetsWithOverall,
  isCoreSixComplete,
} from "../ladder/overallScore.js";

describe("calculateSixAxisOverallFromMerged", () => {
  it("averages six clamped axes at 2dp", () => {
    const avg = calculateSixAxisOverallFromMerged({
      strength: 87.85,
      explosivePower: 100,
      cardio: 82,
      muscleMass: 91.62,
      bodyFat: 100,
      gripStrength: 98.4,
    });
    assert.equal(avg, 93.31);
  });
});

describe("isCoreSixComplete", () => {
  it("requires all six axes > 0", () => {
    assert.equal(isCoreSixComplete({ strength: 80, gripStrength: 70 }), false);
    assert.equal(
      isCoreSixComplete({
        strength: 80,
        explosivePower: 70,
        cardio: 65,
        muscleMass: 72,
        bodyFat: 88,
        gripStrength: 70,
      }),
      true
    );
  });
});

describe("coupleBatchTargetsWithOverall", () => {
  it("appends ladderScore only when all six axes are filled", () => {
    const out = coupleBatchTargetsWithOverall(
      [{ metric: "bodyFat_ffmi", score: 100 }],
      {
        bodyFat: 100,
        strength: 80,
        explosivePower: 80,
        cardio: 80,
        muscleMass: 80,
        gripStrength: 80,
      }
    );
    const byMetric = Object.fromEntries(out.map((t) => [t.metric, t.score]));
    assert.equal(byMetric.bodyFat_ffmi, 100);
    assert.ok(byMetric.ladderScore > 0);
  });

  it("does not append ladderScore for partial six-axis fills", () => {
    const out = coupleBatchTargetsWithOverall(
      [{ metric: "explosive_composite", score: 90 }],
      { explosivePower: 90, strength: 80 }
    );
    const byMetric = Object.fromEntries(out.map((t) => [t.metric, t.score]));
    assert.equal(byMetric.explosive_composite, 90);
    assert.equal(byMetric.ladderScore, undefined);
  });
});
