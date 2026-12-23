import assert from 'node:assert/strict';
import test from 'node:test';
import { commandQuotaForCityCount, createGame, dispatchCommand, loadSave, marketFoodPrices, officerCarryCap, serializeSave, seasonalFoodIncome, seasonalGoldIncome, validateStateInvariants } from '../dist/index.js';

test('v2 seasonal formulas and quota contract', () => {
  assert.equal(commandQuotaForCityCount(3), 3); assert.equal(commandQuotaForCityCount(4), 4); assert.equal(commandQuotaForCityCount(5), 5); assert.equal(commandQuotaForCityCount(8), 7); assert.equal(commandQuotaForCityCount(9), 8);
  assert.equal(seasonalGoldIncome(60000, 60, 70, 1.15), 1131);
  assert.equal(seasonalFoodIncome(60000, 65, 70, 1.15), 1359);
  const prices = marketFoodPrices(3, 70, 60); assert.ok(prices.buyPrice - prices.sellPrice >= 3);
});

test('national scenario has complete roster, equipment and save v2', () => {
  const state = createGame('classic', 7, { scenarioId: 'national-campaign' });
  assert.equal(state.cities.length, 24); assert.equal(state.officers.length, 96); assert.equal(state.equipment.length, 18);
  assert.equal(state.tactics.length, 9); assert.equal(state.economyModel, 'seasonal-v2');
  assert.ok(state.officers.every((officer) => officer.bio && officer.bio.length >= 70 && officer.bio.length <= 120 && officer.nativePlace && officer.sourceRef));
  assert.deepEqual(JSON.parse(serializeSave(state)).saveVersion, 2); assert.deepEqual(validateStateInvariants(state), { valid: true, errors: [] });
  const restored = loadSave(serializeSave(state)); assert.equal(restored.officers.length, 96);
});

test('national domestic and troop commands preserve invariants', () => {
  let state = createGame('classic', 9, { scenarioId: 'national-campaign' }); const factionId = state.activeFactionId; const city = state.cities.find((item) => item.factionId === factionId); assert.ok(city);
  const officerId = city.stationedOfficers[0]; const officer = state.officers.find((item) => item.id === officerId); assert.ok(officer);
  const result = dispatchCommand(state, { type: 'developFarm', factionId, cityId: city.id, officerId }); assert.equal(result.outcome, 'applied'); state = result.state;
  assert.equal(state.officers.find((item) => item.id === officerId).stamina, 85);
  assert.ok(officerCarryCap(state.officers.find((item) => item.id === officerId)) >= 200);
  assert.deepEqual(validateStateInvariants(state), { valid: true, errors: [] });
});
