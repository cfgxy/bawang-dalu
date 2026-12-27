import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createGame, dispatchCommand, previewCommand, computeBattleRanges, computeTacticRangeTiles,
  previewAttackForecast, getTerrainModifiers, getTroopMatchup, serializeSave, loadSave, stateDigest,
} from '../dist/index.js';

function openV3(seed = 7) {
  const state = createGame('classic', seed, { scenarioId: 'national-campaign', ruleset: 'v3-p1' });
  const factionId = state.activeFactionId;
  const source = state.cities.find((city) => city.factionId === factionId);
  const target = state.cities.find((city) => city.factionId !== factionId && source.edges.some((edgeId) => {
    const edge = state.edges.find((edge) => edge.id === edgeId);
    return edge?.from === city.id || edge?.to === city.id;
  }));
  const commander = state.officers.find((officer) => officer.status === 'stationed' && officer.cityId === source.id);
  assert.ok(source && target && commander);
  const result = dispatchCommand(state, { type: 'dispatchExpedition', factionId, sourceCityId: source.id, targetCityId: target.id, commanderId: commander.id, troops: commander.troops });
  assert.equal(result.outcome, 'applied');
  return result.state;
}

test('FE terrain and troop matchup tables expose deterministic modifiers', () => {
  assert.deepEqual(getTerrainModifiers('plain', 'mobile').atk, 1.1);
  assert.deepEqual(getTerrainModifiers('forest', 'mobile').def, .8);
  assert.deepEqual(getTerrainModifiers('water', 'naval'), { atk: 1.2, def: .8, atkMultiplier: 1.2, defMultiplier: .8, moraleBonus: 0, terrain: 'water' });
  assert.equal(getTroopMatchup('guard', 'mobile').label, '步克骑');
  assert.equal(getTroopMatchup('mobile', 'archer').atkMultiplier, 1.2);
  assert.equal(getTroopMatchup('archer', 'guard', 2).defMultiplier, 0);
});

test('v3 units initialize durability and healing inventory, and range APIs are read-only', () => {
  const state = openV3();
  const unit = state.battle.units[0];
  assert.equal(unit.maxTroops, unit.initialTroops);
  assert.equal(unit.weaponDurability, unit.maxDurability);
  assert.equal(unit.healingItems, 2);
  const before = JSON.stringify(state);
  const ranges = computeBattleRanges(state, unit.id);
  assert.ok(ranges.moveTiles.length > 0 && ranges.attackTiles.length > 0 && ranges.dangerTiles.length > 0);
  assert.ok(computeTacticRangeTiles(state, unit.id, 'tactic-fire').length > 0);
  assert.equal(JSON.stringify(state), before);
});

test('battleUseItem clamps healing and clears battle status effects', () => {
  let state = openV3();
  const unit = state.battle.units[0];
  unit.troops = Math.max(1, unit.maxTroops - 100);
  unit.stamina = 70;
  unit.statusEffects = [{ kind: 'disrupted', remainingRounds: 2 }, { kind: 'slowed', remainingRounds: 2 }];
  const result = dispatchCommand(state, { type: 'battleUseItem', unitId: unit.id, itemKind: 'medicine' });
  assert.equal(result.outcome, 'applied');
  const healed = result.state.battle.units[0];
  assert.ok(healed.troops <= healed.maxTroops);
  assert.equal(healed.healingItems, 1);
  assert.equal(healed.stamina, 90);
  assert.equal(healed.statusEffects.length, 0);
  assert.ok(result.eventLog.some((event) => event.type === 'event-item-use'));
});

test('forecast includes matchup, terrain, starvation, durability and gate fields', () => {
  const state = openV3();
  const attacker = state.battle.units.find((unit) => unit.factionId === state.battle.attackerFactionId);
  const defender = state.battle.units.find((unit) => unit.factionId !== state.battle.attackerFactionId);
  assert.ok(attacker && defender);
  defender.x = attacker.x + 1; defender.y = attacker.y;
  const forecast = previewAttackForecast(state, attacker.id, defender.id);
  assert.equal(forecast.valid, true);
  assert.equal(typeof forecast.minDamage, 'number');
  assert.equal(typeof forecast.matchupLabel, 'string');
  assert.equal(typeof forecast.attackerDurability, 'number');
  assert.equal(typeof forecast.gateSplash, 'number');
  assert.equal(previewCommand(state, { type: 'battleUseItem', unitId: attacker.id }).valid, false);
});

test('loadSave supplies optional FE fields while v2 remains isolated', () => {
  const state = openV3();
  const envelope = JSON.parse(serializeSave(state));
  for (const unit of envelope.state.battle.units) {
    delete unit.weaponDurability;
    delete unit.maxDurability;
    delete unit.healingItems;
    delete unit.maxHealingItems;
    delete unit.maxTroops;
  }
  envelope.stateDigest = stateDigest(envelope.state);
  const loaded = loadSave(JSON.stringify(envelope));
  for (const unit of loaded.battle.units) {
    assert.equal(typeof unit.weaponDurability, 'number');
    assert.equal(typeof unit.maxDurability, 'number');
    assert.equal(unit.healingItems, 2);
    assert.equal(unit.maxHealingItems, 2);
    assert.equal(typeof unit.maxTroops, 'number');
  }
  const v2 = createGame('classic', 11, { scenarioId: 'national-campaign', ruleset: 'v2' });
  assert.equal(v2.ruleset, 'v2');
});
