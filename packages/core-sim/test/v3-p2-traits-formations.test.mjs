import test from 'node:test';
import assert from 'node:assert/strict';
import {
  activeFormation, computeNationalStrike, createGame, dispatchCommand, formationAttackBonus, formationProfiles,
  loadSave, nationalTacticChance, previewCommand, officerTraitIds, serializeSave, traitIdForOfficer, validateStateInvariants,
} from '../dist/index.js';

const allTactics = ['tactic-fire', 'tactic-flood', 'tactic-ambush', 'tactic-disrupt', 'tactic-feint', 'tactic-rally', 'tactic-heal', 'tactic-repair'];

function nationalBattle({
  attackerIds = ['officer-001', 'officer-002'], defenderIds = ['officer-011', 'officer-012'],
  ruleset = 'v3-p2', formation = 'fish', targetDefense = 0, morale = {}, troopTypes = {}, seed = 312,
} = {}) {
  const state = createGame('modernized', seed, { scenarioId: 'national-campaign', ruleset });
  const source = state.cities.find((city) => city.id === 'city-001');
  const target = state.cities.find((city) => city.id === 'city-022');
  const touched = new Set([...source.stationedOfficers, ...target.stationedOfficers]);
  for (const id of touched) if (!attackerIds.includes(id) && !defenderIds.includes(id)) {
    const officer = state.officers.find((item) => item.id === id); officer.status = 'inactive'; officer.cityId = null; officer.expeditionUnitId = null; officer.factionId = null;
  }
  source.stationedOfficers = []; target.stationedOfficers = [];
  source.food = 9999; source.cooldownMonths = 0; target.defense = targetDefense;
  state.factions.find((faction) => faction.id === 'faction-001').rulerOfficerId = attackerIds[0];
  state.factions.find((faction) => faction.id === 'faction-006').rulerOfficerId = defenderIds[0];
  for (const [ids, factionId, city] of [[attackerIds, 'faction-001', source], [defenderIds, 'faction-006', target]]) {
    for (const id of ids) {
      const officer = state.officers.find((item) => item.id === id);
      officer.status = 'stationed'; officer.cityId = city.id; officer.expeditionUnitId = null;
      officer.factionId = factionId; officer.troops = 500; officer.stamina = 100; officer.morale = morale[id] ?? 80;
      if (troopTypes[id]) officer.troopType = troopTypes[id];
      officer.tacticIds = allTactics.slice();
      if (!city.stationedOfficers.includes(id)) city.stationedOfficers.push(id);
    }
  }
  state.factions.find((faction) => faction.id === 'faction-001').commandsRemaining = 4;
  const result = dispatchCommand(state, {
    type: 'dispatchExpedition', factionId: 'faction-001', sourceCityId: source.id, targetCityId: target.id,
    commanderId: attackerIds[0], officerIds: attackerIds, formation,
  });
  assert.equal(result.outcome, 'applied', result.reason);
  return result.state;
}

function battleUnit(state, officerId) { return state.battle.units.find((unit) => unit.officerId === officerId); }
function place(state, officerId, x, y) { const unit = battleUnit(state, officerId); unit.x = x; unit.y = y; return unit; }
function endBattleRound(state) {
  const first = dispatchCommand(state, { type: 'battleEndTurn' });
  assert.equal(first.outcome, 'applied', first.reason);
  const second = dispatchCommand(first.state, { type: 'battleEndTurn' });
  assert.equal(second.outcome, 'applied', second.reason);
  return second.state;
}
function hasTrigger(state, officerId, trait) { return state.battle.traitTriggers?.[officerId]?.includes(trait) ?? false; }

test('96 historical officers have stable id-bound trait assignments', () => {
  assert.equal(Object.keys(officerTraitIds).length, 96);
  assert.equal(new Set(Object.entries(officerTraitIds).map(([id, trait]) => `${id}:${trait}`)).size, 96);
  for (let index = 1; index <= 96; index += 1) {
    const id = `officer-${String(index).padStart(3, '0')}`;
    assert.ok(traitIdForOfficer(id), id);
  }
  assert.equal(traitIdForOfficer('officer-001'), 'order');
  assert.equal(traitIdForOfficer('officer-096'), 'rejuvenate');
});
test('changing troop type preserves the officer-bound trait', () => {
  let state = createGame('modernized', 313, { scenarioId: 'national-campaign', ruleset: 'v3-p2' });
  const officer = state.officers.find((item) => item.status === 'stationed' && item.factionId === state.activeFactionId);
  const before = traitIdForOfficer(officer.id);
  const changed = dispatchCommand(state, { type: 'changeTroopType', factionId: state.activeFactionId, officerId: officer.id, troopType: 'naval' });
  assert.equal(changed.outcome, 'applied');
  state = changed.state;
  assert.equal(state.officers.find((item) => item.id === officer.id).troopType, 'naval');
  assert.equal(traitIdForOfficer(officer.id), before);
});
test('five formations define all 25 pairings and their counter bonus', () => {
  const ids = Object.keys(formationProfiles);
  assert.equal(ids.length, 5);
  for (const attack of ids) for (const defense of ids) {
    const bonus = formationAttackBonus(attack, defense) - formationProfiles[attack].attack;
    assert.equal(bonus, formationProfiles[attack].counters === defense ? 4 : 0);
  }
  assert.equal(formationAttackBonus('fish', 'arrow'), 8);
  assert.equal(formationProfiles.round.defense, 8);
});

test('formation change previews enforce ruleset, living roster, action, stamina, commander, and once-per-side guards', () => {
  const command = { type: 'battleChangeFormation', formation: 'arrow' };
  const makeBattle = (ruleset = 'v3-p2') => {
    const state = createGame('modernized', 312, { scenarioId: 'national-campaign', ruleset });
    const source = state.cities.find((city) => city.factionId === state.activeFactionId);
    const route = state.edges.find((edge) => {
      const id = edge.from === source.id ? edge.to : edge.to === source.id ? edge.from : undefined;
      return id && state.cities.find((city) => city.id === id)?.factionId !== source.factionId;
    });
    const target = state.cities.find((city) => city.id === (route.from === source.id ? route.to : route.from));
    const started = dispatchCommand(state, { type: 'dispatchExpedition', factionId: source.factionId, sourceCityId: source.id, targetCityId: target.id, commanderId: source.stationedOfficers[0], officerIds: source.stationedOfficers.slice(0, 2), formation: 'snake' });
    assert.equal(started.outcome, 'applied', started.reason);
    return started.state;
  };
  let state = makeBattle();
  assert.equal(previewCommand(state, command).valid, true);
  state = makeBattle('v3-p1');
  assert.equal(previewCommand(state, command).valid, false);
  state = makeBattle();
  state.battle.units.find((unit) => unit.officerId === state.battle.commanderIds[state.activeFactionId]).stamina = 11;
  assert.equal(previewCommand(state, command).valid, false);
  state = makeBattle();
  state.battle.units.find((unit) => unit.officerId === state.battle.commanderIds[state.activeFactionId]).acted = true;
  assert.equal(previewCommand(state, command).valid, false);
  state = makeBattle();
  state.battle.units.find((unit) => unit.factionId === state.activeFactionId && unit.officerId !== state.battle.commanderIds[state.activeFactionId]).troops = 0;
  assert.equal(previewCommand(state, command).valid, false);
  state = makeBattle();
  state.battle.formationChangedSides = [state.activeFactionId];
  assert.equal(previewCommand(state, command).valid, false);
  state = makeBattle();
  state.battle.units.find((unit) => unit.factionId === state.activeFactionId).acted = true;
  assert.equal(previewCommand(state, command).valid, false);
});

test('v3-p2 battle saves preserve formation and per-officer trigger state', () => {
  let state = createGame('modernized', 312, { scenarioId: 'national-campaign', ruleset: 'v3-p2' });
  const source = state.cities.find((city) => city.factionId === state.activeFactionId);
  const route = state.edges.find((edge) => {
    const id = edge.from === source.id ? edge.to : edge.to === source.id ? edge.from : undefined;
    return id && state.cities.find((city) => city.id === id)?.factionId !== source.factionId;
  });
  const target = state.cities.find((city) => city.id === (route.from === source.id ? route.to : route.from));
  const commanderId = source.stationedOfficers[0];
  const officerIds = source.stationedOfficers.slice(0, 2);
  const result = dispatchCommand(state, {
    type: 'dispatchExpedition', factionId: source.factionId, sourceCityId: source.id,
    targetCityId: target.id, commanderId, officerIds, formation: 'snake',
  });
  assert.equal(result.outcome, 'applied');
  state = result.state;
  assert.equal(state.battle.ruleset, 'v3-p2');
  assert.equal(state.battle.commanderIds[source.factionId], commanderId);
  assert.equal(state.battle.formations[source.factionId], 'snake');
  state.battle.traitTriggers[commanderId] = ['breakthrough', 'steadfast', 'precision', 'tidewise'];
  const changed = dispatchCommand(state, { type: 'battleChangeFormation', formation: 'arrow' });
  assert.equal(changed.outcome, 'applied');
  assert.equal(changed.state.battle.formations[source.factionId], 'arrow');
  assert.equal(changed.state.battle.units.find((unit) => unit.officerId === commanderId).stamina, 88);
  assert.equal(changed.state.battle.units.find((unit) => unit.officerId === commanderId).acted, true);
  state = changed.state;
  const restored = loadSave(serializeSave(state));
  assert.equal(restored.battle.formations[source.factionId], 'arrow');
  assert.equal(restored.battle.commanderIds[source.factionId], commanderId);
  assert.deepEqual(restored.battle.traitTriggers[commanderId], ['breakthrough', 'steadfast', 'precision', 'tidewise']);
});

test('opening auras apply only to their eligible commanders and cap morale', () => {
  let state = nationalBattle({ attackerIds: ['officer-001', 'officer-002'], defenderIds: ['officer-011', 'officer-012'], morale: { 'officer-001': 98, 'officer-002': 98 } });
  assert.equal(battleUnit(state, 'officer-001').morale, 100);
  assert.equal(battleUnit(state, 'officer-002').morale, 100);
  assert.ok(hasTrigger(state, 'officer-001', 'order'));
  state = nationalBattle({ attackerIds: ['officer-002', 'officer-001'], defenderIds: ['officer-011'], morale: { 'officer-001': 98 } });
  assert.equal(battleUnit(state, 'officer-001').morale, 98);
  assert.equal(battleUnit(state, 'officer-002').morale, 80);
  assert.equal(hasTrigger(state, 'officer-001', 'order'), false);
  let popular = nationalBattle({ attackerIds: ['officer-011', 'officer-012', 'officer-013', 'officer-014'], defenderIds: ['officer-021'] });
  assert.equal(battleUnit(popular, 'officer-011').morale, 80);
  assert.equal(battleUnit(popular, 'officer-012').morale, 85);
  assert.equal(battleUnit(popular, 'officer-014').morale, 85);
  assert.ok(hasTrigger(popular, 'officer-011', 'popular-will'));
  popular = nationalBattle({ attackerIds: ['officer-011', 'officer-012', 'officer-013'], defenderIds: ['officer-021'] });
  assert.equal(hasTrigger(popular, 'officer-011', 'popular-will'), false);
  let river = nationalBattle({ attackerIds: ['officer-001'], defenderIds: ['officer-021', 'officer-024', 'officer-023'], morale: { 'officer-021': 98, 'officer-024': 98, 'officer-023': 98 } });
  assert.equal(battleUnit(river, 'officer-021').morale, 100);
  assert.equal(battleUnit(river, 'officer-024').morale, 100);
  assert.equal(battleUnit(river, 'officer-023').morale, 98);
  assert.ok(hasTrigger(river, 'officer-021', 'river-lord'));
  river = nationalBattle({ attackerIds: ['officer-021'], defenderIds: ['officer-001'], troopTypes: { 'officer-021': 'naval' } });
  state = river;
  assert.equal(hasTrigger(state, 'officer-021', 'river-lord'), false);
  assert.equal(battleUnit(state, 'officer-021').morale, 80);
  river = nationalBattle({ attackerIds: ['officer-001'], defenderIds: ['officer-021'], troopTypes: { 'officer-021': 'guard' } });
  assert.equal(hasTrigger(river, 'officer-021', 'river-lord'), false);
  assert.equal(battleUnit(river, 'officer-021').morale, 80);
});

test('statecraft gives one monthly commerce bonus and save/load does not reset it', () => {
  let state = createGame('modernized', 31, { scenarioId: 'national-campaign', ruleset: 'v3-p2' });
  const city = state.cities.find((item) => item.id === 'city-001');
  city.commerce = 60;
  const first = dispatchCommand(state, { type: 'developCommerce', factionId: state.activeFactionId, cityId: city.id, officerId: 'officer-003' });
  assert.equal(first.outcome, 'applied', first.reason);
  assert.equal(first.state.cities.find((item) => item.id === city.id).commerce, 76);
  state = loadSave(serializeSave(first.state));
  const second = dispatchCommand(state, { type: 'developCommerce', factionId: state.activeFactionId, cityId: city.id, officerId: 'officer-003' });
  assert.equal(second.outcome, 'applied', second.reason);
  assert.equal(second.state.cities.find((item) => item.id === city.id).commerce, 89);
  assert.equal(second.state.traitMonthlyCommerce['officer-003'], `${state.year}-${state.month}`);
});

test('first strike and defense traits trigger once, survive save/load, and obey terrain/range guards', () => {
  let state = nationalBattle({ attackerIds: ['officer-002'], defenderIds: ['officer-011'] });
  place(state, 'officer-002', 2, 1); place(state, 'officer-011', 3, 1);
  let result = dispatchCommand(state, { type: 'battleAttack', attackerUnitId: battleUnit(state, 'officer-002').id, defenderUnitId: battleUnit(state, 'officer-011').id });
  assert.equal(result.outcome, 'applied', result.reason); assert.ok(hasTrigger(result.state, 'officer-002', 'breakthrough'));
  state = result.state;
  state.battle.units.forEach((unit) => { unit.acted = false; });
  state.battle.activeFactionId = state.battle.attackerFactionId;
  for (const city of state.cities) city.stationedOfficers = city.stationedOfficers.filter((id) => !state.battle.units.some((unit) => unit.officerId === id));
  const source = state.cities.find((city) => city.id === 'city-001');
  const leader = state.officers.find((officer) => officer.id === 'officer-004');
  leader.status = 'stationed'; leader.cityId = source.id; leader.expeditionUnitId = null; leader.factionId = 'faction-001';
  if (!source.stationedOfficers.includes(leader.id)) source.stationedOfficers.push(leader.id);
  state.factions.find((faction) => faction.id === 'faction-001').rulerOfficerId = leader.id;
  state.factions.find((faction) => faction.id === 'faction-002').rulerOfficerId = 'officer-015';
  assert.deepEqual(validateStateInvariants(state), { valid: true, errors: [] });
  state = loadSave(serializeSave(state));
  result = dispatchCommand(state, { type: 'battleAttack', attackerUnitId: battleUnit(state, 'officer-002').id, defenderUnitId: battleUnit(state, 'officer-011').id });
  assert.equal(result.outcome, 'applied'); assert.deepEqual(result.state.battle.traitTriggers['officer-002'], ['breakthrough']);

  state = nationalBattle({ attackerIds: ['officer-001'], defenderIds: ['officer-007'] });
  place(state, 'officer-001', 2, 1); place(state, 'officer-007', 3, 1);
  result = dispatchCommand(state, { type: 'battleAttack', attackerUnitId: battleUnit(state, 'officer-001').id, defenderUnitId: battleUnit(state, 'officer-007').id });
  assert.equal(result.outcome, 'applied', result.reason);
  assert.ok(hasTrigger(result.state, 'officer-007', 'steadfast'));

  state = nationalBattle({ attackerIds: ['officer-005'], defenderIds: ['officer-011'] });
  place(state, 'officer-005', 2, 1); place(state, 'officer-011', 4, 1);
  result = dispatchCommand(state, { type: 'battleAttack', attackerUnitId: battleUnit(state, 'officer-005').id, defenderUnitId: battleUnit(state, 'officer-011').id });
  assert.equal(result.outcome, 'applied'); assert.ok(hasTrigger(result.state, 'officer-005', 'precision'));
  state = nationalBattle({ attackerIds: ['officer-005'], defenderIds: ['officer-011'] });
  place(state, 'officer-005', 2, 1); place(state, 'officer-011', 3, 1);
  result = dispatchCommand(state, { type: 'battleAttack', attackerUnitId: battleUnit(state, 'officer-005').id, defenderUnitId: battleUnit(state, 'officer-011').id });
  assert.equal(hasTrigger(result.state, 'officer-005', 'precision'), false);

  state = nationalBattle({ attackerIds: ['officer-001'], defenderIds: ['officer-024'] });
  place(state, 'officer-001', 2, 1); place(state, 'officer-024', 3, 1);
  state.battle.tiles.find((tile) => tile.x === 3 && tile.y === 1).terrain = 'water';
  result = dispatchCommand(state, { type: 'battleAttack', attackerUnitId: battleUnit(state, 'officer-001').id, defenderUnitId: battleUnit(state, 'officer-024').id });
  assert.ok(hasTrigger(result.state, 'officer-024', 'tidewise'));
  state = nationalBattle({ attackerIds: ['officer-001'], defenderIds: ['officer-024'] });
  place(state, 'officer-001', 2, 1); place(state, 'officer-024', 3, 1);
  state.battle.tiles.find((tile) => tile.x === 3 && tile.y === 1).terrain = 'plain';
  result = dispatchCommand(state, { type: 'battleAttack', attackerUnitId: battleUnit(state, 'officer-001').id, defenderUnitId: battleUnit(state, 'officer-024').id });
  assert.equal(hasTrigger(result.state, 'officer-024', 'tidewise'), false);
});

test('tiger guard, strong bow, and rear guard are scoped to adjacency, range, and counterattacks', () => {
  let state = nationalBattle({ attackerIds: ['officer-001'], defenderIds: ['officer-011', 'officer-006'] });
  state.battle.commanderIds['faction-006'] = 'officer-011';
  place(state, 'officer-001', 2, 1); place(state, 'officer-011', 3, 1); place(state, 'officer-006', 3, 2);
  let result = dispatchCommand(state, { type: 'battleAttack', attackerUnitId: battleUnit(state, 'officer-001').id, defenderUnitId: battleUnit(state, 'officer-011').id });
  assert.ok(hasTrigger(result.state, 'officer-006', 'tiger-guard'));
  state = nationalBattle({ attackerIds: ['officer-001'], defenderIds: ['officer-011', 'officer-006'] });
  state.battle.commanderIds['faction-006'] = 'officer-011'; place(state, 'officer-001', 2, 1); place(state, 'officer-011', 3, 1); place(state, 'officer-006', 5, 5);
  result = dispatchCommand(state, { type: 'battleAttack', attackerUnitId: battleUnit(state, 'officer-001').id, defenderUnitId: battleUnit(state, 'officer-011').id });
  assert.equal(hasTrigger(result.state, 'officer-006', 'tiger-guard'), false);

  state = nationalBattle({ attackerIds: ['officer-035'], defenderIds: ['officer-011'] });
  place(state, 'officer-035', 1, 1); place(state, 'officer-011', 4, 1);
  result = dispatchCommand(state, { type: 'battleAttack', attackerUnitId: battleUnit(state, 'officer-035').id, defenderUnitId: battleUnit(state, 'officer-011').id });
  assert.equal(result.outcome, 'applied'); assert.ok(hasTrigger(result.state, 'officer-035', 'strong-bow'));
  state = nationalBattle({ attackerIds: ['officer-035'], defenderIds: ['officer-011'] });
  place(state, 'officer-035', 1, 1); place(state, 'officer-011', 4, 1); state.battle.tiles.find((tile) => tile.x === 2 && tile.y === 1).terrain = 'wall';
  assert.equal(previewCommand(state, { type: 'battleAttack', attackerUnitId: battleUnit(state, 'officer-035').id, defenderUnitId: battleUnit(state, 'officer-011').id }).valid, false);
  assert.equal(hasTrigger(state, 'officer-035', 'strong-bow'), false);

  state = nationalBattle({ attackerIds: ['officer-001'], defenderIds: ['officer-053', 'officer-011'] });
  place(state, 'officer-001', 2, 1); place(state, 'officer-053', 3, 1); place(state, 'officer-011', 7, 1);
  result = dispatchCommand(state, { type: 'battleAttack', attackerUnitId: battleUnit(state, 'officer-001').id, defenderUnitId: battleUnit(state, 'officer-053').id });
  assert.equal(result.outcome, 'applied'); assert.ok(hasTrigger(result.state, 'officer-053', 'rear-guard'));
  assert.equal(hasTrigger(result.state, 'officer-001', 'breakthrough'), false);
});

test('control traits modify one legal attempt, then persist their used state', () => {
  let state = nationalBattle({ attackerIds: ['officer-001'], defenderIds: ['officer-004'] });
  place(state, 'officer-001', 3, 1); place(state, 'officer-004', 4, 1);
  state.battle.tiles.find((tile) => tile.x === 4 && tile.y === 1).terrain = 'forest';
  let preview = previewCommand(state, { type: 'battleUseTactic', unitId: battleUnit(state, 'officer-001').id, targetUnitId: battleUnit(state, 'officer-004').id, tacticId: 'tactic-ambush' });
  assert.equal(preview.valid, true); assert.equal(preview.successProbability, 0.42);
  let result = dispatchCommand(state, { type: 'battleUseTactic', unitId: battleUnit(state, 'officer-001').id, targetUnitId: battleUnit(state, 'officer-004').id, tacticId: 'tactic-ambush' });
  assert.ok(hasTrigger(result.state, 'officer-004', 'foresight'));

  state = nationalBattle({ attackerIds: ['officer-009'], defenderIds: ['officer-011'] });
  place(state, 'officer-009', 3, 1); place(state, 'officer-011', 4, 1);
  state.battle.tiles.find((tile) => tile.x === 4 && tile.y === 1).terrain = 'forest';
  preview = previewCommand(state, { type: 'battleUseTactic', unitId: battleUnit(state, 'officer-009').id, targetUnitId: battleUnit(state, 'officer-011').id, tacticId: 'tactic-ambush' });
  const firstChance = preview.successProbability;
  result = dispatchCommand(state, { type: 'battleUseTactic', unitId: battleUnit(state, 'officer-009').id, targetUnitId: battleUnit(state, 'officer-011').id, tacticId: 'tactic-ambush' });
  assert.ok(hasTrigger(result.state, 'officer-009', 'stratagem'));
  state = endBattleRound(result.state);
  preview = previewCommand(state, { type: 'battleUseTactic', unitId: battleUnit(state, 'officer-009').id, targetUnitId: battleUnit(state, 'officer-011').id, tacticId: 'tactic-ambush' });
  assert.ok(Math.abs(firstChance - preview.successProbability - 0.08) < 1e-9);
});

test('red flame checks fuel, hold city repairs once, and pacify spreads morale to neighboring allies', () => {
  let state = nationalBattle({ attackerIds: ['officer-022'], defenderIds: ['officer-004'] });
  place(state, 'officer-022', 1, 1); place(state, 'officer-004', 2, 1);
  const forest = state.battle.tiles.find((tile) => tile.x === 2 && tile.y === 1);
  forest.terrain = 'forest'; forest.fuel = 3; forest.burnState = 'dry'; forest.spent = false; state.battle.fireCursor = 1;
  let result = dispatchCommand(state, { type: 'battleUseTactic', unitId: battleUnit(state, 'officer-022').id, targetPoint: { x: 2, y: 1 }, tacticId: 'tactic-fire' });
  assert.equal(result.outcome, 'applied'); assert.ok(hasTrigger(result.state, 'officer-022', 'red-flame'));
  assert.ok(hasTrigger(result.state, 'officer-004', 'foresight'));
  state = nationalBattle({ attackerIds: ['officer-022'], defenderIds: ['officer-011'] });
  place(state, 'officer-022', 1, 1); place(state, 'officer-011', 2, 1);
  const plain = state.battle.tiles.find((tile) => tile.x === 2 && tile.y === 1);
  plain.terrain = 'plain'; plain.fuel = 1; plain.burnState = 'dry'; plain.spent = false; state.battle.fireCursor = 1;
  result = dispatchCommand(state, { type: 'battleUseTactic', unitId: battleUnit(state, 'officer-022').id, targetPoint: { x: 2, y: 1 }, tacticId: 'tactic-fire' });
  assert.equal(hasTrigger(result.state, 'officer-022', 'red-flame'), false);

  state = nationalBattle({ attackerIds: ['officer-001'], defenderIds: ['officer-010'], targetDefense: 35 });
  const repairer = battleUnit(state, 'officer-010'); state.battle.activeFactionId = 'faction-006'; repairer.x = 2; repairer.y = 1;
  if (!state.battle.gates?.length) state.battle.gates = [{ x: 3, y: 1, gateHp: 40, maxGateHp: 40 }];
  const gate = state.battle.gates.find((item) => item.gateHp > 0); gate.maxGateHp = 200; gate.gateHp = 100; state.officers.find((officer) => officer.id === 'officer-010').baseAttributes.intellect = 100; state.battle.gateDefense = state.battle.gates.reduce((sum, item) => sum + item.gateHp, 0);
  const beforeGate = gate.gateHp;
  result = dispatchCommand(state, { type: 'battleUseTactic', unitId: repairer.id, targetUnitId: repairer.id, tacticId: 'tactic-repair' });
  assert.equal(result.outcome, 'applied'); assert.equal(result.state.battle.gates.find((item) => item.x === gate.x && item.y === gate.y).gateHp, beforeGate + 16);
  state = endBattleRound(result.state);
  const gateAfterRound = state.battle.gates.find((item) => item.x === gate.x && item.y === gate.y); const beforeSecond = gateAfterRound.gateHp;
  result = dispatchCommand(state, { type: 'battleUseTactic', unitId: repairer.id, targetUnitId: repairer.id, tacticId: 'tactic-repair' });
  assert.ok(result.state.battle.gates.find((item) => item.x === gate.x && item.y === gate.y).gateHp <= beforeSecond + 10);

  state = nationalBattle({ attackerIds: ['officer-051', 'officer-052', 'officer-053'], defenderIds: ['officer-011'] });
  const pacifier = place(state, 'officer-051', 1, 1); const target = place(state, 'officer-052', 2, 1); const neighbor = place(state, 'officer-053', 3, 1);
  result = dispatchCommand(state, { type: 'battleUseTactic', unitId: pacifier.id, targetUnitId: target.id, tacticId: 'tactic-rally' });
  assert.equal(result.outcome, 'applied'); assert.equal(battleUnit(result.state, 'officer-053').morale, 84); assert.ok(hasTrigger(result.state, 'officer-051', 'pacify'));
  state = endBattleRound(result.state);
  result = dispatchCommand(state, { type: 'battleUseTactic', unitId: battleUnit(state, 'officer-051').id, targetUnitId: battleUnit(state, 'officer-052').id, tacticId: 'tactic-rally' });
  assert.equal(battleUnit(result.state, 'officer-053').morale, 84); assert.equal(neighbor.id, 'unit-attacker-3');
});

test('awe, protect army, observe sky, and rejuvenate consume their one-shot state', () => {
  let state = nationalBattle({ attackerIds: ['officer-052'], defenderIds: ['officer-011', 'officer-012'], seed: 1 });
  state.officers.find((officer) => officer.id === 'officer-052').baseAttributes.martial = 75;
  place(state, 'officer-052', 3, 1); place(state, 'officer-011', 4, 1); place(state, 'officer-012', 7, 1);
  let result = dispatchCommand(state, { type: 'battleChallengeDuel', challengerUnitId: battleUnit(state, 'officer-052').id, challengedUnitId: battleUnit(state, 'officer-011').id });
  assert.equal(result.outcome, 'applied'); result = dispatchCommand(result.state, { type: 'battleRespondDuel', response: 'accept' });
  result = dispatchCommand(result.state, { type: 'duelAction', factionId: 'faction-001', action: 'strike', skipToEnd: true });
  assert.equal(result.state.battle.activeDuel.status, 'resolved'); assert.equal(result.state.battle.activeDuel.winnerUnitId, 'unit-attacker'); assert.ok(hasTrigger(result.state, 'officer-052', 'awe'));
  assert.equal(battleUnit(result.state, 'officer-012').morale, 56);

  state = nationalBattle({ attackerIds: ['officer-001', 'officer-054'], defenderIds: ['officer-011'] });
  const protectedUnit = place(state, 'officer-001', 3, 1); place(state, 'officer-054', 3, 2); state.battle.activeFactionId = 'faction-006';
  const fireTile = state.battle.tiles.find((tile) => tile.x === 3 && tile.y === 1); fireTile.burnState = 'burning'; fireTile.fuel = 2; fireTile.bornRound = 0; fireTile.ttl = 2; fireTile.rootId = 'root'; fireTile.spent = true;
  state.battle.fireRoots = [{ id: 'root', createdRound: 0, createdOrder: 1, tileIds: ['3,1'], rallyTriggered: false }]; state.battle.fireRound = 1; state.battle.fireRoundStartTroops = { [protectedUnit.id]: 500 }; state.battle.fireDamageByUnit = {}; state.battle.fireMoraleByUnit = {};
  result = dispatchCommand(state, { type: 'battleEndTurn' });
  assert.equal(result.outcome, 'applied'); assert.equal(500 - battleUnit(result.state, 'officer-001').troops, 24); assert.ok(hasTrigger(result.state, 'officer-054', 'protect-army'));

  state = nationalBattle({ attackerIds: ['officer-061'], defenderIds: ['officer-011'] });
  const sky = place(state, 'officer-061', 1, 1); state.battle.naturalWind = 'e'; state.battle.fireCursor = 1;
  result = dispatchCommand(state, { type: 'battleBorrowWind', unitId: sky.id, direction: 'n' });
  assert.equal(result.outcome, 'applied'); assert.equal(battleUnit(result.state, 'officer-061').stamina, 82); assert.ok(hasTrigger(result.state, 'officer-061', 'observe-sky')); assert.equal(result.state.battle.windOverride.remainingEnvSteps, 2);

  state = nationalBattle({ attackerIds: ['officer-096', 'officer-001'], defenderIds: ['officer-011'] });
  const healer = place(state, 'officer-096', 1, 1); const patient = place(state, 'officer-001', 2, 1); patient.troops = 400; patient.statusEffects = [{ kind: 'disrupted', remainingRounds: 2 }];
  result = dispatchCommand(state, { type: 'battleUseTactic', unitId: healer.id, targetUnitId: patient.id, tacticId: 'tactic-heal' });
  assert.equal(result.outcome, 'applied'); assert.equal(battleUnit(result.state, 'officer-001').statusEffects.some((effect) => effect.kind === 'disrupted'), false); assert.ok(hasTrigger(result.state, 'officer-096', 'rejuvenate'));
});

test('attack and tactic modifiers are capped, and tactic probabilities stay in the final 10..90 percent range', () => {
  let state = nationalBattle({ attackerIds: ['officer-035'], defenderIds: ['officer-011'], formation: 'arrow' });
  place(state, 'officer-035', 1, 1); place(state, 'officer-011', 4, 1); state.battle.formations['faction-006'] = 'snake';
  const attacker = battleUnit(state, 'officer-035'); const defender = battleUnit(state, 'officer-011');
  const capped = computeNationalStrike(state, state.battle, attacker, defender, 3).rawDamage;
  state.battle.formations = {};
  const base = computeNationalStrike(state, state.battle, attacker, defender, 3).rawDamage;
  assert.ok(capped <= Math.floor(base * 1.15) + 1);
  assert.equal(nationalTacticChance(100, 0, 5, 0, 20, 20, 0), 90);
  assert.equal(nationalTacticChance(0, 100, 0, 5, -20, 0, 3), 10);
  state = nationalBattle({ attackerIds: ['officer-009'], defenderIds: ['officer-011'] });
  place(state, 'officer-009', 3, 1); place(state, 'officer-011', 4, 1); state.battle.tiles.find((tile) => tile.x === 4 && tile.y === 1).terrain = 'forest';
  const p = previewCommand(state, { type: 'battleUseTactic', unitId: battleUnit(state, 'officer-009').id, targetUnitId: battleUnit(state, 'officer-011').id, tacticId: 'tactic-ambush' });
  assert.ok(p.successProbability >= 0.1 && p.successProbability <= 0.9);
});

test('formation fire mitigation, round reset, commander death invalidation, and ruleset isolation are explicit', () => {
  const sustainedDamage = (formation) => {
    const state = nationalBattle({ attackerIds: ['officer-001', 'officer-002'], defenderIds: ['officer-011'], formation });
    const target = place(state, 'officer-001', 3, 1); place(state, 'officer-002', 3, 2); state.battle.activeFactionId = 'faction-006';
    const tile = state.battle.tiles.find((item) => item.x === 3 && item.y === 1); tile.burnState = 'burning'; tile.fuel = 3; tile.bornRound = 0; tile.ttl = 2; tile.rootId = 'formation-root'; tile.spent = true;
    state.battle.fireRoots = [{ id: 'formation-root', createdRound: 0, createdOrder: 1, tileIds: ['3,1'], rallyTriggered: false }]; state.battle.fireRound = 1; state.battle.fireRoundStartTroops = { [target.id]: 500 }; state.battle.fireDamageByUnit = {}; state.battle.fireMoraleByUnit = {};
    const result = dispatchCommand(state, { type: 'battleEndTurn' }); assert.equal(result.outcome, 'applied');
    return 500 - battleUnit(result.state, 'officer-001').troops;
  };
  assert.equal(sustainedDamage('snake'), 33);
  assert.equal(sustainedDamage('crane'), 31);
  assert.equal(sustainedDamage('round'), 35);

  let state = nationalBattle({ attackerIds: ['officer-001', 'officer-002'], defenderIds: ['officer-011'] });
  const change = dispatchCommand(state, { type: 'battleChangeFormation', formation: 'arrow' }); assert.equal(change.outcome, 'applied');
  assert.deepEqual(change.state.battle.formationChangedSides, ['faction-001']);
  state = dispatchCommand(change.state, { type: 'battleEndTurn' }).state;
  state = dispatchCommand(state, { type: 'battleEndTurn' }).state;
  assert.deepEqual(state.battle.formationChangedSides, []);
  state.battle.units.find((unit) => unit.officerId === 'officer-001').troops = 0;
  assert.equal(previewCommand(state, { type: 'battleChangeFormation', formation: 'snake' }).valid, false);
  assert.equal(activeFormation(state.battle, 'faction-001', 'officer-001'), undefined);

  for (const ruleset of ['v2', 'v3-p1']) {
    state = nationalBattle({ ruleset, attackerIds: ['officer-001', 'officer-002'], defenderIds: ['officer-011'] });
    assert.equal(state.battle.formations, undefined); assert.equal(state.battle.traitTriggers, undefined);
    assert.equal(previewCommand(state, { type: 'battleChangeFormation', formation: 'arrow' }).valid, false);
    place(state, 'officer-002', 2, 1); place(state, 'officer-011', 3, 1);
    const result = dispatchCommand(state, { type: 'battleAttack', attackerUnitId: battleUnit(state, 'officer-002').id, defenderUnitId: battleUnit(state, 'officer-011').id });
    assert.equal(result.outcome, 'applied'); assert.equal(result.state.battle?.traitTriggers, undefined);
  }
});
