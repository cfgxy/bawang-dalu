import assert from 'node:assert/strict';
import test from 'node:test';
import {
  chooseBattleAiCommand, chooseStrategicAiCommand, computeReachableTiles, createGame,
  dispatchCommand, previewCommand, runAiGame, runM2SoakSuite, stepAiOnce, validateStateInvariants,
} from '@bawang-dalu/core-sim';

function freeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
}

function battleState() {
  const result = dispatchCommand(createGame('modernized', 3), {
    type: 'dispatchExpedition', factionId: 'faction-001', sourceCityId: 'city-002', targetCityId: 'city-003', commanderId: 'officer-003',
  });
  assert.equal(result.outcome, 'applied');
  return result.state;
}

function legalStep(state, choose, difficulty) {
  const before = structuredClone(state);
  freeze(state);
  const command = choose(state);
  assert.deepEqual(choose(state), command);
  assert.equal(previewCommand(state, command).valid, true);
  assert.deepEqual(state, before);
  const expected = dispatchCommand(state, command);
  const actual = stepAiOnce(state, difficulty);
  assert.equal(actual.outcome, 'applied');
  assert.deepEqual(actual, { command, outcome: expected.outcome, state: expected.state, eventLog: expected.eventLog });
  assert.deepEqual(state, before);
  assert.equal(validateStateInvariants(actual.state).valid, true);
  return actual;
}

test('AI strategic decisions use normal previews, quota and commits', () => {
  for (const mode of ['classic', 'modernized']) {
    const state = createGame(mode, 1);
    assert.equal(legalStep(state, (s) => chooseStrategicAiCommand(s, s.activeFactionId)).command.type, 'dispatchExpedition');
    const spent = createGame(mode, 1);
    spent.factions[0].commandsRemaining = 0;
    assert.deepEqual(legalStep(spent, (s) => chooseStrategicAiCommand(s, s.activeFactionId)).command, { type: 'endFactionTurn', factionId: 'faction-001' });
    const empty = createGame(mode, 1);
    for (const city of empty.cities) { city.food = 0; city.gold = 0; city.garrison = 0; }
    for (const officer of empty.officers.filter(({ status }) => status === 'inactive')) officer.status = 'captured';
    assert.equal(legalStep(empty, (s) => chooseStrategicAiCommand(s, s.activeFactionId)).command.type, 'endFactionTurn');
  }
});

test('advanced strategic AI scores the safer neutral expedition over standard first-fit', () => {
  const state = createGame('classic', 4);
  state.officers.find(({ id }) => id === 'officer-011').troops = 30;
  const simple = legalStep(state, (s) => chooseStrategicAiCommand(s, s.activeFactionId, 'standard'), 'standard');
  const scored = legalStep(state, (s) => chooseStrategicAiCommand(s, s.activeFactionId, 'advanced'), 'advanced');
  assert.equal(simple.command.targetCityId, 'city-005');
  assert.equal(scored.command.targetCityId, 'city-003');
});

test('AI resolves pending duels by an ordinary deterministic response', () => {
  const offer = dispatchCommand(crossBorderBattle(), { type: 'battleChallengeDuel', challengerUnitId: 'unit-attacker', challengedUnitId: 'unit-defender' });
  assert.equal(offer.outcome, 'applied');
  assert.notEqual(offer.state.battle.pendingDuel, null);
  const response = legalStep(offer.state, chooseBattleAiCommand);
  assert.equal(response.command.type, 'battleRespondDuel');
  assert.equal(response.state.battle?.pendingDuel ?? null, null);
  assert.ok(response.eventLog.some(({ type }) => type === 'event-duel-outcome'));
});

test('battle AI legitimately uses a tactic, attacks a gate, moves and ends an acted turn', () => {
  const field = battleState();
  const tactic = legalStep(field, chooseBattleAiCommand);
  assert.equal(tactic.command.type, 'battleUseTactic');
  assert.equal(tactic.state.prng.cursor, field.prng.cursor + 1);
  const moveState = battleState();
  moveState.battle.units[1].x = 5;
  const movement = legalStep(moveState, chooseBattleAiCommand);
  assert.equal(movement.command.type, 'battleMove');
  assert.ok(computeReachableTiles(moveState, movement.command.unitId).some(({ x, y }) => x === movement.command.x && y === movement.command.y));
  assert.ok(movement.command.x > moveState.battle.units[0].x);
  assert.equal(legalStep(movement.state, chooseBattleAiCommand).command.type, 'battleEndTurn');
  const siege = crossBorderBattle();
  siege.battle.units[1].troops = 0;
  const gate = legalStep(siege, chooseBattleAiCommand);
  assert.equal(gate.command.type, 'battleAttack');
  assert.ok(gate.state.battle.gateDefense < siege.battle.gateDefense);
});

test('AI movement follows a weighted route even when the first turn must increase Manhattan distance', () => {
  const state = battleState();
  state.battle.units[1].x = 5;
  state.battle.tiles = [[1, 2], [0, 2], [0, 1], [0, 0], [1, 0], [2, 0], [3, 0], [4, 0], [5, 0], [5, 1], [5, 2]]
    .map(([x, y]) => ({ x, y, terrain: 'plain' }));
  assert.deepEqual(legalStep(state, chooseBattleAiCommand).command, { type: 'battleMove', unitId: 'unit-attacker', x: 1, y: 0 });
});

function crossBorderBattle() {
  const state = createGame('modernized', 5);
  const result = dispatchCommand(state, { type: 'dispatchExpedition', factionId: 'faction-001', sourceCityId: 'city-001', targetCityId: 'city-005', commanderId: 'officer-001' });
  assert.equal(result.outcome, 'applied');
  return result.state;
}

test('battle AI retreats only from its own expedition and normal endings still fire', () => {
  const state = crossBorderBattle();
  state.battle.units[1].troops = 550;
  const retreat = legalStep(state, chooseBattleAiCommand);
  assert.equal(retreat.command.type, 'battleRetreat');
  assert.equal(retreat.state.phase, 'strategic');
  assert.ok(retreat.eventLog.some(({ type }) => type === 'event-battle-withdrawal'));
  const ending = crossBorderBattle();
  const otherCity = ending.cities.find(({ id }) => id === 'city-004');
  otherCity.factionId = null;
  for (const officer of ending.officers.filter(({ cityId }) => cityId === otherCity.id)) {
    officer.status = 'captured';
    officer.cityId = null;
  }
  otherCity.stationedOfficers = [];
  ending.battle.gateDefense = 1;
  ending.battle.units[1].troops = 0;
  const win = legalStep(ending, chooseBattleAiCommand);
  assert.equal(win.state.ended, true);
  assert.ok(win.eventLog.some(({ type }) => type === 'event-unification-ending'));
});

test('M2-02 and M2-03: 60 deterministic replays, two controlled long games and 20 natural games', () => {
  const { allPassed, determinism, controlledLongGames, naturalAiGames } = runM2SoakSuite();
  assert.equal(allPassed, true);
  assert.equal(determinism.totalReplays, 60);
  assert.equal(determinism.replaysPerSeed, 3);
  assert.deepEqual(determinism.modes, ['classic', 'modernized']);
  assert.deepEqual(determinism.seeds, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  assert.ok(determinism.battleCommandsCompared >= 40);
  assert.ok(determinism.stepsCompared > determinism.battleCommandsCompared);
  assert.deepEqual(determinism.modeDifference.outcomes, { classic: 'invalid', modernized: 'applied' });
  assert.deepEqual(controlledLongGames.map(({ ruleMode }) => ruleMode), ['classic', 'modernized']);
  for (const game of controlledLongGames) {
    assert.equal(game.months, 100);
    assert.equal(game.invariantErrors, 0);
    assert.equal(game.ended, false);
    assert.equal(game.commandCounts.endFactionTurn, 200);
    for (const type of ['developFarm', 'developCommerce', 'levyTroops', 'transportSupply']) assert.ok(game.commandCounts[type] > 0, type);
    assert.ok(game.maxCommandsPerMonth <= 10_000);
  }
  assert.deepEqual(naturalAiGames.map(({ ruleMode }) => ruleMode), ['classic', 'modernized']);
  for (const group of naturalAiGames) {
    assert.equal(group.games.length, 10);
    assert.equal(group.endingRate, group.endings / 10);
    assert.equal(group.invariantErrors, 0);
    assert.equal(Object.values(group.monthDistribution).reduce((a, b) => a + b, 0), 10);
    for (const game of group.games) {
      assert.ok(game.ended || game.months === 100);
      assert.ok(game.commandCounts.dispatchExpedition > 0);
      assert.ok(game.ending === 'unification' || game.ending === 'defeat' || (game.ending === null && !game.ended));
      assert.ok(game.maxCommandsPerMonth <= 10_000);
      for (const [resource, { min, max }] of Object.entries(game.resourceBounds)) {
        assert.ok(min >= 0 && min <= max && max <= (resource === 'garrison' ? 10000 : 9999));
      }
    }
  }
});

test('AI game fails loudly before exceeding its monthly command budget', () => {
  assert.throws(() => runAiGame('classic', 1, { maxMonths: 100, maxCommandsPerMonth: 1 }), /exceeded maxCommandsPerMonth \(1\)/);
});
