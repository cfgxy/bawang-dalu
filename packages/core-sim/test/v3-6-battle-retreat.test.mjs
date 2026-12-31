import assert from 'node:assert/strict';
import test from 'node:test';
import {
  chooseBattleAiCommand, chooseStrategicAiCommand, createNationalGame, dispatchCommand, previewCommand, validateStateInvariants,
} from '../dist/index.js';
const chooseAiCommand = (state, difficulty = 'advanced') => state.phase === 'battle'
  ? chooseBattleAiCommand(state, difficulty) : state.phase === 'prebattle' ? { type: 'confirmPrebattle' } : chooseStrategicAiCommand(state, state.activeFactionId, difficulty);

const city = (state, id) => state.cities.find((item) => item.id === id);
const expedition = (state, sourceCityId = 'city-023', targetCityId = 'city-021') => ({
  type: 'dispatchExpedition', factionId: state.activeFactionId, sourceCityId, targetCityId,
  commanderId: city(state, sourceCityId).stationedOfficers[0],
});
const apply = (state, command) => {
  const result = dispatchCommand(state, command);
  assert.equal(result.outcome, 'applied', result.reason);
  assert.equal(validateStateInvariants(result.state).valid, true);
  return result;
};

test('single-unit withdrawal keeps integer ledger conservation on both outcomes', () => {
  const initial = createNationalGame('modernized', 8);
  const battle = apply(initial, expedition(initial)).state;
  const unit = battle.battle.units.find((item) => item.id === 'unit-attacker');
  assert.ok(unit);
  const retreat = apply(battle, { type: 'battleRetreat', unitId: unit.id });
  const ledger = retreat.eventLog.find((item) => item.type === 'event-battle-settlement')?.ledger;
  assert.equal(ledger?.conserved, true);
  assert.ok(Number.isInteger(ledger?.preTotal.troops));
});

test('isolated defender rejects unit and whole-army retreat', () => {
  const state = createNationalGame('modernized', 8);
  const target = city(state, 'city-021');
  for (const item of state.cities) if (item.factionId === 'faction-006' && item.id !== target.id) item.factionId = null;
  const opened = dispatchCommand(state, expedition(state));
  assert.equal(opened.outcome, 'applied');
  const battle = opened.state;
  battle.battle.activeFactionId = battle.battle.defenderFactionId;
  const unit = battle.battle.units.find((item) => item.factionId === battle.battle.defenderFactionId && item.officerId);
  assert.equal(previewCommand(battle, { type: 'battleRetreat', unitId: unit.id }).reason, 'no retreat route');
  assert.equal(previewCommand(battle, { type: 'battleRetreat' }).reason, 'no retreat route');
});

test('whole-army defender retreat evacuates garrison once and conserves ledger', () => {
  const initial = createNationalGame('modernized', 8);
  const battle = apply(initial, expedition(initial)).state;
  const defenderTurn = apply(battle, { type: 'battleEndTurn' }).state;
  const destinationBefore = city(defenderTurn, 'city-022').garrison;
  const result = apply(defenderTurn, { type: 'battleRetreat' });
  assert.equal(city(result.state, 'city-021').garrison, 0);
  assert.ok(city(result.state, 'city-022').garrison > destinationBefore);
  const settlement = result.eventLog.find((item) => item.type === 'event-battle-settlement');
  assert.equal(settlement?.ledger.conserved, true);
  assert.equal(settlement?.ledger.spoils.troops, 0);
});

test('advanced AI emits tactical withdrawal events during a real battle', () => {
  let state = createNationalGame('modernized', 42, { scenarioId: 'national-campaign', aiDifficulty: 'advanced' });
  let withdrawals = 0;
  for (let step = 0; step < 2500 && withdrawals === 0; step += 1) {
    const result = dispatchCommand(state, chooseAiCommand(state, 'advanced'));
    if (result.outcome !== 'applied') break;
    withdrawals += result.eventLog.filter((event) => event.type === 'event-battle-withdrawal').length;
    state = result.state;
  }
  assert.ok(withdrawals > 0);
});
