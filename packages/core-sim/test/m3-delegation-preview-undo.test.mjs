import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createGame, createNationalGame, dispatchCommand, previewCommand, stateDigest, saveGame, loadGame,
  seedPrng, drawUint32, validateStateInvariants,
} from '@bawang-dalu/core-sim';

const factionId = 'faction-001';
const cityId = 'city-001';
const farm = { type: 'developFarm', factionId, cityId };
const build = { type: 'buildDefense', factionId, cityId };
const pass = { type: 'endFactionTurn', factionId };
const undo = { type: 'undoLastCommand' };
const ship = { type: 'dispatchExpedition', factionId, sourceCityId: cityId, targetCityId: 'city-004', commanderId: 'officer-001' };
const attack = { type: 'battleAttack', attackerUnitId: 'unit-attacker', defenderUnitId: 'unit-defender' };
const getCity = (state, id) => state.cities.find((entry) => entry.id === id);
function act(state, command) {
  const result = dispatchCommand(state, command);
  assert.equal(result.outcome, 'applied', result.reason);
  return result;
}
const apply = (state, command) => act(state, command).state;

test('build defense caps, and batched domestic actions are equivalent and atomic on rejection', () => {
  const state = createNationalGame('modernized', 1);
  state.cities[0].defense = 96; state.cities[0].fortified = false;
  const bad = { type: 'batchDomestic', factionId, commands: [farm, build, { type: 'levyTroops', factionId, cityId, amount: 100_000 }] };
  const result = dispatchCommand(state, bad);
  assert.equal(result.reason, 'batch precheck failed');
  assert.equal(result.eventLog[0].failedIndex, 2);
  assert.equal(result.eventLog[0].detail, 'invalid levy');
  assert.strictEqual(result.state, state);
  assert.equal(state.cities[0].defense, 96);
  assert.equal(state.cities[0].fortified, false);
  assert.equal(state.factions[0].commandsRemaining, 4);
  const commands = [farm, build, { ...bad.commands[2], amount: 20 }];
  const bulk = apply(state, { ...bad, commands });
  const sequential = commands.reduce(apply, state);
  assert.deepEqual(bulk.cities, sequential.cities);
  assert.deepEqual(bulk.factions, sequential.factions);
  assert.equal(bulk.cities[0].defense, 100);
  assert.equal(bulk.cities[0].fortified, true);
  assert.equal(bulk.cities[0].gold, state.cities[0].gold - 54);
  assert.equal(dispatchCommand(bulk, build).reason, 'defense unavailable');
  assert.equal(dispatchCommand(state, { ...bad, factionId: 'faction-002', commands }).outcome, 'invalid');
});

test('delegation only spends remaining domestic quota and stops after clearing', () => {
  let state = createNationalGame('modernized', 42);
  // Include a real detainee so a hands-off roster assertion checks prisoner custody too.
  const hold = getCity(state, 'city-022');
  const prisonerId = hold.stationedOfficers.pop();
  const prisoner = state.officers.find(({ id }) => id === prisonerId);
  Object.assign(prisoner, { status: 'captured', cityId: null, captorFactionId: factionId });
  for (const [id, policy] of [['city-001', 'defense'], ['city-002', 'commerce'], ['city-003', 'farm'], ['city-023', 'balanced']]) {
    state = apply(state, { type: 'setDelegation', factionId, cityId: id, policy });
  }
  for (let index = 0; index < 3; index += 1) state = apply(state, farm);
  const worker = state.officers.filter(({ status, cityId }) => status === 'stationed' && cityId === 'city-001')
    .sort((a, b) => b.baseAttributes.command - a.baseAttributes.command || a.id.localeCompare(b.id))[0];
  const ensured = act(state, pass);
  assert.deepEqual(ensured.eventLog.filter(({ type }) => type === 'event-delegation-executed').map(({ command }) => command), ['buildDefense']);
  assert.equal(ensured.state.factions[0].commandsRemaining, 0);
  assert.equal(ensured.state.cities[0].defense, state.cities[0].defense + 12);
  assert.equal(ensured.state.cities[0].gold, state.cities[0].gold - 30);
  assert.equal(ensured.state.battle, null);
  assert.deepEqual(ensured.state.officers.map((officer) => ({ ...officer, stamina: officer.id === worker.id ? officer.stamina + 15 : officer.stamina })), state.officers);
  assert.deepEqual(ensured.state.equipment, state.equipment);
  assert.deepEqual(ensured.state.prng, state.prng);
  assert.deepEqual(ensured.state.cities.map((city) => city.factionId), state.cities.map((city) => city.factionId));
  state = ensured.state;
  while (state.activeFactionId !== factionId) state = apply(state, { type: 'endFactionTurn', factionId: state.activeFactionId });
  assert.equal(state.month, 1);
  for (const city of state.cities.filter((city) => city.delegation)) state = apply(state, { type: 'clearDelegation', factionId, cityId: city.id });
  const cleared = act(state, pass);
  assert.deepEqual(cleared.eventLog.map(({ type }) => type), ['event-turn-handoff']);
  assert.deepEqual(cleared.state.cities, state.cities);
  assert.equal(cleared.state.factions[0].commandsRemaining, 4);
  assert.equal(validateStateInvariants(cleared.state).valid, true);

  let spent = state;
  const domesticOrders = [farm, { type: 'developCommerce', factionId, cityId }, build,
    { type: 'levyTroops', factionId, cityId, amount: 20 }];
  for (let index = 0; index < 4; index += 1) {
    const order = domesticOrders.find((candidate) => previewCommand(spent, candidate).valid);
    assert.ok(order);
    spent = apply(spent, order);
  }
  assert.equal(spent.factions[0].commandsRemaining, 0);
  const set = apply(spent, { type: 'setDelegation', factionId, cityId, policy: 'defense' });
  const unset = apply(set, { type: 'clearDelegation', factionId, cityId });
  assert.equal(getCity(unset, cityId).delegation, null);
  assert.equal(unset.factions[0].commandsRemaining, 0);
});

function battleFixture() {
  const state = createNationalGame('modernized', 11);
  const outpost = getCity(state, 'city-023');
  const result = apply(state, { ...ship, sourceCityId: outpost.id, targetCityId: 'city-021', commanderId: outpost.stationedOfficers[0] });
  const [actor, target] = result.battle.units;
  target.x = actor.x + 1; // Formula fixture starts in contact; national deployment spacing is covered separately.
  const actorOfficer = result.officers.find(({ id }) => id === actor.officerId);
  actorOfficer.tacticIds = result.tactics.map(({ id }) => id);
  const targetOfficer = result.officers.find(({ id }) => id === target.officerId);
  targetOfficer.tacticIds = result.tactics.map(({ id }) => id);
  return { state: result, actor, target, actorOfficer, targetOfficer };
}

// The success and damage rolls use mod 100 and mod 6 of the same word.
// Cover a joint period with real PRNG snapshots, not random sampling.
const snapshots = new Map();
for (let seed = 0; snapshots.size < 300 && seed < 12000; seed += 1) {
  const prng = seedPrng(seed);
  snapshots.set(drawUint32(prng).value % 300, prng);
}
assert.equal(snapshots.size, 300);

let previewCases = 0;
for (const troopType of ['mobile', 'guard', 'naval']) for (const terrain of ['plain', 'water']) for (const distance of [1, 2]) {
  previewCases += 1;
  test(`M3-03 attack ${troopType}/${terrain}/${distance}: legal set and fixed damage`, () => {
    const { state, actor, target, actorOfficer } = battleFixture();
    actorOfficer.troopType = troopType; target.x = actor.x + distance;
    state.battle.tiles.find(({ x, y }) => x === actor.x && y === actor.y).terrain = terrain;
    target.statusEffects = [{ kind: 'fortified', remainingRounds: 2 }];
    const before = stateDigest(state);
    const predicted = previewCommand(state, attack);
    const actual = dispatchCommand(state, attack);
    assert.equal(predicted.valid, troopType === 'naval' || distance === 1);
    assert.equal(predicted.valid, actual.outcome === 'applied');
    if (predicted.valid) {
      const damage = actual.eventLog.find(({ type }) => type === 'event-attack-resolve').damage;
      assert.ok(damage >= predicted.damageBounds.min && damage <= predicted.damageBounds.max);
      assert.equal(predicted.successProbability, 1);
    }
    assert.equal(stateDigest(state), before);
  });
}

for (const tacticId of ['tactic-disrupt', 'tactic-rally', 'tactic-fire', 'tactic-flood', 'tactic-ambush', 'tactic-repair']) {
  const terrains = tacticId === 'tactic-ambush' ? ['forest', 'mountain'] : ['plain', 'water', 'mountain'];
  for (const terrain of terrains) {
    previewCases += 1;
    test(`M3-03 tactic ${tacticId}/${terrain}: exhaustive outcomes match probability and bounds`, () => {
      const { state, actor, target } = battleFixture();
      for (const tile of state.battle.tiles) tile.terrain = 'plain';
      const support = tacticId === 'tactic-rally' || tacticId === 'tactic-repair';
      const recipient = support ? actor : target;
      state.battle.tiles.find(({ x, y }) => x === recipient.x && y === recipient.y).terrain = terrain;
      const command = { type: 'battleUseTactic', tacticId, unitId: actor.id, targetUnitId: recipient.id };
      const predicted = previewCommand(state, command);
      assert.equal(predicted.valid, true);
      const outcomes = Array.from(snapshots.values(), (prng) => act({ ...state, prng }, command).eventLog.find(({ type }) => type === 'event-tactic-resolve'));
      const damages = outcomes.map(({ damage }) => damage);
      assert.deepEqual(predicted.damageBounds, { min: Math.min(...damages), max: Math.max(...damages) });
      const successes = outcomes.filter(({ success }) => success).length;
      // Residues are equiprobable up to one extra word per residue at the uint32 boundary.
      assert.ok(Math.abs(predicted.successProbability - successes / 300) <= 0.005);
    });
  }
}

const cases = [
  [{ type: 'battleMove', unitId: 'unit-attacker', x: 0, y: 2 }, true],
  [{ type: 'battleMove', unitId: 'unit-attacker', x: 99, y: 99 }, false],
  [{ type: 'battleMove', unitId: 'unit-defender', x: 2, y: 3 }, false],
  [{ type: 'battleChallengeDuel', challengerUnitId: 'unit-attacker', challengedUnitId: 'unit-defender' }, true],
  [{ type: 'battleChallengeDuel', challengerUnitId: 'unit-defender', challengedUnitId: 'unit-attacker' }, false],
  [{ type: 'battleRespondDuel', response: 'decline' }, false],
  [{ type: 'battleRetreat', unitId: 'unit-attacker' }, true],
  [{ type: 'battleRetreat', unitId: 'unit-defender' }, false],
  [{ type: 'battleEndTurn' }, true],
  [{ type: 'battleUseTactic', tacticId: 'tactic-repair', unitId: 'unit-attacker', targetUnitId: 'unit-defender' }, false],
];
for (const [index, [command, expected]] of cases.entries()) {
  previewCases += 1;
  test(`M3-03 legal-set case ${index + 1}: ${command.type}/${expected}`, () => {
    const { state } = battleFixture();
    assert.equal(previewCommand(state, command).valid, expected);
    assert.equal(dispatchCommand(state, command).outcome === 'applied', expected);
  });
}

test('M3-03 100 consecutive previews preserve snapshots and PRNG exactly', () => {
  assert.ok(previewCases >= 30);
  const { state } = battleFixture();
  const before = structuredClone(state);
  const digest = stateDigest(state);
  for (let index = 0; index < 100; index += 1) previewCommand(state, cases[index % cases.length][0]);
  assert.deepEqual(state, before);
  assert.equal(stateDigest(state), digest);
});

test('fire ticks harder off water; flood favors water, ambush favors mountains, and repair restores gate with fortification', () => {
  const success = (state, command) => {
    const chance = previewCommand(state, command).successProbability;
    const prng = [...snapshots].find(([roll]) => roll % 100 < Math.round(chance * 100))[1];
    return act({ ...state, prng }, command);
  };
  const use = (tacticId, unitId = 'unit-attacker', targetUnitId = 'unit-defender') => ({ type: 'battleUseTactic', tacticId, unitId, targetUnitId });
  const fire = (terrain) => {
    const { state, target } = battleFixture();
    state.battle.tiles.find(({ x, y }) => x === target.x && y === target.y).terrain = terrain;
    const burnt = success(state, use('tactic-fire')).state;
    assert.ok(burnt.battle.units[1].statusEffects.some(({ kind }) => kind === 'burning'));
    return act(apply(burnt, { type: 'battleEndTurn' }), { type: 'battleEndTurn' }).eventLog.find(({ type }) => type === 'event-burning-tick').damage;
  };
  assert.ok(fire('plain') > fire('water'));
  const { state, target } = battleFixture();
  for (const tile of state.battle.tiles) tile.terrain = 'plain';
  const ground = state.battle.tiles.find(({ x, y }) => x === target.x && y === target.y);
  const flood = previewCommand(state, use('tactic-flood'));
  ground.terrain = 'forest';
  const ambush = previewCommand(state, use('tactic-ambush'));
  ground.terrain = 'water';
  assert.ok(previewCommand(state, use('tactic-flood')).successProbability > flood.successProbability);
  assert.equal(success(state, use('tactic-flood')).state.battle.units[1].statusEffects[0].kind, 'slowed');
  ground.terrain = 'mountain';
  assert.ok(previewCommand(state, use('tactic-ambush')).successProbability > ambush.successProbability);
  const siege = apply(state, { type: 'battleEndTurn' });
  siege.battle.gateDefense -= 10;
  const repaired = success(siege, use('tactic-repair', 'unit-defender', 'unit-defender')).state;
  assert.equal(repaired.battle.gateDefense, siege.battle.gateDefense + 10);
  assert.equal(repaired.battle.units[1].statusEffects[0].kind, 'fortified');
});

test('undo restores the transaction and keeps a monotonic audit through repeats and save/load', () => {
  const state = createNationalGame('modernized', 22);
  const batch = { type: 'batchDomestic', factionId, commands: [farm, build] };
  const edited = apply(state, batch);
  const reversed = act(edited, undo);
  assert.equal(reversed.eventLog[0].type, 'event-undo-accepted');
  const { state: restored } = reversed;
  assert.deepEqual(restored.cities, state.cities);
  assert.deepEqual(restored.factions, state.factions);
  assert.deepEqual(restored.prng, state.prng);
  assert.deepEqual(restored.officers, state.officers);
  assert.deepEqual(restored.undoAudit, [{ step: 2, undoneCommandType: 'batchDomestic', restoredStep: 0 }]);
  const transfer = { type: 'transferEquipment', factionId, officerId: 'officer-002', equipmentId: 'equipment-003' };
  const again = apply(apply(restored, transfer), undo);
  assert.deepEqual(again.equipment, state.equipment);
  assert.deepEqual(again.officers, state.officers);
  assert.deepEqual(again.undoAudit, [...restored.undoAudit, { step: 4, undoneCommandType: 'transferEquipment', restoredStep: 2 }]);
  const save = saveGame(again);
  assert.equal(Object.hasOwn(JSON.parse(save).state, 'undoState'), false);
  assert.deepEqual(loadGame(save).undoAudit, again.undoAudit);
});

const sealScenarios = {
  duplicate: (state) => apply(state, undo),
  handoff: (state) => apply(state, pass),
  battle: (state) => apply(state, ship),
  postBattle: (state) => apply(apply(state, ship), { type: 'battleRetreat' }),
  load: (state) => loadGame(saveGame(state)),
  revealedSample: (state) => apply(state, { type: 'sample' }),
  revealedTruce: (state) => apply(state, { type: 'proposeTruce', factionId, targetFactionId: 'faction-006', durationMonths: 1 }),
  crossMonth: (state) => {
    while (state.month === 0) state = apply(state, { type: 'endFactionTurn', factionId: state.activeFactionId });
    return state;
  },
  classic: () => apply(createGame('classic', 1), farm),
};
for (const [label, prepare] of Object.entries(sealScenarios)) test(`undo seal: ${label}`, () => {
  const state = prepare(apply(createNationalGame('modernized', 22), farm));
  const before = stateDigest(state);
  const result = dispatchCommand(state, undo);
  assert.equal(result.outcome, 'invalid');
  assert.equal(result.reason, 'undo sealed');
  assert.equal(result.eventLog[0].type, 'event-undo-sealed');
  assert.strictEqual(result.state, state);
  assert.equal(stateDigest(state), before);
  assert.deepEqual(previewCommand(state, undo), { valid: false, reason: 'undo sealed' });
});
