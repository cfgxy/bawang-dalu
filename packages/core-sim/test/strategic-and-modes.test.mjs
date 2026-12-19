import assert from 'node:assert/strict';
import test from 'node:test';
import { createGame, dispatchCommand, previewCommand, stateDigest, validateStateInvariants, derivedOfficerAttributes, calculateCityOutput } from '@bawang-dalu/core-sim';

function apply(state, command) { const result = dispatchCommand(state, command); assert.equal(result.outcome, 'applied'); return result; }
function captureNeutral(state) {
  let next = apply(state, { type: 'dispatchExpedition', factionId: 'faction-001', sourceCityId: 'city-002', targetCityId: 'city-003', commanderId: 'officer-003', troops: 100 }).state;
  while (next.phase === 'battle') { next = apply(next, { type: 'battleAttack', attackerUnitId: 'unit-attacker', defenderUnitId: 'unit-neutral' }).state; if (next.phase === 'battle') next = apply(next, { type: 'battleEndTurn' }).state; }
  return next;
}

test('victory trajectory reaches field, siege, elimination and ending with valid invariants', () => {
  let state = captureNeutral(createGame('classic', 11)); assert.equal(state.cities.find((city) => city.id === 'city-003')?.factionId, 'faction-001');
  const logs = [];
  for (const targetId of ['city-004', 'city-005']) {
    const sourceId = targetId === 'city-004' ? 'city-003' : 'city-004';
    const entry = apply(state, { type: 'dispatchExpedition', factionId: 'faction-001', sourceCityId: sourceId, targetCityId: targetId, commanderId: 'officer-003', troops: 30 });
    state = entry.state; state.battle.units.find((unit) => unit.id === 'unit-attacker').troops = 10000; state.battle.units.find((unit) => unit.factionId !== 'faction-001').troops = 1; state.battle.gateDefense = 1; logs.push(...entry.eventLog); assert.equal(state.battle?.type, 'siege');
    while (state.phase === 'battle') { const defender = state.battle.units.find((unit) => unit.factionId !== 'faction-001'); state = apply(state, { type: 'battleAttack', attackerUnitId: 'unit-attacker', defenderUnitId: defender.id }).state; logs.push(...state.events.slice(-3)); while (state.phase === 'battle' && (state.battle.activeFactionId !== 'faction-001' || state.battle.units.find((unit) => unit.id === 'unit-attacker').acted)) state = apply(state, { type: 'battleEndTurn' }).state; }
    assert.equal(validateStateInvariants(state).valid, true);
  }
  assert.ok(logs.some((event) => event.type === 'event-faction-eliminated'));
  assert.ok(state.events.some((event) => event.type === 'event-unification-ending'));
  assert.equal(dispatchCommand(state, { type: 'endFactionTurn', factionId: 'faction-001' }).outcome, 'invalid');
});

test('defeat ending is evaluated when the player loses the final city', () => {
  const state = createGame('classic', 12); const changed = JSON.parse(JSON.stringify(state));
  changed.activeFactionId = 'faction-002'; changed.cities[0].factionId = 'faction-002'; changed.cities[1].factionId = 'faction-002';
  for (const officer of changed.officers) if (officer.factionId === 'faction-001') { officer.factionId = 'faction-002'; officer.cityId = officer.cityId === 'city-001' ? 'city-001' : 'city-002'; }
  changed.cities[0].stationedOfficers = ['officer-001', 'officer-002']; changed.cities[1].stationedOfficers = ['officer-003', 'officer-004'];
  const next = apply(changed, { type: 'dispatchExpedition', factionId: 'faction-002', sourceCityId: 'city-002', targetCityId: 'city-003', commanderId: 'officer-003', troops: 100 }).state;
  let final = next; while (final.phase === 'battle') { const defender = final.battle.units.find((unit) => unit.factionId !== 'faction-002'); final = apply(final, { type: 'battleAttack', attackerUnitId: 'unit-attacker', defenderUnitId: defender.id }).state; if (final.phase === 'battle') final = apply(final, { type: 'battleEndTurn' }).state; }
  assert.ok(final.events.some((event) => event.type === 'event-defeat-ending'));
});

test('monthly settlement distinguishes exact food from starvation and uses realistic income', () => {
  const state = createGame('classic', 17);
  state.cities[0].food = 184; state.cities[1].food = 183;
  const expectedIncome = calculateCityOutput(800, 50, 50, 0, 'food', 0, 'classic');
  let next = apply(state, { type: 'endFactionTurn', factionId: 'faction-001' }).state;
  next = apply(next, { type: 'endFactionTurn', factionId: 'faction-002' }).state;
  assert.equal(next.cities[0].garrison, 180); assert.equal(next.cities[0].food, expectedIncome);
  assert.equal(next.cities[1].garrison, 160); assert.equal(next.cities[1].food, expectedIncome); assert.ok(next.cities[1].food >= 0); assert.ok(expectedIncome < 100);
});
test('modernized undo stores the latest command and seals after handoff', () => {
  let state = createGame('modernized', 13); const first = apply(state, { type: 'developFarm', factionId: 'faction-001', cityId: 'city-001' }); state = first.state; const second = apply(state, { type: 'developCommerce', factionId: 'faction-001', cityId: 'city-001' }); state = second.state;
  const undone = dispatchCommand(state, { type: 'undoLastCommand' }); assert.equal(undone.outcome, 'applied'); assert.equal(undone.state.cities[0].commerce, 50); assert.equal(undone.state.cities[0].farm, 51);
  const twice = dispatchCommand(undone.state, { type: 'undoLastCommand' }); assert.equal(twice.outcome, 'invalid');
  const handed = apply(undone.state, { type: 'endFactionTurn', factionId: 'faction-001' }).state; assert.equal(dispatchCommand(handed, { type: 'undoLastCommand' }).outcome, 'invalid');
  assert.equal(dispatchCommand(createGame('classic', 13), { type: 'undoLastCommand' }).outcome, 'invalid');
});

test('batch domestic is atomic and matches sequential net costs', () => {
  const base = createGame('modernized', 14); const command = { type: 'batchDomestic', factionId: 'faction-001', commands: [{ type: 'developFarm', factionId: 'faction-001', cityId: 'city-001' }, { type: 'levyTroops', factionId: 'faction-001', cityId: 'city-001', amount: 10 }] };
  const batch = dispatchCommand(base, command); let sequential = apply(base, command.commands[0]).state; sequential = apply(sequential, command.commands[1]).state;
  assert.equal(batch.outcome, 'applied'); assert.equal(batch.state.cities[0].gold, sequential.cities[0].gold); assert.equal(batch.state.cities[0].food, sequential.cities[0].food); assert.equal(batch.state.factions[0].commandsRemaining, 2); assert.equal(batch.state.step, base.step + 1);
  const invalid = dispatchCommand(base, { ...command, commands: [...command.commands, { type: 'levyTroops', factionId: 'faction-001', cityId: 'city-004', amount: 1 }] }); assert.equal(invalid.outcome, 'invalid'); assert.strictEqual(invalid.state, base);
});

test('preview never changes digest or PRNG and matches legal dispatch', () => {
  for (const mode of ['classic', 'modernized']) { let state = createGame(mode, 15); for (let i = 0; i < 100; i += 1) { const command = i % 2 ? { type: 'developFarm', factionId: 'faction-001', cityId: 'city-001' } : { type: 'levyTroops', factionId: 'faction-001', cityId: 'city-001', amount: 1 }; const digest = stateDigest(state); const cursor = state.prng.cursor; const preview = previewCommand(state, command); const actual = dispatchCommand(state, command); assert.equal(preview.valid, actual.outcome === 'applied'); assert.equal(stateDigest(state), digest); assert.equal(state.prng.cursor, cursor); } }
});

test('levy uses food only and equipment changes derived defense, not base attributes', () => {
  const state = createGame('classic', 16); const before = JSON.parse(JSON.stringify(state.officers[1].baseAttributes)); const next = apply(state, { type: 'levyTroops', factionId: 'faction-001', cityId: 'city-001', amount: 1 }).state; assert.equal(next.cities[0].gold, 500); const moved = apply(next, { type: 'transferEquipment', factionId: 'faction-001', equipmentId: 'equipment-001', officerId: 'officer-002' }).state; assert.deepEqual(moved.officers[1].baseAttributes, before); assert.equal(derivedOfficerAttributes(moved, 'officer-002').defense, moved.officers[1].baseAttributes.defense + 12);
});

test('fixed seeds replay identically in both modes', () => {
  for (const mode of ['classic', 'modernized']) for (let seed = 1; seed <= 10; seed += 1) {
    const replays = [];
    for (let replay = 0; replay < 3; replay += 1) {
      let state = createGame(mode, seed); const digests = [];
      for (const command of [{ type: 'developFarm', factionId: 'faction-001', cityId: 'city-001' }, { type: 'endFactionTurn', factionId: 'faction-001' }]) { const result = dispatchCommand(state, command); state = result.state; digests.push(stateDigest(state)); }
      replays.push(digests);
    }
    assert.deepEqual(replays[1], replays[0]); assert.deepEqual(replays[2], replays[0]);
  }
});
