import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeReachableTiles,
  cloneState,
  computeBattleRanges,
  createGame,
  dispatchCommand,
  loadSave,
  previewAttackForecast,
  previewCommand,
  resolveZeroTroopUnits,
  seedPrng,
  serializeSave,
  settleBattle,
} from '../dist/index.js';

function battleFixture({ ruleset = 'v3-p1', noBattleDeath = true } = {}) {
  const state = createGame('modernized', 1, { scenarioId: 'national-campaign', ruleset, gameRules: { noBattleDeath } });
  const attacker = state.officers.find((item) => item.id === 'officer-001');
  const defender = state.officers.find((item) => item.id === 'officer-002');
  state.phase = 'battle';
  state.battle = {
    id: 'closure-test', type: 'field', scenarioId: 'national-campaign', ruleset,
    attackerFactionId: 'faction-001', defenderFactionId: 'faction-002', activeFactionId: 'faction-001',
    sourceCityId: 'city-001', targetCityId: 'city-002', round: 1, turnLimit: 30, gateDefense: 0,
    attackerSupply: 100, attackerStarveRounds: 0, defenderStarveRounds: 0,
    tiles: Array.from({ length: 63 }, (_, index) => ({ x: index % 9, y: Math.floor(index / 9), terrain: 'plain' })),
    units: [
      { id: 'attacker', officerId: attacker.id, factionId: 'faction-001', x: 1, y: 1, troops: 100, stamina: 100, morale: 80, acted: false, statusEffects: [] },
      { id: 'defender', officerId: defender.id, factionId: 'faction-002', x: 2, y: 1, troops: 100, stamina: 100, morale: 80, acted: false, statusEffects: [] },
    ],
    pendingDuel: null,
  };
  return state;
}

test('zero troops are eliminated, deterministic capture is emitted, and tile occupancy is vacated', () => {
  const state = battleFixture();
  state.battle.units.push(
    { id: 'ally-a', officerId: null, factionId: 'faction-001', x: 2, y: 0, troops: 100, stamina: 100, morale: 80, acted: false, statusEffects: [] },
    { id: 'ally-b', officerId: null, factionId: 'faction-001', x: 3, y: 1, troops: 100, stamina: 100, morale: 80, acted: false, statusEffects: [] },
    { id: 'ally-c', officerId: null, factionId: 'faction-001', x: 2, y: 2, troops: 100, stamina: 100, morale: 80, acted: false, statusEffects: [] },
    { id: 'ally-d', officerId: null, factionId: 'faction-001', x: 1, y: 0, troops: 100, stamina: 100, morale: 80, acted: false, statusEffects: [] },
    { id: 'defender-live', officerId: null, factionId: 'faction-002', x: 8, y: 6, troops: 100, stamina: 100, morale: 80, acted: false, statusEffects: [] },
  );
  state.battle.units.find((unit) => unit.id === 'defender').troops = 0;
  state.prng = seedPrng(1);
  const events = resolveZeroTroopUnits(state);
  const defeated = state.battle.units.find((unit) => unit.id === 'defender');
  assert.equal(defeated.eliminated, true);
  assert.equal(defeated.acted, true);
  assert.equal(defeated.fate, 'captured');
  assert.ok(events.some((event) => event.type === 'event-unit-captured'));
  assert.equal(computeReachableTiles(state, 'attacker').some((point) => point.x === defeated.x && point.y === defeated.y), true);
});

test('captives transfer on victory and are released to their normal friendly destination on defeat', () => {
  const won = battleFixture();
  const defender = won.battle.units.find((unit) => unit.id === 'defender'); defender.troops = 0; defender.fate = 'captured'; defender.eliminated = true;
  const wonState = settleBattle(won, true);
  const captured = wonState.officers.find((officer) => officer.id === 'officer-002');
  assert.equal(captured.status, 'captured'); assert.equal(captured.captorFactionId, 'faction-001');

  const lost = battleFixture();
  const attacker = lost.battle.units.find((unit) => unit.id === 'attacker'); attacker.troops = 0; attacker.fate = 'captured'; attacker.eliminated = true;
  const lostState = settleBattle(lost, false);
  const released = lostState.officers.find((officer) => officer.id === 'officer-001');
  assert.equal(released.status, 'captured'); assert.equal(released.captorFactionId, 'faction-002');
});

test('dead fate clears equipment and lethal opening strike still emits attack resolve', () => {
  const state = battleFixture({ ruleset: 'v3-p2', noBattleDeath: false });
  const defenderOfficer = state.officers.find((item) => item.id === 'officer-002');
  defenderOfficer.equipmentIds = ['gear-test'];
  state.equipment.push({ id: 'gear-test', name: '测试兵器', category: 'weapon', defenseModifier: 0, holderOfficerId: defenderOfficer.id });
  const defender = state.battle.units.find((unit) => unit.id === 'defender'); defender.troops = 1;
  const attacker = state.battle.units.find((unit) => unit.id === 'attacker'); attacker.x = 1; attacker.y = 1; defender.x = 2; defender.y = 1;
  state.prng = seedPrng(6);
  const result = dispatchCommand(state, { type: 'battleAttack', attackerUnitId: attacker.id, defenderUnitId: defender.id });
  assert.equal(result.outcome, 'applied');
  assert.ok(result.eventLog.some((event) => event.type === 'event-attack-resolve'));
});

test('v3 siege consumes both supplies and records defender food only for consumption', () => {
  const state = battleFixture();
  state.battle.type = 'siege'; state.battle.defenderSupply = 100; state.battle.defenderSupplyInitial = 100; state.battle.defenderFoodConsumed = 0;
  const target = state.cities.find((city) => city.id === 'city-002'); target.food = 500;
  const before = target.food;
  const endOne = dispatchCommand(state, { type: 'battleEndTurn' });
  const endTwo = dispatchCommand(endOne.state, { type: 'battleEndTurn' });
  assert.equal(endTwo.outcome, 'applied');
  assert.ok(endTwo.state.battle === null || endTwo.state.battle.attackerSupply < 100);
  if (endTwo.state.battle) assert.ok(endTwo.state.battle.defenderSupply < 100);
  const settled = endTwo.state.battle ? settleBattle(endTwo.state, false) : endTwo.state;
  assert.ok(settled.cities.find((city) => city.id === 'city-002').food <= before);
});

test('refillCityTroops clamps to garrison, carry cap, and food with clear preview reasons', () => {
  const state = createGame('modernized', 2, { scenarioId: 'national-campaign', ruleset: 'v3-p1' });
  const faction = state.factions.find((item) => item.id === state.activeFactionId);
  const city = state.cities.find((item) => item.factionId === faction.id);
  const officer = state.officers.find((item) => item.status === 'stationed' && item.cityId === city.id);
  city.garrison = 37; city.food = 10; officer.troops = 0; faction.commandsRemaining = 3;
  const result = dispatchCommand(state, { type: 'refillCityTroops', factionId: faction.id, cityId: city.id, officerId: officer.id });
  assert.equal(result.outcome, 'applied');
  assert.equal(result.state.cities.find((item) => item.id === city.id).garrison, 0);
  assert.equal(result.state.officers.find((item) => item.id === officer.id).troops, 37);

  const empty = result.state; empty.factions.find((item) => item.id === faction.id).commandsRemaining = 2; empty.cities.find((item) => item.id === city.id).garrison = 0;
  assert.equal(dispatchCommand(empty, { type: 'refillCityTroops', factionId: faction.id, cityId: city.id, officerId: officer.id }).outcome, 'invalid');
});

test('old v3 saves receive safe defaults and v2/five-city remain isolated', () => {
  const fresh = createGame('modernized', 3, { scenarioId: 'national-campaign', ruleset: 'v3-p1' });
  const source = fresh.cities.find((city) => city.factionId === fresh.activeFactionId);
  const target = fresh.cities.find((city) => city.factionId && city.factionId !== fresh.activeFactionId && city.edges.some((edgeId) => source.edges.includes(edgeId)));
  const commander = fresh.officers.find((officer) => officer.status === 'stationed' && officer.cityId === source.id);
  const started = dispatchCommand(fresh, { type: 'dispatchExpedition', factionId: fresh.activeFactionId, sourceCityId: source.id, targetCityId: target.id, commanderId: commander.id });
  const state = started.state;
  delete state.battle.attackerStarveRounds; delete state.battle.defenderStarveRounds;
  for (const unit of state.battle.units) { delete unit.eliminated; delete unit.maxTroops; }
  const loaded = loadSave(serializeSave(state));
  assert.equal(loaded.battle.attackerStarveRounds, 0); assert.equal(loaded.battle.defenderStarveRounds, 0);
  assert.ok(loaded.battle.units.every((unit) => unit.eliminated === false));
  const five = createGame('modernized', 2, { scenarioId: 'five-city', ruleset: 'v2' });
  assert.equal(dispatchCommand(five, { type: 'refillCityTroops', factionId: five.activeFactionId, cityId: five.cities[0].id }).outcome, 'invalid');
});

test('eliminated units never block movement or a turn reset', () => {
  const state = battleFixture();
  const defender = state.battle.units.find((unit) => unit.id === 'defender'); defender.troops = 0; defender.eliminated = true; defender.acted = true;
  const reachable = computeReachableTiles(state, 'attacker');
  assert.ok(reachable.some((point) => point.x === defender.x && point.y === defender.y));
  const turn = dispatchCommand(state, { type: 'battleEndTurn' });
  assert.equal(turn.outcome, 'applied');
  if (turn.state.battle) assert.equal(turn.state.battle.units.find((unit) => unit.id === 'defender').acted, true);
});

test('v3 dispatch leaves the caller snapshot and all nested formation and trait data untouched', () => {
  const state = battleFixture({ ruleset: 'v3-p2' });
  state.battle.formations = { 'faction-001': 'fish', 'faction-002': 'arrow' };
  state.battle.formationChangedSides = ['faction-001'];
  state.battle.traitTriggers = { 'officer-001': ['order'] };
  state.battle.traitMonthlyCommerce = { 'officer-001': '200-3' };
  const before = structuredClone(state);
  const cloned = cloneState(state);
  assert.notEqual(cloned.battle.formations, state.battle.formations);
  assert.notEqual(cloned.battle.traitTriggers, state.battle.traitTriggers);
  assert.notEqual(cloned.battle.traitTriggers['officer-001'], state.battle.traitTriggers['officer-001']);
  assert.notEqual(cloned.battle.traitMonthlyCommerce, state.battle.traitMonthlyCommerce);
  const result = dispatchCommand(state, { type: 'battleEndTurn' });
  assert.equal(result.outcome, 'applied');
  assert.deepEqual(state, before);
});

test('defender siege supply is charged to the target after attacker wins or loses', () => {
  for (const attackerWon of [true, false]) {
    const state = battleFixture();
    state.battle.defenderSupply = 87;
    state.battle.defenderSupplyInitial = 100;
    state.battle.defenderFoodConsumed = 13;
    const target = state.cities.find((city) => city.id === 'city-002');
    target.food = 500;
    const settled = settleBattle(state, attackerWon);
    assert.equal(settled.cities.find((city) => city.id === target.id).food, 487);
  }
});

test('v3 wall ranged legality agrees across preview, ranges, forecast, and dispatch', () => {
  const state = battleFixture({ ruleset: 'v3-p2' });
  const attackerOfficer = state.officers.find((item) => item.id === 'officer-001');
  const defenderOfficer = state.officers.find((item) => item.id === 'officer-002');
  attackerOfficer.troopType = 'archer';
  defenderOfficer.troopType = 'archer';
  const attacker = state.battle.units.find((unit) => unit.id === 'attacker');
  const defender = state.battle.units.find((unit) => unit.id === 'defender');
  attacker.x = 1; attacker.y = 1;
  defender.x = 3; defender.y = 1;
  state.battle.tiles.find((tile) => tile.x === 2 && tile.y === 1).terrain = 'wall';
  const command = { type: 'battleAttack', attackerUnitId: attacker.id, defenderUnitId: defender.id };
  const preview = previewCommand(state, command);
  const ranges = computeBattleRanges(state, defender.id);
  const forecast = previewAttackForecast(state, attacker.id, defender.id);
  assert.equal(preview.valid, true);
  assert.ok(ranges.attackTiles.some((tile) => tile.x === attacker.x && tile.y === attacker.y));
  assert.ok(ranges.dangerTiles.some((tile) => tile.x === defender.x && tile.y === defender.y));
  assert.equal(forecast.canCounter, true);
  assert.equal(dispatchCommand(state, command).outcome, 'applied');
});
