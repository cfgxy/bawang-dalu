import assert from 'node:assert/strict';
import test from 'node:test';
import { stateDigest } from '@bawang-dalu/core-sim';
import {
  AUTO_SAVE_CURSOR_KEY, AUTO_SAVE_SLOTS, SAVE_SLOT, activeFactionId, listAutoSaves, loadAutoSave,
  recordAutoSave, runAi, runAiAll, runCommand, saveSession, startSession,
} from '../../build/test/controller.js';
import { buildOfficerPortraitSpec, officerPortraitSignature } from '../../build/test/assets/portraitModel.js';
import { commandLabel, narrate, reasonLabel } from '../../build/test/labels.js';
import { AUDIO_MUTE_KEY, createSoundEngine } from '../../build/test/audio.js';

function memory() {
  const values = new Map();
  return { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
}
const human = 'faction-001';
const endTurn = (factionId) => ({ type: 'endFactionTurn', factionId });
const seed = 8;

test('national starts support all six factions, both modes and both AI difficulties', () => {
  for (const ruleMode of ['classic', 'modernized']) for (const aiDifficulty of ['standard', 'advanced']) {
    for (let i = 1; i <= 6; i++) {
      const playerFactionId = `faction-00${i}`;
      const { state } = startSession(ruleMode, seed, { scenarioId: 'national-campaign', playerFactionId, aiDifficulty });
      assert.equal(state.scenarioId, 'national-campaign');
      assert.equal(state.ruleMode, ruleMode);
      assert.equal(state.aiDifficulty, aiDifficulty);
      assert.equal(state.activeFactionId, playerFactionId);
      assert.deepEqual(state.factions.filter(({ player }) => player).map(({ id }) => id), [playerFactionId]);
      assert.equal(state.cities.length, 24);
      assert.equal(state.officers.length, 96);
    }
  }
  assert.equal(startSession('classic', seed).state.scenarioId, 'national-campaign');
});

test('battle wait has a localized command label and narration without internal identifiers', () => {
  const line = narrate({ type: 'event-wait-commit', step: 1, unitId: 'unit-secret-42' }, startSession('classic', seed).state);
  assert.equal(commandLabel('battleWait'), '待机');
  assert.match(line, /待命/);
  assert.doesNotMatch(line, /unit-secret-42|unit-/);
});

test('monthly auto-save rotates 0 → 1 → 2 → 0, restores parity and adds no gameplay events', (t) => {
  const storage = memory();
  const options = { scenarioId: 'national-campaign', aiDifficulty: 'standard' };
  let session = startSession('modernized', seed, options, storage);
  const saved = [];
  const record = () => saved.push(stateDigest(session.state));
  record();
  // End each faction's turn explicitly to isolate the monthly-open transaction.
  for (let i = 1; i <= 3; i++) {
    for (let action = 0; action < 6; action++) {
      const command = endTurn(activeFactionId(session.state));
      const expected = runCommand(session, command);
      session = runCommand(session, command, storage);
      assert.deepEqual(session.eventLog, expected.eventLog);
    }
    assert.equal(session.state.month, i);
    assert.equal(storage.getItem(AUTO_SAVE_CURSOR_KEY), String((i + 1) % 3));
    record();
  }
  assert.deepEqual(listAutoSaves(storage).map(({ month }) => month + 1), [4, 2, 3]);
  assert.equal(storage.getItem(SAVE_SLOT), null);
  for (const [index, month] of [3, 1, 2].entries()) {
    const loaded = loadAutoSave(session, index, storage);
    assert.equal(loaded.ok, true);
    assert.equal(loaded.session.state.undoState, null);
    assert.equal(stateDigest(loaded.session.state), saved[month]);
  }
  t.diagnostic('rotated slot months: 4, 2, 3; restored digests match all three slots');
});

test('monthly opens from normal and skip AI are saved at the transition, with replay parity', () => {
  for (const advance of [runAiAll, (session, storage) => runAi(session, 'turn', storage)]) {
    const storage = memory();
    let session = startSession('modernized', seed, undefined, storage);
    session.state.factions.filter(({ id }) => id !== human).forEach((faction) => { faction.commandsRemaining = 0; });
    session = runCommand(session, endTurn(human), storage);
    // Start from a completed AI move budget so its next legal action is the handoff.
    session.state.factions.forEach((faction) => { faction.commandsRemaining = 0; });
    const expected = advance(session);
    const next = advance(session, storage);
    assert.equal(next.state.month, expected.state.month);
    assert.deepEqual(next.eventLog, expected.eventLog);
    assert.ok(listAutoSaves(storage).length > 0);
  }
});

test('quota failures leave the previous manual slot valid and never propagate', () => {
  const storage = memory();
  const session = startSession('modernized', seed, undefined, storage);
  const previous = saveSession(session, storage);
  assert.equal(previous.ok, true);
  const originalAutoSave = storage.getItem(AUTO_SAVE_SLOTS[0]);
  const full = { ...storage, setItem() { const error = new Error('full'); error.name = 'QuotaExceededError'; throw error; } };
  const next = runCommand(session, { type: 'developFarm', factionId: human, cityId: 'city-001' });
  const failed = saveSession(next, full);
  assert.equal(failed.ok, false);
  assert.equal(failed.issue, 'storage-write');
  assert.deepEqual(recordAutoSave(next, full), { ok: false, issue: 'storage-write' });
  assert.equal(startSession('classic', 15, undefined, full).autosaveWarning, true);
  assert.equal(full.getItem(SAVE_SLOT), previous.payload);
  assert.equal(full.getItem(AUTO_SAVE_SLOTS[0]), originalAutoSave);
  assert.equal(full.getItem(AUTO_SAVE_CURSOR_KEY), '1');
});

function siege() {
  let session = startSession('modernized', seed);
  session.state.cities.find(({ id }) => id === 'city-004').factionId = 'faction-002';
  session.state.cities.find(({ id }) => id === 'city-004').fortified = true;
  session = runCommand(session, { type: 'dispatchExpedition', factionId: human, sourceCityId: 'city-023', targetCityId: 'city-021', commanderId: 'officer-058' });
  assert.equal(session.state.battle?.type, 'siege');
  session.state.battle.units[0].x = 3; session.state.battle.units[0].y = 2;
  session.state.battle.units[1].x = 4; session.state.battle.units[1].y = 2;
  return session;
}

test('AI skip stops at the next human tactical turn, a pending duel, or an ending', () => {
  const battle = siege();
  const pending = runCommand(battle, { type: 'battleChallengeDuel', challengerUnitId: 'unit-attacker', challengedUnitId: 'unit-defender' });
  assert.ok(pending.state.battle.pendingDuel);
  assert.strictEqual(runAiAll(pending), pending);
  let ai = runCommand(battle, { type: 'battleEndTurn' });
  assert.notEqual(activeFactionId(ai.state), human);
  const returned = runAiAll(ai);
  assert.equal(returned.state.battle.activeFactionId, human);
  assert.equal(returned.commands.at(-1).type, 'battleEndTurn');
  const ended = { ...battle, state: { ...battle.state, phase: 'ended' }, ending: 'defeat' };
  assert.strictEqual(runAiAll(ended), ended);
});

test('portrait geometry signatures are distinct within both complete rosters', (t) => {
  for (const [scenarioId, count] of [['national-campaign', 96]]) {
    const { state } = startSession('classic', seed, { scenarioId });
    const portraits = state.officers.map(officerPortraitSignature);
    assert.equal(portraits.length, count);
    assert.equal(new Set(portraits).size, count);
    assert.equal(new Set(state.officers.map((officer) => JSON.stringify(buildOfficerPortraitSpec(officer)))).size, count);
    assert.deepEqual(state.officers.map((officer) => officerPortraitSignature({ ...officer })), portraits);
    t.diagnostic(`${scenarioId}: ${new Set(portraits).size}/${count} distinct portrait signatures`);
  }
});

test('all engine and web event, command and rejection labels are localized', () => {
  const state = startSession('modernized', 11, { scenarioId: 'national-campaign' }).state;
  const chinese = /[\p{Script=Han}]/u;
  const residue = /\u5360\u4f4d|[a-z]{2,}/i;
  const check = (text, key) => {
    assert.match(text, chinese, key);
    assert.doesNotMatch(text, residue, key);
  };
  const events = ['sampled', ...`attack-resolve battle-encounter battle-end-turn battle-settlement battle-withdrawal burning-tick
    command-cancelled command-commit defeat-ending delegation-executed dispatch-departure duel-offer duel-outcome
    faction-eliminated faction-surrendered illegal-command legal-attempt-failed load-rejected month-open move-commit
    prisoner-dismissed prisoner-persuaded prisoner-persuade-failed prisoner-released ruler-succession save-accepted save-rejected
    tactic-resolve truce-agreed truce-expired turn-handoff undo-accepted undo-sealed unification-ending upgrade-unlock`.trim().split(/\s+/).map((key) => `event-${key}`)];
  for (const type of events) {
    const text = narrate({ type, step: 0, command: 'buildDefense', reason: 'no battle' }, state);
    check(text, type);
    assert.notEqual(text, narrate({ type: 'unknown', step: 0 }, state));
  }
  const reasons = `not strategic phase|out-of-turn faction|no commands remaining|faction turn ended|invalid source|friendly target|unregistered route|invalid commander|insufficient troops|city not owned|invalid levy|development unavailable|invalid transport|invalid recruit|invalid equipment transfer|invalid troop type change|batch only modernized|empty batch|unsupported batch command|batch precheck failed|undo sealed|game ended|pending duel|no pending duel|no battle|unit acted|unreachable tile|invalid attack|invalid tactic|invalid tactic target|invalid duel|no attacking unit|no retreat route|invalid retreat unit|defense unavailable|equipment slot occupied|active truce|invalid diplomatic target|invalid truce duration|insufficient truce gold|target not critically weaker and adjacent|invalid prisoner|invalid prisoner or city|invalid delegation policy|ai turn|choose unit|invalid duel state|missing unit|unsupported battle command|unsupported strategic command|no delegation|illegal command`.split('|');
  for (const reason of reasons) {
    check(reasonLabel(reason), reason);
    if (reason !== 'illegal command') assert.notEqual(reasonLabel(reason), reasonLabel('missing translation'), reason);
  }
  for (const command of 'sample cancel developFarm developCommerce buildDefense levyTroops setDelegation clearDelegation persuadePrisoner releasePrisoner dismissPrisoner proposeTruce demandSurrender transportSupply recruitOfficer transferEquipment changeTroopType dispatchExpedition endFactionTurn batchDomestic undoLastCommand battleMove battleAttack battleUseTactic battleChallengeDuel battleRespondDuel battleRetreat battleEndTurn'.split(' ')) {
    check(commandLabel(command), command);
    assert.notEqual(commandLabel(command), commandLabel('missing translation'));
  }
});

test('sound stays silent on missing or blocked AudioContext and remembers mute state', (t) => {
  const storage = memory();
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'AudioContext');
  t.after(() => { if (descriptor) Object.defineProperty(globalThis, 'AudioContext', descriptor); else delete globalThis.AudioContext; });
  Object.defineProperty(globalThis, 'AudioContext', { configurable: true, value: undefined });
  const engine = createSoundEngine(storage);
  for (const cue of ['uiClick', 'commandCommit', 'illegalBuzz', 'battleEncounter', 'attackStrike', 'tacticCast', 'duelHorn', 'monthOpen', 'victoryFanfare', 'defeatChord']) {
    assert.doesNotThrow(() => engine.play(cue));
  }
  let attempts = 0;
  Object.defineProperty(globalThis, 'AudioContext', { configurable: true, value: function () { attempts++; throw new Error('blocked'); } });
  assert.equal(attempts, 0);
  engine.setMuted(true);
  assert.equal(storage.getItem(AUDIO_MUTE_KEY), 'true');
  const second = createSoundEngine(storage);
  assert.equal(second.muted, true);
  second.play('uiClick');
  assert.equal(attempts, 0);
  second.setMuted(false);
  assert.doesNotThrow(() => second.play('uiClick'));
  assert.equal(attempts, 1);
  assert.equal(createSoundEngine(storage).muted, false);
});
