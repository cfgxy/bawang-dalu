import assert from 'node:assert/strict';
import test from 'node:test';
import { createGame, dispatchCommand, generateBattleMap, mapTemplateForCity, validateStateInvariants, serializeSave, loadSave, nationalTacticChance } from '@bawang-dalu/core-sim';

test('four deterministic national maps are 9x7 with camps and template terrain', () => {
  for (const template of ['central-citadel', 'jiangdong-waterfront', 'bashu-mountain-pass', 'northern-plains']) {
    const a = generateBattleMap(template, 7, 50); const b = generateBattleMap(template, 7, 50);
    assert.deepEqual(a, b); assert.equal(a.tiles.length, 63); assert.equal(a.width, 9); assert.equal(a.height, 7);
    assert.equal(a.tiles.filter((tile) => tile.terrain === 'camp').length, 2);
  }
});
test('region mapping is stable', () => {
  assert.equal(mapTemplateForCity({ region: '江东·扬州', rank: 'capital' }), 'jiangdong-waterfront');
  assert.equal(mapTemplateForCity({ region: '益州·巴蜀', rank: 'capital' }), 'bashu-mountain-pass');
  assert.equal(mapTemplateForCity({ region: '河北·冀并', rank: 'capital' }), 'northern-plains');
});
test('national dispatch creates multi-unit 9x7 battle and gathers defenders', () => {
  const state = createGame('modernized', 4, { scenarioId: 'national-campaign' });
  const result = dispatchCommand(state, { type: 'dispatchExpedition', factionId: 'faction-001', sourceCityId: 'city-001', targetCityId: 'city-004', commanderId: 'officer-001', officerIds: ['officer-001', 'officer-002'], supplyFood: 20 });
  assert.equal(result.outcome, 'applied'); assert.equal(result.state.battle?.width, 9); assert.equal(result.state.battle?.height, 7); assert.ok((result.state.battle?.units.length ?? 0) >= 2);
  assert.deepEqual(validateStateInvariants(result.state), { valid: true, errors: [] });
});
test('national tactic chance is bounded and distance-sensitive', () => {
  assert.equal(nationalTacticChance(85, 65, 2, 1, 10, 20, 2), 77); assert.ok(nationalTacticChance(50, 50, 0, 0, 0, 0, 9) >= 10);
});
test('national save round trips with v2 content revision', () => {
  const state = createGame('modernized', 8, { scenarioId: 'national-campaign' });
  const loaded = loadSave(serializeSave(state)); assert.equal(loaded.economyModel, 'seasonal-v2'); assert.equal(loaded.contentRevision, 'v2.0-b');
  assert.deepEqual(validateStateInvariants(loaded), { valid: true, errors: [] });
});
test('national dispatch rejects starving source and cooldown target', () => {
  const state = createGame('modernized', 9, { scenarioId: 'national-campaign' }); state.cities[0].starving = true;
  const command = { type: 'dispatchExpedition', factionId: 'faction-001', sourceCityId: 'city-001', targetCityId: 'city-004', commanderId: 'officer-001' };
  assert.equal(dispatchCommand(state, command).outcome, 'invalid'); state.cities[0].starving = false; state.cities[0].cooldownMonths = 1; assert.equal(dispatchCommand(state, command).outcome, 'invalid');
});
test('all roster records retain exact historical fields', () => {
  const state = createGame('modernized', 10, { scenarioId: 'national-campaign' }); assert.equal(state.officers.length, 96);
  assert.equal(new Set(state.officers.map((officer) => officer.id)).size, 96); assert.equal(new Set(state.officers.map((officer) => officer.name)).size, 96);
  assert.ok(state.officers.every((officer) => officer.nativePlace && officer.sourceRef && officer.bio && officer.bio.length >= 70 && officer.bio.length <= 120));
});
test('same seed national dispatch is byte deterministic', () => {
  const make = () => { const state = createGame('modernized', 13, { scenarioId: 'national-campaign' }); return dispatchCommand(state, { type: 'dispatchExpedition', factionId: 'faction-001', sourceCityId: 'city-001', targetCityId: 'city-004', commanderId: 'officer-001', officerIds: ['officer-001', 'officer-002'], supplyFood: 20 }).state; };
  assert.equal(JSON.stringify(make()), JSON.stringify(make()));
});
