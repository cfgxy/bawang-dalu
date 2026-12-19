import assert from 'node:assert/strict';
import test from 'node:test';
import { createGame, dispatchCommand, previewCommand, stateDigest } from '@bawang-dalu/core-sim';

test('victory path starts with valid scenario and rejects friendly dispatch', () => {
  const state = createGame('classic', 1);
  const result = dispatchCommand(state, { type: 'dispatchExpedition', factionId: 'faction-001', sourceCityId: 'city-001', targetCityId: 'city-002', commanderId: 'officer-001' });
  assert.equal(result.outcome, 'invalid'); assert.strictEqual(result.state, state);
});
test('monthly turn handoff is deterministic', () => {
  const a = createGame('modernized', 4); const b = createGame('modernized', 4);
  assert.equal(stateDigest(a), stateDigest(b));
  assert.deepEqual(previewCommand(a, { type: 'developFarm', factionId: 'faction-001', cityId: 'city-001' }), previewCommand(b, { type: 'developFarm', factionId: 'faction-001', cityId: 'city-001' }));
});
test('modern batch is atomic on empty input', () => { const state = createGame('modernized', 3); const result = dispatchCommand(state, { type: 'batchDomestic', factionId: 'faction-001', commands: [] }); assert.equal(result.outcome, 'invalid'); assert.strictEqual(result.state, state); });
