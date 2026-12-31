import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createGame, createNationalGame, computeFactionOrderBudget, dispatchCommand, previewCommand, drawUint32, seedPrng,
  settleBattle, validateStateInvariants,
} from '@bawang-dalu/core-sim';

const player = 'faction-001';
const weak = 'faction-006';
const city = (state, id) => state.cities.find((entry) => entry.id === id);
const officer = (state, id) => state.officers.find((entry) => entry.id === id);
const faction = (state, id) => state.factions.find((entry) => entry.id === id);
const has = (result, type) => result.eventLog.some((entry) => entry.type === type);
const valid = (state) => assert.deepEqual(validateStateInvariants(state), { valid: true, errors: [] });
function apply(state, command) {
  const result = dispatchCommand(state, command);
  assert.equal(result.outcome, 'applied', result.reason);
  valid(result.state);
  return result;
}
function forceRoll(state, command, outcome) {
  const preview = previewCommand(state, command);
  assert.equal(preview.valid, true, preview.reason);
  assert.ok(preview.successProbability > 0 && preview.successProbability < 1);
  for (let seed = 0; seed < 1000; seed += 1) {
    const prng = seedPrng(seed);
    if ((drawUint32(prng).value % 100 < Math.round(preview.successProbability * 100)) === outcome) return { ...state, prng };
  }
  assert.fail('no draw for that outcome');
}
function expedition(state, from = 'city-023', to = 'city-021') {
  return { type: 'dispatchExpedition', factionId: state.activeFactionId, sourceCityId: from, targetCityId: to, commanderId: city(state, from).stationedOfficers[0] };
}
function nextMonth(state) {
  const previous = state.month;
  const events = [];
  while (state.month === previous) {
    const result = apply(state, { type: 'endFactionTurn', factionId: state.activeFactionId });
    events.push(...result.eventLog); state = result.state;
  }
  return { state, eventLog: events };
}

for (const success of [true, false]) test(`truce proposal ${success ? 'agreement and expiration' : 'failure still costs gold and quota'}`, () => {
  const truce = { type: 'proposeTruce', factionId: player, targetFactionId: weak, durationMonths: 2 };
  const start = forceRoll(createNationalGame('modernized', 1), truce, success);
  const result = apply(start, truce);
  assert.equal(result.state.cities[0].gold, start.cities[0].gold - 60);
  assert.equal(faction(result.state, player).commandsRemaining, computeFactionOrderBudget(result.state, player).availableOrders);
  assert.equal(result.state.prng.cursor, 1);
  assert.equal(has(result, 'event-truce-agreed'), success);
  assert.equal(has(result, 'event-legal-attempt-failed'), !success);
  const relation = (state) => state.diplomacy.find(({ factionIds }) => factionIds.includes(player) && factionIds.includes(weak));
  if (!success) { assert.equal(relation(result.state).status, 'war'); return; }
  assert.equal(relation(result.state).truceRemainingMonths, 2);
  assert.equal(dispatchCommand(result.state, expedition(result.state)).reason, 'active truce');
  const reverse = { ...result.state, activeFactionId: weak };
  assert.equal(previewCommand(reverse, expedition(reverse, 'city-021', 'city-023')).reason, 'active truce');
  const month1 = nextMonth(result.state);
  assert.equal(relation(month1.state).truceRemainingMonths, 1);
  assert.equal(has(month1, 'event-truce-expired'), false);
  assert.equal(previewCommand(month1.state, expedition(month1.state)).reason, 'active truce');
  const month2 = nextMonth(month1.state);
  assert.deepEqual(relation(month2.state), { factionIds: [player, weak], status: 'war', truceRemainingMonths: 0 });
  assert.equal(month2.eventLog.filter(({ type }) => type === 'event-truce-expired').length, 1);
  assert.equal(previewCommand(month2.state, expedition(month2.state)).valid, true);
});

for (const success of [true, false]) test(`surrender demand ${success ? 'hands over territory without a battle' : 'refusal consumes one command'}`, () => {
  const initial = createNationalGame('modernized', 1);
  const demand = { type: 'demandSurrender', factionId: player, targetFactionId: weak };
  for (const targetFactionId of ['faction-002', player, 'missing']) assert.equal(previewCommand(initial, { ...demand, targetFactionId }).valid, false);
  const equalForce = structuredClone(initial);
  for (const owned of equalForce.cities.filter(({ factionId }) => factionId === weak)) owned.garrison = 5000;
  assert.equal(previewCommand(equalForce, demand).valid, false);
  const result = apply(forceRoll(initial, demand, success), demand);
  assert.equal(result.state.battle, null);
  assert.equal(faction(result.state, player).commandsRemaining, computeFactionOrderBudget(result.state, player).availableOrders);
  assert.equal(has(result, 'event-legal-attempt-failed'), !success);
  if (success) {
    assert.equal(city(result.state, 'city-021').factionId, player);
    assert.ok(initial.officers.filter(({ factionId }) => factionId === weak).every(({ id }) => officer(result.state, id).factionId === player));
    assert.equal(faction(result.state, weak).ended, true);
    assert.deepEqual(result.eventLog.map(({ type }) => type), ['event-faction-surrendered', 'event-faction-eliminated']);
  } else assert.deepEqual(result.state.cities, initial.cities);
});

test('national unification uses the selected player and the correct neutral rule', () => {
  const playerFactionId = player;
  const rival = weak;
  const initial = createGame('modernized', 1, { scenarioId: 'national-campaign', playerFactionId });
  const neutral = 'city-004';
  for (const entry of initial.cities) if (entry.id !== neutral && entry.factionId !== rival) entry.factionId = playerFactionId;
  // Leave one rival border city and an unrelated neutral.
  const rivalCities = initial.cities.filter(({ factionId }) => factionId === rival);
  const lastRival = rivalCities.at(-1);
  for (const entry of rivalCities.slice(0, -1)) entry.factionId = playerFactionId;
  for (const person of initial.officers.filter(({ status }) => status === 'stationed')) person.factionId = city(initial, person.cityId).factionId;
  const rivalRoster = initial.officers.filter(({ factionId }) => factionId === rival);
  faction(initial, rival).rulerOfficerId = rivalRoster[0].id;
  faction(initial, rival).successorOfficerId = rivalRoster[1].id;
  const demand = { type: 'demandSurrender', factionId: playerFactionId, targetFactionId: rival };
  const result = apply(forceRoll(initial, demand, true), demand);
  assert.equal(lastRival.factionId, rival);
  assert.equal(faction(result.state, rival).ended, true);
  assert.equal(result.state.ended, false);
  assert.equal(has(result, 'event-unification-ending'), false);
  {
    const battle = apply(result.state, expedition(result.state, 'city-001', neutral)).state;
    const unified = settleBattle(battle, true);
    assert.equal(unified.cities.filter(({ factionId }) => factionId === player).length, 24);
    assert.equal(unified.events.at(-1).type, 'event-unification-ending');
    valid(unified);
  }
});

function prisonerState() {
  const state = createNationalGame('modernized', 77);
  const home = city(state, 'city-022');
  const target = officer(state, home.stationedOfficers.at(-1));
  home.stationedOfficers = home.stationedOfficers.filter((id) => id !== target.id);
  Object.assign(target, { status: 'captured', cityId: null, captorFactionId: player });
  for (const faction of state.factions) { const budget = computeFactionOrderBudget(state, faction.id); faction.orderCap = budget.orderCap; faction.commandsRemaining = budget.availableOrders; }
  valid(state);
  return { state, officerId: target.id };
}

for (const success of [true, false]) test(`prisoner persuasion ${success ? 'joins the garrison' : 'failure retains prisoner'}`, () => {
  const { state, officerId } = prisonerState();
  const cmd = { type: 'persuadePrisoner', factionId: player, officerId, cityId: 'city-023' };
  const setup = forceRoll(state, cmd, success);
  const result = apply(setup, cmd);
  assert.equal(faction(result.state, player).commandsRemaining, computeFactionOrderBudget(result.state, player).availableOrders);
  const person = officer(result.state, officerId);
  assert.equal(person.status, success ? 'stationed' : 'captured');
  assert.equal(person.captorFactionId, success ? null : player);
  assert.equal(person.cityId, success ? cmd.cityId : null);
  assert.equal(has(result, 'event-prisoner-persuaded'), success);
  assert.equal(has(result, 'event-prisoner-persuade-failed'), !success);
  assert.equal(has(result, 'event-legal-attempt-failed'), !success);
});

test('release returns a prisoner to their faction or to the wild; dismissal always exiles', () => {
  const { state, officerId } = prisonerState();
  for (const [type, fate] of [['releasePrisoner', 'stationed'], ['dismissPrisoner', 'inactive']]) {
    const result = apply(state, { type, factionId: player, officerId });
    const person = officer(result.state, officerId);
    assert.equal(person.status, fate);
    assert.equal(person.captorFactionId, null);
    assert.equal(person.factionId, fate === 'stationed' ? weak : null);
    assert.ok(has(result, type === 'releasePrisoner' ? 'event-prisoner-released' : 'event-prisoner-dismissed'));
  }
  const surrendered = apply(forceRoll(state, { type: 'demandSurrender', factionId: player, targetFactionId: weak }, true), { type: 'demandSurrender', factionId: player, targetFactionId: weak });
  assert.equal(officer(surrendered.state, officerId).factionId, player);
  const eliminated = isolateRuler(true);
  const loser = captureRuler(eliminated);
  const released = apply(loser, { type: 'releasePrisoner', factionId: player, officerId: faction(eliminated, weak).rulerOfficerId });
  assert.equal(officer(released.state, faction(eliminated, weak).rulerOfficerId).status, 'inactive');
});

test('defender siege withdrawal moves the roster and penalized garrison to a friendly neighbor', () => {
  const initial = createNationalGame('modernized', 8);
  const battle = apply(initial, expedition(initial)).state;
  const attackerRetreat = { type: 'battleRetreat' };
  const defenderRetreat = { type: 'battleRetreat', unitId: 'unit-defender' };
  assert.equal(previewCommand(battle, defenderRetreat).valid, false);
  assert.equal(dispatchCommand(battle, defenderRetreat).reason, 'invalid retreat unit');
  const attackerResult = apply(battle, attackerRetreat);
  assert.equal(city(attackerResult.state, 'city-021').factionId, weak);
  assert.equal(city(attackerResult.state, 'city-023').garrison, city(initial, 'city-023').garrison);
  const defenderTurn = apply(battle, { type: 'battleEndTurn' }).state;
  assert.equal(previewCommand(defenderTurn, defenderRetreat).valid, true);
  const result = apply(defenderTurn, { type: 'battleRetreat' });
  assert.equal(city(result.state, 'city-021').factionId, player);
  assert.ok(city(result.state, 'city-022').garrison > city(initial, 'city-022').garrison);
  assert.equal(city(result.state, 'city-021').garrison, 0);
  for (const id of city(initial, 'city-021').stationedOfficers) {
    assert.equal(officer(result.state, id).cityId, 'city-022');
    assert.ok(officer(result.state, id).troops >= 0);
  }
  assert.ok(has(result, 'event-battle-withdrawal'));
  assert.ok(has(result, 'event-battle-settlement'));
  assert.equal(result.eventLog.find((item) => item.type === 'event-battle-settlement').ledger.conserved, true);
});

function isolateRuler(lastCity) {
  const state = createNationalGame('modernized', 8);
  // Shouchun now borders Runan; Jinyang leaves the ruler with no friendly retreat route.
  const former = city(state, 'city-021'), isolated = city(state, 'city-022'), distant = city(state, 'city-008');
  const ruler = faction(state, weak).rulerOfficerId;
  former.factionId = null;
  if (!lastCity) distant.factionId = weak;
  for (const id of [...former.stationedOfficers]) {
    if (id === ruler) { isolated.stationedOfficers.unshift(id); officer(state, id).cityId = isolated.id; }
    else {
      const destination = lastCity ? isolated : distant;
      destination.stationedOfficers.push(id); officer(state, id).cityId = destination.id;
    }
  }
  former.stationedOfficers = [];
  return state;
}
function captureRuler(state) {
  return settleBattle(apply(state, expedition(state, 'city-023', 'city-022')).state, true);
}

test('isolated defender cannot withdraw and capture promotes the named heir', () => {
  const initial = isolateRuler(false);
  const combat = apply(initial, expedition(initial, 'city-023', 'city-022')).state;
  const turn = apply(combat, { type: 'battleEndTurn' }).state;
  const retreat = { type: 'battleRetreat' };
  assert.equal(dispatchCommand(turn, retreat).reason, 'no retreat route');
  assert.equal(previewCommand(turn, retreat).reason, 'no retreat route');
  const won = settleBattle(turn, true);
  const previous = faction(initial, weak);
  assert.equal(officer(won, previous.rulerOfficerId).captorFactionId, player);
  assert.equal(faction(won, weak).rulerOfficerId, previous.successorOfficerId);
  assert.ok(won.events.some(({ type, factionId }) => type === 'event-ruler-succession' && factionId === weak));
  valid(won);
  for (const tamper of [null, 'missing', weak]) {
    const broken = structuredClone(won);
    officer(broken, previous.rulerOfficerId).captorFactionId = tamper;
    assert.equal(validateStateInvariants(broken).valid, false);
  }
});

test('last city plus ruler capture eliminates only once and never promotes a successor', () => {
  const initial = isolateRuler(true);
  const won = captureRuler(initial);
  assert.equal(officer(won, faction(initial, weak).rulerOfficerId).status, 'captured');
  assert.equal(faction(won, weak).ended, true);
  assert.equal(won.events.filter(({ type, factionId }) => type === 'event-faction-eliminated' && factionId === weak).length, 1);
  assert.ok(!won.events.some(({ type, factionId }) => type === 'event-ruler-succession' && factionId === weak));
  assert.equal(won.ended, false);
  valid(won);
});

test('elimination on the last turn rolls the month, resets quota and ticks surviving truces', () => {
  const initial = createNationalGame('modernized', 8);
  initial.month = 11;
  const sourceId = 'city-021';
  const source = city(initial, sourceId);
  const rulerId = faction(initial, weak).rulerOfficerId;
  for (const owned of initial.cities.filter(({ factionId }) => factionId === weak)) {
    for (const id of owned.stationedOfficers.filter((id) => id !== rulerId)) {
      Object.assign(officer(initial, id), { status: 'inactive', cityId: null, factionId: null });
    }
    owned.stationedOfficers = owned.stationedOfficers.filter((id) => id === rulerId);
    if (owned.id !== sourceId) owned.factionId = null;
  }
  faction(initial, weak).successorOfficerId = null;
  const rival = 'faction-002';
  const third = 'faction-003';
  for (const [partner, duration] of [[rival, 1], [third, 2]]) {
    const relation = initial.diplomacy.find(({ factionIds }) => factionIds[0] === player && factionIds[1] === partner);
    Object.assign(relation, { status: 'truce', truceRemainingMonths: duration });
  }
  const hungry = city(initial, 'city-001');
  hungry.food = 0;
  let state = initial;
  for (const factionId of state.factions.slice(0, -1).map(({ id }) => id)) {
    state = apply(state, { type: 'endFactionTurn', factionId }).state;
  }
  assert.equal(state.activeFactionId, weak);
  assert.ok(state.factions.filter(({ id }) => id !== weak).every(({ endedTurn }) => endedTurn));
  const approach = apply(state, expedition(state, source.id, 'city-023')).state;
  const battle = approach.phase === 'prebattle' ? apply(approach, { type: 'confirmPrebattle' }).state : approach;
  // Model loss of the now-empty base before the expedition returns.
  city(battle, sourceId).factionId = player;
  const next = settleBattle(battle, false);
  const result = { state: next, eventLog: next.events };
  assert.ok(has(result, 'event-faction-eliminated'));
  assert.equal(officer(next, rulerId).status, 'captured');
  assert.equal(faction(next, weak).ended, true);
  assert.equal(next.ended, false);
  assert.equal(next.activeFactionId, player);
  assert.equal(next.year, 201);
  assert.equal(next.month, 0);
  assert.equal(next.undoState, null);
  assert.deepEqual(next.lastRestorePoint, { kind: 'month-start', month: 0, step: next.step });
  assert.equal(city(next, hungry.id).garrison, 720);
  assert.ok(city(next, hungry.id).food >= 0 && city(next, hungry.id).gold >= 0);
  assert.ok(next.factions.filter(({ ended }) => !ended).every(({ endedTurn, commandsRemaining }) => !endedTurn && commandsRemaining > 0));
  assert.deepEqual(next.diplomacy.filter(({ factionIds }) => factionIds[0] === player).slice(0, 2), [
    { factionIds: [player, rival], status: 'war', truceRemainingMonths: 0 },
    { factionIds: [player, third], status: 'truce', truceRemainingMonths: 1 },
  ]);
  assert.deepEqual(result.eventLog.slice(-2), [
    { type: 'event-truce-expired', step: next.step, factionIds: [player, rival] },
    { type: 'event-month-open', step: next.step, month: 0 },
  ]);
  assert.equal(validateStateInvariants({ ...next, activeFactionId: weak }).valid, false);
});
