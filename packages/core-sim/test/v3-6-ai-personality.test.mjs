import test from 'node:test';
import assert from 'node:assert/strict';
import { chooseBattleAiCommand, chooseNationalCommand, chooseStrategicAiCommand, createGame, getFactionAiPersonality, runGame } from '../dist/index.js';
const chooseAiCommand = (state, difficulty = 'advanced') => state.phase === 'battle'
  ? chooseBattleAiCommand(state, difficulty) : state.phase === 'prebattle' ? { type: 'confirmPrebattle' } : chooseStrategicAiCommand(state, state.activeFactionId, difficulty);

test('v3.6 historical ruler personalities are distinct and deterministic', () => {
  const ids = ['faction-001','faction-002','faction-003','faction-004','faction-005','faction-006'];
  const profiles = ids.map((id) => getFactionAiPersonality(id));
  assert.equal(new Set(profiles.map((p) => p.archetype)).size, ids.length);
  assert.deepEqual(getFactionAiPersonality('faction-001'), getFactionAiPersonality('faction-001'));
  assert.deepEqual(getFactionAiPersonality('custom-faction-007'), getFactionAiPersonality('unknown-faction'));
});

test('personalities expose the specified opening and readiness pacing', () => {
  const cao = getFactionAiPersonality('faction-001');
  const liu = getFactionAiPersonality('faction-006');
  assert.equal(cao.openingDomesticMonths, 2);
  assert.equal(liu.openingDomesticMonths, 4);
  assert.equal(cao.sourceGarrisonFloor, 450);
  assert.equal(liu.foodReserveMonths, 4);
});

test('historical rival and affinity tables are stable copies', () => {
  const cao = getFactionAiPersonality('faction-001');
  cao.historicalRivals.push('faction-999');
  cao.historicalAffinities['faction-999'] = 1;
  const again = getFactionAiPersonality('faction-001');
  assert.deepEqual(again.historicalRivals, ['faction-002']);
  assert.equal(again.historicalAffinities['faction-999'], undefined);
});

function passiveCao(seed) {
  const attacks = [];
  const earlyEnemyAttacks = [];
  runGame('modernized', seed, 4, 10_000, (state) => {
    if (state.phase === 'prebattle') return { type: 'confirmPrebattle' };
    if (state.phase === 'battle') return chooseAiCommand(state, 'advanced');
    return state.activeFactionId === 'faction-001' ? { type: 'endFactionTurn', factionId: state.activeFactionId } : chooseAiCommand(state, 'advanced');
  }, (result, command) => {
    for (const event of result.eventLog) {
      if (event.type !== 'event-dispatch-departure') continue;
      const target = result.state.cities.find((city) => city.id === event.targetCityId);
      if (event.attackerFactionId === 'faction-006') attacks.push(event);
      if (target?.factionId === 'faction-001' && result.state.month <= 2) earlyEnemyAttacks.push(event);
    }
  }, { scenarioId: 'national-campaign', aiDifficulty: 'advanced' });
  return { attacks, earlyEnemyAttacks };
}

test('passive Cao Cao is not attacked by Liu Bei during the opening window', () => {
  for (const seed of [1, 7, 42]) {
    const result = passiveCao(seed);
    assert.equal(result.attacks.filter((event) => event.targetCityId !== 'city-016').length, 0);
    assert.equal(result.earlyEnemyAttacks.length, 0);
  }
});

test('opening six month AI launches never originate from an empty source', () => {
  for (const seed of [1, 7, 42]) {
    let sourceEmpty = 0;
    runGame('modernized', seed, 6, 10_000, (state) => chooseAiCommand(state, 'advanced'), (result, command) => {
      if (command.type !== 'dispatchExpedition') return;
      const source = result.state.cities.find((city) => city.id === command.sourceCityId);
      const stationedTroops = result.state.officers.filter((officer) => officer.status === 'stationed' && officer.cityId === command.sourceCityId).reduce((sum, officer) => sum + officer.troops, 0);
      if (source?.garrison === 0 && stationedTroops === 0) sourceEmpty += 1;
    }, { scenarioId: 'national-campaign', aiDifficulty: 'advanced' });
    assert.equal(sourceEmpty, 0);
  }
});

test('truce cooldown is six event-month boundaries', () => {
  let fixture;
  runGame('modernized', 7, 36, 10_000, (state) => {
    const command = chooseAiCommand(state, 'advanced');
    if (!fixture && command.type === 'proposeTruce') fixture = { state: structuredClone(state), command };
    return command;
  }, () => {}, { scenarioId: 'national-campaign', aiDifficulty: 'advanced' });
  assert.ok(fixture, 'simulation must provide a real multi-front truce candidate');
  const { state: afterFailure, command } = fixture;
  afterFailure.events.push({ type: 'event-legal-attempt-failed', step: afterFailure.step, command: 'proposeTruce',
    factionId: command.factionId, targetFactionId: command.targetFactionId });
  const withBoundaries = (count) => {
    const state = structuredClone(afterFailure);
    state.events.push(...Array.from({ length: count }, (_, index) => ({ type: 'event-month-open', step: state.step + index + 1, month: state.month })));
    return state;
  };
  for (const boundaries of [0, 1, 5]) {
    const next = chooseNationalCommand(withBoundaries(boundaries), command.factionId, 'advanced');
    assert.notDeepEqual(next, command, `must suppress the same rival at ${boundaries} boundaries`);
    assert.equal(next.type === 'proposeTruce' && next.targetFactionId === command.targetFactionId, false);
  }
  const allowed = chooseNationalCommand(withBoundaries(6), command.factionId, 'advanced');
  assert.deepEqual(allowed, command, 'must allow the same rival truce again at six boundaries');
});
