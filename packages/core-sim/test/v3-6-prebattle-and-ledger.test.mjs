import test from 'node:test';
import assert from 'node:assert/strict';
import { chooseNationalCommand, createGame, dispatchCommand, findConnectedFriendlyRetreatCities, settleBattle, validateStateInvariants } from '../dist/index.js';

const game = (seed = 991) => createGame('modernized', seed, { scenarioId: 'national-campaign' });


function passiveAttackState(seed) {
  const state = game(seed);
  const playerId = state.factions.find((faction) => faction.player).id;
  const edge = state.edges.find((item) => {
    const a = state.cities.find((city) => city.id === item.from), b = state.cities.find((city) => city.id === item.to);
    return a?.factionId === playerId && b?.factionId && b.factionId !== playerId || b?.factionId === playerId && a?.factionId && a.factionId !== playerId;
  });
  const a = state.cities.find((city) => city.id === edge.from), b = state.cities.find((city) => city.id === edge.to);
  const target = a.factionId === playerId ? a : b;
  const source = a.factionId === playerId ? b : a;
  state.activeFactionId = source.factionId;
  const faction = state.factions.find((item) => item.id === source.factionId);
  faction.ended = false; faction.endedTurn = false; faction.ordersUsedThisTurn = 0;
  return { state, source, target, playerId };
}
test('prebattle opens, updates without consuming orders, rejects six officers, and cancels cleanly', () => {
  const state = game();
  const source = state.cities.find((city) => city.factionId === state.activeFactionId);
  const route = state.edges.find((edge) => { const otherId = edge.from === source.id ? edge.to : edge.to === source.id ? edge.from : null; return otherId && state.cities.find((city) => city.id === otherId)?.factionId !== state.activeFactionId; });
  const target = state.cities.find((city) => city.id === (route.from === source.id ? route.to : route.from));
  const officers = state.officers.filter((officer) => officer.cityId === source.id && officer.status === 'stationed' && officer.troops > 0).slice(0, 5);
  const commander = officers[0];
  const opened = dispatchCommand(state, { type: 'openPrebattle', factionId: state.activeFactionId, sourceCityId: source.id, targetCityId: target.id, commanderId: commander.id, officerIds: [commander.id] });
  assert.equal(opened.outcome, 'applied'); assert.equal(opened.state.phase, 'prebattle');
  const beforeOrders = opened.state.factions.find((f) => f.id === state.activeFactionId).ordersUsedThisTurn;
  const sourceBefore = opened.state.cities.find((city) => city.id === source.id);
  const troopsBefore = sourceBefore.garrison + opened.state.officers.filter((o) => o.cityId === source.id && o.status === 'stationed').reduce((sum, o) => sum + o.troops, 0);
  const allocation = Object.fromEntries(officers.map((o) => [o.id, Math.min(100, o.troops)]));
  const changed = dispatchCommand(opened.state, { type: 'updatePrebattle', selectedOfficerIds: officers.map((o) => o.id), commanderId: commander.id, troopAllocations: allocation, troopTypes: { [commander.id]: 'archer' }, carriedGold: 5, supplyFood: 10, positions: Object.fromEntries(officers.map((o, i) => [o.id, ['front', 'main', 'rear', 'front', 'main'][i]])) });
  assert.equal(changed.outcome, 'applied'); assert.equal(changed.state.factions.find((f) => f.id === state.activeFactionId).ordersUsedThisTurn, beforeOrders);
  assert.equal(changed.state.officers.find((o) => o.id === commander.id).troopType, 'archer');
  const sourceAfter = changed.state.cities.find((city) => city.id === source.id);
  assert.equal(sourceAfter.garrison + changed.state.officers.filter((o) => o.cityId === source.id && o.status === 'stationed').reduce((sum, o) => sum + o.troops, 0), troopsBefore);
  assert.equal(dispatchCommand(changed.state, { type: 'updatePrebattle', selectedOfficerIds: ['a','b','c','d','e','f'] }).reason, '最多出阵 5 人');
  assert.equal(validateStateInvariants(changed.state).valid, true);
  const confirmed = dispatchCommand(changed.state, { type: 'confirmPrebattle' });
  assert.equal(confirmed.outcome, 'applied'); assert.equal(confirmed.state.phase, 'battle');
  const cancelled = dispatchCommand(changed.state, { type: 'cancelPrebattle' });
  assert.equal(cancelled.outcome, 'applied'); assert.equal(cancelled.state.phase, 'strategic'); assert.equal(cancelled.state.factions.find((f) => f.id === state.activeFactionId).ordersUsedThisTurn, beforeOrders);
  assert.equal(cancelled.state.cities.find((city) => city.id === source.id).gold, sourceBefore.gold);
});

test('national AI previews a dynamic affordable levy above one hundred troops', () => {
  const state = game(714);
  const city = state.cities.find((item) => item.factionId === state.activeFactionId);
  const officer = state.officers.find((item) => item.cityId === city.id && item.status === 'stationed' && item.stamina >= 15);
  assert.ok(city && officer);
  city.population = 120000; city.order = 100; city.garrison = 0; city.gold = 1000; city.food = 2000; city.farm = 100; city.commerce = 100; city.defense = 100;
  state.edges = [];
  for (const owned of state.cities.filter((item) => item.factionId === state.activeFactionId)) owned.garrison = 0;
  for (const stationed of state.officers.filter((item) => item.factionId === state.activeFactionId && item.status === 'stationed')) stationed.troops = stationed.troopLimit;
  officer.baseAttributes.command = 100;
  const command = chooseNationalCommand(state, state.activeFactionId, 'advanced');
  assert.equal(command.type, 'levyTroops');
  assert.ok(command.amount > 100);
  const result = dispatchCommand(state, command);
  assert.equal(result.outcome, 'applied', result.reason);
  assert.equal(result.state.cities.find((item) => item.id === city.id).garrison, command.amount);
});

test('friendly retreat BFS traverses connected friendly cities and stops at enemy cities', () => {
  const state = game();
  const factionId = state.activeFactionId;
  const owned = state.cities.filter((city) => city.factionId === factionId);
  const origin = owned[0];
  const result = findConnectedFriendlyRetreatCities(state, factionId, origin.id);
  assert.ok(result.every((id) => state.cities.find((city) => city.id === id)?.factionId === factionId));
  assert.ok(!result.includes(origin.id));
  assert.deepEqual(result, [...result].sort((a, b) => a.localeCompare(b)).sort());
});

function siegeState(seed = 713) {
  const state = game(seed);
  const source = state.cities.find((city) => city.factionId === state.activeFactionId);
  const edge = state.edges.filter((item) => (item.from === source.id || item.to === source.id)
    && state.cities.find((city) => city.id === (item.from === source.id ? item.to : item.from))?.factionId
      && state.cities.find((city) => city.id === (item.from === source.id ? item.to : item.from))?.factionId !== state.activeFactionId)
    .sort((a, b) => {
      const aId = a.from === source.id ? a.to : a.from, bId = b.from === source.id ? b.to : b.from;
      return state.officers.filter((officer) => officer.status === 'stationed' && officer.cityId === bId).length
        - state.officers.filter((officer) => officer.status === 'stationed' && officer.cityId === aId).length;
    })[0];
  const targetId = edge.from === source.id ? edge.to : edge.from;
  const target = state.cities.find((city) => city.id === targetId);
  target.defense = 20;
  const commander = state.officers.find((officer) => officer.cityId === source.id && officer.status === 'stationed' && officer.troops > 0);
  const opened = dispatchCommand(state, { type: 'openPrebattle', factionId: state.activeFactionId, sourceCityId: source.id, targetCityId: target.id, commanderId: commander.id, officerIds: [commander.id], supplyFood: 50 });
  assert.equal(opened.outcome, 'applied');
  const configured = dispatchCommand(opened.state, { type: 'updatePrebattle', carriedGold: 20, supplyFood: 50 });
  const started = dispatchCommand(configured.state, { type: 'confirmPrebattle' });
  assert.equal(started.outcome, 'applied');
  return { state: started.state, source, target };
}

function assertConserved(ledger, label) {
  assert.equal(ledger.conserved, true, JSON.stringify(ledger));
  for (const resource of ['troops', 'gold', 'food']) {
    assert.equal(ledger.postWinner[resource] + ledger.postLoserRetreated[resource] + ledger.escapeLoss[resource] + ledger.inBattleConsumed[resource], ledger.preTotal[resource], resource);
  }
  if (process.env.SLICE4B_LEDGER_REPORT) console.log(`LEDGER ${label} ${JSON.stringify({ preTotal: ledger.preTotal, postWinner: ledger.postWinner, postLoserRetreated: ledger.postLoserRetreated, escapeLoss: ledger.escapeLoss, inBattleConsumed: ledger.inBattleConsumed })}`);
}

function casualty(unit, wounded, killed = 0) {
  unit.woundedTroops = wounded;
  unit.killedTroops = killed;
  unit.troops = Math.max(0, unit.initialTroops - wounded - killed);
  unit.eliminated = unit.troops === 0;
}

test('siege attacker victory restores winner wounds and transfers vault/garrison and captured wounds once', () => {
  const { state } = siegeState();
  const attacker = state.battle.units.find((unit) => unit.factionId === state.battle.attackerFactionId);
  const defender = state.battle.units.find((unit) => unit.factionId === state.battle.defenderFactionId && unit.officerId);
  casualty(attacker, 12, 3); casualty(defender, 5, defender.initialTroops - 5); defender.fate = 'captured'; defender.eliminated = true; defender.troops = 0;
  const settled = settleBattle(state, true);
  const ledger = settled.events.find((item) => item.type === 'event-battle-settled').ledger;
  assertConserved(ledger, 'attacker-victory');
  assert.equal(ledger.winnerRecoveredWounded.troops, 12);
  assert.equal(ledger.spoils.troops >= 19 + 5, true);
  assert.equal(ledger.postWinner.gold, ledger.preTotal.gold);
  assert.equal(settled.officers.find((officer) => officer.id === attacker.officerId).troops, attacker.troops + 12);
});

test('siege defender victory restores defender wounds and records attacker carried losses', () => {
  const { state } = siegeState(714);
  const attacker = state.battle.units.find((unit) => unit.factionId === state.battle.attackerFactionId);
  const defender = state.battle.units.find((unit) => unit.factionId === state.battle.defenderFactionId && unit.officerId);
  casualty(attacker, 9, 2);
  const officer = state.officers.find((item) => item.id === defender.officerId);
  const levelBonus = officer.level <= 5 ? officer.level * 80 : 400 + (officer.level - 5) * 40;
  const cap = Math.floor(200 + 6 * officer.baseAttributes.command + levelBonus);
  const oldInitial = defender.initialTroops, newInitial = cap + 54;
  defender.initialTroops = newInitial; defender.maxTroops = newInitial; defender.troops = cap + 37; defender.woundedTroops = 13; defender.killedTroops = 4;
  state.battle.economyLedger.preTotal.troops += newInitial - oldInitial;
  state.battle.economyLedger.cityVault.troops += newInitial - oldInitial;
  const targetGarrison = state.cities.find((city) => city.id === state.battle.targetCityId).garrison;
  const settled = settleBattle(state, false);
  const ledger = settled.events.find((item) => item.type === 'event-battle-settled').ledger;
  assertConserved(ledger, 'defender-victory');
  assert.equal(ledger.winnerRecoveredWounded.troops, 13);
  assert.equal(ledger.escapeLoss.troops >= 9, true);
  assert.equal(ledger.escapeLoss.gold, 20);
  assert.equal(ledger.escapeLoss.food, 50);
  assert.equal(settled.officers.find((item) => item.id === defender.officerId).troops, cap);
  assert.equal(settled.cities.find((city) => city.id === state.battle.targetCityId).garrison, targetGarrison + 50);
});

test('prebattle retreat closes a no-loss ledger and isolated retreat is refused', () => {
  const { state, source, target } = passiveAttackState(715);
  const route = state.edges.find((edge) => edge.from === source.id && edge.to === target.id || edge.to === source.id && edge.from === target.id);
  const defender = state.officers.find((officer) => officer.cityId === target.id && officer.factionId === target.factionId && officer.status === 'stationed');
  assert.ok(defender);
  defender.troops = Math.max(80, defender.troops);
  const zeroTroopDefender = structuredClone(defender);
  zeroTroopDefender.id = 'zero-troop-stationed-defender';
  zeroTroopDefender.troops = 0;
  state.officers.push(zeroTroopDefender);
  target.stationedOfficers.push(zeroTroopDefender.id);
  const commander = state.officers.find((officer) => officer.cityId === source.id && officer.status === 'stationed' && officer.troops > 0);
  const opened = dispatchCommand(state, { type: 'openPrebattle', factionId: state.activeFactionId, sourceCityId: source.id, targetCityId: target.id, commanderId: commander.id, officerIds: [commander.id] });
  assert.equal(opened.state.prebattle.mode, 'defense');
  const retreatCityId = opened.state.prebattle.retreatCandidates[0];
  const sourceBefore = opened.state.cities.find((city) => city.id === source.id);
  const targetBefore = opened.state.cities.find((city) => city.id === target.id);
  const retreatBefore = opened.state.cities.find((city) => city.id === retreatCityId);
  const liveGarrisonTroops = opened.state.officers.filter((officer) => officer.cityId === target.id && officer.factionId === target.factionId && officer.status === 'stationed').reduce((sum, officer) => sum + officer.troops, 0);
  const retreat = dispatchCommand(opened.state, { type: 'retreatPrebattle', targetCityId: retreatCityId });
  const ledger = retreat.eventLog.find((item) => item.type === 'event-battle-settled').ledger;
  assertConserved(ledger, 'prebattle-retreat');
  assert.equal(retreat.outcome, 'applied');
  assert.equal(retreat.state.phase, 'strategic');
  for (const officer of [defender, zeroTroopDefender]) {
    const migrated = retreat.state.officers.find((item) => item.id === officer.id);
    assert.equal(migrated.cityId, retreatCityId);
    assert.equal(retreat.state.cities.find((city) => city.id === target.id).stationedOfficers.includes(officer.id), false);
    assert.equal(retreat.state.cities.find((city) => city.id === retreatCityId).stationedOfficers.includes(officer.id), true);
  }
  assert.equal(retreat.state.cities.find((item) => item.id === opened.state.prebattle.targetCityId).factionId, opened.state.prebattle.attackerFactionId);
  assert.deepEqual(['gold', 'food', 'garrison'].map((key) => retreat.state.cities.find((city) => city.id === retreatCityId)[key]), ['gold', 'food', 'garrison'].map((key) => retreatBefore[key]));
  assert.deepEqual(['gold', 'food', 'garrison'].map((key) => retreat.state.cities.find((city) => city.id === target.id)[key]), ['gold', 'food', 'garrison'].map((key) => targetBefore[key]));
  assert.deepEqual(['gold', 'food', 'garrison'].map((key) => retreat.state.cities.find((city) => city.id === source.id)[key]), ['gold', 'food', 'garrison'].map((key) => sourceBefore[key]));
  assert.equal(ledger.postLoserRetreated.troops, liveGarrisonTroops);
  assert.ok(ledger.postLoserRetreated.troops > 0);
  assert.equal(ledger.postWinner.gold, sourceBefore.gold + targetBefore.gold);
  assert.equal(ledger.postWinner.food, sourceBefore.food + targetBefore.food);
  assert.equal(ledger.conserved, true);
  target.edges = [];
  for (const edge of state.edges.filter((item) => item.from === target.id || item.to === target.id)) {
    const other = edge.from === target.id ? edge.to : edge.from;
    const city = state.cities.find((item) => item.id === other);
    if (city?.factionId === target.factionId) city.edges = city.edges.filter((id) => id !== edge.id);
  }
  target.edges = [];
  const isolated = dispatchCommand(state, { type: 'openPrebattle', factionId: state.activeFactionId, sourceCityId: source.id, targetCityId: target.id, commanderId: commander.id, officerIds: [commander.id] });
  assert.equal(dispatchCommand(isolated.state, { type: 'retreatPrebattle' }).reason, '孤城无连通己方城池可撤退');
  assert.ok(route);
});

test('battle retreat and isolated surrender settle with exact ledgers', () => {
  const { state } = siegeState(716);
  const retreat = dispatchCommand(state, { type: 'battleRetreat', targetCityId: state.battle.sourceCityId });
  assert.equal(retreat.outcome, 'applied');
  assertConserved(retreat.state.events.find((item) => item.type === 'event-battle-settled').ledger, 'battle-retreat');
  const isolatedBattle = siegeState(719).state;
  for (const city of isolatedBattle.cities) if (city.id !== isolatedBattle.battle.targetCityId
    && city.factionId === isolatedBattle.battle.defenderFactionId) city.factionId = null;
  isolatedBattle.battle.activeFactionId = isolatedBattle.battle.defenderFactionId;
  assert.equal(dispatchCommand(isolatedBattle, { type: 'battleRetreat' }).reason, 'no retreat route');
  const { state: surrenderState, source, target } = passiveAttackState(717);
  const surrenderRoute = surrenderState.edges.find((edge) => edge.from === source.id && edge.to === target.id || edge.to === source.id && edge.from === target.id);
  const surrenderedOfficer = surrenderState.officers.find((officer) => officer.cityId === target.id && officer.factionId === target.factionId && officer.status === 'stationed');
  assert.ok(surrenderedOfficer);
  surrenderedOfficer.troops = 0;
  target.stationedOfficers = [...new Set([...target.stationedOfficers, surrenderedOfficer.id])];
  const commander = surrenderState.officers.find((officer) => officer.cityId === source.id && officer.status === 'stationed' && officer.troops > 0);
  for (const edge of surrenderState.edges.filter((item) => item.from === target.id || item.to === target.id)) {
    const other = edge.from === target.id ? edge.to : edge.from;
    const city = surrenderState.cities.find((item) => item.id === other);
    if (city?.factionId === target.factionId) city.edges = city.edges.filter((id) => id !== edge.id);
  }
  target.edges = [];
  const opened = dispatchCommand(surrenderState, { type: 'openPrebattle', factionId: surrenderState.activeFactionId, sourceCityId: source.id, targetCityId: target.id, commanderId: commander.id, officerIds: [commander.id] });
  assert.equal(opened.state.prebattle.mode, 'defense');
  assert.equal(opened.state.prebattle.isIsolatedCity, true);
  const surrendered = dispatchCommand(opened.state, { type: 'surrenderPrebattle' });
  assert.equal(surrendered.state.phase, 'strategic');
  assert.equal(surrendered.state.cities.find((city) => city.id === target.id).factionId, surrenderState.activeFactionId);
  assert.deepEqual(['gold', 'food', 'garrison'].map((key) => surrendered.state.cities.find((city) => city.id === target.id)[key]), ['gold', 'food', 'garrison'].map((key) => target[key]));
  const captured = surrendered.state.officers.find((item) => item.id === surrenderedOfficer.id);
  assert.equal(captured.status, 'captured');
  assert.equal(captured.captorFactionId, surrenderState.activeFactionId);
  assert.equal(captured.cityId, null);
  assertConserved(surrendered.eventLog.find((item) => item.type === 'event-battle-settled').ledger, 'surrender');
});

test('reserve wave retains attacker wounds, excludes defeated defenders, then settles cumulative ledger', () => {
  const { state } = siegeState(718);
  const target = state.cities.find((city) => city.id === state.battle.targetCityId);
  const factionOfficers = state.officers.filter((officer) => officer.factionId === target.factionId && officer.status === 'stationed' && officer.troops > 0);
  for (const officer of factionOfficers) if (officer.cityId !== target.id) {
    state.cities.find((city) => city.id === officer.cityId).stationedOfficers = state.cities.find((city) => city.id === officer.cityId).stationedOfficers.filter((id) => id !== officer.id);
    officer.cityId = target.id; target.stationedOfficers.push(officer.id);
  }
  const template = factionOfficers[0] ?? state.officers.find((officer) => officer.factionId === target.factionId);
  while (target.stationedOfficers.length < 6) {
    const officer = structuredClone(template);
    officer.id = `reserve-test-${target.stationedOfficers.length}`; officer.name = `Reserve ${target.stationedOfficers.length}`;
    officer.cityId = target.id; officer.expeditionUnitId = null; officer.captorFactionId = null; officer.status = 'stationed';
    officer.troops = Math.min(100, officer.troopLimit); officer.equipmentIds = [];
    state.officers.push(officer); target.stationedOfficers.push(officer.id);
  }
  assert.ok(target.stationedOfficers.length > 5);
  const attacker = state.battle.units.find((unit) => unit.factionId === state.battle.attackerFactionId);
  casualty(attacker, 17, 2);
  const firstWaveIds = state.battle.units.filter((unit) => unit.factionId === state.battle.defenderFactionId && unit.officerId).map((unit) => unit.officerId);
  for (const unit of state.battle.units.filter((item) => item.factionId === state.battle.defenderFactionId)) {
    unit.woundedTroops = 3; unit.killedTroops = unit.initialTroops - 3; unit.troops = 0; unit.eliminated = true; unit.fate = 'routed';
  }
  const waved = dispatchCommand(state, { type: 'battleWait', unitId: attacker.id });
  assert.equal(waved.state.phase, 'prebattle');
  assert.equal(waved.state.prebattle.mode, 'wave');
  const tamperedWave = structuredClone(waved.state);
  const snapshotUnit = tamperedWave.prebattle.priorBattleSnapshot.units[0];
  snapshotUnit.factionId = snapshotUnit.factionId === tamperedWave.prebattle.attackerFactionId
    ? tamperedWave.prebattle.defenderFactionId : tamperedWave.prebattle.attackerFactionId;
  assert.equal(validateStateInvariants(tamperedWave).valid, false);
  assert.ok(firstWaveIds.every((id) => waved.state.prebattle.excludedOfficerIds.includes(id)));
  const confirming = dispatchCommand(waved.state, { type: 'confirmPrebattle' });
  const carriedAttacker = confirming.state.battle.units.find((unit) => unit.id === attacker.id);
  assert.equal(carriedAttacker.woundedTroops, 17);
  const final = settleBattle(confirming.state, true);
  assertConserved(final.events.find((item) => item.type === 'event-battle-settled').ledger, 'multi-wave');
});
