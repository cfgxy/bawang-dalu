import assert from 'node:assert/strict';
import test from 'node:test';
import {
  chooseStrategicAiCommand, createNationalGame, derivedOfficerAttributes, dispatchCommand, evaluateCityDefensePower, previewCommand,
  loadSave, monthlyCityConsumption, serializeSave, stateDigest, stepAiOnce, validateStateInvariants,
} from '@bawang-dalu/core-sim';

const player = 'faction-001';
const capital = 'city-001';
const neutral = 'city-004';
const apply = (state, command) => {
  const result = dispatchCommand(state, command);
  assert.equal(result.outcome, 'applied', result.reason);
  return result.state;
};
const domestic = new Set(['developFarm', 'developCommerce', 'buildDefense', 'levyTroops', 'transportSupply', 'transferEquipment']);
const personnel = new Set(['recruitOfficer', 'persuadePrisoner']);
const diplomatic = new Set(['proposeTruce', 'demandSurrender']);
const expedition = { type: 'dispatchExpedition', factionId: player, sourceCityId: capital, targetCityId: neutral, commanderId: 'officer-001' };

function committedForce(state, officer, troops) {
  const { martial, defense, intellect } = derivedOfficerAttributes(state, officer.id);
  const readyTactics = state.tactics.filter((tactic) => officer.tacticIds.includes(tactic.id) && officer.stamina >= tactic.staminaCost).length;
  return troops * (1 + (martial + defense) / 400) + Math.min(troops, readyTactics * (4 + intellect / 20));
}

function observeOpening(mode, seed, observe = () => {}, turns = 3) {
  let state = createNationalGame(mode, seed);
  while (state.year * 12 + state.month < 200 * 12 + turns && !state.ended && state.step < 2000) {
    const handoff = !state.battle && state.activeFactionId === player;
    const command = { type: 'endFactionTurn', factionId: player };
    const result = handoff ? { ...dispatchCommand(state, command), command } : stepAiOnce(state);
    assert.equal(result.outcome, 'applied', result.reason);
    observe(state, result);
    state = result.state;
  }
  assert.equal((state.year - 200) * 12 + state.month, turns);
  assert.equal(state.activeFactionId, player);
  return state;
}

function measureOpening(mode, seeds, turns) {
  const dispatches = Array(turns).fill(0), captures = Array(turns).fill(0), ownedTargetDispatches = Array(turns).fill(0);
  let varied = 0, minRatio = Infinity, maxDispatch = 0, maxCaptures = 0, maxFirstMonthSteps = 0;
  let truceOrders = 0, maxTrucesPerCampaign = 0, ownedTargetCaptures = 0;
  for (const seed of seeds) {
    let seedTruces = 0;
    const acquisitions = new Map(), monthlyDispatches = new Map(), monthlyCaptures = new Map(), types = new Set();
    observeOpening(mode, seed, (before, { command, eventLog, state }) => {
      types.add(command.type);
      if (command.type === 'proposeTruce') {
        seedTruces++;
        assert.ok(!before.diplomacy.some((relation) => relation.status === 'truce' && relation.factionIds.includes(command.factionId)),
          'AI proposed a truce while already under a truce');
      }
      const record = (map, key, count = 1) => {
        const value = (map.get(key) ?? 0) + count;
        map.set(key, value);
        assert.ok(value <= 1, `${mode}, seed ${seed}, ${key}`);
        return value;
      };
      if (before.month === 0) maxFirstMonthSteps = Math.max(maxFirstMonthSteps, state.step);
      if (command.type === 'dispatchExpedition' && command.factionId !== player) {
        const source = before.cities.find(({ id }) => id === command.sourceCityId);
        const target = before.cities.find(({ id }) => id === command.targetCityId);
        const officerIds = command.officerIds ?? [command.commanderId];
        const officers = officerIds.map((id) => before.officers.find((officer) => officer.id === id));
        const route = before.edges.find(({ from, to }) => [from, to].includes(source.id) && [from, to].includes(target.id));
        assert.ok(route);
        assert.equal(source.cooldownMonths ?? 0, 0);
        assert.equal(source.starving ?? false, false);
        assert.ok(before.month - (acquisitions.get(source.id) ?? -99) >= 2, 'captured city used before cooling down');
        if (!before.month) assert.equal(target.factionId, null, 'opening protection');
        if (before.month < 2) assert.notEqual(target.id, capital, 'opening attack on the player capital');
        assert.equal(officers.reduce((sum, officer) => sum + officer.troops, 0), command.troops);
        assert.ok(source.food >= command.supplyFood);
        assert.ok(source.food >= monthlyCityConsumption(before, source) * 2);
        const ratio = officers.reduce((sum, officer) => sum + committedForce(before, officer, officer.troops), 0)
          / evaluateCityDefensePower(before, target, route.routeKind);
        assert.ok(ratio >= 1.15, `force ratio: ${ratio}`);
        minRatio = Math.min(minRatio, ratio);
        dispatches[before.month]++;
        if (target.factionId) ownedTargetDispatches[before.month]++;
        maxDispatch = Math.max(maxDispatch, record(monthlyDispatches, `${command.factionId}/${before.month}`));
        assert.ok(eventLog.some((event) => event.type === 'event-dispatch-departure' && event.attackerFactionId === command.factionId && event.troops === command.troops));
      }
      for (const item of eventLog) {
        const ids = item.type === 'event-faction-surrendered' ? item.cityIds
          : item.type === 'event-battle-settlement' && item.attackerWon ? [item.targetCityId] : [];
        for (const id of ids) acquisitions.set(id, before.month);
        const attacker = item.toFactionId ?? item.attackerFactionId;
        if (ids.length && attacker !== player) {
          maxCaptures = Math.max(maxCaptures, record(monthlyCaptures, `${attacker}/${before.month}`, ids.length));
          captures[before.month] += ids.length;
          if (item.type === 'event-battle-settlement' && item.defenderFactionId !== null) ownedTargetCaptures++;
        }
      }
    }, turns);
    truceOrders += seedTruces;
    maxTrucesPerCampaign = Math.max(maxTrucesPerCampaign, seedTruces);
    const contains = (category) => [...types].some((type) => category.has(type));
    if (contains(domestic) && contains(personnel) && contains(diplomatic)) varied++;
  }
  return { mode, dispatches, captures, ownedTargetDispatches, ownedTargetCaptures, maxDispatch, maxCaptures, minRatio, varied, maxFirstMonthSteps, truceOrders, maxTrucesPerCampaign };
}

for (const mode of ['classic', 'modernized']) test(`B1–B4/B6: ${mode}, seeds 1–30 across three opening months`, (t) => {
  const metrics = measureOpening(mode, Array.from({ length: 30 }, (_, i) => i + 1), 3);
  assert.ok(metrics.dispatches[0] && metrics.captures[0], 'not a vacuous no-battle matrix');
  assert.ok(metrics.varied >= 25, `${metrics.varied}/30 had domestic, personnel and diplomatic opportunities`);
  assert.ok(metrics.maxDispatch <= 1, `monthly dispatch quota exceeded: ${metrics.maxDispatch}`);
  t.diagnostic(JSON.stringify(metrics));
});

test('midgame: five natural campaigns can fight over owned cities without dropping pacing gates or spamming truces', (t) => {
  const metrics = measureOpening('modernized', [1, 2, 3, 4, 5], 12);
  assert.ok(metrics.ownedTargetDispatches.slice(1).some((count) => count > 0), 'no inter-faction expedition after the opening month');
  // Five AI factions have 60 turn opportunities per campaign through month 12.
  assert.ok(metrics.maxTrucesPerCampaign <= 15, `too many truce orders per campaign: ${metrics.maxTrucesPerCampaign}`);
  t.diagnostic(JSON.stringify(metrics));
});

test('B3/B4: an otherwise eligible sortie is barred by cooldown, captures, food, starvation, defense and quota', () => {
  const baseline = createNationalGame('modernized', 1);
  const pick = (state) => chooseStrategicAiCommand(state, player, 'advanced');
  const order = pick(baseline);
  assert.equal(order.type, 'dispatchExpedition');
  assert.equal(previewCommand(baseline, order).valid, true);
  const source = order.sourceCityId;
  const afterCapture = { type: 'event-battle-settlement', step: 1, attackerWon: true, targetCityId: source };
  const open = (step) => ({ type: 'event-month-open', step });
  for (const events of [[afterCapture], [afterCapture, open(2)], [open(1), afterCapture, open(2)]]) {
    assert.notEqual(pick({ ...baseline, events }).sourceCityId, source);
  }
  assert.deepEqual(pick({ ...baseline, events: [afterCapture, open(2), open(3)] }), order);
  for (const [cityId, property, value] of [
    [source, 'cooldownMonths', 1],
    [source, 'food', 0],
    [source, 'starving', true],
    [order.targetCityId, 'garrison', 10_000],
  ]) {
    const state = structuredClone(baseline);
    state.cities.find(({ id }) => id === cityId)[property] = value;
    const chosen = pick(state);
    if (cityId === source) assert.notEqual(chosen.sourceCityId, source);
    else assert.notEqual(chosen.targetCityId, cityId);
  }
  const dispatched = { type: 'event-dispatch-departure', step: 1, attackerFactionId: player };
  assert.notEqual(pick({ ...baseline, events: [dispatched] }).type, 'dispatchExpedition');
  assert.deepEqual(pick({ ...baseline, events: [dispatched, open(2)] }), order);
});

test('B5: capital defense includes every valid officer, wall, rank and route, and excludes unrelated officers', (t) => {
  const state = createNationalGame('modernized', 1);
  const city = state.cities.find(({ id }) => id === capital);
  const force = evaluateCityDefensePower(state, city);
  const valid = state.officers.filter((officer) => officer.cityId === city.id);
  assert.equal(valid.length, 4);
  const unstaffed = evaluateCityDefensePower({ ...state, officers: [] }, city);
  assert.ok(Math.abs(unstaffed - 282.8) < 1e-9);
  assert.ok(force > 200 && force > unstaffed && force > valid[0].troops);
  assert.equal(valid[0].troops, 250);
  assert.equal(evaluateCityDefensePower(state, city, 'mountain'), force + 12);
  for (const officer of valid) {
    const without = evaluateCityDefensePower({ ...state, officers: state.officers.filter(({ id }) => id !== officer.id) }, city);
    assert.ok(Math.abs(force - without - (4 + committedForce(state, officer, officer.troops) * 0.06)) < 1e-9);
  }
  const excluded = evaluateCityDefensePower({ ...state, officers: state.officers.filter(({ id }) => id !== valid[3].id) }, city);
  for (const [attribute, value] of [['status', 'captured'], ['status', 'on-expedition'], ['cityId', neutral], ['factionId', 'faction-002']]) {
    const altered = structuredClone(state);
    altered.officers.find(({ id }) => id === valid[3].id)[attribute] = value;
    assert.equal(evaluateCityDefensePower(altered, city), excluded);
  }
  const ratios = state.edges.filter(({ from, to }) => [from, to].includes(capital)).flatMap((edge) => {
    const source = state.cities.find(({ id }) => id === (edge.from === capital ? edge.to : edge.from));
    if (!source.factionId || source.factionId === player) return [];
    const attackers = state.officers.filter((officer) => officer.cityId === source.id && officer.factionId === source.factionId && officer.status === 'stationed');
    const fullStrength = Math.max(...attackers.map((officer) => committedForce(state, officer, Math.min(source.garrison, officer.troops))));
    const legalStrength = Math.max(...attackers.map((officer) => committedForce(state, officer, Math.min(source.garrison - 60, officer.troops))));
    const realDefense = evaluateCityDefensePower(state, city, edge.routeKind);
    return [{ city: source.name, real: legalStrength / realDefense, fullStrengthAgainstCity: fullStrength / realDefense,
      singleOfficer: fullStrength / valid[0].troops }];
  });
  assert.ok(ratios.length && ratios.every(({ real, fullStrengthAgainstCity }) => real < 1.25 && fullStrengthAgainstCity < 1.25));
  assert.ok(ratios.some(({ singleOfficer, fullStrengthAgainstCity }) => singleOfficer > 1.25 && fullStrengthAgainstCity < 1.25),
    'the naive single-officer comparison must overstate a nearby attack that the full capital defense deters');
  const nearNeutral = state.cities.find(({ id }) => id === neutral);
  assert.equal(evaluateCityDefensePower(state, nearNeutral), 158.8);
  t.diagnostic(JSON.stringify({ capital: city.name, force, unstaffed, firstOfficerTroops: valid[0].troops, ratios }));
});

test('B8: ten player attacks march, begin three tiles apart and complete through legal battle orders', () => {
  for (let seed = 1; seed <= 10; seed++) {
    let state = apply(createNationalGame(seed % 2 ? 'classic' : 'modernized', seed), expedition);
    const positions = state.battle.units.map(({ x, y }) => `${x},${y}`);
    assert.equal(new Set(positions).size, positions.length);
    assert.ok(state.battle.defenderInitialTroops > 0);
    for (let guard = 0; state.battle && guard < 80; guard++) {
      const result = stepAiOnce(state);
      assert.equal(result.outcome, 'applied', result.reason);
      state = result.state;
    }
    assert.equal(state.battle, null);
    const settlement = state.events.find(({ type }) => type === 'event-battle-settlement');
    assert.equal(settlement.targetCityId, neutral);
    assert.ok([settlement.attackerLosses, settlement.defenderLosses, settlement.gateDefenseRemaining].every(Number.isInteger));
    assert.equal(validateStateInvariants(state).valid, true);
  }
});

test('C2: load a byte-stable v1 payload reconstructed against the baseline digest, then play 20 commands and one month', () => {
  const old = apply(createNationalGame('modernized', 13), { type: 'developFarm', factionId: player, cityId: capital });
  const oldGarrisons = [28, 35, 42, 49, 56, 42];
  old.cities.filter(({ factionId }) => factionId === null).forEach((city, i) => Object.assign(city, { garrison: oldGarrisons[i], defense: 0, fortified: false }));
  old.events = [{ type: 'event-command-commit', step: 1, command: 'developFarm' }];
  const baselineDigest = '49038021961b5416'; // v2.0 national contract digest, seed 13, after developing the capital.
  assert.equal(stateDigest(old), baselineDigest);
  const { undoState: _undo, ...snapshot } = old;
  let state = loadSave(JSON.stringify({ saveVersion: 1, state: snapshot, ruleMode: 'modernized', stateDigest: baselineDigest, prng: old.prng }));
  for (let i = 0; i < 100 && state.month < 1; i++) {
    if (state.activeFactionId === player && !state.battle) state = apply(state, { type: 'endFactionTurn', factionId: player });
    else {
      const result = stepAiOnce(state);
      assert.equal(result.outcome, 'applied');
      state = result.state;
    }
  }
  assert.ok(state.step - old.step >= 20);
  assert.equal(state.month, 1);
  assert.deepEqual(loadSave(serializeSave(state)), state);
});

test('C3: state, EventLog and PRNG snapshot remain byte-identical over three independent runs', () => {
  for (const mode of ['classic', 'modernized']) {
    const runs = Array.from({ length: 3 }, () => {
      const state = observeOpening(mode, 1);
      return [serializeSave(state), JSON.stringify(state.events), JSON.stringify(state.prng)];
    });
    assert.deepEqual(runs[0], runs[1]);
    assert.deepEqual(runs[1], runs[2]);
  }
});
