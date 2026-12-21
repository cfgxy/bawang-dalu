import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createGame, createNationalGame, createSliceScenario, listScenarios, dispatchCommand, previewCommand,
  validateStateInvariants, derivedOfficerAttributes, computeReachableTiles, troopProfiles,
  stateDigest, saveGame, loadGame, seedPrng, SaveRejectedError, SCENARIO_START_YEAR,
} from '@bawang-dalu/core-sim';

const playerIds = Array.from({ length: 6 }, (_, index) => `faction-00${index + 1}`);
const valid = (state) => assert.deepEqual(validateStateInvariants(state), { valid: true, errors: [] });
function apply(state, command) {
  const result = dispatchCommand(state, command);
  assert.equal(result.outcome, 'applied', result.reason);
  return result.state;
}

function reachableCities(state, skipEdge) {
  const reached = new Set([state.cities[0].id]);
  for (const cityId of reached) for (const edge of state.edges) {
    if (edge.id === skipEdge) continue;
    if (edge.from === cityId) reached.add(edge.to);
    if (edge.to === cityId) reached.add(edge.from);
  }
  return reached.size;
}

test('five-city default and discoverable national campaign', () => {
  assert.deepEqual(createGame('classic', 1), createSliceScenario('classic', 1));
  assert.equal(createSliceScenario().year, SCENARIO_START_YEAR);
  assert.equal(createSliceScenario().month, 0);
  assert.deepEqual(createGame('modernized', 2), createGame('modernized', 2, { scenarioId: 'five-city' }));
  assert.deepEqual(listScenarios().map(({ id }) => id), ['five-city', 'national-campaign']);
  assert.throws(() => createNationalGame('classic', 1, { playerFactionId: 'absent' }), RangeError);
});

test('national graph has 24 reciprocal cities, distinct regions, and inter-region chokepoints', () => {
  const state = createNationalGame('classic', 1);
  assert.equal(state.cities.length, 24);
  assert.equal(state.cities[23].id, 'city-024');
  assert.equal(state.edges.length, 36);
  assert.equal(new Set(state.edges.map(({ from, to }) => [from, to].sort().join())).size, 36);
  assert.equal(reachableCities(state), 24);
  assert.ok(state.edges.filter(({ id }) => reachableCities(state, id) < 24).length >= 2);
  assert.deepEqual(playerIds.map((id) => state.cities.filter(({ factionId }) => factionId === id).length), [4, 3, 3, 3, 3, 2]);
  assert.deepEqual(state.cities.filter(({ factionId }) => factionId === null).map(({ id }) => id),
    ['city-004', 'city-008', 'city-012', 'city-016', 'city-020', 'city-024']);
  assert.equal(state.cities[22].factionId, 'faction-001');
  assert.deepEqual([...new Set(state.cities.map(({ region }) => region))],
    ['中原·兖豫', '河北·冀青', '江东·扬州', '荆州·襄汉', '益州·巴蜀', '关中·司凉']);
  for (const { x, y, edges, id } of state.cities) {
    assert.ok(x >= 0 && x <= 1 && y >= 0 && y <= 1);
    assert.deepEqual(edges, state.edges.filter(({ from, to }) => from === id || to === id).map(({ id }) => id));
  }
  valid(state);
});

test('96 officers and all 144 national names pass historical content and uniqueness checks', () => {
  const state = createNationalGame('classic', 1);
  const { cities, factions, officers, tactics, equipment } = state;
  const names = [...cities, ...factions, ...officers, ...tactics, ...equipment].map(({ name }) => name);
  const banned = /霸王|namco|占位|[\u3040-\u30ff]/iu;
  assert.equal(state.year, 189);
  assert.equal(state.month, 0);
  assert.deepEqual(factions.map(({ name }) => name), ['曹操军', '袁绍军', '孙坚军', '刘备军', '刘璋军', '董卓军']);
  for (const name of ['许昌', '洛阳', '长安', '建业', '成都', '襄阳']) assert.ok(cities.some((city) => city.name === name), name);
  for (const name of ['曹操', '刘备', '孙坚', '诸葛亮', '关羽', '张飞', '赵云', '吕布', '董卓', '袁绍', '司马懿']) {
    assert.ok(officers.some((officer) => officer.name === name), name);
  }
  assert.ok(names.every((name) => typeof name === 'string' && name.length > 1 && !banned.test(name)));
  assert.equal(new Set(names).size, 144);
  assert.equal(officers.length, 96);
  assert.equal(officers[95].id, 'officer-096');
  assert.equal(officers.filter(({ status }) => status === 'stationed').length, 60);
  assert.equal(officers.filter(({ status }) => status === 'inactive').length, 36);
  assert.deepEqual(officers[4].tacticIds, ['tactic-ambush', 'tactic-repair']);
  for (const field of ['baseAttributes', 'appearance', 'portraitSeed']) {
    assert.equal(new Set(officers.map((officer) => JSON.stringify(officer[field]))).size, 96);
  }
  for (const officer of officers) {
    assert.equal(Object.keys(officer.baseAttributes).length, 6);
    assert.ok(officer.loyalty >= 0 && officer.loyalty <= 100);
    assert.ok(officer.tacticIds.every((id) => tactics.some((tactic) => tactic.id === id)));
  }
  assert.deepEqual(tactics.map(({ effect }) => effect), ['disrupted', 'rallied', 'burning', 'slowed', 'disrupted', 'fortified']);
  assert.equal(equipment.length, 12);
  assert.equal(factions.length, 6);
});

test('equipment has one slot per category and derives buffs without changing the base', () => {
  let state = createNationalGame('modernized', 1);
  const officerId = state.officers[0].id;
  const factionId = state.officers[0].factionId;
  const base = structuredClone(state.officers[0].baseAttributes);
  const move = (equipmentId) => ({ type: 'transferEquipment', factionId, officerId, equipmentId });
  for (const category of ['weapon', 'armor', 'mount']) {
    const [first, second] = state.equipment.filter((item) => item.category === category);
    state = apply(state, move(first.id));
    assert.equal(dispatchCommand(state, move(second.id)).reason, 'equipment slot occupied');
  }
  assert.deepEqual(state.officers[0].baseAttributes, base);
  assert.equal(state.officers[0].equipmentIds.length, 3);
  assert.ok(derivedOfficerAttributes(state, officerId).martial > base.martial);
  assert.ok(derivedOfficerAttributes(state, officerId).defense > base.defense);
  valid(state);
  assert.equal(createGame().equipment[0].category, 'armor');
});

test('equipment transfers only from the unheld pool or another friendly stationed officer', () => {
  let state = createNationalGame('modernized', 11);
  const factionId = state.activeFactionId;
  const [original, recipient] = state.officers;
  const rival = state.officers.find((officer) => officer.factionId !== null && officer.factionId !== factionId);
  const equipmentId = state.equipment[0].id;
  const move = (officerId) => ({ type: 'transferEquipment', factionId, officerId, equipmentId });
  const rejects = (snapshot, command) => {
    assert.deepEqual(previewCommand(snapshot, command), { valid: false, reason: 'invalid equipment transfer' });
    const result = dispatchCommand(snapshot, command);
    assert.equal(result.outcome, 'invalid');
    assert.equal(result.reason, 'invalid equipment transfer');
    assert.strictEqual(result.state, snapshot);
  };
  const enemyHeld = structuredClone(state);
  enemyHeld.equipment[0].holderOfficerId = rival.id;
  enemyHeld.officers.find(({ id }) => id === rival.id).equipmentIds.push(equipmentId);
  valid(enemyHeld);
  rejects(enemyHeld, move(recipient.id));

  state = apply(state, move(original.id));
  assert.equal(state.equipment[0].holderOfficerId, original.id);
  rejects(state, move(original.id));
  state = apply(state, move(recipient.id));
  assert.equal(state.equipment[0].holderOfficerId, recipient.id);
  assert.deepEqual(state.officers[0].equipmentIds, []);
  assert.deepEqual(state.officers[1].equipmentIds, [equipmentId]);
  assert.equal(state.factions[0].commandsRemaining, 2);
  valid(state);

  const captured = structuredClone(state);
  captured.cities[0].stationedOfficers = captured.cities[0].stationedOfficers.filter((id) => id !== recipient.id);
  Object.assign(captured.officers[1], { status: 'captured', cityId: null, captorFactionId: rival.factionId });
  captured.factions[0].successorOfficerId = captured.officers[2].id;
  valid(captured);
  rejects(captured, move(original.id));
});

test('terrain movement and attack range respond to troop type, mount, and slow', () => {
  assert.deepEqual(troopProfiles, {
    mobile: { movement: 4, terrainCosts: { plain: 1, water: 2, mountain: 3 }, attackRange: 1 },
    guard: { movement: 3, terrainCosts: { plain: 1, water: 3, mountain: 2 }, attackRange: 1 },
    naval: { movement: 3, terrainCosts: { plain: 2, water: 1, mountain: 3 }, attackRange: 2 },
  });
  const state = apply(createNationalGame('modernized', 7), { type: 'dispatchExpedition', factionId: 'faction-001', sourceCityId: 'city-001', targetCityId: 'city-004', commanderId: 'officer-001' });
  const [actor, target] = state.battle.units;
  actor.x = 0; actor.y = 0; target.x = 2; target.y = 0;
  state.battle.tiles = [{ x: 0, y: 0, terrain: 'water' }, { x: 1, y: 0, terrain: 'water' }, { x: 2, y: 0, terrain: 'plain' },
    { x: 0, y: 1, terrain: 'mountain' }, { x: 0, y: 2, terrain: 'water' }];
  const attack = { type: 'battleAttack', attackerUnitId: actor.id, defenderUnitId: target.id };
  const canReach = (x, y) => computeReachableTiles(state, actor.id).some((point) => point.x === x && point.y === y);
  for (const troopType of ['mobile', 'guard', 'naval']) {
    const officer = state.officers[0]; officer.troopType = troopType;
    assert.equal(previewCommand(state, attack).valid, troopType === 'naval');
    assert.equal(canReach(0, 2), false);
  }
  state.officers[0].equipmentIds.push('equipment-009');
  state.equipment[8].holderOfficerId = 'officer-001';
  assert.equal(canReach(0, 2), true);
  actor.statusEffects = [{ kind: 'slowed', remainingRounds: 2 }];
  assert.equal(canReach(0, 2), false);
});

for (const ruleMode of ['classic', 'modernized']) for (const playerFactionId of playerIds) {
  test(`month one and deterministic save roundtrip: ${ruleMode}/${playerFactionId}`, () => {
    const options = { scenarioId: 'national-campaign', playerFactionId, aiDifficulty: 'advanced' };
    const initial = createGame(ruleMode, 17, options);
    assert.deepEqual(initial, createNationalGame(ruleMode, 17, options));
    assert.deepEqual(initial.factions.filter(({ player }) => player).map(({ id }) => id), [playerFactionId]);
    assert.equal(initial.aiDifficulty, 'advanced');
    assert.equal(initial.activeFactionId, playerFactionId);
    assert.equal(initial.diplomacy.length, 15);
    const advance = (state) => {
      const seen = new Set();
      while (state.month === 0) {
        assert.ok(!seen.has(state.activeFactionId)); seen.add(state.activeFactionId);
        state = apply(state, { type: 'endFactionTurn', factionId: state.activeFactionId });
        valid(state);
      }
      assert.equal(seen.size, 6);
      return state;
    };
    const next = advance(initial), loaded = loadGame(saveGame(next));
    assert.equal(next.month, 1);
    assert.equal(next.activeFactionId, playerFactionId);
    assert.equal(next.prng.cursor, 0);
    assert.equal(stateDigest(loaded), stateDigest(next));
    assert.equal(stateDigest(next), stateDigest(advance(loadGame(saveGame(initial)))));
  });
}

for (const scenarioId of ['five-city', 'national-campaign']) {
  test(`${scenarioId} saves reject malformed, unsupported, tampered and invalid snapshots`, () => {
    const state = createGame('modernized', 19, { scenarioId });
    const save = saveGame(state);
    assert.throws(() => loadGame('{'), SaveRejectedError);
    for (const tamper of [
      (envelope) => { envelope.saveVersion = 2; },
      (envelope) => { envelope.stateDigest = '0000000000000000'; },
      (envelope) => { envelope.prng.cursor += 1; },
      (envelope) => { envelope.state.prng = seedPrng(20); envelope.stateDigest = stateDigest(envelope.state); },
      (envelope) => { envelope.state.cities[0].gold = -1; envelope.stateDigest = stateDigest(envelope.state); },
      (envelope) => { envelope.state.undoAudit = null; envelope.stateDigest = stateDigest(envelope.state); },
    ]) {
      const envelope = JSON.parse(save); tamper(envelope);
      assert.throws(() => loadGame(JSON.stringify(envelope)), SaveRejectedError);
    }
  });
}
