import assert from 'node:assert/strict';
import test from 'node:test';
import { createGame, dispatchCommand, computeReachableTiles } from '@bawang-dalu/core-sim';

test('battle entry creates a field battle for neutral city', () => {
  const state = createGame('classic', 2); const result = dispatchCommand(state, { type: 'dispatchExpedition', factionId: 'faction-001', sourceCityId: 'city-002', targetCityId: 'city-003', commanderId: 'officer-003', troops: 50 });
  assert.equal(result.outcome, 'applied'); assert.equal(result.state.battle?.type, 'field'); assert.ok(computeReachableTiles(result.state, 'unit-attacker').length > 0);
});
test('pending duel blocks movement', () => { const state = createGame('classic', 2); const entry = dispatchCommand(state, { type: 'dispatchExpedition', factionId: 'faction-001', sourceCityId: 'city-002', targetCityId: 'city-003', commanderId: 'officer-003', troops: 50 }).state; const duel = dispatchCommand(entry, { type: 'battleChallengeDuel', challengerUnitId: 'unit-attacker', challengedUnitId: 'unit-neutral' }); assert.equal(duel.outcome, 'invalid'); });
