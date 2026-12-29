import assert from 'node:assert/strict';
import test from 'node:test';
import {
  SaveRejectedError, advanceCalendar, calculateCityOutput, createGame, dispatchCommand,
  loadSave, previewCommand, serializeSave, stateDigest, validateStateInvariants,
} from '../dist/index.js';

const player = 'faction-001';
const farm = (cityId = 'city-001') => ({ type: 'developFarm', factionId: player, cityId });
function apply(state, command) {
  const result = dispatchCommand(state, command);
  assert.equal(result.outcome, 'applied', result.reason);
  return result.state;
}

test('saves reject malformed JSON, legacy versions, tampering, and invalid invariants', () => {
  const state = apply(createGame('modernized', 41), farm());
  const saved = serializeSave(state);
  assert.throws(() => loadSave('{'), { name: 'SaveRejectedError', message: 'malformed JSON' });
  for (const saveVersion of [1, 2]) assert.throws(() => loadSave(JSON.stringify({ saveVersion })), {
    name: 'SaveRejectedError', message: '旧版存档与当前版本不兼容，请开启新局。',
  });
  const digestTamper = JSON.parse(saved); digestTamper.stateDigest = 'bad';
  assert.throws(() => loadSave(JSON.stringify(digestTamper)), { name: 'SaveRejectedError', message: 'digest mismatch' });
  const cursorTamper = JSON.parse(saved); cursorTamper.prng.cursor += 1;
  assert.throws(() => loadSave(JSON.stringify(cursorTamper)), { name: 'SaveRejectedError', message: 'PRNG mismatch' });
  const invariantTamper = JSON.parse(saved); invariantTamper.state.cities[0].gold = -1;
  invariantTamper.stateDigest = stateDigest(invariantTamper.state);
  assert.throws(() => loadSave(JSON.stringify(invariantTamper)), /invariant failure/);
  assert.equal(validateStateInvariants(loadSave(saved)).valid, true);
});

test('changing an officer to their current troop type is refused without consuming a command', () => {
  const state = createGame('modernized', 301);
  const officer = state.officers.find((item) => item.status === 'stationed' && item.factionId === player);
  assert.ok(officer);
  const commands = state.factions.find((item) => item.id === player).commandsRemaining;
  const step = state.step;
  const result = dispatchCommand(state, { type: 'changeTroopType', factionId: player, officerId: officer.id, troopType: officer.troopType });
  assert.equal(result.outcome, 'invalid');
  assert.equal(result.reason, 'same troop type');
  assert.equal(result.state.factions.find((item) => item.id === player).commandsRemaining, commands);
  assert.equal(result.state.step, step);
});

test('national rulers start fully loyal and rewards reject rulers and already loyal officers atomically', () => {
  const state = createGame('modernized', 504, { scenarioId: 'national-campaign' });
  const rulers = new Set(state.factions.map(({ rulerOfficerId }) => rulerOfficerId));
  for (const faction of state.factions) {
    assert.equal(state.officers.find(({ id }) => id === faction.rulerOfficerId)?.loyalty, 100);
  }
  for (const officer of state.officers.filter(({ status, cityId, id }) => status === 'stationed' && cityId && !rulers.has(id))) {
    assert.ok(officer.loyalty >= 72, `${officer.name} should begin with at least 72 loyalty`);
  }
  const ruler = state.officers.find(({ id }) => id === state.factions.find(({ id }) => id === player).rulerOfficerId);
  assert.ok(ruler);
  const reward = (officerId) => ({ type: 'rewardOfficer', factionId: player, officerId, reward: 'gold', amount: 100 });
  const beforeCity = state.cities.find(({ id }) => id === ruler.cityId);
  const beforeCommands = state.factions.find(({ id }) => id === player).commandsRemaining;
  const rulerResult = dispatchCommand(state, reward(ruler.id));
  assert.equal(rulerResult.outcome, 'invalid'); assert.equal(rulerResult.reason, 'cannot reward ruler');
  assert.equal(rulerResult.state, state); assert.equal(beforeCity.gold, state.cities.find(({ id }) => id === beforeCity.id).gold);
  assert.equal(state.factions.find(({ id }) => id === player).commandsRemaining, beforeCommands);

  const loyal = structuredClone(state);
  const target = loyal.officers.find(({ status, cityId, id, factionId }) => status === 'stationed' && cityId && factionId === player && !rulers.has(id));
  assert.ok(target); target.loyalty = 100;
  const city = loyal.cities.find(({ id }) => id === target.cityId);
  const gold = city.gold, commands = loyal.factions.find(({ id }) => id === player).commandsRemaining;
  const loyalResult = dispatchCommand(loyal, reward(target.id));
  assert.equal(loyalResult.outcome, 'invalid'); assert.equal(loyalResult.reason, 'loyalty already full');
  assert.equal(loyalResult.state, loyal); assert.equal(city.gold, gold);
  assert.equal(loyal.factions.find(({ id }) => id === player).commandsRemaining, commands);
});

test('saved undo state is discarded and saving during battle throws SaveRejectedError', () => {
  const state = apply(createGame('modernized', 42), farm());
  assert.ok(state.undoState);
  const envelope = JSON.parse(serializeSave(state));
  assert.equal(Object.hasOwn(envelope.state, 'undoState'), false);
  assert.equal(loadSave(JSON.stringify(envelope)).undoState, null);
  const battle = dispatchCommand(state, { type: 'dispatchExpedition', factionId: player, sourceCityId: 'city-001', targetCityId: 'city-004', commanderId: 'officer-001' });
  assert.equal(battle.outcome, 'applied');
  assert.throws(() => serializeSave(battle.state), SaveRejectedError);
});

test('invalid and out-of-bounds commands preserve state identity, digest, and PRNG cursor', () => {
  const state = createGame('modernized', 43);
  const digest = stateDigest(state), cursor = state.prng.cursor;
  const result = dispatchCommand(state, farm('missing-city'));
  assert.equal(result.outcome, 'invalid');
  assert.strictEqual(result.state, state);
  assert.equal(stateDigest(result.state), digest);
  assert.equal(result.state.prng.cursor, cursor);
  const battle = apply(state, { type: 'dispatchExpedition', factionId: player, sourceCityId: 'city-001', targetCityId: 'city-004', commanderId: 'officer-001' });
  const battleDigest = stateDigest(battle), battleCursor = battle.prng.cursor;
  const outside = dispatchCommand(battle, { type: 'battleMove', unitId: 'unit-attacker', x: -1, y: 0 });
  assert.equal(outside.outcome, 'invalid');
  assert.strictEqual(outside.state, battle);
  assert.equal(stateDigest(outside.state), battleDigest);
  assert.equal(outside.state.prng.cursor, battleCursor);
});

test('battle geometry rejects unsafe dimensions and tile coordinates', () => {
  const battleState = () => apply(createGame('modernized', 61), {
    type: 'dispatchExpedition', factionId: player, sourceCityId: 'city-001', targetCityId: 'city-016', commanderId: 'officer-001', troops: 200,
  });
  for (const value of [0, -1, 1.5, NaN, Number.MAX_SAFE_INTEGER + 1]) {
    for (const field of ['width', 'height']) {
      const state = structuredClone(battleState());
      state.battle[field] = value;
      assert.ok(validateStateInvariants(state).errors.includes(`invalid battle ${field}`), `${field}=${value} must be rejected`);
    }
  }
  for (const [axis, value] of [['x', -1], ['y', -1], ['x', 1.5], ['y', NaN]]) {
    const state = structuredClone(battleState());
    state.battle.tiles[0][axis] = value;
    assert.ok(validateStateInvariants(state).errors.some((error) => error.startsWith('invalid battle tile ')), `${axis}=${value} must be rejected`);
  }
  for (const field of ['width', 'height']) {
    const state = structuredClone(battleState());
    state.battle.tiles[0][field === 'width' ? 'x' : 'y'] = state.battle[field];
    assert.ok(validateStateInvariants(state).errors.some((error) => error.startsWith('invalid battle tile ')), `${field} boundary must be rejected`);
  }
});

test('battle unit, gate, and camp coordinates must reference tiles and living units cannot overlap', () => {
  const battleState = () => apply(createGame('modernized', 62), {
    type: 'dispatchExpedition', factionId: player, sourceCityId: 'city-001', targetCityId: 'city-016', commanderId: 'officer-001', troops: 200,
  });
  for (const [axis, value] of [['x', NaN], ['y', 1.5], ['x', -1]]) {
    const state = structuredClone(battleState());
    state.battle.units[0][axis] = value;
    assert.ok(validateStateInvariants(state).errors.some((error) => error.startsWith('invalid battle unit position ')), `${axis}=${value} must be rejected`);
  }
  for (const field of ['width', 'height']) {
    const state = structuredClone(battleState());
    state.battle.units[0][field === 'width' ? 'x' : 'y'] = state.battle[field];
    assert.ok(validateStateInvariants(state).errors.some((error) => error.startsWith('invalid battle unit position ')), `${field} boundary must be rejected`);
  }
  {
    const state = structuredClone(battleState());
    const [first, second] = state.battle.units.filter((unit) => unit.troops > 0 && !unit.eliminated);
    second.x = first.x; second.y = first.y;
    assert.ok(validateStateInvariants(state).errors.some((error) => error.startsWith('overlapping living battle units ')));
  }
  for (const mutate of [
    (gate) => { gate.gateHp = -1; },
    (gate) => { gate.gateHp = 1.5; },
    (gate) => { gate.maxGateHp = -1; },
    (gate) => { gate.gateHp = gate.maxGateHp + 1; },
  ]) {
    const state = structuredClone(battleState());
    mutate(state.battle.gates[0]);
    assert.ok(validateStateInvariants(state).errors.some((error) => error.startsWith('invalid battle gate durability ')));
  }
  {
    const state = structuredClone(battleState());
    state.battle.attackerCamp = { x: state.battle.width, y: 0 };
    assert.ok(validateStateInvariants(state).errors.includes(`invalid attacker camp position ${state.battle.width},0`));
  }
  {
    const state = structuredClone(battleState());
    const unusedTile = state.battle.tiles.find((tile) => !state.battle.units.some((unit) => unit.x === tile.x && unit.y === tile.y)
      && !state.battle.gates?.some((gate) => gate.x === tile.x && gate.y === tile.y)
      && ![state.battle.attackerCamp, state.battle.defenderCamp].some((camp) => camp?.x === tile.x && camp.y === tile.y));
    assert.ok(unusedTile);
    state.battle.tiles = state.battle.tiles.filter((tile) => tile !== unusedTile);
    state.battle.units[0].x = unusedTile.x; state.battle.units[0].y = unusedTile.y;
    assert.ok(validateStateInvariants(state).errors.some((error) => error.startsWith('invalid battle unit position ')));
  }
});

test('preview validity agrees with dispatch outcome for legal and illegal commands', () => {
  const state = createGame('modernized', 44);
  for (const command of [farm(), farm('missing-city'), { type: 'endFactionTurn', factionId: player }, { type: 'unknown' }]) {
    assert.equal(previewCommand(state, command).valid, dispatchCommand(state, command).outcome === 'applied');
  }
});

test('batch domestic actions are atomic; undo is modernized-only and clears after random, battle, and turn actions', () => {
  const modern = createGame('modernized', 45);
  const invalidBatch = dispatchCommand(modern, { type: 'batchDomestic', factionId: player, commands: [farm(), { type: 'levyTroops', factionId: player, cityId: 'city-001', amount: 100000 }] });
  assert.equal(invalidBatch.outcome, 'invalid');
  assert.strictEqual(invalidBatch.state, modern);
  assert.equal(stateDigest(invalidBatch.state), stateDigest(modern));
  const batch = apply(modern, { type: 'batchDomestic', factionId: player, commands: [farm(), { type: 'developCommerce', factionId: player, cityId: 'city-002' }] });
  const undone = dispatchCommand(batch, { type: 'undoLastCommand' });
  assert.equal(undone.outcome, 'applied');
  assert.deepEqual(undone.state.cities.map(({ farm: value, commerce }) => [value, commerce]), modern.cities.map(({ farm: value, commerce }) => [value, commerce]));
  const classic = apply(createGame('classic', 46), farm());
  assert.equal(dispatchCommand(classic, { type: 'undoLastCommand' }).outcome, 'invalid');
  const searched = apply(apply(createGame('modernized', 47), farm()), { type: 'searchCity', factionId: player, cityId: 'city-001' });
  assert.equal(searched.undoState, null);
  const battle = apply(apply(createGame('modernized', 48), farm()), { type: 'dispatchExpedition', factionId: player, sourceCityId: 'city-001', targetCityId: 'city-004', commanderId: 'officer-001' });
  assert.equal(battle.undoState, null);
  const ended = apply(apply(createGame('modernized', 49), farm()), { type: 'endFactionTurn', factionId: player });
  assert.equal(ended.undoState, null);
});

test('classic and modernized deterministic replays preserve digest and PRNG parity', () => {
  for (const mode of ['classic', 'modernized']) {
    const replay = () => {
      let state = createGame(mode, 50);
      const log = [];
      for (const command of [farm(), { type: 'developCommerce', factionId: player, cityId: 'city-002' }, { type: 'endFactionTurn', factionId: player }]) {
        state = apply(state, command);
        log.push([stateDigest(state), state.prng.cursor]);
      }
      return log;
    };
    assert.deepEqual(replay(), replay());
  }
});

test('m1 formula sanity covers calendar, output, and adjacency boundaries', () => {
  assert.deepEqual(advanceCalendar(2, 11, 1, 2), { year: 3, month0: 0, seat: 0 });
  assert.equal(calculateCityOutput(8000, 0, 100, 0, 'gold', 0, 'classic'), 100);
  assert.equal(calculateCityOutput(800, 50, 50, 0, 'food', 0, 'classic'), 40);
});
