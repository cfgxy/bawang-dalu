import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, dispatchCommand, previewCommand, previewAttackForecast, resolveCombatModifiers, resolveGateDefense, hasConnectedFriendlyCity, computeNationalStrike, resolveCaptureChance, resolveZeroTroopUnits, stateDigest, previewTacticForecast } from '../dist/index.js';

function battleState({ siege = false, archer = false, gateHp = 50, defenderCount = 1 } = {}) {
  const state = createGame('modernized', 733, { scenarioId: 'national-campaign' });
  const attackerOfficer = state.officers.find((item) => item.id === 'officer-001');
  const defenderOfficer = state.officers.find((item) => item.id === 'officer-002');
  attackerOfficer.troopType = archer ? 'archer' : 'guard';
  state.phase = 'battle';
  const tiles = Array.from({ length: 63 }, (_, index) => ({ x: index % 9, y: Math.floor(index / 9), terrain: 'plain' }));
  const gates = siege ? [{ x: 4, y: 3, gateHp, maxGateHp: 50 }] : [];
  if (siege) tiles.find((tile) => tile.x === 4 && tile.y === 3).terrain = gateHp > 0 ? 'gate' : 'plain';
  const units = [
    { id: 'attacker', officerId: attackerOfficer.id, factionId: 'faction-001', x: archer ? 0 : 2, y: 3, troops: 400, woundedTroops: 0, killedTroops: 0, stamina: 100, morale: 80, acted: false, statusEffects: [], maxTroops: 400, initialTroops: 400, weaponDurability: archer ? 0 : 6, maxDurability: 6, healingItems: 2, maxHealingItems: 2, eliminated: false },
    ...(defenderCount ? [{ id: 'defender', officerId: defenderOfficer.id, factionId: 'faction-002', x: archer ? 3 : 4, y: 3, troops: 400, woundedTroops: 0, killedTroops: 0, stamina: 100, morale: 80, acted: false, statusEffects: [], maxTroops: 400, initialTroops: 400, weaponDurability: 6, maxDurability: 6, eliminated: false }] : []),
  ];
  if (siege && defenderCount) { units[1].x = gateHp > 0 ? 4 : 4; }
  state.battle = { id: 'slice1', type: siege ? 'siege' : 'expedition', scenarioId: 'national-campaign', attackerFactionId: 'faction-001', defenderFactionId: 'faction-002', activeFactionId: 'faction-001', sourceCityId: 'city-001', targetCityId: 'city-002', round: 1, turnLimit: 30, gateDefense: gateHp, attackerSupply: 100, defenderSupply: 100, attackerStarveRounds: 0, defenderStarveRounds: 0, tiles, gates, units, pendingDuel: null };
  return state;
}

test('archers retain range three through 15 attacks and forecast bounds match command previews', () => {
  let state = battleState({ archer: true }); state.battle.units[1].troops = 30000; state.battle.units[1].maxTroops = 30000;
  for (let i = 0; i < 15; i += 1) {
    state.battle.units[0].acted = false;
    const forecast = previewAttackForecast(state, 'attacker', 'defender');
    const preview = previewCommand(state, { type: 'battleAttack', attackerUnitId: 'attacker', defenderUnitId: 'defender' });
    assert.equal(forecast.valid, true, `attack ${i + 1}`);
    assert.deepEqual({ min: forecast.minDamage, max: forecast.maxDamage }, preview.damageBounds);
    const result = dispatchCommand(state, { type: 'battleAttack', attackerUnitId: 'attacker', defenderUnitId: 'defender' });
    assert.equal(result.outcome, 'applied');
    state = result.state;
  }
  assert.equal(state.battle.units[0].weaponDurability, 0);
});

test('gate attacks are rejected consistently when no defenders remain', () => {
  const state = battleState({ siege: true, defenderCount: 0 });
  const command = { type: 'battleAttack', attackerUnitId: 'attacker', defenderUnitId: 'gate:4,3' };
  assert.equal(previewAttackForecast(state, 'attacker', 'gate:4,3').valid, false);
  assert.equal(previewCommand(state, command).valid, false);
  assert.notEqual(dispatchCommand(state, command).outcome, 'applied');
});

test('combat modifiers affect strikes, counterstrikes, and forecast bounds in the same direction', () => {
  const state = battleState(); const attacker = state.battle.units[0]; const defender = state.battle.units[1];
  attacker.x = 3; defender.x = 4; const baseline = computeNationalStrike(state, state.battle, attacker, defender, 1);
  const statusCases = [
    ['disrupted', 'attack', -1], ['slowed', 'attack', -1], ['rallied', 'attack', 1], ['fortified', 'defense', -1],
  ];
  for (const [kind, side, direction] of statusCases) {
    const changed = structuredClone(state); const a = changed.battle.units[0], d = changed.battle.units[1];
    (side === 'attack' ? a : d).statusEffects = [{ kind }];
    const plan = computeNationalStrike(changed, changed.battle, a, d, 1);
    const forecast = previewAttackForecast(changed, 'attacker', 'defender');
    assert.equal(forecast.minDamage, plan.minDamage);
    assert.equal(forecast.maxDamage, plan.maxDamage);
    assert.equal(Math.sign(plan.rawDamage - baseline.rawDamage), direction, kind);
    const counterPlan = computeNationalStrike(changed, changed.battle, d, a, 1);
    const baseCounter = computeNationalStrike(state, state.battle, defender, attacker, 1);
    const expectedCounterDirection = kind === 'disrupted' ? 1 : kind === 'rallied' ? -1 : 0;
    assert.equal(Math.sign(counterPlan.rawDamage - baseCounter.rawDamage), expectedCounterDirection, `counter impact from defender status ${kind}`);
  }
  for (const kind of ['disrupted', 'slowed', 'rallied']) {
    const changed = structuredClone(state); changed.battle.units[1].statusEffects = [{ kind }];
    const counter = computeNationalStrike(changed, changed.battle, changed.battle.units[1], changed.battle.units[0], 1);
    const baselineCounter = computeNationalStrike(state, state.battle, state.battle.units[1], state.battle.units[0], 1);
    assert.equal(Math.sign(counter.rawDamage - baselineCounter.rawDamage), kind === 'rallied' ? 1 : -1, `counter attacker ${kind}`);
  }
  const fortifiedCounter = structuredClone(state); fortifiedCounter.battle.units[0].statusEffects = [{ kind: 'fortified' }];
  assert.ok(computeNationalStrike(fortifiedCounter, fortifiedCounter.battle, fortifiedCounter.battle.units[1], fortifiedCounter.battle.units[0], 1).rawDamage < computeNationalStrike(state, state.battle, defender, attacker, 1).rawDamage);
  assert.deepEqual(resolveCombatModifiers({ statusEffects: [{ kind: 'disrupted' }, { kind: 'slowed' }, { kind: 'rallied' }, { kind: 'fortified' }] }), { attack: -.15, defense: 0, movement: -1, fortified: .18 });
});

test('unbroken gate grants guard bonuses and indoor cover, all cleared after breach', () => {
  const state = battleState({ siege: true }); const battle = state.battle;
  battle.units[0].x = 3; battle.units[1].x = 4;
  const onGate = resolveGateDefense(battle, battle.units[0], battle.units[1], battle.units[1]);
  assert.equal(onGate.damageMultiplier, .7);
  battle.units[0].x = 3; battle.units[1].x = 5;
  const inside = resolveGateDefense(battle, battle.units[0], battle.units[1], battle.units[1]);
  assert.equal(inside.wallCoverMultiplier, .75);
  assert.equal(inside.protectedByGate, true);
  battle.units[0].x = 4; battle.units[0].factionId = 'faction-002'; battle.units[1].x = 5;
  assert.equal(resolveGateDefense(battle, battle.units[0], battle.units[1], battle.units[1]).attackMultiplier, 1.1);
  battle.gates[0].gateHp = 0; battle.tiles.find((tile) => tile.x === 4 && tile.y === 3).terrain = 'plain';
  battle.units[0].x = 3; battle.units[1].x = 4;
  const breached = resolveGateDefense(battle, battle.units[0], battle.units[1], battle.units[1]);
  assert.equal(breached.damageMultiplier, 1);
  assert.equal(breached.wallCoverMultiplier, 1);
  assert.equal(breached.attackMultiplier, 1);
});

test('unbroken gate gives a specific melee-block reason and execution matches preview', () => {
  const state = battleState({ siege: true });
  state.battle.gates[0].x = 3; state.battle.tiles.find((tile) => tile.x === 4 && tile.y === 3).terrain = 'plain';
  state.battle.units[0].x = 2; state.battle.units[1].x = 4;
  const command = { type: 'battleAttack', attackerUnitId: 'attacker', defenderUnitId: 'defender' };
  assert.equal(previewCommand(state, command).reason, '城门未破，近战无法越门攻击');
  assert.equal(dispatchCommand(state, command).reason, '城门未破，近战无法越门攻击');
});

test('friendly-city retreat connectivity follows owned city edges', () => {
  const state = createGame('modernized', 733, { scenarioId: 'national-campaign' });
  const owned = state.cities.filter((city) => city.factionId === state.activeFactionId);
  assert.ok(owned.length > 1);
  assert.equal(hasConnectedFriendlyCity(state, owned[0].id, state.activeFactionId), true);
  assert.equal(hasConnectedFriendlyCity(state, owned[0].id, null), false);
});


test('capture probability is bounded, varies with city connectivity, and protects non-last-city rulers', () => {
  const state = battleState(); const battle = state.battle; const unit = battle.units[0];
  const faction = state.factions.find((item) => item.id === state.activeFactionId); unit.factionId = faction.id; battle.attackerFactionId = faction.id; unit.officerId = state.officers.find((item) => item.factionId === faction.id && item.id !== faction.rulerOfficerId).id;
  const officer = state.officers.find((item) => item.id === unit.officerId);
  const owned = state.cities.filter((city) => city.factionId === faction.id);
  battle.sourceCityId = owned[0].id;
  const linked = resolveCaptureChance(state, battle, unit, 0);
  const originalEdges = owned[0].edges; const originalMapEdges = state.edges; owned[0].edges = []; state.edges = [];
  const isolated = resolveCaptureChance(state, battle, unit, 0);
  owned[0].edges = originalEdges; state.edges = originalMapEdges;
  assert.equal(isolated - linked, 23);
  assert.ok(linked >= 5 && linked <= 95);
  assert.ok(isolated >= 5 && isolated <= 95);
  faction.rulerOfficerId = officer.id;
  assert.equal(resolveCaptureChance(state, battle, unit, 0), 0);
  assert.equal(resolveCaptureChance(state, battle, unit, 0), 0);
});

test('capture rolls produce both captured and routed outcomes and log the chance', () => {
  let captured = 0; let routed = 0; let chanceLogged = false;
  for (let seed = 1; seed <= 80; seed += 1) {
    const state = battleState(); state.prng = createGame('modernized', seed, { scenarioId: 'national-campaign' }).prng;
    const faction = state.factions.find((item) => item.id === state.activeFactionId); const home = state.cities.find((item) => item.factionId === faction.id); state.battle.attackerFactionId = faction.id; state.battle.activeFactionId = faction.id; state.battle.sourceCityId = home.id; state.battle.units[0].factionId = faction.id;
    const nonRuler = state.officers.find((item) => item.factionId === faction.id && item.id !== faction.rulerOfficerId);
    state.battle.units[0].officerId = nonRuler.id; state.battle.units[0].troops = 0; state.battle.units[0].morale = 15;
    const unit = state.battle.units[0]; const events = resolveZeroTroopUnits(state);
    if (unit.fate === 'captured') { captured += 1; chanceLogged ||= events.some((event) => event.type === 'event-unit-captured' && event.captureChance >= 5 && event.captureChance <= 95); }
    if (unit.fate === 'routed') routed += 1;
  }
  assert.ok(captured > 0 && routed > 0);
  assert.equal(chanceLogged, true);
});

test('persuasion exposes bounded odds and release or dismissal is idempotent after cleanup', () => {
  const state = createGame('modernized', 734, { scenarioId: 'national-campaign' }); state.phase = 'strategic';
  const faction = state.factions.find((item) => item.id === state.activeFactionId);
  const city = state.cities.find((item) => item.factionId === faction.id && item.stationedOfficers.length < 4);
  const prisoner = state.officers.find((item) => item.factionId !== faction.id && item.status !== 'dead');
  prisoner.status = 'captured'; prisoner.captorFactionId = faction.id; prisoner.expeditionUnitId = 'stale-unit'; prisoner.cityId = null;
  const persuade = previewCommand(state, { type: 'persuadePrisoner', factionId: faction.id, officerId: prisoner.id, cityId: city.id });
  assert.equal(persuade.valid, true);
  assert.ok(persuade.successProbability >= .05 && persuade.successProbability <= .9);
  const release = { type: 'releasePrisoner', factionId: faction.id, officerId: prisoner.id };
  const first = dispatchCommand(state, release);
  assert.equal(first.outcome, 'applied');
  const after = stateDigest(first.state);
  const second = dispatchCommand(first.state, release);
  assert.notEqual(second.outcome, 'applied');
  assert.equal(stateDigest(first.state), after);
  assert.notEqual(first.state.officers.find((item) => item.id === prisoner.id).status, 'captured');
  assert.equal(first.state.officers.find((item) => item.id === prisoner.id).captorFactionId, null);
  const dismissState = createGame('modernized', 735, { scenarioId: 'national-campaign' });
  const dismissFaction = dismissState.factions.find((item) => item.id === dismissState.activeFactionId);
  const dismissPrisoner = dismissState.officers.find((item) => item.factionId !== dismissFaction.id && item.status !== 'dead');
  dismissPrisoner.status = 'captured'; dismissPrisoner.captorFactionId = dismissFaction.id; dismissPrisoner.expeditionUnitId = 'stale-unit';
  const dismiss = { type: 'dismissPrisoner', factionId: dismissFaction.id, officerId: dismissPrisoner.id };
  const dismissed = dispatchCommand(dismissState, dismiss);
  assert.equal(dismissed.outcome, 'applied');
  assert.equal(dismissed.state.officers.find((item) => item.id === dismissPrisoner.id).status, 'inactive');
  assert.equal(dismissed.state.officers.find((item) => item.id === dismissPrisoner.id).expeditionUnitId, null);
  const afterDismiss = stateDigest(dismissed.state);
  assert.notEqual(dispatchCommand(dismissed.state, dismiss).outcome, 'applied');
  assert.equal(stateDigest(dismissed.state), afterDismiss);
});


test('tactic move previews reject unreachable moveTo destinations', () => {
  const state = battleState();
  const forecast = previewTacticForecast(state, { type: 'battleUseTactic', unitId: 'attacker', tacticId: 'tactic-fire', targetPoint: { x: 3, y: 3 }, moveTo: { x: 99, y: 99 } });
  assert.equal(forecast.valid, false);
  assert.equal(forecast.reason, 'unreachable tile');
});
