import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeFactionOrderBudget, createGame, dispatchCommand, previewCommand, serializeSave, stateDigest, validateStateInvariants,
} from '@bawang-dalu/core-sim';
import {
  SAVE_SLOT, activeFactionId, canRunAi, importSession, loadSession, previewSessionCommand, replayCommandLog,
  resolveNextAiHealSummary, runAi, runAiUntilPlayer, runAiUntilPlayerWithSummary, runCommand, saveSession, startSession,
} from '../../build/test/controller.js';

const player = 'faction-001';
const ai = 'faction-002';
const farm = (cityId = 'city-001') => ({ type: 'developFarm', factionId: player, cityId });
const handoff = (factionId = player) => ({ type: 'endFactionTurn', factionId });
const siege = { type: 'dispatchExpedition', factionId: player, sourceCityId: 'city-023', targetCityId: 'city-021', commanderId: 'officer-058', troops: 100 };
const field = { type: 'dispatchExpedition', factionId: player, sourceCityId: 'city-002', targetCityId: 'city-008', commanderId: 'officer-005', troops: 100 };
const strike = { type: 'battleAttack', attackerUnitId: 'unit-attacker', defenderUnitId: 'unit-defender' };
const challenge = { type: 'battleChallengeDuel', challengerUnitId: 'unit-attacker', challengedUnitId: 'unit-defender' };
const endBattleTurn = { type: 'battleEndTurn' };
const last = (session) => session.eventLog.at(-1);

test('AI heal summary resolver preserves, clears, and isolates battle banners', () => {
  const battle = runCommand(startSession('classic', 11), field).state;
  const current = [{ officerName: '敌将', recovered: 30, healingItems: 1, maxHealingItems: 2, tactic: false }];
  assert.deepEqual(resolveNextAiHealSummary(current, battle, { ...battle }, []), current);
  assert.deepEqual(resolveNextAiHealSummary(current, battle, { ...battle }, [], { enemyTurnResolved: true }), []);
  assert.deepEqual(resolveNextAiHealSummary(current, battle, { ...battle, phase: 'strategic', battle: null }, [], {}), []);
  const newBattle = { ...battle, battle: { ...battle.battle, id: `${battle.battle.id}-next` } };
  assert.deepEqual(resolveNextAiHealSummary(current, battle, newBattle, []), []);
});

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
    assert.deepEqual(session.eventLog, expected.eventLog);
    assert.deepEqual(replayCommandLog(mode, seed, session.commands), expected);
    assert.ok(expected.eventLog.some(({ type }) => type === 'event-illegal-command'));
    assert.ok(expected.state.prng.cursor > 0);
    const battle = runCommand(startSession(mode, seed), siege);
    battle.state.battle.units[0].x = 2; battle.state.battle.units[0].y = 2;
    battle.state.battle.units[1].x = 3; battle.state.battle.units[1].y = 2;
    const before = stateDigest(battle.state);
    const preview = previewSessionCommand(battle, strike);
    assert.deepEqual(preview, previewCommand(battle.state, strike));
    assert.equal(preview.valid, previewCommand(battle.state, strike).valid);
    if (preview.valid && mode === 'modernized') assert.equal(typeof preview.successProbability, 'number');
    if (preview.valid) assert.equal(Boolean(preview.damageBounds), mode === 'modernized');
    assert.equal(stateDigest(battle.state), before);
  });
}

test('AI single-step and turn preserve replay parity and stop at the tactical boundary', () => {
  const seed = 1;
  const opening = runCommand(startSession('modernized', seed), handoff());
  assert.equal(canRunAi(opening), true);
  const single = runAi(opening, 'step');
  assert.ok(single.commands.length > opening.commands.length);
  assert.equal(stateDigest(single.state), stateDigest(replayCommandLog('modernized', seed, single.commands).state));
  const turn = runAi(opening, 'turn');
  assert.ok(turn.commands.length > opening.commands.length);
  assert.equal(turn.state.phase, 'strategic');
  assert.equal(turn.state.activeFactionId, ai);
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
  assert.equal(JSON.parse(saved.payload).saveVersion, 3);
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
  assert.ok(['field', 'siege'].includes(battle.state.battle.type));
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
    ['malformed', altered((value) => { value.saveVersion = 2; })],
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
  assert.ok(applied.state.cities[0].farm > modern.state.cities[0].farm);
  assert.ok(applied.state.cities[1].farm > modern.state.cities[1].farm);
  assert.equal(applied.state.factions[0].commandsRemaining, computeFactionOrderBudget(applied.state, applied.state.factions[0].id).availableOrders);
  assert.equal(previewSessionCommand(applied, rewind).valid, true);
  const undone = runCommand(applied, rewind);
  assert.equal(last(undone).type, 'event-undo-accepted');
  assert.deepEqual(undone.state.cities, modern.state.cities);
  assert.deepEqual(undone.state.factions, modern.state.factions);
  assert.equal(previewSessionCommand(undone, rewind).reason, 'undo sealed');
  assert.equal(previewSessionCommand(runCommand(applied, handoff()), rewind).reason, 'undo sealed');
  const levyOfficer = modern.state.officers.find((item) => item.status === 'stationed' && item.cityId === 'city-001' && item.factionId === player);
  const levy = { type: 'levyTroops', factionId: player, cityId: 'city-001', officerId: levyOfficer.id, amount: 10 };
  const invalid = { ...batch, commands: [{ ...levy, amount: 1_000_000_000 }, farm('city-002'), { ...levy, amount: 1_000_000_000 }] };
  assert.equal(previewSessionCommand(modern, levy).valid, true);
  assert.equal(previewSessionCommand(modern, invalid).valid, false);
  assert.strictEqual(runCommand(modern, invalid).state, modern.state);
  for (const rejected of [batch, rewind]) {
    assert.equal(previewSessionCommand(classic, rejected).valid, false);
    assert.strictEqual(runCommand(classic, rejected).state, classic.state);
  }
});

for (const response of ['accept', 'decline']) {
  test(`single duel gate blocks other controls until ${response}`, () => {
    let pending = runCommand(startSession('modernized', 7), siege);
    pending.state.battle.units[0].x = 3; pending.state.battle.units[0].y = 2;
    pending.state.battle.units[1].x = 4; pending.state.battle.units[1].y = 2;
    pending = runCommand(pending, challenge);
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
    assert.equal(resumed.state.battle?.pendingDuel ?? null, null);
    assert.equal(Boolean(resumed.state.battle?.activeDuel), response === 'accept');
    assert.equal(previewSessionCommand(resumed, answer).valid, false);
  });
}

for (const ending of ['unification', 'defeat']) {
  test(`${ending} ending fires once and seals operations, including after load`, () => {
    // Test-only scenario setup positions the losing faction one city from elimination.
    // All changes from expedition dispatch through the terminal strike use core commands.
    const session = startSession('modernized', 17);
    const state = session.state;
    const target = ending === 'unification' ? 'city-005' : 'city-004';
    const source = ending === 'unification' ? 'city-004' : 'city-005';
    const attacker = ending === 'unification' ? player : ai;
    const targetFaction = ending === 'unification' ? ai : player;
    for (const city of state.cities.filter((city) => (ending === 'unification' ? city.factionId !== player : city.factionId === player) && city.id !== target)) {
      city.factionId = null;
      for (const officer of state.officers.filter((officer) => officer.cityId === city.id)) {
        for (const item of state.equipment.filter((item) => item.holderOfficerId === officer.id)) {
          item.holderOfficerId = null; item.ownerType = 'lost'; item.ownerFactionId = null; item.ownerCityId = null;
        }
        officer.equipmentIds = [];
        officer.cityId = null; officer.factionId = null; officer.status = 'inactive';
      }
      city.stationedOfficers = [];
    }
    if (ending === 'unification') {
      for (const city of state.cities) if (city.id !== target) city.factionId = player;
    }
    const sourceCity = state.cities.find(({ id }) => id === source);
    const targetCity = state.cities.find(({ id }) => id === target);
    const commander = state.officers.find(({ id }) => id === (ending === 'unification' ? 'officer-001' : 'officer-011'));
    for (const city of state.cities) city.stationedOfficers = city.stationedOfficers.filter((id) => id !== commander.id);
    sourceCity.factionId = attacker;
    sourceCity.stationedOfficers = state.officers.filter((officer) => officer.cityId === source && officer.status === 'stationed').map(({ id }) => id);
    if (!sourceCity.stationedOfficers.includes(commander.id)) sourceCity.stationedOfficers.push(commander.id);
    commander.cityId = source;
    commander.factionId = attacker;
    commander.status = 'stationed';
    targetCity.factionId = targetFaction;
    targetCity.stationedOfficers = state.officers.filter((officer) => officer.cityId === target && officer.status === 'stationed').map(({ id }) => id);
    if (ending === 'defeat') {
      for (const id of ['officer-001', 'officer-002']) {
        const leader = state.officers.find((officer) => officer.id === id);
        leader.cityId = target; leader.factionId = player; leader.status = 'stationed';
        targetCity.stationedOfficers.push(leader.id);
      }
    }
    for (const faction of state.factions) if (!state.cities.some((city) => city.factionId === faction.id)) faction.ended = true;
    state.activeFactionId = attacker;
    const launch = { type: 'dispatchExpedition', factionId: attacker, sourceCityId: source, targetCityId: target, commanderId: commander.id };
    targetCity.defense = 1;
    for (const officerId of targetCity.stationedOfficers) state.officers.find(({ id }) => id === officerId).troops = 1;
    for (const faction of state.factions) { const budget = computeFactionOrderBudget(state, faction.id); faction.orderCap = budget.orderCap; faction.commandsRemaining = budget.availableOrders; }
    assert.deepEqual(validateStateInvariants(state), { valid: true, errors: [] });
    const approach = runCommand(session, launch);
    const battle = approach.state.phase === 'prebattle' ? runCommand(approach, { type: 'confirmPrebattle' }) : approach;
    assert.equal(battle.state.battle.type, 'siege');
    const attackerUnit = battle.state.battle.units.find(({ factionId }) => factionId === attacker);
    attackerUnit.x = 6; attackerUnit.y = 1; attackerUnit.troops = 5000;
    battle.state.battle.gateDefenseRemaining = 0;
    for (const unit of battle.state.battle.units.filter(({ factionId }) => factionId === targetFaction)) { unit.x = 7; unit.troops = 0; }
    let ended = battle;
    for (let guard = 0; guard < 20 && ended.state.phase === 'battle'; guard++) {
      if (ended.state.battle.activeFactionId === attacker) ended = runCommand(ended, endBattleTurn);
      else ended = runCommand(ended, endBattleTurn);
    }
    const endingEvent = `event-${ending}-ending`;
    assert.equal(ended.state.phase, 'ended', JSON.stringify({ ending: ended.ending, events: ended.eventLog.slice(-8), factions: ended.state.factions.map(({ id, ended }) => [id, ended]), owners: ended.state.cities.filter(({ factionId }) => factionId).map(({ id, factionId }) => [id, factionId]) }));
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


test('AI pauses for player-controlled defense prebattle and respects wave controller', () => {
  const session = startSession('modernized', 271);
  const state = session.state;
  const playerId = state.factions.find((item) => item.player).id;
  const edge = state.edges.find((item) => {
    const a = state.cities.find((city) => city.id === item.from), b = state.cities.find((city) => city.id === item.to);
    return a?.factionId === playerId && b?.factionId && b.factionId !== playerId || b?.factionId === playerId && a?.factionId && a.factionId !== playerId;
  });
  const a = state.cities.find((city) => city.id === edge.from), b = state.cities.find((city) => city.id === edge.to);
  const target = a.factionId === playerId ? a : b, source = a.factionId === playerId ? b : a;
  state.activeFactionId = source.factionId;
  const commander = state.officers.find((item) => item.cityId === source.id && item.status === 'stationed' && item.troops > 0);
  const approach = runCommand(session, { type: 'dispatchExpedition', factionId: source.factionId, sourceCityId: source.id, targetCityId: target.id, commanderId: commander.id });
  assert.equal(approach.state.phase, 'prebattle');
  assert.equal(approach.state.prebattle.mode, 'defense');
  assert.equal(approach.state.prebattle.controllingFactionId, playerId);
  assert.equal(activeFactionId(approach.state), playerId);
  assert.equal(canRunAi(approach), false);
  assert.strictEqual(runAiUntilPlayer(approach), approach);
  assert.strictEqual(runAiUntilPlayerWithSummary(approach).session, approach);
  const playerWave = { ...approach, state: { ...approach.state, prebattle: { ...approach.state.prebattle, mode: 'wave', controllingFactionId: playerId } } };
  assert.equal(canRunAi(playerWave), false);
  assert.strictEqual(runAiUntilPlayer(playerWave), playerWave);
  const aiWave = { ...approach, state: { ...approach.state, prebattle: { ...approach.state.prebattle, mode: 'wave', controllingFactionId: source.factionId } } };
  assert.equal(canRunAi(aiWave), true);
});

test('AI-vs-AI background battle automatically confirms a reserve wave and returns to the player', () => {
  const session = startSession('modernized', 977);
  const state = session.state;
  const playerId = state.factions.find((item) => item.player).id;
  const edge = state.edges.find((item) => {
    const a = state.cities.find((city) => city.id === item.from), b = state.cities.find((city) => city.id === item.to);
    return a?.factionId && b?.factionId && a.factionId !== b.factionId && a.factionId !== playerId && b.factionId !== playerId;
  });
  assert.ok(edge, 'fixture needs an AI-vs-AI border');
  const a = state.cities.find((city) => city.id === edge.from), b = state.cities.find((city) => city.id === edge.to);
  const source = a.factionId !== playerId ? a : b, target = source === a ? b : a;
  const candidates = state.officers.filter((item) => item.factionId === target.factionId && item.status === 'stationed' && item.cityId !== target.id && item.cityId !== source.id);
  while (target.stationedOfficers.length < 6 && candidates.length) {
    const officer = candidates.shift();
    state.cities.find((city) => city.id === officer.cityId).stationedOfficers = state.cities.find((city) => city.id === officer.cityId).stationedOfficers.filter((id) => id !== officer.id);
    officer.cityId = target.id; officer.troops = 100; officer.baseAttributes.command = 1; officer.baseAttributes.martial = 1;
    target.stationedOfficers.push(officer.id);
  }
  assert.ok(target.stationedOfficers.length >= 6, 'fixture needs six defenders to keep one reserve outside the first wave');
  state.activeFactionId = source.factionId;
  const attacker = state.officers.find((item) => item.cityId === source.id && item.status === 'stationed' && item.troops > 0);
  const approach = runCommand(session, { type: 'dispatchExpedition', factionId: source.factionId, sourceCityId: source.id, targetCityId: target.id, commanderId: attacker.id });
  const started = approach.state.phase === 'prebattle' ? runCommand(approach, { type: 'confirmPrebattle' }) : approach;
  assert.equal(started.state.phase, 'battle');
  const defenderIds = started.state.battle.units.filter((item) => item.factionId === target.factionId).map((item) => item.officerId).filter(Boolean);
  for (const unit of started.state.battle.units.filter((item) => item.factionId === target.factionId)) { unit.killedTroops += unit.troops; unit.troops = 0; unit.eliminated = true; }
  const reserve = state.officers.find((item) => item.cityId === target.id && item.status === 'stationed' && item.troops > 0 && !defenderIds.includes(item.id));
  assert.ok(reserve, 'fixture needs an uncommitted AI reserve');
  const waveReady = runCommand(started, { type: 'battleEndTurn' });
  const next = waveReady.state.battle?.activeFactionId !== waveReady.state.battle?.attackerFactionId ? runCommand(waveReady, { type: 'battleEndTurn' }) : waveReady;
  assert.equal(next.state.phase, 'prebattle');
  assert.equal(next.state.prebattle.mode, 'wave');
  assert.notEqual(next.state.prebattle.controllingFactionId, playerId);
  const completed = runAiUntilPlayer(next);
  assert.notEqual(completed.state.phase, 'prebattle', 'AI reserve wave must auto-confirm');
  assert.ok(completed.eventLog.some((item) => item.type === 'event-siege-wave-started'), 'AI reserve wave must start');
  assert.ok(completed.state.phase === 'strategic' || completed.state.activeFactionId === playerId, `background battle did not finish before handoff: ${completed.state.phase}/${completed.state.activeFactionId}`);
});
