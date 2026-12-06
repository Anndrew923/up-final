import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buildFullRadarScoresMap,
  mergePreviewRadarScoresForWrite,
  resolvePreviewRadarMetric,
} from "../ladder/preview.js";

describe("buildFullRadarScoresMap", () => {
  it("writes positive axes only and clamps to SCORE_AXIS_MAX (200)", () => {
    const map = buildFullRadarScoresMap({
      strength: 50,
      cardio: 0,
      explosivePower: 12,
      muscleMass: 80,
      bodyFat: 150,
      gripStrength: 205,
    });
    assert.equal(map.bodyFat, 150);
    assert.equal(map.gripStrength, 200);
    assert.equal(map.cardio, undefined);
    assert.equal(map.strength, 50);
    assert.equal(map.muscleMass, 80);
  });

  it("preserves existing positive axes when local merged is partial", () => {
    const map = buildFullRadarScoresMap(
      { explosivePower: 90 },
      { strength: 80, cardio: 0, gripStrength: 55 }
    );
    assert.equal(map.strength, 80);
    assert.equal(map.explosivePower, 90);
    assert.equal(map.gripStrength, 55);
    assert.equal(map.cardio, undefined);
  });
});

describe("mergePreviewRadarScoresForWrite", () => {
  it("never overwrites cloud positives with local zero", () => {
    const merged = mergePreviewRadarScoresForWrite(
      { strength: 0, explosivePower: 70 },
      { strength: 80, muscleMass: 60 }
    );
    assert.equal(merged.strength, 80);
    assert.equal(merged.explosivePower, 70);
    assert.equal(merged.muscleMass, 60);
  });
});

describe("resolvePreviewRadarMetric", () => {
  it("keeps cardio_5km specialty-only (Plan B)", () => {
    assert.equal(resolvePreviewRadarMetric("cardio"), "cardio");
    assert.equal(resolvePreviewRadarMetric("cardio_5km"), null);
    assert.equal(resolvePreviewRadarMetric("explosive_sprint"), null);
  });
});
