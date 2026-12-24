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
  const tutorial = createSliceScenario();
  assert.equal(tutorial.year, SCENARIO_START_YEAR);
  assert.equal(tutorial.month, 0);
  assert.deepEqual(tutorial.officers.map(({ name }) => name),
    ['曹操', '夏侯惇', '荀彧', '许褚', '郭嘉', '庞统', '赵云', '诸葛亮', '刘备', '关羽', '张飞', '简雍']);
  assert.ok(tutorial.cities.every((city) => !Object.hasOwn(city, 'rank')));
  assert.ok(tutorial.edges.every((edge) => !Object.hasOwn(edge, 'routeKind') && !Object.hasOwn(edge, 'corridor')));
  for (const { courtesyName, bio, archetype } of tutorial.officers) assert.ok(courtesyName && bio && archetype);
  assert.equal(tutorial.officers.find(({ name }) => name === '张飞').courtesyName, '益德');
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
  assert.deepEqual(state.cities.filter(({ factionId }) => factionId === null).map(({ garrison, defense, fortified }) => [garrison, defense, fortified]),
    Array.from({ length: 6 }, () => [600, 15, true]));
  assert.equal(state.cities[22].factionId, 'faction-001');
  assert.deepEqual([...new Set(state.cities.map(({ region }) => region))],
    ['中原·司兖', '河北·冀并', '江东·扬州', '荆州·襄汉', '益州·巴蜀', '徐淮·沛豫']);
  assert.deepEqual(state.cities.map(({ name }) => name), [
    '许昌', '洛阳', '长安', '濮阳', '邺城', '南皮', '北平', '晋阳', '建业', '吴郡', '会稽', '柴桑',
    '襄阳', '江陵', '长沙', '新野', '成都', '梓潼', '江州', '汉中', '小沛', '汝南', '下邳', '寿春',
  ]);
  const cityName = new Map(state.cities.map(({ id, name }) => [id, name]));
  const route = (a, b) => [a, b].sort().join('↔');
  const routes = new Map(state.edges.map(({ from, to, transitLoss }) => [route(cityName.get(from), cityName.get(to)), transitLoss]));
  for (const [left, right, loss] of [
    ['许昌', '洛阳', 4], ['洛阳', '长安', 6], ['江陵', '柴桑', 7], ['长安', '汉中', 10], ['汉中', '梓潼', 9],
    ['成都', '江州', 6], ['江州', '江陵', 10], ['南皮', '北平', 8], ['吴郡', '会稽', 6], ['下邳', '小沛', 4],
  ]) assert.equal(routes.get(route(left, right)), loss, `${left}↔${right}`);
  for (const { x, y, edges, id } of state.cities) {
    assert.ok(x >= 0 && x <= 1 && y >= 0 && y <= 1);
    assert.deepEqual(edges, state.edges.filter(({ from, to }) => from === id || to === id).map(({ id }) => id));
  }
  valid(state);
});

test('national map metadata covers every city and historical corridor', () => {
  const { cities, edges } = createNationalGame('classic', 1);
  const ranks = {
    capital: ['许昌', '洛阳', '长安', '邺城', '建业', '襄阳', '成都'],
    pass: ['濮阳', '晋阳', '新野', '梓潼', '汉中'],
    neutral: ['柴桑', '寿春'],
    commandery: ['南皮', '北平', '吴郡', '会稽', '江陵', '长沙', '江州', '小沛', '汝南', '下邳'],
  };
  for (const [rank, names] of Object.entries(ranks)) {
    assert.deepEqual(cities.filter((city) => city.rank === rank).map(({ name }) => name), names, rank);
  }
  const cityName = new Map(cities.map(({ id, name }) => [id, name]));
  const kinds = {
    mountain: ['洛阳—长安：函谷潼关', '长安—汉中：秦岭栈道', '邺城—晋阳：太行井陉', '洛阳—晋阳：河东山道',
      '吴郡—会稽：浙东山道', '汉中—梓潼：剑阁蜀道'],
    water: ['寿春—建业：江淮渡口', '下邳—建业：广陵渡江', '建业—柴桑：大江下游', '寿春—柴桑：巢湖水道',
      '襄阳—江陵：汉江水道', '江陵—长沙：湘江水道', '长沙—柴桑：洞庭鄱阳', '江陵—柴桑：赤壁水道', '江州—江陵：三峡水道'],
  };
  for (const [kind, names] of Object.entries(kinds)) {
    assert.deepEqual(edges.filter(({ routeKind }) => routeKind === kind)
      .map(({ from, to, corridor }) => `${cityName.get(from)}—${cityName.get(to)}：${corridor}`), names, kind);
  }
  assert.equal(edges.filter(({ routeKind }) => routeKind === 'road').length, 21);
  for (const { id, corridor } of edges) assert.ok(typeof corridor === 'string' && corridor.trim(), id);
});

test('96 officers and all 144 national names pass historical content and uniqueness checks', () => {
  const state = createNationalGame('classic', 1);
  const { factions, officers, tactics, equipment } = state;
  const names = [...state.cities, ...factions, ...officers, ...tactics, ...equipment].map(({ name }) => name);
  const banned = /\u9738\u738b|namco|\u5360\u4f4d|[\u3040-\u30ff]/iu;
  const outOfPeriod = new Set(['\u5178\u97e6', '\u5b59\u575a', '\u8463\u5353', '\u5415\u5e03', '\u8881\u672f', '\u9648\u5bab', '\u9ad8\u987a',
    '\u59dc\u7ef4', '\u9093\u827e', '\u949f\u4f1a', '\u66f9\u4e15', '\u51cc\u7edf', '\u5468\u4ed3']);
  const archetypes = new Set(['ruler', 'strategist', 'warrior', 'commander', 'admiral', 'civil']);
  assert.equal(state.year, 200);
  assert.equal(state.month, 0);
  assert.deepEqual(factions.map(({ name }) => name), ['曹操军', '袁绍军', '孙权军', '刘表军', '刘璋军', '刘备军']);
  for (const name of ['曹操', '刘备', '孙权', '刘表', '诸葛亮', '关羽', '张飞', '赵云', '袁绍', '司马懿']) {
    assert.ok(officers.some((officer) => officer.name === name), name);
  }
  assert.ok(names.every((name) => typeof name === 'string' && name.length > 1 && !banned.test(name)));
  assert.equal(officers.find(({ name }) => name === '张飞').courtesyName, '益德');
  assert.equal(officers.find(({ name }) => name === '张松').courtesyName, undefined);
  assert.equal(new Set(names).size, 153);
  assert.equal(officers.length, 96);
  assert.equal(officers[95].id, 'officer-096');
  assert.equal(officers.filter(({ status }) => status === 'stationed').length, 60);
  assert.equal(officers.filter(({ status }) => status === 'inactive').length, 36);
  assert.deepEqual(officers[4].tacticIds, ['tactic-ambush', 'tactic-disrupt', 'tactic-feint']);
  for (const field of ['baseAttributes', 'appearance', 'portraitSeed']) {
    assert.equal(new Set(officers.map((officer) => JSON.stringify(officer[field]))).size, 96);
  }
  for (const officer of officers) {
    assert.ok(!outOfPeriod.has(officer.name), officer.name);
    assert.ok(typeof officer.bio === 'string' && officer.bio.trim(), officer.name);
    assert.ok(archetypes.has(officer.archetype), officer.name);
    assert.ok(officer.courtesyName === undefined || typeof officer.courtesyName === 'string' && officer.courtesyName.trim(), officer.name);
    assert.equal(Object.keys(officer.baseAttributes).length, 6);
    assert.ok(officer.loyalty >= 0 && officer.loyalty <= 100);
    assert.ok(officer.tacticIds.every((id) => tactics.some((tactic) => tactic.id === id)));
  }
  assert.deepEqual(tactics.map(({ effect }) => effect), ['burning', 'slowed', 'disrupted', 'disrupted', 'disrupted', 'disrupted', 'rallied', 'rallied', 'fortified']);
  assert.equal(equipment.length, 18);
  assert.equal(factions.length, 6);
});

test('version 1 saves accept omitted historical metadata and reject malformed metadata', () => {
  const state = createSliceScenario();
  for (const officer of state.officers) {
    delete officer.courtesyName;
    delete officer.bio;
    delete officer.archetype;
  }
  const saved = saveGame(state);
  assert.deepEqual(loadGame(saved), state);
  for (const [key, value] of [['courtesyName', ''], ['courtesyName', 1], ['bio', '  '], ['bio', null], ['archetype', 'unknown']]) {
    const envelope = JSON.parse(saved);
    envelope.state.officers[0][key] = value;
    envelope.stateDigest = stateDigest(envelope.state);
    assert.deepEqual(validateStateInvariants(envelope.state).errors, ['invalid officer metadata officer-001']);
    assert.throws(() => loadGame(JSON.stringify(envelope)), SaveRejectedError);
  }
});

test('version 1 saves accept omitted map metadata and reject malformed map metadata', () => {
  const state = createNationalGame('classic', 1);
  assert.deepEqual(loadGame(saveGame(state)), state);
  for (const city of state.cities) delete city.rank;
  for (const edge of state.edges) {
    delete edge.routeKind;
    delete edge.corridor;
  }
  valid(state);
  const saved = saveGame(state);
  assert.deepEqual(loadGame(saved), state);
  for (const [collection, key, value, error] of [
    ['cities', 'rank', 'city', 'invalid city rank city-001'],
    ['cities', 'rank', null, 'invalid city rank city-001'],
    ['edges', 'routeKind', 'plain', 'invalid edge metadata edge-001'],
    ['edges', 'routeKind', null, 'invalid edge metadata edge-001'],
    ['edges', 'corridor', '', 'invalid edge metadata edge-001'],
    ['edges', 'corridor', ' \t ', 'invalid edge metadata edge-001'],
    ['edges', 'corridor', 1, 'invalid edge metadata edge-001'],
    ['edges', 'corridor', null, 'invalid edge metadata edge-001'],
  ]) {
    const envelope = JSON.parse(saved);
    envelope.state[collection][0][key] = value;
    envelope.stateDigest = stateDigest(envelope.state);
    assert.deepEqual(validateStateInvariants(envelope.state).errors, [error]);
    assert.throws(() => loadGame(JSON.stringify(envelope)), SaveRejectedError);
  }
});

test('equipment has one slot per category and derives buffs without changing the base', () => {
  let state = createNationalGame('modernized', 1);
  const officerId = state.officers[0].id;
  const factionId = state.officers[0].factionId;
  const base = structuredClone(state.officers[0].baseAttributes);
  const move = (equipmentId) => ({ type: 'transferEquipment', factionId, officerId, equipmentId });
  const existingWeapon = state.equipment.find((item) => item.holderOfficerId === officerId && item.category === 'weapon');
  existingWeapon.holderOfficerId = null;
  existingWeapon.ownerType = 'cityVault';
  existingWeapon.ownerFactionId = factionId;
  existingWeapon.ownerCityId = state.officers[0].cityId;
  state.officers[0].equipmentIds = state.officers[0].equipmentIds.filter((id) => id !== existingWeapon.id);
  for (const category of ['weapon']) {
    const items = state.equipment.filter((item) => item.category === category);
    const first = items.find((item) => item.id !== existingWeapon.id && item.ownerType === 'cityVault'
      && item.ownerFactionId === factionId && item.ownerCityId === state.officers[0].cityId);
    const second = existingWeapon.id === first.id ? items.find((item) => item.id !== first.id) : existingWeapon;
    state = apply(state, move(first.id));
    assert.equal(dispatchCommand(state, move(second.id)).reason, 'equipment slot occupied');
  }
  assert.deepEqual(state.officers[0].baseAttributes, base);
  assert.equal(state.officers[0].equipmentIds.length, 2);
  assert.ok(derivedOfficerAttributes(state, officerId).martial > base.martial);
  assert.ok(derivedOfficerAttributes(state, officerId).martial > base.martial);
  valid(state);
  assert.equal(createGame().equipment[0].category, 'armor');
});

test('equipment transfers only from the unheld pool or another friendly stationed officer', () => {
  let state = createNationalGame('modernized', 11);
  const factionId = state.activeFactionId;
  const [original, recipient] = state.officers;
  const rival = state.officers.find((officer) => officer.factionId !== null && officer.factionId !== factionId);
  const equipmentId = state.equipment.find((item) => item.ownerType === 'cityVault' && item.ownerFactionId === factionId
    && item.ownerCityId === original.cityId
    && !original.equipmentIds.some((id) => state.equipment.find((gear) => gear.id === id)?.category === item.category)
    && !recipient.equipmentIds.some((id) => state.equipment.find((gear) => gear.id === id)?.category === item.category)).id;
  const move = (officerId) => ({ type: 'transferEquipment', factionId, officerId, equipmentId });
  const rejects = (snapshot, command) => {
    assert.deepEqual(previewCommand(snapshot, command), { valid: false, reason: 'invalid equipment transfer' });
    const result = dispatchCommand(snapshot, command);
    assert.equal(result.outcome, 'invalid');
    assert.equal(result.reason, 'invalid equipment transfer');
    assert.strictEqual(result.state, snapshot);
  };
  const enemyHeld = structuredClone(state);
  enemyHeld.equipment.find(({ id }) => id === equipmentId).holderOfficerId = rival.id;
  enemyHeld.equipment.find(({ id }) => id === equipmentId).ownerType = 'officer';
  enemyHeld.equipment.find(({ id }) => id === equipmentId).ownerFactionId = rival.factionId;
  enemyHeld.equipment.find(({ id }) => id === equipmentId).ownerCityId = rival.cityId;
  enemyHeld.officers.find(({ id }) => id === rival.id).equipmentIds.push(equipmentId);
  valid(enemyHeld);
  rejects(enemyHeld, move(recipient.id));

  state = apply(state, move(original.id));
  assert.equal(state.equipment.find(({ id }) => id === equipmentId).holderOfficerId, original.id);
  rejects(state, move(original.id));
  state = apply(state, move(recipient.id));
  assert.equal(state.equipment.find(({ id }) => id === equipmentId).holderOfficerId, recipient.id);
  assert.ok(!state.officers[0].equipmentIds.includes(equipmentId));
  assert.ok(state.officers[1].equipmentIds.includes(equipmentId));
  assert.equal(state.factions[0].commandsRemaining, 2);
  valid(state);

  const captured = structuredClone(state);
  captured.cities[0].stationedOfficers = captured.cities[0].stationedOfficers.filter((id) => id !== recipient.id);
  Object.assign(captured.officers[1], { status: 'captured', cityId: null, captorFactionId: rival.factionId });
  captured.equipment.find(({ id }) => id === equipmentId).ownerCityId = null;
  captured.factions[0].successorOfficerId = captured.officers[2].id;
  valid(captured);
  rejects(captured, move(original.id));
});

test('terrain movement and attack range respond to troop type, mount, and slow', () => {
  assert.equal(troopProfiles.mobile.attackRange, 1);
  assert.equal(troopProfiles.guard.attackRange, 1);
  assert.equal(troopProfiles.naval.attackRange, 2);
  assert.equal(troopProfiles.archer.attackRange, 3);
  assert.equal(troopProfiles.naval.terrainCosts.water, 1);
  assert.equal(troopProfiles.archer.terrainCosts.water, 3);
  const state = apply(createNationalGame('modernized', 7), { type: 'dispatchExpedition', factionId: 'faction-001', sourceCityId: 'city-001', targetCityId: 'city-004', commanderId: 'officer-001' });
  const [actor, target] = state.battle.units;
  actor.x = 0; actor.y = 0; target.x = 2; target.y = 0;
  state.battle.tiles = [{ x: 0, y: 0, terrain: 'water' }, { x: 1, y: 0, terrain: 'water' }, { x: 2, y: 0, terrain: 'plain' },
    { x: 0, y: 1, terrain: 'mountain' }, { x: 0, y: 2, terrain: 'water' }];
  const attack = { type: 'battleAttack', attackerUnitId: actor.id, defenderUnitId: target.id };
  const canReach = (x, y) => computeReachableTiles(state, actor.id).some((point) => point.x === x && point.y === y);
  const officer = state.officers[0];
  officer.equipmentIds = officer.equipmentIds.filter((id) => state.equipment.find((item) => item.id === id)?.category !== 'mount');
  for (const [troopType, reachable] of [['mobile', true], ['guard', false], ['naval', true]]) {
    officer.troopType = troopType;
    assert.equal(previewCommand(state, attack).valid, troopType === 'naval');
    assert.equal(canReach(0, 2), reachable);
  }
  officer.troopType = 'guard';
  assert.equal(canReach(0, 2), false);
  officer.equipmentIds.push('equipment-009');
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
    assert.equal(next.prng.cursor, 13);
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
      (envelope) => { envelope.saveVersion = 99; },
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
