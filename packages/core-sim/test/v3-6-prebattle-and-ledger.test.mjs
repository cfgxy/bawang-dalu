import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, dispatchCommand, findConnectedFriendlyRetreatCities, validateStateInvariants } from '../dist/index.js';

const game = (seed = 991) => createGame('modernized', seed, { scenarioId: 'national-campaign' });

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
