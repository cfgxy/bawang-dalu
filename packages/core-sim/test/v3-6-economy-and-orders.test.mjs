import test from 'node:test';
import assert from 'node:assert/strict';
import { computeFactionOrderBudget, computeSeasonalFoodV36, computeSeasonalGoldV36, createGame, dispatchCommand, previewCommand, previewLevyV36, rollOverMonth, serializeSave, stateDigest, loadSave, stepAiOnce, validateStateInvariants } from '../dist/index.js';

const game = (seed = 712) => createGame('modernized', seed, { scenarioId: 'national-campaign' });

test('dynamic levy preview scales with population, order, command, reserve, and garrison space', () => {
  const state = game(); const city = state.cities.find((item) => item.factionId === state.activeFactionId); const officer = state.officers.find((item) => item.cityId === city.id && item.status === 'stationed');
  city.population = 50000; city.gold = 99999; city.food = 99999; city.order = 90; city.garrison = 0;
  const strong = previewLevyV36(city, officer, 10000); const baseline = strong.levyCap;
  city.population = 25000; assert.ok(previewLevyV36(city, officer).levyCap < baseline);
  city.population = 50000; city.order = 50; assert.ok(previewLevyV36(city, officer).levyCap < baseline);
  city.order = 90; officer.baseAttributes.command = 1; assert.ok(previewLevyV36(city, officer).levyCap < baseline);
  city.order = 19; assert.equal(previewLevyV36(city, officer).levyCap, 0);
  city.order = 90; city.population = 5000; assert.equal(previewLevyV36(city, officer).levyCap, 0);
  city.population = 50000; city.garrison = 9990; assert.equal(previewLevyV36(city, officer, 10000).levyCap, 10);
});

test('seasonal gold and food depend on their city yields and order', () => {
  assert.ok(computeSeasonalGoldV36(50000, 90, 90) > computeSeasonalGoldV36(25000, 90, 90));
  assert.ok(computeSeasonalGoldV36(50000, 90, 90) > computeSeasonalGoldV36(50000, 20, 20));
  assert.ok(computeSeasonalFoodV36(50000, 90, 90) > computeSeasonalFoodV36(50000, 20, 20));
});

test('each officer may act once and budget is min of remaining city cap and idle officers', () => {
  const state = game(); const faction = state.factions.find((item) => item.id === state.activeFactionId); const city = state.cities.find((item) => item.factionId === faction.id); const officer = state.officers.find((item) => item.cityId === city.id && item.status === 'stationed');
  city.gold = 500; city.food = 500;
  const before = computeFactionOrderBudget(state, faction.id); assert.equal(before.availableOrders, Math.min(before.orderCap - (faction.ordersUsedThisTurn ?? 0), before.idleOfficerCount));
  const command = { type: 'developCommerce', factionId: faction.id, cityId: city.id, officerId: officer.id };
  assert.equal(previewCommand(state, command).valid, true); const first = dispatchCommand(state, command); assert.equal(first.outcome, 'applied'); assert.equal(first.state.officers.find((item) => item.id === officer.id).actedStrategicThisTurn, true);
  assert.equal(previewCommand(first.state, command).reason, '该将领本回合已执行政令');
  const refreshed = structuredClone(first.state); refreshed.month = 2; rollOverMonth(refreshed);
  assert.equal(refreshed.officers.find((item) => item.id === officer.id).actedStrategicThisTurn, false); assert.equal(refreshed.factions.find((item) => item.id === faction.id).ordersUsedThisTurn, 0);
});

test('order budget limits available actions by cities and idle officers', () => {
  const state = game(); const faction = state.factions[0];
  const budget = computeFactionOrderBudget(state, faction.id); assert.equal(budget.availableOrders, Math.min(budget.orderCap, budget.idleOfficerCount));
  faction.ordersUsedThisTurn = budget.orderCap; assert.equal(computeFactionOrderBudget(state, faction.id).availableOrders, 0);
});

test('save state budget invariants hold after a strategic command', () => {
  const state = game(); const faction = state.factions.find((item) => item.id === state.activeFactionId); const city = state.cities.find((item) => item.factionId === faction.id); const officer = state.officers.find((item) => item.cityId === city.id && item.status === 'stationed'); city.gold = 100; city.food = 100;
  const result = dispatchCommand(state, { type: 'developFarm', factionId: faction.id, cityId: city.id, officerId: officer.id });
  assert.equal(result.outcome, 'applied'); assert.equal(validateStateInvariants(result.state).valid, true);
});


test('monthly transition grows a healthy high farm population and AI consumes each officer once', () => {
  const state = game(); const city = state.cities.find((item) => item.factionId === state.activeFactionId); city.order = 95; city.farm = 100; const population = city.population;
  const next = structuredClone(state); rollOverMonth(next); assert.ok(next.cities.find((item) => item.id === city.id).population > population);
  const aiState = game(88); const factionId = aiState.activeFactionId; const result = stepAiOnce(aiState); assert.ok(result.command);
  const used = result.state.officers.filter((item) => item.factionId === factionId && item.actedStrategicThisTurn); assert.ok(used.length <= 1);
});

test('legacy saves migrate missing officer and faction budget fields', () => {
  const state = game(); const envelope = JSON.parse(serializeSave(state));
  for (const officer of envelope.state.officers) delete officer.actedStrategicThisTurn;
  for (const faction of envelope.state.factions) { delete faction.orderCap; delete faction.ordersUsedThisTurn; }
  envelope.stateDigest = stateDigest(envelope.state);
  const migrated = loadSave(JSON.stringify(envelope));
  assert.ok(migrated.officers.every((officer) => officer.actedStrategicThisTurn === false));
  assert.ok(migrated.factions.every((faction) => faction.ordersUsedThisTurn === 0 && faction.orderCap === migrated.cities.filter((city) => city.factionId === faction.id).length * 5));
  assert.equal(validateStateInvariants(migrated).valid, true);
});
