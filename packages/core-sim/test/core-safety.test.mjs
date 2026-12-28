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
