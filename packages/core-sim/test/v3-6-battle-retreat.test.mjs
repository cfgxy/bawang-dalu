import assert from 'node:assert/strict';
import test from 'node:test';
import {
  chooseBattleAiCommand, chooseStrategicAiCommand, createNationalGame, dispatchCommand, previewCommand, validateStateInvariants,
  settleBattle,
} from '../dist/index.js';
import { officerCarryCap } from '../dist/nationalEconomy.js';
import { drawUint32 } from '../dist/prng.js';
import { resolveZeroTroopUnits } from '../dist/battle.js';
import { advanceV3Environment } from '../dist/v3Fire.js';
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
const assertLedgerResources = (ledger, label) => {
  assert.equal(ledger.conserved, true, label);
  for (const resource of ['troops', 'gold', 'food']) {
    assert.equal(ledger.postWinner[resource] + ledger.postLoserRetreated[resource] + ledger.escapeLoss[resource] + ledger.inBattleConsumed[resource], ledger.preTotal[resource], `${label}: ${resource}`);
  }
};

test('single-unit withdrawal keeps integer ledger conservation on both outcomes', () => {
  const initial = createNationalGame('modernized', 8);
  const battle = apply(initial, expedition(initial)).state;
  const unit = battle.battle.units.find((item) => item.id === 'unit-attacker');
  assert.ok(unit);
  const retreat = apply(battle, { type: 'battleRetreat', unitId: unit.id });
  const ledger = retreat.eventLog.find((item) => item.type === 'event-battle-settlement')?.ledger;
  assertLedgerResources(ledger, 'single-unit retreat');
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

test('captured explicit retreat destination falls back for a defender unit and whole army', () => {
  const makeCapturedBattle = () => {
    const state = createNationalGame('modernized', 8);
    const battle = apply(state, expedition(state)).state;
    const target = city(battle, battle.battle.targetCityId);
    const defenderFaction = battle.battle.defenderFactionId;
    const connected = battle.cities.filter((item) => item.id !== target.id && item.factionId === defenderFaction
      && battle.edges.some((edge) => (edge.from === target.id && edge.to === item.id) || (edge.to === target.id && edge.from === item.id)));
    assert.ok(connected.length);
    const fallback = connected[0];
    const requested = battle.cities.find((item) => item.id !== target.id && item.id !== fallback.id);
    requested.factionId = defenderFaction;
    battle.edges.push({ id: 'captured-retreat-test-edge', from: target.id, to: requested.id });
    requested.factionId = null;
    battle.battle.activeFactionId = defenderFaction;
    return { battle, fallback, requested, defender: battle.battle.units.find((unit) => unit.factionId === defenderFaction && unit.officerId && unit.troops > 0) };
  };
  const single = makeCapturedBattle();
  const singleCommand = { type: 'battleRetreat', unitId: single.defender.id, targetCityId: single.requested.id };
  assert.equal(previewCommand(single.battle, singleCommand).valid, true);
  const singleResult = dispatchCommand(single.battle, singleCommand);
  assert.equal(singleResult.outcome, 'applied', singleResult.reason);
  assert.equal(singleResult.state.officers.find((item) => item.id === single.defender.officerId).cityId, single.fallback.id);

  const army = makeCapturedBattle();
  const armyCommand = { type: 'battleRetreat', targetCityId: army.requested.id };
  assert.equal(previewCommand(army.battle, armyCommand).valid, true);
  const armyResult = dispatchCommand(army.battle, armyCommand);
  assert.equal(armyResult.outcome, 'applied', armyResult.reason);
  assert.equal(armyResult.state.phase, 'strategic');
  assert.ok(armyResult.state.officers.some((item) => item.status === 'stationed' && item.cityId === army.fallback.id));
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
  assertLedgerResources(settlement.ledger, 'defender whole-army retreat');
  assert.equal(settlement?.ledger.spoils.troops, 0);
});

test('winner and loser settlement ledgers conserve all three resources and cap overflow reaches garrison', () => {
  const loserInitial = createNationalGame('modernized', 71);
  const loserBattle = apply(loserInitial, expedition(loserInitial)).state;
  const loser = settleBattle(loserBattle, false);
  assertLedgerResources(loser.events.find((item) => item.type === 'event-battle-settled').ledger, 'loser-side settlement');

  const winnerInitial = createNationalGame('modernized', 72);
  const winnerBattle = apply(winnerInitial, expedition(winnerInitial)).state;
  const winningUnit = winnerBattle.battle.units.find((unit) => unit.factionId === winnerBattle.battle.attackerFactionId && unit.officerId);
  const winnerOfficer = winnerBattle.officers.find((item) => item.id === winningUnit.officerId);
  winnerOfficer.baseAttributes.command = 10;
  winnerOfficer.troopLimit = officerCarryCap(winnerOfficer);
  const cap = winnerOfficer.troopLimit;
  const initialDelta = cap + 60 - winningUnit.initialTroops;
  winningUnit.initialTroops = cap + 60;
  winningUnit.maxTroops = cap + 60;
  winningUnit.troops = cap - 10;
  winningUnit.woundedTroops = 30;
  winningUnit.killedTroops = 40;
  winnerBattle.battle.economyLedger.preTotal.troops += initialDelta;
  winnerBattle.battle.economyLedger.cityVault.troops += initialDelta;
  const garrisonBefore = city(winnerBattle, winnerBattle.battle.targetCityId).garrison;
  const recoveredTotal = winningUnit.troops + winningUnit.woundedTroops;
  const won = settleBattle(winnerBattle, true);
  assertLedgerResources(won.events.find((item) => item.type === 'event-battle-settled').ledger, 'winner-side settlement');
  const creditedOfficer = won.officers.find((item) => item.id === winnerOfficer.id);
  const wonCity = city(won, winnerBattle.battle.targetCityId);
  assert.equal(creditedOfficer.troops, cap);
  assert.equal(wonCity.garrison, garrisonBefore + recoveredTotal - cap);
  assert.equal(creditedOfficer.troops + wonCity.garrison - garrisonBefore, recoveredTotal);
});

test('multi-wave settlement preserves the exact three-resource identity', () => {
  const initial = createNationalGame('modernized', 78);
  const target = city(initial, 'city-021');
  const template = initial.officers.find((item) => item.factionId === target.factionId && item.status === 'stationed');
  assert.ok(template);
  while (target.stationedOfficers.length < 6) {
    const officer = structuredClone(template);
    officer.id = `wave-retreat-test-${target.stationedOfficers.length}`;
    officer.name = officer.id; officer.cityId = target.id; officer.expeditionUnitId = null;
    officer.captorFactionId = null; officer.status = 'stationed'; officer.troops = Math.min(100, officer.troopLimit);
    officer.equipmentIds = [];
    initial.officers.push(officer); target.stationedOfficers.push(officer.id);
  }
  const battle = apply(initial, expedition(initial)).state;
  const attacker = battle.battle.units.find((unit) => unit.factionId === battle.battle.attackerFactionId && unit.officerId);
  const originalDefenders = battle.battle.units.filter((unit) => unit.factionId === battle.battle.defenderFactionId);
  for (const unit of originalDefenders) {
    unit.woundedTroops = 3; unit.killedTroops = unit.initialTroops - 3;
    unit.troops = 0; unit.eliminated = true; unit.fate = 'routed';
  }
  const wave = dispatchCommand(battle, { type: 'battleWait', unitId: attacker.id });
  assert.equal(wave.state.phase, 'prebattle');
  assert.equal(wave.state.prebattle.mode, 'wave');
  const nextWave = apply(wave.state, { type: 'confirmPrebattle' }).state;
  const settled = settleBattle(nextWave, true);
  assertLedgerResources(settled.events.find((item) => item.type === 'event-battle-settled').ledger, 'multi-wave settlement');
});

test('defender single-unit withdrawal leaves another defender fighting and settles cleanly', () => {
  const initial = createNationalGame('modernized', 8);
  const target = city(initial, 'city-021');
  const defender = initial.officers.find((item) => item.cityId === target.id && item.factionId === target.factionId && item.status === 'stationed');
  assert.ok(defender);
  const reserve = structuredClone(defender);
  reserve.id = 'retreat-test-reserve'; reserve.name = 'Retreat test reserve'; reserve.expeditionUnitId = null;
  reserve.troops = Math.min(100, reserve.troopLimit); reserve.equipmentIds = [];
  initial.officers.push(reserve); target.stationedOfficers.push(reserve.id);
  const battle = apply(initial, expedition(initial)).state;
  const defenders = battle.battle.units.filter((unit) => unit.factionId === battle.battle.defenderFactionId && unit.officerId && unit.troops > 0);
  assert.ok(defenders.length >= 2);
  battle.battle.activeFactionId = battle.battle.defenderFactionId;
  const withdrawing = defenders[0]; const continuing = defenders[1];
  const destination = city(battle, 'city-022');
  assert.equal(destination.factionId, battle.battle.defenderFactionId);
  const command = { type: 'battleRetreat', unitId: withdrawing.id, targetCityId: destination.id };
  assert.equal(previewCommand(battle, command).valid, true);
  const retreated = dispatchCommand(battle, command);
  assert.equal(retreated.outcome, 'applied', retreated.reason);
  assert.equal(retreated.state.phase, 'battle');
  assert.equal(retreated.state.officers.find((item) => item.id === withdrawing.officerId).cityId, destination.id);
  assert.equal(retreated.state.battle.units.find((item) => item.id === continuing.id).troops > 0, true);
  assert.equal(retreated.state.battle.units.find((item) => item.id === continuing.id).morale, continuing.morale - 5);
  const settled = settleBattle(retreated.state, false);
  assert.equal(settled.phase, 'strategic');
  assert.equal(validateStateInvariants(settled).valid, true, JSON.stringify(validateStateInvariants(settled).errors));
});

function addBattleReserve(state, templateUnit, id = 'morale-test-reserve') {
  const officer = structuredClone(state.officers.find((item) => item.id === templateUnit.officerId));
  officer.id = `${id}-officer`; officer.name = id; officer.status = 'on-expedition'; officer.cityId = null;
  officer.expeditionUnitId = id; officer.equipmentIds = [];
  state.officers.push(officer);
  const reserve = structuredClone(templateUnit);
  reserve.id = id; reserve.officerId = officer.id; reserve.troops = 100; reserve.initialTroops = 100;
  reserve.woundedTroops = 0; reserve.killedTroops = 0; reserve.morale = 80; reserve.eliminated = false;
  reserve.fate = undefined; reserve.retreatCityId = undefined; reserve.acted = false;
  reserve.x = 1; reserve.y = 1;
  state.battle.units.push(reserve);
  return reserve;
}

test('combat attack morale decay matches damage and spends only its expected attack draw', () => {
  const initial = createNationalGame('modernized', 73);
  const state = apply(initial, expedition(initial)).state;
  const attacker = state.battle.units.find((unit) => unit.factionId === state.battle.attackerFactionId && unit.officerId);
  const defender = state.battle.units.find((unit) => unit.factionId === state.battle.defenderFactionId && unit.officerId);
  assert.ok(attacker && defender);
  state.officers.find((item) => item.id === attacker.officerId).troopType = 'archer';
  attacker.x = 0; attacker.y = 0; defender.x = 3; defender.y = 0;
  attacker.acted = false; attacker.morale = 80; defender.morale = 80;
  state.battle.activeFactionId = state.battle.attackerFactionId;
  const expectedPrng = drawUint32(state.prng).next;
  const initialTroops = defender.initialTroops;
  const beforeMorale = defender.morale;
  const result = dispatchCommand(state, { type: 'battleAttack', attackerUnitId: attacker.id, defenderUnitId: defender.id });
  assert.equal(result.outcome, 'applied', result.reason);
  assert.deepEqual(result.state.prng, expectedPrng, 'ranged attack consumes exactly its damage draw and no morale draws');
  const damage = result.eventLog.find((item) => item.type === 'event-attack-resolve').damage;
  const afterMorale = result.state.battle.units.find((unit) => unit.id === defender.id).morale;
  assert.equal(beforeMorale - afterMorale, Math.floor(damage * 40 / initialTroops));
});

test('fire hit reports its direct morale decay and starvation removes 18 morale per round', () => {
  const initial = createNationalGame('modernized', 74);
  const state = apply(initial, expedition(initial)).state;
  const unit = state.battle.units.find((item) => item.factionId === state.battle.attackerFactionId && item.officerId);
  state.battle.attackerSupply = 1000; state.battle.defenderSupply = 1000;
  state.battle.fireRoots = [{ id: 'morale-root', createdRound: state.battle.round - 1, createdOrder: 1, tileIds: [`${unit.x},${unit.y}`], rallyTriggered: true }];
  state.battle.tiles.find((tile) => tile.x === unit.x && tile.y === unit.y).burnState = 'burning';
  Object.assign(state.battle.tiles.find((tile) => tile.x === unit.x && tile.y === unit.y), { fuel: 3, ttl: 2, bornRound: state.battle.round - 1, rootId: 'morale-root' });
  const fireBefore = unit.morale;
  const fireEvents = advanceV3Environment(state);
  const fireHit = fireEvents.find((item) => item.type === 'fire-hit' && item.unitId === unit.id);
  assert.ok(fireHit);
  assert.equal(fireHit.moraleLoss, fireHit.before.morale - fireHit.after.morale);
  assert.equal(fireBefore - state.battle.units.find((item) => item.id === unit.id).morale, fireHit.moraleLoss);

  const starvingInitial = createNationalGame('modernized', 75);
  const starving = apply(starvingInitial, expedition(starvingInitial)).state;
  const starvingUnit = starving.battle.units.find((item) => item.factionId === starving.battle.attackerFactionId && item.officerId);
  starving.battle.attackerSupply = 0; starving.battle.defenderSupply = 1000;
  const moraleBefore = starvingUnit.morale;
  const starvationEvents = advanceV3Environment(starving);
  assert.ok(starvationEvents.some((item) => item.type === 'event-supply-starvation' && item.side === 'attacker'));
  assert.equal(starving.battle.units.find((item) => item.id === starvingUnit.id).morale, moraleBefore - 18);
});

test('non-commander and commander unit elimination reduce living allies by 8 and 15 morale', () => {
  const makeState = (seed) => {
    const initial = createNationalGame('modernized', seed);
    return apply(initial, expedition(initial)).state;
  };
  const nonCommanderState = makeState(76);
  const factionId = nonCommanderState.battle.attackerFactionId;
  const commander = nonCommanderState.battle.units.find((unit) => unit.factionId === factionId && unit.officerId);
  const reserve = addBattleReserve(nonCommanderState, commander, 'non-commander-doomed');
  const commanderMorale = commander.morale;
  nonCommanderState.battle.commanderIds = { [factionId]: commander.officerId };
  reserve.troops = 0; reserve.eliminated = false;
  resolveZeroTroopUnits(nonCommanderState);
  assert.equal(nonCommanderState.battle.units.find((unit) => unit.id === commander.id).morale, commanderMorale - 8);

  const commanderState = makeState(77);
  const commanderFaction = commanderState.battle.attackerFactionId;
  const doomedCommander = commanderState.battle.units.find((unit) => unit.factionId === commanderFaction && unit.officerId);
  const ally = addBattleReserve(commanderState, doomedCommander, 'commander-ally');
  commanderState.battle.commanderIds = { [commanderFaction]: doomedCommander.officerId };
  doomedCommander.troops = 0; doomedCommander.eliminated = false;
  const allyMorale = ally.morale;
  resolveZeroTroopUnits(commanderState);
  assert.equal(commanderState.battle.units.find((unit) => unit.id === ally.id).morale, allyMorale - 15);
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
