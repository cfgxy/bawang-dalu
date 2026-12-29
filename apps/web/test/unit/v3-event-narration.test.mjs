import assert from 'node:assert/strict';
import test from 'node:test';
import { createGame } from '@bawang-dalu/core-sim';
import { narrate } from '../../build/test/labels.js';

const state = createGame('modernized', 11, { scenarioId: 'national-campaign' });
const events = [
  { type: 'event-supply-starvation', factionId: 'faction-001', attrition: 12 },
  { type: 'event-defender-supply-consumed', amount: 20, remaining: 80 },
  { type: 'event-defender-supply-burn', amount: 15, remaining: 65 },
  { type: 'event-item-use', unitId: 'unit-attacker', item: 'medicine' },
  { type: 'event-garrison-mobilized', cityId: 'city-001', amount: 300 },
  { type: 'event-gate-defense-counter', damage: 8 },
  { type: 'event-wait-commit', unitId: 'unit-attacker' },
  { type: 'event-unit-captured', unitId: 'unit-attacker', officerId: 'officer-001' },
  { type: 'event-unit-killed', unitId: 'unit-attacker', officerId: 'officer-001' },
  { type: 'event-unit-routed', unitId: 'unit-attacker', officerId: 'officer-001' },
  { type: 'event-formation-change', factionId: 'faction-001', formation: 'fish' },
  { type: 'event-rear-delegation-set', cityId: 'city-001', policy: 'farm' },
  { type: 'event-rear-delegation-cleared', cityId: 'city-001' },
  { type: 'event-rear-delegation-skipped', cityId: 'city-001', reason: '粮草不足' },
  { type: 'event-rear-delegation-executed', cityId: 'city-001', command: 'developFarm' },
  { type: 'event-officer-died', officerId: 'officer-003', cause: 'aging', age: 64 },
  { type: 'event-storage-maintenance', cityId: 'city-001', resource: 'food', amount: 80 },
  { type: 'fire-start', tileId: '2,3' },
  { type: 'fire-spread', tileId: '3,3' },
  { type: 'fire-hit', tileId: '2,3', damage: 14, reason: 'sustain' },
  { type: 'wind-borrow', reason: 'attacker', after: { wind: 'n' } },
  { type: 'fire-quench', tileId: '2,3', reason: 'manual-douse' },
  { type: 'tile-char', tileId: '2,3' },
  { type: 'wind-shift', before: { wind: 'e' }, after: { wind: 's' } },
  { type: 'depot-blast', tileId: '2,3' },
].map((event) => ({ ...event, step: 1 }));

test('all v3 strategic, formation, and fire events have localized narration', () => {
  const output = events.map((event) => narrate(event, state));
  assert.equal(output.length, 25);
  for (const line of output) {
    assert.notEqual(line, '战局记录已更新。');
    assert.doesNotMatch(line, /event-|officer-\d+|city-\d+|faction-\d+|tactic-/);
    assert.doesNotMatch(line, /\b(?:unit|fire|wind|warehouse|supply|medicine|attrition|damage)\b/i);
  }
});
