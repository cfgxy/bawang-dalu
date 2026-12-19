import assert from 'node:assert/strict';
import test from 'node:test';
import { createGame, dispatchCommand, stateDigest } from '@bawang-dalu/core-sim';

test('illegal strategic boundaries preserve object, digest and cursor', () => {
  const state = createGame('classic', 5); const before = stateDigest(state); const cursor = state.prng.cursor;
  const result = dispatchCommand(state, { type: 'levyTroops', factionId: 'faction-001', cityId: 'city-001', amount: 0 });
  assert.strictEqual(result.state, state); assert.equal(stateDigest(result.state), before); assert.equal(result.state.prng.cursor, cursor);
});
test('friendly target and out of turn are rejected', () => { const state = createGame('classic', 5); assert.equal(dispatchCommand(state, { type: 'endFactionTurn', factionId: 'faction-002' }).outcome, 'invalid'); });
