import assert from 'node:assert/strict';
import test from 'node:test';
import {
  chooseStrategicAiCommand, createNationalGame, derivedOfficerAttributes, dispatchCommand, evaluateCityDefensePower,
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

function observeOpening(mode, seed, observe = () => {}, turns = 3) {
  let state = createNationalGame(mode, seed);
  while (state.month < turns && !state.ended && state.step < 2000) {
    const handoff = !state.battle && state.activeFactionId === player;
    const command = { type: 'endFactionTurn', factionId: player };
    const result = handoff ? { ...dispatchCommand(state, command), command } : stepAiOnce(state);
    assert.equal(result.outcome, 'applied', result.reason);
    observe(state, result);
    state = result.state;
  }
  assert.equal(state.month, turns);
  assert.equal(state.activeFactionId, player);
  return state;
}

for (const mode of ['classic', 'modernized']) test(`B1–B4/B6: ${mode}, seeds 1–30 across three opening months`, (t) => {
  const dispatches = [0, 0, 0], captures = [0, 0, 0], ownedTargetDispatches = [0, 0, 0];
  let varied = 0, minRatio = Infinity, maxDispatch = 0, maxCaptures = 0, maxFirstMonthSteps = 0;
  for (let seed = 1; seed <= 30; seed++) {
    const acquisitions = new Map(), monthlyDispatches = new Map(), monthlyCaptures = new Map(), types = new Set();
    observeOpening(mode, seed, (before, { command, eventLog, state }) => {
      types.add(command.type);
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
        const officer = before.officers.find(({ id }) => id === command.commanderId);
        const route = before.edges.find(({ from, to }) => [from, to].includes(source.id) && [from, to].includes(target.id));
        assert.ok(route);
        assert.ok(before.month - (acquisitions.get(source.id) ?? -99) >= 2, 'captured city used before cooling down');
        if (!before.month) assert.equal(target.factionId, null, 'opening protection');
        if (before.month < 2) assert.notEqual(target.id, capital, 'opening attack on the player capital');
        assert.ok(source.garrison - command.troops >= 60);
        assert.ok(source.food >= monthlyCityConsumption(before, source) * 2);
        const { martial, defense, intellect } = derivedOfficerAttributes(before, officer.id);
        const readyTactics = before.tactics.filter((tactic) => officer.tacticIds.includes(tactic.id) && officer.stamina >= tactic.staminaCost).length;
        const committed = command.troops * (1 + (martial + defense) / 400) + Math.min(command.troops, readyTactics * (4 + intellect / 20));
        const ratio = committed / evaluateCityDefensePower(before, target, route.routeKind);
        assert.ok(ratio >= 1.25, `force ratio: ${ratio}`);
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
        }
      }
    });
    const contains = (category) => [...types].some((type) => category.has(type));
    if (contains(domestic) && contains(personnel) && contains(diplomatic)) varied++;
  }
  assert.ok(dispatches[0] && captures[0], 'not a vacuous no-battle matrix');
  assert.ok(varied >= 25, `${varied}/30 had domestic, personnel and diplomatic opportunities`);
  t.diagnostic(JSON.stringify({ mode, dispatches, captures, ownedTargetDispatches, maxDispatch, maxCaptures, minRatio, varied, maxFirstMonthSteps }));
});

test('B3/B4: an otherwise eligible sortie is barred by current and previous captures, reserve, food and real defense', () => {
  const baseline = createNationalGame('modernized', 1);
  const pick = (state) => chooseStrategicAiCommand(state, player, 'advanced');
  const order = pick(baseline);
  assert.equal(order.type, 'dispatchExpedition');
  const source = order.sourceCityId;
  const afterCapture = { type: 'event-battle-settlement', step: 1, attackerWon: true, targetCityId: source };
  const open = (step) => ({ type: 'event-month-open', step });
  for (const events of [[afterCapture], [afterCapture, open(2)], [open(1), afterCapture, open(2)]]) {
    assert.notEqual(pick({ ...baseline, events }).sourceCityId, source);
  }
  assert.deepEqual(pick({ ...baseline, events: [afterCapture, open(2), open(3)] }), order);
  for (const [cityId, property, value] of [[source, 'food', 0], [source, 'garrison', 80], [order.targetCityId, 'garrison', 1000]]) {
    const state = structuredClone(baseline);
    state.cities.find(({ id }) => id === cityId)[property] = value;
    assert.notEqual(pick(state).sourceCityId, source);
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
  assert.ok(force > city.garrison + city.defense * 1.5 + 30 + valid.reduce((sum, officer) => sum + officer.troops, 0));
  assert.ok(force >= 350);
  assert.equal(evaluateCityDefensePower(state, city, 'mountain'), force + 15);
  for (const [attribute, value] of [['status', 'captured'], ['status', 'on-expedition'], ['cityId', neutral], ['factionId', 'faction-002']]) {
    const altered = structuredClone(state);
    altered.officers.find(({ id }) => id === valid[3].id)[attribute] = value;
    assert.ok(evaluateCityDefensePower(altered, city) <= force - valid[3].troops);
  }
  const unstaffed = { ...state, officers: [] };
  assert.equal(evaluateCityDefensePower(unstaffed, city), 327);
  t.diagnostic(`许昌 defensePower=${force}, strongest single officer=${Math.max(...valid.map(({ troops }) => troops))}`);
});

test('B8: ten player attacks march, begin three tiles apart and complete through legal battle orders', () => {
  for (let seed = 1; seed <= 10; seed++) {
    let state = apply(createNationalGame(seed % 2 ? 'classic' : 'modernized', seed), expedition);
    assert.deepEqual(state.battle.units.map(({ x, y }) => [x, y]), [[1, 2], [4, 2]]);
    assert.equal(state.battle.defenderInitialTroops, 80);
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
  const baselineDigest = '4140ff4ef5e6d258'; // Recorded from the v1.2.0 build, seed 13, after developing the capital.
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
