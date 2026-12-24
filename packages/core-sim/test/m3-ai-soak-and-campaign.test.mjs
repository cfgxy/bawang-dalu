import assert from 'node:assert/strict';
import test from 'node:test';
import {
  chooseBattleAiCommand, chooseStrategicAiCommand, cloneState, createNationalGame, dispatchCommand,
  previewCommand, runGame, runM3SoakSuite, stepAiOnce, validateStateInvariants,
} from '@bawang-dalu/core-sim';
import { checkResourceGains } from '../dist/gameRunner.js';

const distance = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
const legal = (state, command) => previewCommand(state, command).valid;
const neighbor = (edge, id) => edge.from === id ? edge.to : edge.to === id ? edge.from : null;

function proveDifficultyDifference(state, choose, expectedTypes) {
  const before = structuredClone(state);
  const standard = choose(state, 'standard');
  const advanced = choose(state, 'advanced');
  assert.notDeepEqual(advanced, standard);
  assert.deepEqual([standard.type, advanced.type], expectedTypes);
  for (const command of [standard, advanced]) assert.equal(legal(state, command), true);
  assert.deepEqual(state, before);
}

test('cloneState isolates mutable records and nested event payloads', () => {
  let state = createNationalGame('modernized', 6);
  const truce = dispatchCommand(state, {
    type: 'proposeTruce', factionId: state.activeFactionId, targetFactionId: 'faction-002', durationMonths: 1,
  });
  assert.ok(truce.eventLog.some(({ type }) => type === 'event-truce-agreed'));
  state = truce.state;
  for (const _faction of state.factions) {
    const result = dispatchCommand(state, { type: 'endFactionTurn', factionId: state.activeFactionId });
    assert.equal(result.outcome, 'applied');
    state = result.state;
  }
  const original = structuredClone(state);
  const cloned = cloneState(state);
  assert.deepEqual(cloned, original);
  const expiry = cloned.events.find(({ type }) => type === 'event-truce-expired');
  assert.ok(expiry);

  cloned.cities[0].stationedOfficers.pop();
  cloned.officers[0].baseAttributes.martial += 1;
  cloned.diplomacy[0].factionIds[0] = 'faction-003';
  cloned.prng.cursor += 1;
  cloned.events[0].step += 1;
  expiry.factionIds.push('faction-003');

  assert.deepEqual(state, original);
});

test('national strategic tiers weigh commerce and equipment differently after opening preparation', () => {
  let state = createNationalGame('modernized', 1);
  const factionId = 'faction-006';
  for (let guard = 0; guard < 80 && (state.battle || state.activeFactionId !== factionId
    || state.factions.find(({ id }) => id === factionId).commandsRemaining !== 2); guard++) {
    const result = stepAiOnce(state);
    assert.equal(result.outcome, 'applied', result.reason);
    state = result.state;
  }
  assert.equal(state.month, 0);
  assert.equal(state.activeFactionId, factionId);
  assert.equal(state.factions.find(({ id }) => id === factionId).commandsRemaining, 2);
  for (const city of state.cities.filter((item) => item.factionId === factionId)) {
    Object.assign(city, { order: 100, defense: 100, farm: 100, commerce: 5, garrison: Math.max(city.garrison, 600) });
  }
  for (const officer of state.officers) {
    if (officer.factionId === factionId && officer.status === 'stationed') {
      officer.troops = Math.floor(200 + 6 * officer.baseAttributes.command + 80 * officer.level);
      officer.loyalty = 100;
      officer.shakenMonths = 0;
    } else if (officer.status === 'inactive') {
      officer.discovered = false;
      officer.discoveryCityId = null;
    }
  }
  for (const equipment of state.equipment) if (equipment.ownerType === 'lost') equipment.discoveryCityId = null;
  const truce = state.diplomacy.find(({ factionIds }) => factionIds.includes(factionId));
  truce.status = 'truce';
  truce.remainingMonths = 4;
  proveDifficultyDifference(state, (s, difficulty) => chooseStrategicAiCommand(s, s.activeFactionId, difficulty), ['developCommerce', 'transferEquipment']);
});

test('national tactical tiers distinguish closing distance from an opening ambush', () => {
  const start = createNationalGame('modernized', 1);
  const encounter = dispatchCommand(start, {
    type: 'dispatchExpedition', factionId: 'faction-001', sourceCityId: 'city-002', targetCityId: 'city-004', commanderId: 'officer-005',
  });
  assert.equal(encounter.outcome, 'applied');
  const [attacker, defender] = encounter.state.battle.units;
  defender.x = attacker.x + 2;
  defender.y = attacker.y;
  for (const tile of encounter.state.battle.tiles) tile.terrain = 'plain';
  encounter.state.battle.tiles.find(({ x, y }) => x === defender.x && y === defender.y).terrain = 'mountain';
  encounter.state.battle.defenderCamp = undefined;
  proveDifficultyDifference(encounter.state, chooseBattleAiCommand, ['battleAttack', 'battleUseTactic']);
});

// A scripted campaign exercises the real ending transitions, not AI-vs-AI balance.
// Other rulers pass their strategic turns and withdraw when the engine allows it.
// A naval commander firing from two tiles away conserves troops across the map.
function campaignOrder(state, conqueror) {
  if (state.battle) {
    const battle = state.battle;
    if (battle.activeFactionId !== conqueror) {
      const retreat = { type: 'battleRetreat' };
      return legal(state, retreat) ? retreat : { type: 'battleEndTurn' };
    }
    const [attacker, defender] = battle.units;
    const troopType = (unit) => state.officers.find(({ id }) => id === unit.officerId)?.troopType;
    if (!attacker.acted && defender.troops > 0 && distance(attacker, defender) === 1
      && troopType(attacker) === 'naval' && troopType(defender) !== 'naval') {
      for (const { x, y } of battle.tiles.filter((tile) => distance(tile, defender) === 2)) {
        const move = { type: 'battleMove', unitId: attacker.id, x, y };
        if (legal(state, move)) return move;
      }
    }
    const command = chooseBattleAiCommand(state, 'advanced');
    return command.type === 'battleRetreat' ? { type: 'battleEndTurn' } : command;
  }

  const factionId = state.activeFactionId;
  if (factionId !== conqueror || !state.factions.find(({ id }) => id === factionId).commandsRemaining) return { type: 'endFactionTurn', factionId };
  const cities = new Map(state.cities.map((city) => [city.id, city]));
  const officers = new Map(state.officers.map((officer) => [officer.id, officer]));
  const owned = state.cities.filter((city) => city.factionId === factionId);
  const borders = (city) => state.edges.map((edge) => cities.get(neighbor(edge, city.id))).filter(Boolean);
  const frontier = owned.filter((city) => borders(city).some((target) => target.factionId !== factionId));
  const prisoner = state.officers.find((officer) => officer.captorFactionId === factionId && officer.troops >= 50);
  const canMarch = (city) => city.stationedOfficers.some((id) => officers.get(id).troops >= 40);
  const needsReinforcement = (city) => {
    const neutral = borders(city).find((target) => target.factionId === null);
    if (!neutral) return !canMarch(city);
    const force = city.stationedOfficers.map((id) => officers.get(id)?.troops ?? 0)
      .sort((a, b) => b - a).slice(0, 5).reduce((sum, troops) => sum + troops, 0);
    return force < neutral.garrison + 100;
  };
  for (const rival of state.factions.filter(({ id }) => id !== factionId).sort((a, b) => Number(b.player) - Number(a.player))) {
    const command = { type: 'demandSurrender', factionId, targetFactionId: rival.id };
    if (legal(state, command)) return command;
  }
  const marches = [];
  for (const source of frontier) for (const target of borders(source).filter((city) => city.factionId !== factionId)) {
    const group = source.stationedOfficers.map((id) => officers.get(id)).filter((officer) => officer?.troops > 0)
      .sort((a, b) => b.troops - a.troops).slice(0, 5);
    const troops = group.reduce((sum, officer) => sum + officer.troops, 0);
    const force = target.stationedOfficers.reduce((sum, id) => sum + (officers.get(id)?.troops ?? 0), target.garrison);
    if (!group.length || troops < 1 || target.factionId === null && troops < target.garrison + 100) continue;
    const supplyFood = Math.max(1, Math.ceil(troops / 15));
    const command = {
      type: 'dispatchExpedition',
      factionId,
      sourceCityId: source.id,
      targetCityId: target.id,
      commanderId: group[0].id,
      officerIds: group.map(({ id }) => id),
      troops,
      supplyFood,
    };
    marches.push({ score: troops - force + group.reduce((sum, officer) => sum + officer.stamina, 0) / 3, command });
  }
  for (const { command } of marches.sort((a, b) => b.score - a.score)) if (legal(state, command)) return command;
  const target = frontier.find(needsReinforcement);
  if (target && prisoner) {
    const command = { type: 'persuadePrisoner', factionId, cityId: target.id, officerId: prisoner.id };
    if (legal(state, command)) return command;
  }
  if (target) {
    for (const source of owned.filter((city) => city.id !== target.id
      && (!frontier.includes(city)
        || city.stationedOfficers.filter((id) => (officers.get(id)?.troops ?? 0) >= 40).length > 1))) {
      for (const officerId of source.stationedOfficers) {
        const officer = officers.get(officerId);
        if (!officer || officer.troops < 40) continue;
        const command = { type: 'moveOfficer', factionId, officerId, toCityId: target.id, withTroops: true };
        if (legal(state, command)) return command;
      }
    }
    for (const officerId of target.stationedOfficers) {
      const officer = officers.get(officerId);
      if (!officer) continue;
      const assign = {
        type: 'assignTroops',
        factionId,
        cityId: target.id,
        officerId,
        delta: Math.min(150, officer.troopLimit - officer.troops, target.garrison),
      };
      if (assign.delta >= 10 && legal(state, assign)) return assign;
    }
  }
  for (const city of frontier) {
    for (const officerId of city.stationedOfficers) {
      const officer = officers.get(officerId);
      if (!officer || officer.troops >= 50 || city.garrison < 10) continue;
      const assign = {
        type: 'assignTroops',
        factionId,
        cityId: city.id,
        officerId,
        delta: Math.min(150, officer.troopLimit - officer.troops, city.garrison),
      };
      if (assign.delta >= 10 && legal(state, assign)) return assign;
    }
  }
  for (const city of owned.filter((item) => item.garrison < 600)) {
    const levy = { type: 'levyTroops', factionId, cityId: city.id, amount: Math.min(100, 600 - city.garrison) };
    if (legal(state, levy)) return levy;
  }
  return chooseStrategicAiCommand(state, factionId, 'advanced');
}

for (const [ruleMode, playerFactionId, conqueror, startingCities, ending] of [
  ['classic', 'faction-001', 'faction-001', 4, 'unification'],
  ['modernized', 'faction-006', 'faction-006', 2, 'unification'],
  ['classic', 'faction-006', 'faction-001', 2, 'defeat'],
  ['modernized', 'faction-001', 'faction-006', 4, 'defeat'],
]) {
  test(`national ${ruleMode} ${ending} from a fresh ${startingCities}-city player start`, () => {
    const seed = 7;
    let final;
    const report = runGame(ruleMode, seed, 96, 10_000, (state) => {
      if (!state.step) {
        assert.deepEqual(state, createNationalGame(ruleMode, seed, { playerFactionId }));
        assert.equal(state.cities.filter(({ factionId }) => factionId === playerFactionId).length, startingCities);
      }
      const command = campaignOrder(state, conqueror);
      assert.equal(legal(state, command), true);
      return command;
    }, ({ state }) => { final = state; }, { scenarioId: 'national-campaign', playerFactionId });
    assert.equal(report.ended, true);
    assert.equal(report.ending, ending);
    assert.equal(final.cities.filter(({ factionId }) => factionId === playerFactionId).length, ending === 'unification' ? 24 : 0);
    assert.deepEqual(final.events.filter(({ type }) => /event-(unification|defeat)-ending/.test(type)).map(({ type }) => type), [`event-${ending}-ending`]);
    assert.deepEqual(validateStateInvariants(final), { valid: true, errors: [] });
    assert.equal(report.illegalResourceGains, 0);
  });
}

test('M3 report repeats byte for byte and catches illegal city credits', () => {
  const options = { seedCount: 2, maxMonths: 6 };
  const report = runM3SoakSuite(options);
  assert.equal(JSON.stringify(report), JSON.stringify(runM3SoakSuite(options)));
  assert.equal(report.totalGames, 9);
  assert.deepEqual(report.configurations.map(({ name }) => name), ['classic', 'modernized-standard', 'modernized-advanced']);
  for (const config of report.configurations) {
    assert.equal(config.controlled.months, 6);
    assert.equal(config.controlled.ended, false);
    assert.equal(config.controlled.longestNoCaptureMonths, 6);
    assert.equal(config.invariantErrors, 0);
    assert.equal(config.illegalResourceGains, 0);
    assert.ok(config.maxCommandsPerMonth <= 10_000);
  }
  const state = createNationalGame('modernized', 1);
  const command = { type: 'levyTroops', factionId: state.activeFactionId, cityId: 'city-001', amount: 10 };
  const result = dispatchCommand(state, command);
  assert.equal(result.outcome, 'applied');
  assert.doesNotThrow(() => checkResourceGains(state, result, command, false));
  result.state.cities[0].garrison += 1;
  assert.throws(() => checkResourceGains(state, result, command, false), /illegal resource gain/);
  result.state.cities[0].garrison -= 1;
  result.state.cities[1].gold += 1;
  assert.throws(() => checkResourceGains(state, result, command, false), /illegal resource gain/);
});
