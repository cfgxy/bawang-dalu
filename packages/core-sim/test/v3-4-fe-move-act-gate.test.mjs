import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createGame, dispatchCommand, previewCommand, computeReachableTiles, computeMovementPath,
  computeAttackTilesFrom, computeTacticRangeTiles, previewAttackForecast, stateDigest,
} from '../dist/index.js';

function fixture() {
  const state = createGame('modernized', 431, { scenarioId: 'national-campaign' });
  const attackerOfficer = state.officers.find((item) => item.id === 'officer-001');
  const defenderOfficer = state.officers.find((item) => item.id === 'officer-002');
  state.phase = 'battle';
  state.battle = {
    id: 'move-act', type: 'siege', scenarioId: 'national-campaign', attackerFactionId: 'faction-001', defenderFactionId: 'faction-002',
    activeFactionId: 'faction-001', sourceCityId: 'city-001', targetCityId: 'city-002', round: 1, turnLimit: 30, gateDefense: 50,
    attackerSupply: 100, defenderSupply: 100, attackerStarveRounds: 0, defenderStarveRounds: 0,
    tiles: Array.from({ length: 63 }, (_, index) => ({ x: index % 9, y: Math.floor(index / 9), terrain: 'plain' })),
    gates: [{ x: 4, y: 3, gateHp: 50, maxGateHp: 50 }],
    units: [
      { id: 'attacker', officerId: attackerOfficer.id, factionId: 'faction-001', x: 1, y: 3, troops: 400, stamina: 100, morale: 80, acted: false, statusEffects: [], maxTroops: 400, initialTroops: 400, weaponDurability: 8, maxDurability: 8, healingItems: 2 },
      { id: 'gatekeeper', officerId: defenderOfficer.id, factionId: 'faction-002', x: 4, y: 3, troops: 300, stamina: 100, morale: 80, acted: false, statusEffects: [], maxTroops: 300, initialTroops: 300, weaponDurability: 8, maxDurability: 8 },
      { id: 'defender-reserve', officerId: null, factionId: 'faction-002', x: 5, y: 3, troops: 200, stamina: 100, morale: 80, acted: false, statusEffects: [] },
      { id: 'friendly-block', officerId: null, factionId: 'faction-001', x: 2, y: 3, troops: 100, stamina: 100, morale: 80, acted: false, statusEffects: [] },
    ], pendingDuel: null,
  };
  return state;
}

test('movement paths are deterministic, permit passing allies, and optional movement precedes an action', () => {
  const state = fixture();
  const friendly = state.battle.units.find((unit) => unit.id === 'friendly-block');
  const pathA = computeMovementPath(state, 'attacker', { x: 3, y: 3 });
  const pathB = computeMovementPath(state, 'attacker', { x: 3, y: 3 });
  assert.deepEqual(pathA, pathB);
  assert.deepEqual(computeMovementPath(state, 'attacker', { x: 1, y: 3 }), [{ x: 1, y: 3 }]);
  assert.deepEqual(computeMovementPath(state, 'attacker', { x: 30, y: 30 }), []);
  assert.equal(computeReachableTiles(state, 'attacker').some((point) => point.x === friendly.x && point.y === friendly.y), false);
  assert.ok(computeReachableTiles(state, 'attacker').some((point) => point.x === 3 && point.y === 3));
  assert.ok(computeAttackTilesFrom(state, 'attacker', { x: 3, y: 3 }).length > 0);
  assert.ok(computeTacticRangeTiles(state, 'attacker', 'tactic-fire', { x: 3, y: 3 }).length > 0);

  const target = state.battle.units.find((unit) => unit.id === 'defender-reserve');
  target.x = 4; target.y = 3;
  const beforeDigest = stateDigest(state); const beforeStep = state.step; const beforeEvents = state.events.length;
  const command = { type: 'battleAttack', attackerUnitId: 'attacker', defenderUnitId: 'gatekeeper', moveTo: { x: 3, y: 3 } };
  assert.equal(previewCommand(state, command).valid, true);
  const first = dispatchCommand(state, command);
  const replay = dispatchCommand(state, command);
  assert.equal(first.outcome, 'applied');
  assert.equal(first.eventLog[0].type, 'event-move-commit');
  assert.deepEqual(first.eventLog[0], { type: 'event-move-commit', step: beforeStep + 1, unitId: 'attacker', x: 3, y: 3 });
  assert.equal(first.state.step, beforeStep + 1);
  assert.equal(first.state.events.length, beforeEvents + first.eventLog.length);
  assert.equal(stateDigest(first.state), stateDigest(replay.state));
  assert.equal(stateDigest(state), beforeDigest);
});

test('occupied live units cannot be movement destinations and invalid moves leave input untouched', () => {
  const state = fixture();
  const digest = stateDigest(state); const cursor = state.prng.cursor; const events = state.events.length;
  const invalid = { type: 'battleUseItem', unitId: 'attacker', moveTo: { x: 2, y: 3 } };
  assert.equal(previewCommand(state, invalid).valid, false);
  const result = dispatchCommand(state, invalid);
  assert.equal(result.outcome, 'invalid');
  assert.equal(result.state, state);
  assert.equal(stateDigest(state), digest);
  assert.equal(state.prng.cursor, cursor);
  assert.equal(state.events.length, events);
});

test('gate forecast distinguishes a living gatekeeper and predicts the shared unmanned-gate volley', () => {
  const state = fixture();
  state.battle.units.find((unit) => unit.id === 'attacker').x = 3;
  const guarded = previewAttackForecast(state, 'attacker', 'gate:4,3');
  assert.equal(guarded.valid, false);
  assert.equal(guarded.reason, '城门有守将驻守，须先击退守将');
  const gatekeeper = state.battle.units.find((unit) => unit.id === 'gatekeeper');
  gatekeeper.troops = 0; gatekeeper.eliminated = true;
  const forecast = previewAttackForecast(state, 'attacker', 'gate:4,3');
  assert.equal(forecast.valid, true);
  assert.equal(forecast.isGate, true);
  assert.equal(forecast.isGatekeeper, false);
  assert.equal(forecast.matchupLabel, '攻城破门');
  assert.equal(forecast.gateHp, 50);
  assert.ok(forecast.counterUnitId);
  assert.equal(forecast.canCounter, false);
  assert.equal(forecast.lethal, 'guaranteed');
  assert.equal(forecast.counterMin, 0);
  assert.equal(forecast.counterMax, 0);
  assert.deepEqual(forecast.terrainNotes, ['城门无人驻守 · 破门后可长驱直入', '邻近守军将放箭反击']);
  assert.equal(previewAttackForecast(state, 'attacker', 'gate:4,3', { x: 3, y: 3 }).valid, true);
});

test('battleWait consumes one action and produces a localized wait event', () => {
  const state = fixture();
  const result = dispatchCommand(state, { type: 'battleWait', unitId: 'attacker' });
  assert.equal(previewCommand(state, { type: 'battleWait', unitId: 'attacker' }).valid, true);
  assert.equal(result.outcome, 'applied');
  assert.equal(result.state.battle.units.find((unit) => unit.id === 'attacker').acted, true);
  assert.equal(result.eventLog[0].type, 'event-wait-commit');
  assert.equal(result.eventLog[0].unitId, 'attacker');
});
