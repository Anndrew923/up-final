import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { KNOWN_LEADERBOARD_SHARD_IDS, type LeaderboardShardId } from '../ladderShards';
import { resolvePreviewRadarMetric } from '../leaderboardPreviewContract';

/**
 * WHY: Client Plan B maps specialty shards → null; Functions must never promote
 * `cardio_5km` / sprint / per-lift into six-axis preview buckets.
 */
describe('resolvePreviewRadarMetric parity (client vs functions)', () => {
  it('matches functions/ladder/preview.js switch outcomes for every known shard', () => {
    const previewPath = resolve(process.cwd(), 'functions/ladder/preview.js');
    const source = readFileSync(previewPath, 'utf8');

    // Extract the switch body and evaluate mirror via a tiny Function for parity checks.
    const switchMatch = source.match(
      /export function resolvePreviewRadarMetric\(metric\) \{\s*switch \(metric\) \{([\s\S]*?)\n\s*\}/
    );
    expect(switchMatch, 'Could not parse functions resolvePreviewRadarMetric').not.toBeNull();

    const serverFn = new Function(
      'metric',
      `switch (metric) {${switchMatch![1]}\n}`
    ) as (metric: string) => string | null;

    for (const id of KNOWN_LEADERBOARD_SHARD_IDS) {
      expect(serverFn(id)).toBe(resolvePreviewRadarMetric(id as LeaderboardShardId));
    }
  });

  it('keeps cardio_5km specialty-only on both sides', () => {
    expect(resolvePreviewRadarMetric('cardio_5km')).toBeNull();
  });
});
