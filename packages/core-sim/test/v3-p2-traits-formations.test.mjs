import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createGame, dispatchCommand, formationAttackBonus, formationProfiles, loadSave, previewCommand,
  officerTraitIds, serializeSave, traitIdForOfficer,
} from '../dist/index.js';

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
  state.battle.traitTriggers[commanderId] = ['breakthrough'];
  const changed = dispatchCommand(state, { type: 'battleChangeFormation', formation: 'arrow' });
  assert.equal(changed.outcome, 'applied');
  assert.equal(changed.state.battle.formations[source.factionId], 'arrow');
  assert.equal(changed.state.battle.units.find((unit) => unit.officerId === commanderId).stamina, 88);
  assert.equal(changed.state.battle.units.find((unit) => unit.officerId === commanderId).acted, true);
  state = changed.state;
  const restored = loadSave(serializeSave(state));
  assert.equal(restored.battle.formations[source.factionId], 'arrow');
  assert.equal(restored.battle.commanderIds[source.factionId], commanderId);
  assert.deepEqual(restored.battle.traitTriggers[commanderId], ['breakthrough']);
});
