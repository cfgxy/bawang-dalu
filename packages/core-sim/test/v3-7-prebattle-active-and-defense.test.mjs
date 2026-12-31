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
  assert.equal(dispatchCommand(active.state, { type: 'retreatPrebattle' }).reason, '主动出征不可执行守城撤退');
  assert.equal(dispatchCommand(active.state, { type: 'surrenderPrebattle' }).reason, '主动出征不可执行守城投降');
  const before = structuredClone(active.state.prebattle);
  const staged = dispatchCommand(active.state, { type: 'updatePrebattle', positions: { [playerOfficer.id]: 'front' } });
  assert.equal(staged.outcome, 'applied');
  assert.deepEqual(active.state.prebattle, before);
  assert.equal(dispatchCommand(staged.state, { type: 'cancelPrebattle' }).outcome, 'applied');
  const started = dispatchCommand(staged.state, { type: 'confirmPrebattle' });
  assert.equal(started.outcome, 'applied', started.reason);
  assert.equal(started.state.phase, 'battle');
  const attackerUnit = started.state.battle.units.find((unit) => unit.officerId === playerOfficer.id);
  assert.equal(attackerUnit.factionId, playerId);
  assert.ok(attackerUnit.x <= 4, `active attacker must remain on x<=4 half, got ${attackerUnit.x}`);

  state.activeFactionId = source.factionId;
  const enemyOfficer = state.officers.find((item) => item.cityId === source.id && item.status === 'stationed' && item.troops > 0);
  const defense = dispatchCommand(state, { type: 'dispatchExpedition', factionId: source.factionId, sourceCityId: source.id, targetCityId: target.id, commanderId: enemyOfficer.id });
  assert.equal(defense.state.prebattle.mode, 'defense');
  assert.equal(defense.state.prebattle.controllingFactionId, playerId);
  assert.equal(dispatchCommand(defense.state, { type: 'cancelPrebattle' }).reason, '被动守城不可取消，请选择死战、撤退或投降');
  assert.equal(dispatchCommand(defense.state, { type: 'surrenderPrebattle' }).reason, '尚有连通撤退城池，不可投降');
  const defender = defense.state.prebattle.selectedOfficerIds[0];
  const expeditionBefore = structuredClone(defense.state.prebattle.expedition);
  const defenseDraft = dispatchCommand(defense.state, { type: 'updatePrebattle', selectedOfficerIds: [defender], commanderId: defender, troopAllocations: { [defender]: 80 }, troopTypes: { [defender]: 'archer' }, positions: { [defender]: 'gate' } });
  assert.equal(defenseDraft.outcome, 'applied', defenseDraft.reason);
  assert.deepEqual(defenseDraft.state.prebattle.expedition, expeditionBefore);
  const battle = dispatchCommand(defenseDraft.state, { type: 'confirmPrebattle' });
  assert.equal(battle.outcome, 'applied', battle.reason);
  const defenderUnit = battle.state.battle.units.find((unit) => unit.officerId === defender && unit.factionId === playerId);
  assert.ok(defenderUnit);
  assert.ok(defenderUnit.x >= 4, `defender must remain on x>=4 half, got ${defenderUnit.x}`);
  const gate = battle.state.battle.gates.slice().sort((a, b) => Math.abs(a.x - 4) + Math.abs(a.y - 3) - (Math.abs(b.x - 4) + Math.abs(b.y - 3)))[0];
  assert.ok(defenderUnit.x <= gate.x, 'gate defender should stage on the defender side of the nearest gate');
});

test('active and defense slot placement stays on its side for every explicit slot', () => {
  for (const slot of ['front', 'main', 'rear']) {
    const { state, playerId } = adjacentPair(920 + slot.length);
    const source = state.cities.find((city) => city.factionId === playerId);
    const target = state.cities.find((city) => city.factionId && city.factionId !== playerId && state.edges.some((edge) => edge.from === source.id && edge.to === city.id || edge.to === source.id && edge.from === city.id));
    const officer = state.officers.find((item) => item.cityId === source.id && item.status === 'stationed' && item.troops > 0);
    const opened = dispatchCommand(state, { type: 'openPrebattle', factionId: playerId, sourceCityId: source.id, targetCityId: target.id, commanderId: officer.id });
    const updated = dispatchCommand(opened.state, { type: 'updatePrebattle', positions: { [officer.id]: slot } });
    const result = dispatchCommand(updated.state, { type: 'confirmPrebattle' });
    const unit = result.state.battle.units.find((item) => item.officerId === officer.id);
    assert.ok(unit.x <= 4, `${slot} attacker crossed the defender half at x=${unit.x}`);
  }
  for (const slot of ['gate', 'inner', 'flank']) {
    const { state, playerId, source, target } = adjacentPair(930 + slot.length);
    state.activeFactionId = source.factionId;
    const attacker = state.officers.find((item) => item.cityId === source.id && item.status === 'stationed' && item.troops > 0);
    const opened = dispatchCommand(state, { type: 'dispatchExpedition', factionId: source.factionId, sourceCityId: source.id, targetCityId: target.id, commanderId: attacker.id });
    const defender = opened.state.prebattle.selectedOfficerIds[0];
    const updated = dispatchCommand(opened.state, { type: 'updatePrebattle', selectedOfficerIds: [defender], commanderId: defender, positions: { [defender]: slot } });
    const result = dispatchCommand(updated.state, { type: 'confirmPrebattle' });
    const unit = result.state.battle.units.find((item) => item.officerId === defender && item.factionId === playerId);
    assert.ok(unit.x >= 4, `${slot} defender crossed the attacker half at x=${unit.x}`);
    if (slot === 'flank') assert.ok(unit.y === 0 || unit.y === 6, `flank defender must use a map edge, got y=${unit.y}`);
    if (slot === 'gate') {
      const gate = result.state.battle.gates.slice().sort((a, b) => Math.abs(a.x - 4) + Math.abs(a.y - 3) - (Math.abs(b.x - 4) + Math.abs(b.y - 3)))[0];
      assert.ok(unit.x <= gate.x);
    }
    if (slot === 'inner') {
      const camp = result.state.battle.defenderCamp;
      assert.ok(Math.abs(unit.x - camp.x) + Math.abs(unit.y - camp.y) < 8);
    }
  }
});

test('zero-troop stationed officers can enter prebattle from city garrison on both sides', () => {
  const activeFixture = adjacentPair(940);
  const activeSource = activeFixture.state.cities.find((city) => city.factionId === activeFixture.playerId);
  const activeTarget = activeFixture.state.cities.find((city) => city.factionId && city.factionId !== activeFixture.playerId && activeFixture.state.edges.some((edge) => edge.from === activeSource.id && edge.to === city.id || edge.to === activeSource.id && edge.from === city.id));
  const activeOfficer = activeFixture.state.officers.find((item) => item.cityId === activeSource.id && item.status === 'stationed');
  activeOfficer.troops = 0;
  activeSource.garrison = 300;
  const activeOpen = dispatchCommand(activeFixture.state, { type: 'openPrebattle', factionId: activeFixture.playerId, sourceCityId: activeSource.id, targetCityId: activeTarget.id, commanderId: activeOfficer.id });
  assert.equal(activeOpen.outcome, 'applied', activeOpen.reason);
  const activeDraft = dispatchCommand(activeOpen.state, { type: 'updatePrebattle', troopAllocations: { [activeOfficer.id]: 100 } });
  const activeBattle = dispatchCommand(activeDraft.state, { type: 'confirmPrebattle' });
  assert.equal(activeBattle.outcome, 'applied', activeBattle.reason);
  assert.equal(activeBattle.state.battle.units.find((unit) => unit.officerId === activeOfficer.id)?.troops, 100);

  const defenseFixture = adjacentPair(941);
  defenseFixture.state.activeFactionId = defenseFixture.source.factionId;
  const defender = defenseFixture.state.officers.find((item) => item.cityId === defenseFixture.target.id && item.status === 'stationed');
  defender.troops = 0;
  defenseFixture.target.garrison = 300;
  const attacker = defenseFixture.state.officers.find((item) => item.cityId === defenseFixture.source.id && item.status === 'stationed' && item.troops > 0);
  const defenseOpen = dispatchCommand(defenseFixture.state, { type: 'dispatchExpedition', factionId: defenseFixture.source.factionId, sourceCityId: defenseFixture.source.id, targetCityId: defenseFixture.target.id, commanderId: attacker.id });
  assert.equal(defenseOpen.state.prebattle.mode, 'defense');
  const defenseDraft = dispatchCommand(defenseOpen.state, { type: 'updatePrebattle', selectedOfficerIds: [defender.id], commanderId: defender.id, troopAllocations: { [defender.id]: 100 } });
  const defenseBattle = dispatchCommand(defenseDraft.state, { type: 'confirmPrebattle' });
  assert.equal(defenseBattle.outcome, 'applied', defenseBattle.reason);
  assert.equal(defenseBattle.state.battle.units.find((unit) => unit.officerId === defender.id)?.troops, 100);
  assert.ok(defenseBattle.state.battle.economyLedger);
  for (const unit of defenseBattle.state.battle.units.filter((item) => item.factionId !== defenseFixture.playerId)) { unit.killedTroops += unit.troops; unit.troops = 0; unit.eliminated = true; }
  let settled = dispatchCommand(defenseBattle.state, { type: 'battleEndTurn' });
  settled = dispatchCommand(settled.state, { type: 'battleEndTurn' });
  assert.equal(settled.eventLog.find((item) => item.type === 'event-battle-settled')?.ledger?.conserved, true);
});

test('siege wave refuses excluded officers and places gate, inner, and flank reserves on defender tiles', () => {
  for (const slot of ['gate', 'inner', 'flank']) {
    const { state, playerId, source, target } = adjacentPair(950 + slot.length);
    state.activeFactionId = source.factionId;
    const attacker = state.officers.find((item) => item.cityId === source.id && item.status === 'stationed' && item.troops > 0);
    const opened = dispatchCommand(state, { type: 'dispatchExpedition', factionId: source.factionId, sourceCityId: source.id, targetCityId: target.id, commanderId: attacker.id });
    const firstDefender = opened.state.prebattle.selectedOfficerIds[0];
    const reserve = target.stationedOfficers.map((id) => state.officers.find((item) => item.id === id)).find((officer) => officer?.id !== firstDefender && officer?.troops > 0);
    assert.ok(reserve, 'fixture needs a stationed reserve officer');
    const staged = dispatchCommand(opened.state, { type: 'updatePrebattle', selectedOfficerIds: [firstDefender], commanderId: firstDefender });
    const battle = dispatchCommand(staged.state, { type: 'confirmPrebattle' });
    assert.equal(battle.outcome, 'applied', battle.reason);
    for (const unit of battle.state.battle.units.filter((item) => item.factionId === playerId)) unit.troops = 0;
    let wave = dispatchCommand(battle.state, { type: 'battleEndTurn' });
    wave = dispatchCommand(wave.state, { type: 'battleEndTurn' });
    assert.equal(wave.state.phase, 'prebattle');
    assert.equal(wave.state.prebattle.mode, 'wave');
    assert.equal(wave.state.prebattle.excludedOfficerIds.includes(firstDefender), true);
    const refused = dispatchCommand(wave.state, { type: 'updatePrebattle', selectedOfficerIds: [firstDefender], commanderId: firstDefender });
    assert.equal(refused.reason, '已退场将领不可重复上阵');
    const reserveDraft = dispatchCommand(wave.state, { type: 'updatePrebattle', selectedOfficerIds: [reserve.id], commanderId: reserve.id, positions: { [reserve.id]: slot } });
    const nextWave = dispatchCommand(reserveDraft.state, { type: 'confirmPrebattle' });
    assert.equal(nextWave.outcome, 'applied', nextWave.reason);
    const unit = nextWave.state.battle.units.find((item) => item.officerId === reserve.id);
    assert.ok(unit.x >= 4, `${slot} wave reserve crossed attacker half at x=${unit.x}`);
    if (slot === 'flank') assert.ok(unit.y === 0 || unit.y === 6, `flank wave reserve must use edge, got y=${unit.y}`);
  }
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
  own[0].food = Math.max(own[0].food, 1000);
  const sourceBefore = own[0].food, targetBefore = own[2].food;
  const transport = previewTransportSupply(state, playerId, own[0].id, own[2].id, 100);
  const result = dispatchCommand(state, { type: 'transportSupply', factionId: playerId, fromCityId: own[0].id, toCityId: own[2].id, amount: 100 });
  assert.equal(result.outcome, 'applied');
  assert.equal(transport.reachable, true);
  assert.equal(result.eventLog.find((item) => item.type === 'event-command-commit').loss, transport.loss);
  assert.equal(result.state.cities.find((city) => city.id === own[0].id).food - sourceBefore, -100);
  assert.equal(result.state.cities.find((city) => city.id === own[2].id).food - targetBefore, 100 - transport.loss);
});
