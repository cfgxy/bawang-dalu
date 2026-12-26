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

test('ingame codex conceals unseen and unappeared officers without query side channels', () => {
  const state = createGame('classic', 11, { scenarioId: 'national-campaign', ruleset: 'v3-p2' });
  const hiddenOfficer = state.officers.find((officer) => officer.status === 'inactive' && !officer.discovered);
  assert.ok(hiddenOfficer, 'fixture needs an undiscovered inactive officer');
  const hidden = queryOfficerCodex({ mode: 'ingame', state, viewerFactionId: state.activeFactionId })
    .entries.find((entry) => entry.id === hiddenOfficer.id);
  assert.ok(hidden);
  assert.equal(hidden.visibility, 'unseen');
  assert.equal(hidden.name, '未见');
  assert.notEqual(hidden.name, hiddenOfficer.name);

  const assertRedacted = (entry, officer, label) => {
    for (const key of ['courtesyName', 'bio', 'traitId', 'discoveryCityId']) assert.equal(Object.hasOwn(entry, key), false, `${label} must omit ${key}`);
    assert.equal(entry.initialFactionId, null);
    assert.deepEqual(entry.attributes, { martial: 0, intellect: 0, command: 0, defense: 0, politics: 0, charisma: 0 });
    assert.deepEqual(entry.tacticIds, []);
    assert.equal(entry.cityId, null);
    assert.equal(entry.loyalty, null);
    assert.equal(entry.recruitable, false);
    assert.equal(entry.locationLabel, label);
    assert.notEqual(entry.name, officer.name);
  };
  assertRedacted(hidden, hiddenOfficer, '未见');
  const secretSearch = queryOfficerCodex({ mode: 'ingame', state, viewerFactionId: state.activeFactionId, query: hiddenOfficer.name }).entries;
  assert.equal(secretSearch.some((entry) => entry.id === hiddenOfficer.id), false, 'search must not return the concealed officer');

  const unappearedOfficer = state.officers.find((officer) => officer.id.startsWith('officer-') && officer.discovered);
  assert.ok(unappearedOfficer, 'fixture needs a discovered historical officer');
  unappearedOfficer.availableFromYear = state.year + 1;
  const unappeared = queryOfficerCodex({ mode: 'ingame', state, viewerFactionId: state.activeFactionId })
    .entries.find((entry) => entry.id === unappearedOfficer.id);
  assert.ok(unappeared);
  assert.equal(unappeared.visibility, 'unappeared');
  assert.equal(unappeared.name, '未登场');
  assertRedacted(unappeared, unappearedOfficer, '未登场');
});

test('archive codex retains all 96 historical names, bios, attributes, and trait assignments', () => {
  const entries = queryOfficerCodex({ mode: 'archive' }).entries;
  assert.equal(entries.length, 96);
  const dedicatedIds = new Set(['officer-001', 'officer-003', 'officer-004', 'officer-006', 'officer-009', 'officer-010', 'officer-011', 'officer-021', 'officer-022', 'officer-035', 'officer-051', 'officer-052', 'officer-053', 'officer-054', 'officer-061', 'officer-096']);
  const commonTraitIds = new Set(['breakthrough', 'steadfast', 'precision', 'tidewise']);
  assert.ok(entries.every((entry) => entry.name && entry.bio && entry.traitId && Object.values(entry.attributes).every((value) => value > 0)));
  assert.equal(entries.filter((entry) => dedicatedIds.has(entry.id)).length, 16);
  assert.equal(entries.filter((entry) => commonTraitIds.has(entry.traitId)).length, 80);
});
