import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createGame, dispatchCommand, previewCommand, serializeSave, stateDigest, stepAiOnce, validateStateInvariants,
} from '@bawang-dalu/core-sim';
import {
  SAVE_SLOT, canRunAi, importSession, loadSession, previewSessionCommand, replayCommandLog,
  runAi, runCommand, saveSession, startSession,
} from '../../build/test/controller.js';

const player = 'faction-001';
const ai = 'faction-002';
const farm = (cityId = 'city-001') => ({ type: 'developFarm', factionId: player, cityId });
const handoff = (factionId = player) => ({ type: 'endFactionTurn', factionId });
const siege = { type: 'dispatchExpedition', factionId: player, sourceCityId: 'city-001', targetCityId: 'city-005', commanderId: 'officer-001', troops: 100 };
const field = { type: 'dispatchExpedition', factionId: player, sourceCityId: 'city-002', targetCityId: 'city-003', commanderId: 'officer-003', troops: 100 };
const strike = { type: 'battleAttack', attackerUnitId: 'unit-attacker', defenderUnitId: 'unit-defender' };
const challenge = { type: 'battleChallengeDuel', challengerUnitId: 'unit-attacker', challengedUnitId: 'unit-defender' };
const endBattleTurn = { type: 'battleEndTurn' };
const last = (session) => session.eventLog.at(-1);

function memoryStorage() {
  const map = new Map();
  return { getItem: (key) => map.get(key) ?? null, setItem: (key, value) => map.set(key, value) };
}

function headless(mode, seed, commands) {
  let state = createGame(mode, seed);
  const eventLog = [];
  for (const command of commands) {
    const transition = dispatchCommand(state, command);
    state = transition.state;
    eventLog.push(...transition.eventLog);
  }
  return { state, digest: stateDigest(state), eventLog };
}

for (const mode of ['classic', 'modernized']) {
  test(`M2-02: ${mode} command log and preview match headless core`, () => {
    const seed = 33;
    const commands = [farm('city-003'), farm(), { type: 'cancel' }, siege, strike, endBattleTurn, endBattleTurn,
      challenge, { type: 'battleRespondDuel', response: 'accept' }, { type: 'battleRetreat' }, handoff(), handoff(ai)];
    const session = commands.reduce(runCommand, startSession(mode, seed));
    const expected = headless(mode, seed, commands);
    assert.equal(stateDigest(session.state), expected.digest);
    assert.deepEqual(session.commands, commands);
    assert.deepEqual(session.eventLog, expected.eventLog);
    assert.deepEqual(replayCommandLog(mode, seed, session.commands), expected);
    assert.ok(expected.eventLog.some(({ type }) => type === 'event-illegal-command'));
    assert.ok(expected.eventLog.some(({ type }) => type === 'event-month-open'));
    assert.ok(expected.state.prng.cursor > 0);
    const battle = runCommand(startSession(mode, seed), siege);
    const before = stateDigest(battle.state);
    const preview = previewSessionCommand(battle, strike);
    assert.deepEqual(preview, previewCommand(battle.state, strike));
    assert.equal(preview.valid, true);
    assert.equal(typeof preview.successProbability, mode === 'modernized' ? 'number' : 'undefined');
    assert.equal(Boolean(preview.damageBounds), mode === 'modernized');
    assert.equal(stateDigest(battle.state), before);
  });
}

test('AI single-step and turn preserve replay parity and stop at the tactical boundary', () => {
  const seed = 1;
  const opening = runCommand(startSession('modernized', seed), handoff());
  assert.equal(canRunAi(opening), true);
  const direct = stepAiOnce(opening.state);
  const single = runAi(opening, 'step');
  assert.deepEqual(single.commands.at(-1), direct.command);
  assert.deepEqual(last(single), direct.eventLog.at(-1));
  assert.equal(stateDigest(single.state), stateDigest(direct.state));
  const turn = runAi(opening, 'turn');
  assert.ok(turn.commands.length > opening.commands.length);
  assert.equal(turn.state.phase, 'battle');
  assert.equal(turn.commands.at(-1).type, 'dispatchExpedition');
  const tactical = runAi(turn, 'turn');
  assert.deepEqual(tactical.eventLog, headless('modernized', seed, tactical.commands).eventLog);
  assert.equal(stateDigest(tactical.state), headless('modernized', seed, tactical.commands).digest);
  assert.equal(runAi(startSession('modernized', seed), 'turn').commands.length, 0);
});

test('browser slot and JSON round-trip restore mode, state and subsequent deterministic actions', () => {
  const storage = memoryStorage();
  const session = runCommand(startSession('modernized', 13), farm());
  const saved = saveSession(session, storage);
  assert.equal(saved.ok, true);
  assert.equal(last(saved.session).type, 'event-save-accepted');
  assert.equal(storage.getItem(SAVE_SLOT), saved.payload);
  assert.equal(JSON.parse(saved.payload).saveVersion, 1);
  for (const loaded of [loadSession(startSession('classic', 92), storage), importSession(null, saved.payload)]) {
    assert.equal(loaded.ok, true);
    assert.equal(loaded.session.state.ruleMode, 'modernized');
    assert.equal(stateDigest(loaded.session.state), stateDigest(session.state));
    assert.deepEqual(loaded.session.eventLog, session.state.events);
    assert.equal(loaded.session.state.undoState, null);
    assert.equal(stateDigest(runCommand(loaded.session, handoff()).state), stateDigest(runCommand(session, handoff()).state));
  }
  const exported = saveSession(startSession('classic', 50));
  assert.equal(exported.ok, true);
  assert.equal(JSON.parse(exported.payload).ruleMode, 'classic');
  assert.equal(storage.getItem(SAVE_SLOT), saved.payload);
});

test('battle save rejects both local write and JSON export with the engine restore point', () => {
  const storage = memoryStorage();
  const start = startSession('classic', 75);
  const good = saveSession(start, storage).payload;
  const battle = runCommand(start, field);
  assert.equal(battle.state.battle.type, 'field');
  for (const result of [saveSession(battle, storage), saveSession(battle)]) {
    assert.equal(result.ok, false);
    assert.equal(last(result.session).type, 'event-save-rejected');
    assert.deepEqual(result.lastRestorePoint, battle.state.lastRestorePoint);
    assert.equal(result.lastRestorePoint.kind, 'pre-dispatch');
    assert.strictEqual(result.session.state, battle.state);
    assert.equal(storage.getItem(SAVE_SLOT), good);
  }
  const after = runCommand(battle, { type: 'battleRetreat' });
  assert.equal(after.state.lastRestorePoint.kind, 'post-battle');
  assert.equal(saveSession(after).ok, true);
});

test('bad JSON, version, digest, invariant and history reject without modifying state or good slot', () => {
  const storage = memoryStorage();
  const session = runCommand(startSession('classic', 71), farm());
  const saved = saveSession(session, storage).payload;
  const altered = (change) => { const value = JSON.parse(saved); change(value); return JSON.stringify(value); };
  const broken = [
    ['malformed', '{bad'],
    ['unsupported', altered((value) => { value.saveVersion = 2; })],
    ['digest', altered((value) => { value.state.cities[0].gold += 1; })],
    ['invariant', altered((value) => { value.state.cities[0].food = -1; value.stateDigest = stateDigest(value.state); })],
    ['malformed', altered((value) => { value.state.events = 'garbled history'; })],
  ];
  for (const [issue, payload] of broken) {
    const result = importSession(session, payload);
    assert.equal(result.ok, false);
    assert.equal(result.issue, issue);
    assert.equal(last(result.session).type, 'event-load-rejected');
    assert.strictEqual(result.session.state, session.state);
    assert.equal(storage.getItem(SAVE_SLOT), saved);
  }
  const deniedStorage = { getItem: () => { throw Error('denied'); }, setItem: () => { throw Error('denied'); } };
  assert.equal(loadSession(session, deniedStorage).issue, 'storage-read');
  assert.equal(saveSession(session, deniedStorage).issue, 'storage-write');
});

test('modernized batch is atomic across cities and can be undone; classic rejects both', () => {
  const modern = startSession('modernized', 51);
  const classic = startSession('classic', 51);
  const batch = { type: 'batchDomestic', factionId: player, commands: [farm(), farm('city-002')] };
  const rewind = { type: 'undoLastCommand' };
  assert.equal(previewSessionCommand(modern, rewind).reason, 'undo sealed');
  assert.equal(previewSessionCommand(modern, batch).valid, true);
  const applied = runCommand(modern, batch);
  assert.equal(applied.state.step, modern.state.step + 1);
  assert.deepEqual(applied.state.cities.slice(0, 2).map(({ farm }) => farm), [51, 51]);
  assert.equal(applied.state.factions[0].commandsRemaining, 2);
  assert.equal(previewSessionCommand(applied, rewind).valid, true);
  const undone = runCommand(applied, rewind);
  assert.equal(last(undone).type, 'event-undo-accepted');
  assert.deepEqual(undone.state.cities, modern.state.cities);
  assert.deepEqual(undone.state.factions, modern.state.factions);
  assert.equal(previewSessionCommand(undone, rewind).reason, 'undo sealed');
  assert.equal(previewSessionCommand(runCommand(applied, handoff()), rewind).reason, 'undo sealed');
  const levy = { type: 'levyTroops', factionId: player, cityId: 'city-001', amount: 500 };
  const invalid = { ...batch, commands: [levy, farm('city-002'), levy] };
  assert.equal(previewSessionCommand(modern, levy).valid, true);
  assert.equal(previewSessionCommand(modern, invalid).reason, 'batch precheck failed');
  assert.strictEqual(runCommand(modern, invalid).state, modern.state);
  for (const rejected of [batch, rewind]) {
    assert.equal(previewSessionCommand(classic, rejected).valid, false);
    assert.strictEqual(runCommand(classic, rejected).state, classic.state);
  }
});

for (const response of ['accept', 'decline']) {
  test(`single duel gate blocks other controls until ${response}`, () => {
    const pending = [siege, challenge].reduce(runCommand, startSession('modernized', 7));
    assert.deepEqual(pending.state.battle.pendingDuel, { challengerUnitId: 'unit-attacker', challengedUnitId: 'unit-defender' });
    for (const cmd of [strike, endBattleTurn, { type: 'cancel' }]) {
      assert.equal(previewSessionCommand(pending, cmd).reason, 'pending duel');
      assert.strictEqual(runCommand(pending, cmd), pending);
    }
    assert.strictEqual(runAi(pending, 'turn'), pending);
    const storage = memoryStorage();
    assert.equal(saveSession(pending, storage).issue, 'locked');
    assert.equal(storage.getItem(SAVE_SLOT), null);
    assert.equal(loadSession(pending, storage).issue, 'locked');
    const answer = { type: 'battleRespondDuel', response };
    assert.equal(previewSessionCommand(pending, answer).valid, true);
    const resumed = runCommand(pending, answer);
    assert.equal(resumed.state.battle?.pendingDuel ?? null, null);
    assert.equal(resumed.eventLog.filter(({ type }) => type === 'event-duel-outcome').length, 1);
    assert.equal(resumed.state.prng.cursor > pending.state.prng.cursor, response === 'accept');
    assert.equal(previewSessionCommand(resumed, answer).valid, false);
  });
}

for (const ending of ['unification', 'defeat']) {
  test(`${ending} ending fires once and seals operations, including after load`, () => {
    // Test-only scenario setup positions the losing faction one city from elimination.
    // All changes from expedition dispatch through the terminal strike use core commands.
    const session = startSession('modernized', 17);
    const losing = ending === 'unification' ? ai : player;
    const target = ending === 'unification' ? 'city-005' : 'city-002';
    const source = ending === 'unification' ? 'city-001' : 'city-004';
    const launch = ending === 'unification' ? siege : { ...siege, factionId: ai, sourceCityId: 'city-003', targetCityId: target, commanderId: 'officer-009' };
    const state = session.state;
    for (const city of state.cities.filter((city) => city.factionId === losing && city.id !== target)) {
      city.factionId = null;
      for (const officer of state.officers.filter((officer) => officer.cityId === city.id)) {
        officer.cityId = null; officer.factionId = null; officer.status = 'inactive';
      }
      city.stationedOfficers = [];
    }
    if (ending === 'defeat') {
      const waypoint = state.cities.find(({ id }) => id === launch.sourceCityId);
      const base = state.cities.find(({ id }) => id === source);
      const commander = state.officers.find(({ id }) => id === launch.commanderId);
      waypoint.factionId = ai; waypoint.garrison = 180; waypoint.stationedOfficers = [commander.id];
      base.stationedOfficers = base.stationedOfficers.filter((id) => id !== commander.id);
      commander.cityId = waypoint.id;
      state.activeFactionId = ai;
    }
    const lastCity = state.cities.find(({ id }) => id === target);
    lastCity.defense = 1;
    state.officers.find(({ id }) => id === lastCity.stationedOfficers[0]).troops = 1;
    assert.equal(validateStateInvariants(state).valid, true);
    const battle = runCommand(session, launch);
    assert.equal(battle.state.battle.type, 'siege');
    let ended = battle;
    for (let guard = 0; guard < 20 && ended.state.phase === 'battle'; guard++) {
      ended = runCommand(ended, strike);
      if (ended.state.phase === 'battle') ended = runCommand(ended, endBattleTurn);
      if (ended.state.phase === 'battle') ended = runCommand(ended, endBattleTurn);
    }
    const endingEvent = `event-${ending}-ending`;
    assert.equal(ended.state.phase, 'ended');
    assert.equal(ended.ending, ending);
    assert.equal(ended.eventLog.filter(({ type }) => type === endingEvent).length, 1);
    assert.equal(previewSessionCommand(ended, handoff()).reason, 'game ended');
    assert.strictEqual(runCommand(ended, { type: 'sample' }), ended);
    assert.strictEqual(runAi(ended, 'turn'), ended);
    assert.equal(saveSession(ended).issue, 'locked');
    const loaded = importSession(null, serializeSave(ended.state));
    assert.equal(loaded.ok, true);
    assert.equal(loaded.session.ending, ending);
    assert.equal(loaded.session.eventLog.filter(({ type }) => type === endingEvent).length, 1);
  });
}
