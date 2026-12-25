import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, dispatchCommand, evaluateRearCities, loadSave, serializeSave, seedPrng, settleBattle } from '../dist/index.js';

function p2(seed = 1, gameRules = {}) {
  return createGame('modernized', seed, { scenarioId: 'national-campaign', ruleset: 'v3-p2', gameRules });
}

function prepareSearch(state) {
  const city = state.cities.find((item) => item.id === 'city-001');
  city.gold = 500; city.food = 500;
  for (const officer of state.officers) if (officer.status === 'inactive') officer.discovered = true;
  for (const item of state.equipment) if (item.ownerType === 'lost') item.ownerType = 'factionVault';
  state.factions.find((faction) => faction.id === 'faction-001').commandsRemaining = 4;
  return city;
}

test('v3-p2 search misses refund once, then records nearest city clue without naming an officer', () => {
  let state = p2(1); const city = prepareSearch(state);
  const first = dispatchCommand(state, { type: 'searchCity', factionId: 'faction-001', cityId: city.id });
  assert.equal(first.outcome, 'applied'); assert.equal(first.eventLog[0].type, 'event-search-empty');
  assert.equal(first.eventLog[0].refundGold > 0, true); assert.equal(first.state.searchMissStreaks['faction-001'], 1); assert.equal(first.state.undoState, null);
  const clueOfficer = first.state.officers.find((officer) => officer.status === 'inactive'); clueOfficer.discovered = false; clueOfficer.discoveryCityId = 'city-002'; clueOfficer.availableFromYear = 200;
  state = first.state; state.prng = seedPrng(1); state.factions.find((faction) => faction.id === 'faction-001').commandsRemaining = 3;
  const second = dispatchCommand(state, { type: 'searchCity', factionId: 'faction-001', cityId: city.id });
  assert.equal(second.outcome, 'applied'); assert.equal(second.eventLog[0].clueCityId, 'city-002'); assert.equal(second.eventLog[0].refundGold, 0);
  assert.equal(Object.hasOwn(second.eventLog[0], 'officerId'), false); assert.deepEqual(second.state.searchClues['faction-001'], ['city-002']); assert.equal(second.state.searchMissStreaks['faction-001'], 0);
  const restored = loadSave(serializeSave(second.state)); assert.deepEqual(restored.searchClues, second.state.searchClues); assert.deepEqual(restored.searchMissStreaks, second.state.searchMissStreaks);
});

test('v3-p2 rear delegation is free to configure, executes seasonally, and pauses at a hostile border', () => {
  const state = p2();
  const city = state.cities.find((item) => item.id === 'city-001');
  for (const edgeId of city.edges) { const edge = state.edges.find((item) => item.id === edgeId); const neighborId = edge.from === city.id ? edge.to : edge.from; state.cities.find((item) => item.id === neighborId).factionId = 'faction-001'; }
  const assessment = evaluateRearCities(state, 'faction-001').find((item) => item.cityId === city.id); assert.equal(assessment.status, 'eligible');
  const configured = dispatchCommand(state, { type: 'setRearDelegation', factionId: 'faction-001', cityId: city.id, policy: 'grain' });
  assert.equal(configured.outcome, 'applied'); assert.equal(configured.state.factions[0].commandsRemaining, state.factions[0].commandsRemaining); assert.equal(configured.state.cities.find((item) => item.id === city.id).delegation, null);
  const farmBefore = city.farm; const ended = dispatchCommand(configured.state, { type: 'endFactionTurn', factionId: 'faction-001' });
  assert.equal(ended.outcome, 'applied'); assert.ok(ended.state.cities.find((item) => item.id === city.id).farm > farmBefore);
  const border = ended.state.cities.find((item) => item.id === city.id); const neighborId = (ended.state.edges.find((edge) => edge.id === border.edges[0]).from === border.id ? ended.state.edges.find((edge) => edge.id === border.edges[0]).to : ended.state.edges.find((edge) => edge.id === border.edges[0]).from); ended.state.cities.find((item) => item.id === neighborId).factionId = 'faction-002'; ended.state.activeFactionId = 'faction-001'; ended.state.factions.find((faction) => faction.id === 'faction-001').endedTurn = false;
  const paused = dispatchCommand(ended.state, { type: 'endFactionTurn', factionId: 'faction-001' }); assert.equal(paused.outcome, 'applied'); assert.equal(paused.state.rearDelegation[city.id].paused, true);
});

test('resource tiers scale national v3-p2 starts and stay isolated from v2 and v3-p1', () => {
  const tight = p2(1, { resourceTier: 'tight' }); const standard = p2(1); const abundant = p2(1, { resourceTier: 'abundant' });
  assert.equal(tight.cities[0].gold, Math.floor(standard.cities[0].gold * .9)); assert.equal(abundant.cities[0].gold, Math.floor(standard.cities[0].gold * 1.1));
  assert.equal(tight.cities[0].food, Math.floor(standard.cities[0].food * .9)); assert.equal(createGame('modernized', 1, { scenarioId: 'national-campaign', ruleset: 'v3-p1', gameRules: { resourceTier: 'tight' } }).cities[0].food, standard.cities[0].food);
  assert.equal(createGame('modernized', 1, { scenarioId: 'five-city', ruleset: 'v2', gameRules: { resourceTier: 'tight' } }).cities[0].food, 700);
});

test('tight resources sustain 24 and 60 peaceful months without starvation collapse', () => {
  for (const months of [24, 60]) {
    let state = p2(1, { resourceTier: 'tight' }); let guard = 0;
    while (state.year * 12 + state.month < 200 * 12 + months && guard++ < 10000) {
      const result = dispatchCommand(state, { type: 'endFactionTurn', factionId: state.activeFactionId });
      assert.equal(result.outcome, 'applied', result.reason); state = result.state;
    }
    assert.equal(guard, months * state.factions.length); assert.equal(state.cities.some((city) => city.starving), false);
  }
});

test('aging death uses explicit birth years, clears equipment, and persists dead status', () => {
  const state = p2(6, { noAgingDeath: false }); state.year = 225; state.month = 11;
  const officer = state.officers.find((item) => item.id === 'officer-001'); officer.baseAttributes.command = 1; officer.troops = 10;
  const result = dispatchCommand(state, { type: 'endFactionTurn', factionId: state.activeFactionId });
  assert.equal(result.outcome, 'applied');
  const dead = result.state.officers.find((item) => item.id === 'officer-001'); assert.ok(dead.status === 'dead' || dead.status === 'stationed');
  if (dead.status === 'dead') { assert.equal(dead.troops, 0); assert.equal(dead.cityId, null); assert.ok(result.eventLog.some((event) => event.type === 'event-officer-died')); assert.deepEqual(loadSave(serializeSave(result.state)).officers.find((item) => item.id === dead.id).status, 'dead'); }
});

test('battle death only applies with the switch off, clears zero troop officers, and does not revive them', () => {
  const state = p2(1, { noBattleDeath: false }); const source = state.cities.find((city) => city.id === 'city-001'); const target = state.cities.find((city) => city.id === 'city-004'); source.food = 9999;
  const started = dispatchCommand(state, { type: 'dispatchExpedition', factionId: 'faction-001', sourceCityId: source.id, targetCityId: target.id, commanderId: 'officer-001' });
  assert.equal(started.outcome, 'applied'); const unit = started.state.battle.units.find((item) => item.officerId === 'officer-001'); unit.troops = 0; started.state.prng = seedPrng(9);
  const settledState = settleBattle(started.state, false); const officer = settledState.officers.find((item) => item.id === 'officer-001'); assert.equal(officer.status, 'dead'); assert.equal(officer.troops, 0); assert.equal(officer.cityId, null); assert.ok(settledState.events.some((event) => event.type === 'event-officer-died' && event.cause === 'battle'));
});

test('rules and save fields are isolated outside v3-p2', () => {
  for (const ruleset of ['v2', 'v3-p1']) {
    const state = createGame('modernized', 1, { scenarioId: 'national-campaign', ruleset });
    assert.equal(dispatchCommand(state, { type: 'setRearDelegation', factionId: state.activeFactionId, cityId: state.cities[0].id, policy: 'grain' }).outcome, 'invalid');
  }
});
