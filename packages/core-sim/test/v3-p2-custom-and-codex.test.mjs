import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, loadSave, queryOfficerCodex, serializeSave, validateCustomFactionConfig, validateStateInvariants } from '../dist/index.js';

const config = (siteCityId = 'city-004') => ({ name: '穿越者', flagColor: 1, flagPattern: 0, attributes: { martial: 70, intellect: 70, command: 70, defense: 70, politics: 70, charisma: 70 }, siteCityId, retainers: ['cavalry', 'civil'] });

test('custom faction config validates range, sum, site and unique retainers', () => {
  assert.equal(validateCustomFactionConfig(config()).valid, true);
  assert.equal(validateCustomFactionConfig({ ...config(), name: ' ', retainers: ['civil', 'civil'] }).valid, false);
  assert.equal(validateCustomFactionConfig({ ...config(), attributes: { ...config().attributes, martial: 91 } }).valid, false);
  assert.equal(validateCustomFactionConfig({ ...config(), siteCityId: 'city-001' }).valid, false);
});

test('v3-p2 custom faction adds three officers without changing historical roster', () => {
  const state = createGame('classic', 7, { scenarioId: 'national-campaign', ruleset: 'v3-p2', customFaction: config() });
  assert.equal(state.cities.length, 24); assert.equal(state.factions.length, 7); assert.equal(state.officers.length, 99);
  assert.deepEqual(state.officers.filter((officer) => officer.id.startsWith('custom-')).map((officer) => officer.troops), [150, 150, 150]);
  assert.equal(validateStateInvariants(state).valid, true);
  assert.equal(JSON.parse(serializeSave(state)).saveVersion, 3);
  assert.equal(loadSave(serializeSave(state)).customFactionMeta?.siteCityId, 'city-004');
});

test('custom random site is deterministic and codex is read-only', () => {
  const a = createGame('classic', 8, { scenarioId: 'national-campaign', ruleset: 'v3-p2', customFaction: { ...config(), siteCityId: 'random' } });
  const b = createGame('classic', 8, { scenarioId: 'national-campaign', ruleset: 'v3-p2', customFaction: { ...config(), siteCityId: 'random' } });
  assert.equal(a.customFactionMeta?.siteCityId, b.customFactionMeta?.siteCityId); assert.equal(a.prng.cursor, 0);
  const before = JSON.stringify(a); const archive = queryOfficerCodex({ mode: 'archive' }); assert.equal(archive.entries.length, 96); assert.equal(JSON.stringify(a), before);
  const ingame = queryOfficerCodex({ mode: 'ingame', state: a, viewerFactionId: a.activeFactionId }); assert.deepEqual(ingame.knownClueCities, []);
});
