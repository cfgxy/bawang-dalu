import test from 'node:test';
import assert from 'node:assert/strict';
import { getFactionAiPersonality } from '../dist/index.js';

test('v3.6 historical ruler personalities are distinct and deterministic', () => {
  const ids = ['faction-001','faction-002','faction-003','faction-004','faction-005','faction-006'];
  const profiles = ids.map((id) => getFactionAiPersonality(id));
  assert.equal(new Set(profiles.map((p) => p.archetype)).size, ids.length);
  assert.deepEqual(getFactionAiPersonality('faction-001'), getFactionAiPersonality('faction-001'));
  assert.deepEqual(getFactionAiPersonality('custom-faction-007'), getFactionAiPersonality('unknown-faction'));
});

test('personalities expose the specified opening and readiness pacing', () => {
  const cao = getFactionAiPersonality('faction-001');
  const liu = getFactionAiPersonality('faction-006');
  assert.equal(cao.openingDomesticMonths, 2);
  assert.equal(liu.openingDomesticMonths, 4);
  assert.equal(cao.sourceGarrisonFloor, 450);
  assert.equal(liu.foodReserveMonths, 4);
});

test('historical rival and affinity tables are stable copies', () => {
  const cao = getFactionAiPersonality('faction-001');
  cao.historicalRivals.push('faction-999');
  cao.historicalAffinities['faction-999'] = 1;
  const again = getFactionAiPersonality('faction-001');
  assert.deepEqual(again.historicalRivals, ['faction-002']);
  assert.equal(again.historicalAffinities['faction-999'], undefined);
});
