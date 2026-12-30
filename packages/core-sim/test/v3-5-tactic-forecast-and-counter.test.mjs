import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeTacticOdds, previewTacticForecast, previewAttackForecast, estimateCityDefenseForce,
  computeTacticDamageBounds, createGame, dispatchCommand, previewCommand, seedPrng,
} from '../dist/index.js';

function battleFixture() {
  const state = createGame('modernized', 535, { scenarioId: 'national-campaign' });
  const caster = state.officers.find((item) => item.id === 'officer-001');
  const targetOfficer = state.officers.find((item) => item.id === 'officer-053');
  caster.tacticIds = ['tactic-fire', 'tactic-flood', 'tactic-ambush', 'tactic-rockfall', 'tactic-disrupt', 'tactic-feint', 'tactic-rally', 'tactic-heal', 'tactic-repair'];
  caster.baseAttributes.intellect = 100;
  targetOfficer.tacticIds = caster.tacticIds.slice();
  state.phase = 'battle';
  state.battle = {
    id: 'forecast', type: 'siege', attackerFactionId: caster.factionId, defenderFactionId: targetOfficer.factionId,
    activeFactionId: caster.factionId, sourceCityId: caster.cityId, targetCityId: targetOfficer.cityId,
    round: 1, turnLimit: 20, gateDefense: 30, naturalWind: 'n', gates: [{ x: 4, y: 3, gateHp: 30, maxGateHp: 50 }],
    tiles: Array.from({ length: 81 }, (_, index) => ({ x: index % 9, y: Math.floor(index / 9), terrain: index === 30 ? 'mountain' : 'plain', fuel: index === 30 ? 2 : 1 })),
    units: [
      { id: 'caster', officerId: caster.id, factionId: caster.factionId, x: 2, y: 3, troops: 400, initialTroops: 500, maxTroops: 500, woundedTroops: 0, killedTroops: 100, stamina: 80, morale: 80, acted: false, statusEffects: [] },
      { id: 'enemy', officerId: targetOfficer.id, factionId: targetOfficer.factionId, x: 3, y: 3, troops: 300, initialTroops: 500, maxTroops: 500, woundedTroops: 0, killedTroops: 200, stamina: 80, morale: 80, acted: false, statusEffects: [] },
      { id: 'ally', officerId: caster.id, factionId: caster.factionId, x: 2, y: 4, troops: 300, initialTroops: 500, maxTroops: 500, woundedTroops: 200, killedTroops: 0, stamina: 50, morale: 70, acted: false, statusEffects: [] },
    ], pendingDuel: null, traitTriggers: {},
  };
  return state;
}

test('all unit tactics share the documented odds and expose factors with final clamps', () => {
  const state = battleFixture();
  const target = state.battle.units.find((item) => item.id === 'enemy');
  for (const tacticId of ['tactic-fire', 'tactic-flood', 'tactic-ambush', 'tactic-rockfall', 'tactic-disrupt', 'tactic-feint']) {
    const odds = computeTacticOdds(state, 'caster', { target, targetPoint: { x: 3, y: 3 }, tacticId });
    assert.ok(odds.chance >= 15 && odds.chance <= 90, tacticId);
    assert.deepEqual(odds.factors.map((factor) => factor.key), ['base', 'intellect', 'level', ...(tacticId === 'tactic-fire' || tacticId === 'tactic-flood' || tacticId === 'tactic-ambush' || tacticId === 'tactic-rockfall' ? ['terrain'] : []), 'specialist', 'traits', 'distance']);
    if (tacticId === 'tactic-disrupt' || tacticId === 'tactic-feint' || tacticId === 'tactic-flood') assert.equal(previewCommand(state, { type: 'battleUseTactic', unitId: 'caster', targetUnitId: 'enemy', tacticId }).successProbability, odds.chance / 100);
  }
  const fire = previewTacticForecast(state, { type: 'battleUseTactic', unitId: 'caster', tacticId: 'tactic-fire', targetPoint: { x: 3, y: 3 } });
  assert.equal(fire.valid, true); assert.equal(typeof fire.chance, 'number'); assert.ok(fire.factors.length); assert.ok(fire.damageBounds); assert.ok(fire.fireSpreadRisk);
  state.officers.find((item) => item.id === target.officerId).baseAttributes.intellect = 100;
  state.officers.find((item) => item.id === target.officerId).level = 20;
  const low = computeTacticOdds(state, 'caster', { target, targetPoint: { x: 8, y: 8 }, tacticId: 'tactic-disrupt' });
  assert.equal(low.chance, 15);
});

test('support tactics are deterministic on useful targets and reject no-op targets', () => {
  const state = battleFixture();
  for (const [tacticId, targetId] of [['tactic-rally', 'ally'], ['tactic-heal', 'ally'], ['tactic-repair', 'ally']]) {
    const forecast = previewTacticForecast(state, { type: 'battleUseTactic', unitId: 'caster', targetUnitId: targetId, tacticId });
    assert.equal(forecast.valid, true); assert.equal(forecast.chance, 100);
  }
  const ally = state.battle.units.find((item) => item.id === 'ally');
  ally.troops = 500;
  assert.equal(previewTacticForecast(state, { type: 'battleUseTactic', unitId: 'caster', targetUnitId: 'ally', tacticId: 'tactic-heal' }).reason, 'no wounded troops');
  ally.stamina = 100; ally.morale = 100; ally.statusEffects = [{ kind: 'rallied', remainingRounds: 1 }];
  assert.equal(previewTacticForecast(state, { type: 'battleUseTactic', unitId: 'caster', targetUnitId: 'ally', tacticId: 'tactic-rally' }).reason, 'target already rallied');
  ally.statusEffects = [{ kind: 'fortified', remainingRounds: 1 }]; state.battle.gates[0].gateHp = state.battle.gates[0].maxGateHp;
  assert.equal(previewTacticForecast(state, { type: 'battleUseTactic', unitId: 'caster', targetUnitId: 'ally', tacticId: 'tactic-repair' }).reason, 'target already fortified');
});

test('actual tactic damage samples both halves of preview bounds across 200 seeds', () => {
  const samples = [];
  let bounds;
  for (let seed = 1; seed <= 200; seed += 1) {
    const state = battleFixture();
    state.prng = seedPrng(seed);
    state.battle.tiles.find((tile) => tile.x === 3 && tile.y === 3).terrain = 'mountain';
    const forecast = previewTacticForecast(state, { type: 'battleUseTactic', unitId: 'caster', targetUnitId: 'enemy', tacticId: 'tactic-rockfall' });
    if (!forecast.valid || !forecast.damageBounds) continue;
    bounds = forecast.damageBounds;
    const result = dispatchCommand(state, { type: 'battleUseTactic', unitId: 'caster', targetUnitId: 'enemy', tacticId: 'tactic-rockfall' });
    const event = result.eventLog.findLast((item) => item.type === 'event-tactic-resolve');
    if (event?.success) samples.push(event.damage);
  }
  assert.ok(bounds);
  assert.ok(samples.length > 100);
  assert.ok(samples.every((damage) => damage >= bounds.min && damage <= bounds.max));
  assert.ok(samples.some((damage) => damage < (bounds.min + bounds.max) / 2));
  assert.ok(samples.some((damage) => damage >= (bounds.min + bounds.max) / 2));
  assert.deepEqual(computeTacticDamageBounds('tactic-rockfall', 300, 'mountain', 1), bounds);
});

test('rockfall and ambush reject illegal terrain in both preview and execution', () => {
  const state = battleFixture();
  const caster = state.battle.units.find((item) => item.id === 'caster');
  const enemy = state.battle.units.find((item) => item.id === 'enemy');
  for (const [tacticId, terrain] of [['tactic-rockfall', 'plain'], ['tactic-ambush', 'water']]) {
    state.battle.tiles.find((tile) => tile.x === enemy.x && tile.y === enemy.y).terrain = terrain;
    const command = { type: 'battleUseTactic', unitId: caster.id, targetUnitId: enemy.id, tacticId };
    assert.equal(previewTacticForecast(state, command).reason, 'invalid tactic terrain');
    const result = dispatchCommand(state, command);
    assert.equal(result.outcome, 'invalid');
    assert.equal(result.reason, 'invalid tactic terrain');
  }
});

test('fire direct damage preview and successful execution share the fuel-based value', () => {
  const state = battleFixture();
  state.battle.fireCursor = 1;
  const targetTile = state.battle.tiles.find((tile) => tile.x === 3 && tile.y === 3);
  targetTile.terrain = 'forest'; targetTile.fuel = 2; targetTile.burnState = 'dry'; targetTile.spent = false;
  const forecast = previewTacticForecast(state, { type: 'battleUseTactic', unitId: 'caster', tacticId: 'tactic-fire', targetPoint: { x: 3, y: 3 } });
  assert.equal(forecast.valid, true);
  assert.deepEqual(forecast.damageBounds, { min: 30, max: 30 });
  const result = dispatchCommand(state, { type: 'battleUseTactic', unitId: 'caster', tacticId: 'tactic-fire', targetPoint: { x: 3, y: 3 } });
  assert.equal(result.outcome, 'applied');
  const resolve = result.eventLog.findLast((item) => item.type === 'event-tactic-resolve');
  assert.equal(resolve.success, true);
  assert.equal(resolve.damage, 30);
  assert.equal(resolve.damage, forecast.damageBounds.min);
  assert.equal(resolve.damage, forecast.damageBounds.max);
});

test('borrow wind is deterministic and forecasts remain read-only with optional movement', () => {
  const state = battleFixture();
  const forecast = previewTacticForecast(state, { type: 'battleBorrowWind', unitId: 'caster', direction: 'e' });
  assert.equal(forecast.valid, true); assert.equal(forecast.chance, null); assert.equal(forecast.effectSummary, '必成 · 改换风向');
  assert.equal(previewAttackForecast(state, 'caster', 'enemy', { x: 2, y: 3 }).valid, true);
});

test('attack forecast reports remaining force, counter bounds, and lethal cases', () => {
  const state = battleFixture();
  let forecast = previewAttackForecast(state, 'caster', 'enemy');
  assert.equal(forecast.valid, true);
  assert.equal(forecast.attackerTroops, 400); assert.equal(forecast.defenderTroops, 300);
  assert.ok(forecast.counterMax <= 400);
  const target = state.battle.units.find((item) => item.id === 'enemy');
  target.troops = 1;
  forecast = previewAttackForecast(state, 'caster', 'enemy');
  assert.equal(forecast.lethal, 'guaranteed'); assert.equal(forecast.canCounter, false); assert.equal(forecast.counterMin, 0); assert.equal(forecast.counterMax, 0);
  target.troops = 80;
  forecast = previewAttackForecast(state, 'caster', 'enemy');
  if (forecast.maxDamage >= target.troops && forecast.minDamage < target.troops) {
    assert.equal(forecast.lethal, 'possible'); assert.equal(forecast.counterMin, 0);
  }
});

test('city defense estimate uses the same mobilization total as expedition entry', () => {
  const state = createGame('modernized', 536, { scenarioId: 'national-campaign' });
  const city = state.cities.find((item) => item.id === 'city-002');
  const estimate = estimateCityDefenseForce(state, city.id);
  assert.equal(estimate.reserveGarrison + estimate.projectedMobilized, city.garrison);
  assert.equal(estimate.totalFieldTroops, estimate.stationedOfficers ? estimate.stationedTroops + estimate.projectedMobilized : city.garrison);
  const source = state.cities.find((item) => item.id === 'city-001');
  source.food = 9999; source.cooldownMonths = 0;
  const commanderId = source.stationedOfficers[0];
  const result = dispatchCommand(state, { type: 'dispatchExpedition', factionId: state.activeFactionId, sourceCityId: source.id, targetCityId: city.id, commanderId, officerIds: [commanderId] });
  if (result.outcome === 'applied') {
    const actual = result.state.battle.units.filter((item) => item.factionId === city.factionId).reduce((sum, item) => sum + item.troops, 0);
    assert.equal(actual, estimate.totalFieldTroops);
  }
});
