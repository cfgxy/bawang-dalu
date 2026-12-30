import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyBattleLoss,
  createGame,
  dispatchCommand,
  normalizeBattleUnitCasualties,
  previewCommand,
  previewTacticForecast,
  validateStateInvariants,
} from '../dist/index.js';

function openBattle(seed = 901) {
  const state = createGame('classic', seed, { scenarioId: 'national-campaign' });
  const factionId = state.activeFactionId;
  const source = state.cities.find((city) => city.factionId === factionId);
  const target = state.cities.find((city) => city.factionId !== factionId && source.edges.some((edgeId) => {
    const edge = state.edges.find((edgeItem) => edgeItem.id === edgeId);
    return edge?.from === city.id || edge?.to === city.id;
  }));
  const commander = state.officers.find((officer) => officer.status === 'stationed' && officer.cityId === source.id);
  assert.ok(source && target && commander);
  const result = dispatchCommand(state, {
    type: 'dispatchExpedition', factionId, sourceCityId: source.id, targetCityId: target.id,
    commanderId: commander.id, troops: commander.troops,
  });
  assert.equal(result.outcome, 'applied');
  return result.state;
}

test('all casualty causes preserve the deterministic wounded/killed split', () => {
  const cases = [
    ['gate volley', 'combat', 25, 10, 15],
    ['normal attack', 'combat', 25, 10, 15],
    ['counter attack', 'combat', 25, 10, 15],
    ['tactic damage', 'combat', 25, 10, 15],
    ['duel loss', 'combat', 25, 10, 15],
    ['defeat retreat', 'attrition', 25, 10, 15],
    ['battle retreat', 'attrition', 15, 6, 9],
    ['fire direct', 'fire', 25, 6, 19],
    ['fire spread/burn', 'fire', 25, 6, 19],
    ['starvation', 'attrition', 25, 10, 15],
  ];
  for (const [label, cause, requested, wounded, killed] of cases) {
    const unit = { troops: 100, woundedTroops: 0, killedTroops: 0 };
    const actual = applyBattleLoss(unit, requested, cause);
    assert.equal(actual, requested, label);
    assert.equal(unit.woundedTroops, wounded, label);
    assert.equal(unit.killedTroops, killed, label);
    assert.equal(unit.woundedTroops + unit.killedTroops, actual, label);
  }
});

test('medicine only recovers wounded and never killed troops', () => {
  const state = openBattle();
  const unit = state.battle.units[0];
  unit.troops = 100; unit.woundedTroops = 100; unit.killedTroops = 50;
  unit.acted = false; unit.stamina = 70;
  const first = dispatchCommand(state, { type: 'battleUseItem', unitId: unit.id, itemKind: 'medicine' });
  assert.equal(first.outcome, 'applied');
  const healed = first.state.battle.units[0];
  assert.equal(healed.killedTroops, 50);
  assert.equal(healed.troops + healed.woundedTroops + healed.killedTroops, healed.initialTroops);
  healed.acted = false;
  const second = dispatchCommand(first.state, { type: 'battleUseItem', unitId: healed.id, itemKind: 'medicine' });
  assert.equal(second.outcome, 'applied');
  const twice = second.state.battle.units[0];
  assert.equal(twice.killedTroops, 50);
  assert.ok(twice.troops < twice.initialTroops);
  assert.equal(twice.healingItems, 0);
});

test('medicine and tactic-heal reject units with no wounded or eliminated units without consuming action', () => {
  const state = openBattle();
  const unit = state.battle.units[0];
  unit.woundedTroops = 0; unit.killedTroops = 10; unit.troops = unit.initialTroops - 10; unit.acted = false;
  const beforeItems = unit.healingItems;
  const item = dispatchCommand(state, { type: 'battleUseItem', unitId: unit.id, itemKind: 'medicine' });
  assert.equal(item.outcome, 'invalid');
  assert.equal(item.reason, 'no wounded troops');
  assert.equal(item.state.battle.units[0].healingItems, beforeItems);
  assert.equal(item.state.battle.units[0].acted, false);

  const officer = state.officers.find((entry) => entry.id === unit.officerId);
  officer.tacticIds = [...new Set([...officer.tacticIds, 'tactic-heal'])]; officer.baseAttributes.intellect = 100;
  const target = state.battle.units.find((entry) => entry.id !== unit.id);
  target.factionId = unit.factionId; target.x = unit.x + 1; target.y = unit.y;
  target.woundedTroops = 0; target.killedTroops = 10; target.troops = target.initialTroops - 10; target.acted = false;
  const tactic = dispatchCommand(state, { type: 'battleUseTactic', unitId: unit.id, targetUnitId: target.id, tacticId: 'tactic-heal' });
  assert.equal(tactic.outcome, 'invalid');
  assert.equal(tactic.reason, 'no wounded troops');
  assert.equal(tactic.state.battle.units.find((entry) => entry.id === unit.id).acted, false);

  target.eliminated = true; target.troops = 0; target.woundedTroops = 50;
  const revive = dispatchCommand(state, { type: 'battleUseTactic', unitId: unit.id, targetUnitId: target.id, tacticId: 'tactic-heal' });
  assert.equal(revive.outcome, 'invalid');
  assert.equal(revive.reason, 'no wounded troops');
});

test('casualty conservation invariants reject tampered ledgers', () => {
  for (const mutate of [
    (unit) => { unit.troops += 1; },
    (unit) => { unit.woundedTroops = -1; },
    (unit) => { unit.killedTroops = -1; },
    (unit) => { unit.woundedTroops = unit.maxTroops - unit.troops + 1; },
  ]) {
    const state = openBattle();
    mutate(state.battle.units[0]);
    assert.equal(validateStateInvariants(state).valid, false);
  }
});

test('legacy battle units migrate missing casualty fields in memory', () => {
  const state = openBattle();
  const unit = state.battle.units[0];
  unit.troops = unit.initialTroops - 37;
  delete unit.woundedTroops;
  delete unit.killedTroops;
  normalizeBattleUnitCasualties(state);
  assert.equal(unit.woundedTroops, 0);
  assert.equal(unit.killedTroops, 37);
});

test('legacy units with missing casualty fields never produce NaN or recover killed deficits', () => {
  const state = openBattle();
  const caster = state.battle.units[0];
  const target = state.battle.units[1];
  const officer = state.officers.find((entry) => entry.id === caster.officerId);
  officer.tacticIds = [...new Set([...officer.tacticIds, 'tactic-heal'])];
  officer.baseAttributes.intellect = 100;
  caster.acted = false;
  target.factionId = caster.factionId;
  target.x = caster.x + 1;
  target.y = caster.y;
  target.troops = target.initialTroops - 30;
  delete target.woundedTroops;
  delete target.killedTroops;
  const forecast = previewTacticForecast(state, { type: 'battleUseTactic', unitId: caster.id, targetUnitId: target.id, tacticId: 'tactic-heal' });
  assert.equal(forecast.valid, false);
  assert.equal(forecast.reason, 'no wounded troops');
  assert.equal(Number.isNaN(forecast.recoverableWounded ?? 0), false);
  const item = previewCommand(state, { type: 'battleUseItem', unitId: target.id, itemKind: 'medicine' });
  assert.equal(item.valid, false);
  assert.equal(item.reason, 'no wounded troops');
  const tactic = dispatchCommand(state, { type: 'battleUseTactic', unitId: caster.id, targetUnitId: target.id, tacticId: 'tactic-heal' });
  assert.equal(tactic.outcome, 'invalid');
  assert.equal(tactic.reason, 'no wounded troops');
  assert.equal(Number.isNaN(tactic.state.battle.units.find((unit) => unit.id === target.id).troops), false);
});

test('corrupt NaN troop counts are normalized in heal previews and dispatch', () => {
  const state = openBattle();
  const caster = state.battle.units[0];
  const target = state.battle.units[1];
  const officer = state.officers.find((entry) => entry.id === caster.officerId);
  officer.tacticIds = [...new Set([...officer.tacticIds, 'tactic-heal'])];
  officer.baseAttributes.intellect = 100;
  caster.acted = false;
  target.factionId = caster.factionId;
  target.x = caster.x + 1;
  target.y = caster.y;
  target.troops = Number.NaN;
  target.woundedTroops = 5;
  target.killedTroops = 0;
  const forecast = previewTacticForecast(state, { type: 'battleUseTactic', unitId: caster.id, targetUnitId: target.id, tacticId: 'tactic-heal' });
  assert.equal(forecast.valid, false);
  assert.ok(Number.isFinite(forecast.recoverableWounded ?? 0));
  const item = previewCommand(state, { type: 'battleUseItem', unitId: target.id, itemKind: 'medicine' });
  assert.equal(item.valid, false);
  assert.equal(item.reason, 'no wounded troops');
  const tactic = dispatchCommand(state, { type: 'battleUseTactic', unitId: caster.id, targetUnitId: target.id, tacticId: 'tactic-heal' });
  assert.equal(tactic.outcome, 'invalid');
  assert.ok(tactic.state.battle.units.every((unit) => Number.isFinite(unit.troops)));
});
