import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, dispatchCommand, previewCommand, previewLevyV36, previewTransportSupply } from '../dist/index.js';

function adjacentPair(seed = 900) {
  const state = createGame('modernized', seed, { scenarioId: 'national-campaign' });
  const playerId = state.factions.find((item) => item.player).id;
  const edge = state.edges.find((item) => {
    const a = state.cities.find((city) => city.id === item.from), b = state.cities.find((city) => city.id === item.to);
    return a?.factionId === playerId && b?.factionId && b.factionId !== playerId || b?.factionId === playerId && a?.factionId && a.factionId !== playerId;
  });
  const a = state.cities.find((city) => city.id === edge.from), b = state.cities.find((city) => city.id === edge.to);
  const target = a.factionId === playerId ? a : b, source = a.factionId === playerId ? b : a;
  return { state, playerId, source, target };
}

test('active and passive prebattle modes stage the controlling roster and preserve expedition data', () => {
  const { state, playerId, source, target } = adjacentPair();
  const playerSource = state.cities.find((city) => city.factionId === playerId);
  const playerTarget = state.cities.find((city) => city.factionId && city.factionId !== playerId && state.edges.some((edge) => (edge.from === playerSource.id && edge.to === city.id) || (edge.to === playerSource.id && edge.from === city.id)));
  const playerOfficer = state.officers.find((item) => item.cityId === playerSource.id && item.status === 'stationed' && item.troops > 0);
  const active = dispatchCommand(state, { type: 'openPrebattle', factionId: playerId, sourceCityId: playerSource.id, targetCityId: playerTarget.id, commanderId: playerOfficer.id });
  assert.equal(active.outcome, 'applied');
  assert.equal(active.state.prebattle.mode, 'active');
  assert.equal(active.state.prebattle.controllingFactionId, playerId);
  const before = structuredClone(active.state.prebattle);
  const staged = dispatchCommand(active.state, { type: 'updatePrebattle', positions: { [playerOfficer.id]: 'front' } });
  assert.equal(staged.outcome, 'applied');
  assert.deepEqual(active.state.prebattle, before);
  assert.equal(dispatchCommand(staged.state, { type: 'cancelPrebattle' }).outcome, 'applied');
  const started = dispatchCommand(staged.state, { type: 'confirmPrebattle' });
  assert.equal(started.outcome, 'applied', started.reason);
  assert.equal(started.state.phase, 'battle');
  assert.equal(started.state.battle.units.find((unit) => unit.officerId === playerOfficer.id).factionId, playerId);

  state.activeFactionId = source.factionId;
  const enemyOfficer = state.officers.find((item) => item.cityId === source.id && item.status === 'stationed' && item.troops > 0);
  const defense = dispatchCommand(state, { type: 'dispatchExpedition', factionId: source.factionId, sourceCityId: source.id, targetCityId: target.id, commanderId: enemyOfficer.id });
  assert.equal(defense.state.prebattle.mode, 'defense');
  assert.equal(defense.state.prebattle.controllingFactionId, playerId);
  assert.equal(dispatchCommand(defense.state, { type: 'cancelPrebattle' }).reason, '被动守城不可取消，请选择死战、撤退或投降');
  const defender = defense.state.prebattle.selectedOfficerIds[0];
  const expeditionBefore = structuredClone(defense.state.prebattle.expedition);
  const defenseDraft = dispatchCommand(defense.state, { type: 'updatePrebattle', selectedOfficerIds: [defender], commanderId: defender, troopAllocations: { [defender]: 80 }, troopTypes: { [defender]: 'archer' }, positions: { [defender]: 'gate' } });
  assert.equal(defenseDraft.outcome, 'applied', defenseDraft.reason);
  assert.deepEqual(defenseDraft.state.prebattle.expedition, expeditionBefore);
  const battle = dispatchCommand(defenseDraft.state, { type: 'confirmPrebattle' });
  assert.equal(battle.outcome, 'applied', battle.reason);
  assert.ok(battle.state.battle.units.some((unit) => unit.officerId === defender && unit.factionId === playerId));
});

test('prebattle previews expose gate and route failures and exact preview helpers return execution math', () => {
  const { state, playerId, source, target } = adjacentPair(901);
  const commander = state.officers.find((item) => item.cityId === source.id && item.status === 'stationed' && item.troops > 0);
  const command = { type: 'openPrebattle', factionId: source.factionId, sourceCityId: source.id, targetCityId: target.id, commanderId: commander.id };
  assert.equal(previewCommand(state, command).valid, false); // not the active faction
  state.activeFactionId = source.factionId;
  assert.deepEqual(previewCommand(state, command), { valid: true });
  assert.equal(previewCommand(state, { ...command, targetCityId: source.id }).reason, '不能对己方城池出征');
  assert.equal(previewCommand(state, { ...command, targetCityId: 'missing-city' }).reason, '不能对己方城池出征');
  const levyCity = state.cities.find((city) => city.factionId === playerId);
  const levyOfficer = state.officers.find((item) => item.cityId === levyCity.id && item.status === 'stationed');
  assert.deepEqual(previewLevyV36(levyCity, levyOfficer, 10000, 31).populationDelta, -31);
  assert.equal(previewLevyV36(levyCity, levyOfficer).populationDelta, -previewLevyV36(levyCity, levyOfficer).maxAffordableAmount);

  state.activeFactionId = playerId;
  const own = state.cities.slice(0, 3);
  for (const city of own) city.factionId = playerId;
  const firstEdge = { id: 'test-transit-1', from: own[0].id, to: own[1].id, transitLoss: 7 };
  const secondEdge = { id: 'test-transit-2', from: own[1].id, to: own[2].id, transitLoss: 7 };
  state.edges.push(firstEdge, secondEdge);
  own[0].edges.push(firstEdge.id); own[1].edges.push(firstEdge.id, secondEdge.id); own[2].edges.push(secondEdge.id);
  const multi = [own[0], own[2]];
  assert.ok(multi);
  multi[0].food = Math.max(multi[0].food, 1000);
  const transport = previewTransportSupply(state, playerId, multi[0].id, multi[1].id, 100);
  const result = dispatchCommand(state, { type: 'transportSupply', factionId: playerId, fromCityId: multi[0].id, toCityId: multi[1].id, amount: 100 });
  assert.equal(result.outcome, 'applied');
  assert.equal(transport.reachable, true);
  assert.equal(result.eventLog.find((item) => item.type === 'event-command-commit').loss, transport.loss);
});
