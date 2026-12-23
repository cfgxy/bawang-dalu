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
  if (expectedTypes[0] !== expectedTypes[1]) assert.notDeepEqual(advanced, standard);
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
  proveDifficultyDifference(state, (s, difficulty) => chooseStrategicAiCommand(s, s.activeFactionId, difficulty), ['pacifyCity', 'pacifyCity']);
});

test('national tactical tiers distinguish closing distance from an opening ambush', () => {
  const start = createNationalGame('modernized', 1);
  const encounter = dispatchCommand(start, {
    type: 'dispatchExpedition', factionId: 'faction-001', sourceCityId: 'city-002', targetCityId: 'city-004', commanderId: 'officer-005',
  });
  assert.equal(encounter.outcome, 'applied');
  proveDifficultyDifference(encounter.state, chooseBattleAiCommand, ['battleMove', 'battleMove']);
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
    return chooseBattleAiCommand(state, 'advanced');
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
  if (prisoner) for (const city of frontier.filter((city) => !canMarch(city))) {
    const command = { type: 'persuadePrisoner', factionId, cityId: city.id, officerId: prisoner.id };
    if (legal(state, command)) return command;
  }
  for (const rival of state.factions.filter(({ id }) => id !== factionId).sort((a, b) => Number(b.player) - Number(a.player))) {
    // Save early besieged garrisons as a source of prisoners to fill empty borders.
    if (!rival.player && !prisoner && owned.length < 20) continue;
    const command = { type: 'demandSurrender', factionId, targetFactionId: rival.id };
    if (legal(state, command)) return command;
  }
  const levy = (city) => ({ type: 'levyTroops', factionId, cityId: city.id, amount: 100 - city.garrison });
  for (const city of frontier.filter(canMarch)) if (legal(state, levy(city))) return levy(city);

  const marches = [];
  for (const source of frontier) for (const target of borders(source).filter((city) => city.factionId !== factionId)) {
    const force = officers.get(target.stationedOfficers[0])?.troops ?? target.garrison;
    const retreat = target.factionId && borders(target).some((city) => city.factionId === target.factionId);
    for (const commanderId of source.stationedOfficers) {
      const officer = officers.get(commanderId);
      const troops = Math.min(officer.troops, source.garrison);
      if (troops < 1) continue;
      const score = troops - (retreat ? 0 : force) + (officer.troopType === 'naval' ? 60 : 0) + officer.stamina / 3;
      marches.push({ score, command: { type: 'dispatchExpedition', factionId, sourceCityId: source.id, targetCityId: target.id, commanderId, troops } });
    }
  }
  for (const { command } of marches.sort((a, b) => b.score - a.score)) if (legal(state, command)) {
    if (officers.get(command.commanderId).troopType === 'naval') return command;
    return { type: 'changeTroopType', factionId, officerId: command.commanderId, troopType: 'naval' };
  }
  if (owned.length >= 20) for (const city of owned) if (legal(state, levy(city))) return levy(city);
  return chooseStrategicAiCommand(state, factionId, 'advanced');
}

for (const [ruleMode, playerFactionId, conqueror, startingCities, ending] of [
  ['classic', 'faction-001', 'faction-001', 4, 'unification'],
  ['modernized', 'faction-006', 'faction-006', 2, 'unification'],
  ['classic', 'faction-006', 'faction-001', 2, 'defeat'],
  ['modernized', 'faction-001', 'faction-006', 4, 'defeat'],
]) {
  test(`national ${ruleMode} ${ending} from a fresh ${startingCities}-city player start`, () => {
    let final;
    const report = runGame(ruleMode, 1, 300, 10_000, (state) => {
      if (!state.step) {
        assert.deepEqual(state, createNationalGame(ruleMode, 1, { playerFactionId }));
        assert.equal(state.cities.filter(({ factionId }) => factionId === playerFactionId).length, startingCities);
      }
      const command = campaignOrder(state, conqueror);
      assert.equal(legal(state, command), true);
      return command;
    }, ({ state }) => { final = state; }, { scenarioId: 'national-campaign', playerFactionId });
    if (report.ended) {
      assert.equal(report.ending, ending);
      assert.equal(final.cities.filter(({ factionId }) => factionId === playerFactionId).length, ending === 'unification' ? 24 : 0);
      assert.deepEqual(final.events.filter(({ type }) => /event-(unification|defeat)-ending/.test(type)).map(({ type }) => type), [`event-${ending}-ending`]);
    } else {
      assert.equal(report.months, 300);
      assert.ok(final.cities.filter(({ factionId }) => factionId === conqueror).length >= startingCities);
    }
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
