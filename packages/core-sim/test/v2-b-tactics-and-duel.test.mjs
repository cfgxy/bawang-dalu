import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyExperienceGain,
  chooseBattleAiCommand,
  computeNationalStrike,
  computeReachableTiles,
  createGame,
  dispatchCommand,
  generateBattleMap,
  loadSave,
  mapTemplateForCity,
  nationalTacticChance,
  officerCarryCap,
  previewCommand,
  serializeSave,
  validateStateInvariants,
} from '@bawang-dalu/core-sim';

const ALL_TACTICS = [
  'tactic-fire',
  'tactic-flood',
  'tactic-ambush',
  'tactic-rockfall',
  'tactic-disrupt',
  'tactic-feint',
  'tactic-rally',
  'tactic-heal',
  'tactic-repair',
];

const game = (seed = 7) => createGame('modernized', seed, { scenarioId: 'national-campaign' });

function act(state, command) {
  const result = dispatchCommand(state, command);
  assert.equal(result.outcome, 'applied', result.reason);
  return result.state;
}

function reject(state, command, reason) {
  const before = JSON.stringify(state);
  const result = dispatchCommand(state, command);
  assert.equal(result.outcome, 'invalid');
  if (reason) assert.equal(result.reason, reason);
  assert.equal(JSON.stringify(state), before);
  return result;
}

function placeDefenders(state, officerIds, targetCityId = 'city-004') {
  const target = state.cities.find((city) => city.id === targetCityId);
  for (const officerId of officerIds) {
    const officer = state.officers.find((item) => item.id === officerId);
    for (const city of state.cities) {
      city.stationedOfficers = city.stationedOfficers.filter((id) => id !== officerId);
    }
    officer.status = 'stationed';
    officer.cityId = target.id;
    officer.expeditionUnitId = null;
    officer.troops = 600;
    if (!target.stationedOfficers.includes(officerId)) target.stationedOfficers.push(officerId);
  }
  target.factionId = state.officers.find((item) => item.id === officerIds[0]).factionId;
  target.garrison = 0;
  return target;
}

function makeBattle(seed = 7, {
  attackerIds = ['officer-001'],
  defenderIds = ['officer-011'],
  targetGarrison = 0,
  troops,
  supplyFood = 200,
} = {}) {
  let state = game(seed);
  const target = state.cities.find((city) => city.id === 'city-004');
  target.rank = 'commandery';
  if (defenderIds.length > 0) placeDefenders(state, defenderIds);
  else {
    target.stationedOfficers = [];
    target.garrison = targetGarrison;
  }
  const result = dispatchCommand(state, {
    type: 'dispatchExpedition',
    factionId: state.activeFactionId,
    sourceCityId: 'city-001',
    targetCityId: target.id,
    commanderId: attackerIds[0],
    officerIds: attackerIds,
    supplyFood,
    ...(troops === undefined ? {} : { troops }),
  });
  assert.equal(result.outcome, 'applied', result.reason);
  assert.ok(result.state.battle);
  return result.state;
}

function troopLedger(state) {
  return state.cities.reduce((sum, city) => sum + city.garrison, 0)
    + state.officers.reduce((sum, officer) => sum + officer.troops, 0);
}

function configureAttack(state, attackerTroops = 600, defenderTroops = 600) {
  const attacker = state.battle.units.find((unit) => unit.factionId === state.battle.attackerFactionId);
  const defender = state.battle.units.find((unit) => unit.factionId !== state.battle.attackerFactionId);
  attacker.x = 2;
  attacker.y = 2;
  attacker.troops = attackerTroops;
  attacker.initialTroops = attackerTroops;
  attacker.acted = false;
  defender.x = 3;
  defender.y = 2;
  defender.troops = defenderTroops;
  defender.initialTroops = defenderTroops;
  state.battle.activeFactionId = attacker.factionId;
  for (const tile of state.battle.tiles) tile.terrain = 'plain';
  return { attacker, defender };
}

function attackSample({
  seed = 18,
  attackerTroops = 600,
  attackerMorale = 80,
  attackerEffects = [],
  defenderEffects = [],
} = {}) {
  const state = makeBattle(seed);
  const { attacker, defender } = configureAttack(state, attackerTroops, 1000);
  attacker.morale = attackerMorale;
  attacker.statusEffects = attackerEffects.map((kind) => ({ kind, remainingRounds: 2 }));
  defender.statusEffects = defenderEffects.map((kind) => ({ kind, remainingRounds: 2 }));
  const previewState = state.prng.state;
  const preview = previewCommand(state, {
    type: 'battleAttack',
    attackerUnitId: attacker.id,
    defenderUnitId: defender.id,
  });
  assert.equal(state.prng.state, previewState);
  assert.equal(preview.valid, true, preview.reason);
  assert.ok(preview.damageBounds.min <= preview.damageBounds.max);
  const attackerBefore = attacker.troops;
  const defenderBefore = defender.troops;
  const result = dispatchCommand(state, {
    type: 'battleAttack',
    attackerUnitId: attacker.id,
    defenderUnitId: defender.id,
  });
  assert.equal(result.outcome, 'applied', result.reason);
  const damage = result.eventLog.find((entry) => entry.type === 'event-attack-resolve').damage;
  const remainingAttacker = result.state.battle?.units.find((unit) => unit.id === attacker.id)?.troops ?? 0;
  return {
    state: result.state,
    damage,
    counter: attackerBefore - remainingAttacker,
    defenderBefore,
    preview,
  };
}

function successfulTactic(tacticId, {
  terrain = 'plain',
  support = false,
  actorId = 'officer-001',
  actorEquipment = [],
  targetTroops = 1000,
  targetInitialTroops = targetTroops,
  setup,
} = {}) {
  for (let seed = 1; seed <= 200; seed += 1) {
    const attackerIds = support ? ['officer-001', 'officer-002'] : ['officer-001'];
    const state = makeBattle(seed, { attackerIds });
    const actor = state.battle.units.find((unit) => unit.officerId === 'officer-001');
    const target = support
      ? state.battle.units.find((unit) => unit.officerId === 'officer-002')
      : state.battle.units.find((unit) => unit.factionId !== state.battle.attackerFactionId);
    const officer = state.officers.find((item) => item.id === actorId);
    if (actorId !== actor.officerId) actor.officerId = actorId;
    officer.tacticIds = ALL_TACTICS.slice();
    officer.baseAttributes.intellect = 100;
    officer.stamina = 100;
    officer.equipmentIds = actorEquipment.slice();
    actor.stamina = 100;
    actor.acted = false;
    actor.x = 2;
    actor.y = 3;
    target.x = 3;
    target.y = 3;
    target.troops = targetTroops;
    target.initialTroops = targetInitialTroops;
    target.morale = 80;
    target.statusEffects = [];
    const targetOfficer = target.officerId && state.officers.find((item) => item.id === target.officerId);
    if (targetOfficer) targetOfficer.baseAttributes.intellect = 0;
    state.battle.activeFactionId = actor.factionId;
    for (const tile of state.battle.tiles) tile.terrain = 'plain';
    state.battle.tiles.find((tile) => tile.x === target.x && tile.y === target.y).terrain = terrain;
    setup?.({ state, actor, target, officer });
    const targetBefore = target.troops;
    const moraleBefore = target.morale;
    const positionBefore = { x: target.x, y: target.y };
    const result = dispatchCommand(state, {
      type: 'battleUseTactic',
      unitId: actor.id,
      targetUnitId: target.id,
      tacticId,
    });
    assert.equal(result.outcome, 'applied', result.reason);
    const resolution = result.eventLog.find((entry) => entry.type === 'event-tactic-resolve');
    if (resolution.success) {
      return {
        before: state,
        state: result.state,
        actorId: actor.id,
        targetId: target.id,
        targetBefore,
        moraleBefore,
        positionBefore,
        damage: resolution.damage,
      };
    }
  }
  assert.fail(`no deterministic success seed for ${tacticId}`);
}

function startDuel(seed = 23) {
  const state = makeBattle(seed);
  const { attacker, defender } = configureAttack(state, 600, 600);
  const offer = dispatchCommand(state, {
    type: 'battleChallengeDuel',
    challengerUnitId: attacker.id,
    challengedUnitId: defender.id,
  });
  assert.equal(offer.outcome, 'applied', offer.reason);
  const accepted = dispatchCommand(offer.state, { type: 'battleRespondDuel', response: 'accept' });
  assert.equal(accepted.outcome, 'applied', accepted.reason);
  assert.ok(accepted.state.battle.activeDuel);
  return accepted.state;
}

test('1 four deterministic 9x7 map templates satisfy terrain ratios, routes, camps and spawn constraints', () => {
  const expectedTerrain = {
    'central-citadel': { plain: 54, wall: 5, gate: 2, camp: 2 },
    'jiangdong-waterfront': { plain: 42, water: 19, camp: 2 },
    'bashu-mountain-pass': { plain: 33, mountain: 16, forest: 12, camp: 2 },
    'northern-plains': { plain: 51, forest: 6, mountain: 4, camp: 2 },
  };
  for (const [template, expected] of Object.entries(expectedTerrain)) {
    const first = generateBattleMap(template, 7, 50);
    const second = generateBattleMap(template, 7, 50);
    assert.deepEqual(first, second);
    assert.equal(first.width, 9);
    assert.equal(first.height, 7);
    assert.equal(first.tiles.length, 63);
    const counts = Object.fromEntries([...new Set(first.tiles.map((tile) => tile.terrain))].map((terrain) => [
      terrain,
      first.tiles.filter((tile) => tile.terrain === terrain).length,
    ]));
    assert.deepEqual(counts, expected);
    assert.ok(Math.abs(first.attackerCamp.x - first.defenderCamp.x) + Math.abs(first.attackerCamp.y - first.defenderCamp.y) >= 3);
    assert.ok(first.attackerSpawn.every((point) => first.tiles.find((tile) => tile.x === point.x && tile.y === point.y).terrain !== 'mountain'));
    assert.ok(first.defenderSpawn.every((point) => first.tiles.find((tile) => tile.x === point.x && tile.y === point.y).terrain !== 'mountain'));
    assert.ok(first.defenderSpawn.every((point) => point.x !== first.defenderCamp.x || point.y !== first.defenderCamp.y));
    assert.notEqual(first.tiles.find((tile) => tile.x === first.attackerCamp.x && tile.y === first.attackerCamp.y).terrain, 'mountain');
    assert.notEqual(first.tiles.find((tile) => tile.x === first.defenderCamp.x && tile.y === first.defenderCamp.y).terrain, 'mountain');
  }

  const river = generateBattleMap('jiangdong-waterfront');
  for (const y of [1, 5]) {
    assert.ok([3, 4, 5].every((x) => river.tiles.find((tile) => tile.x === x && tile.y === y).terrain === 'plain'));
  }
  const pass = generateBattleMap('bashu-mountain-pass');
  assert.ok(Array.from({ length: 9 }, (_, x) => pass.tiles.find((tile) => tile.x === x && tile.y === 3)).every((tile) => tile.terrain !== 'mountain'));
  const plains = generateBattleMap('northern-plains');
  assert.ok(plains.tiles.filter((tile) => tile.terrain === 'plain').length / plains.tiles.length >= 0.60);
  assert.equal(mapTemplateForCity({ region: '益州·巴蜀', rank: 'capital' }), 'bashu-mountain-pass');
});

test('2 one-to-five officer expeditions, fallback defenders, explicit troop split and cooldown preserve troops', () => {
  for (let count = 1; count <= 5; count += 1) {
    for (const explicit of [false, true]) {
      const state = game(40 + count * 2 + Number(explicit));
      const source = state.cities.find((city) => city.id === 'city-001');
      const officerIds = state.officers.filter((officer) => officer.factionId === state.activeFactionId).slice(0, count).map((officer) => officer.id);
      for (const officerId of officerIds) {
        const officer = state.officers.find((item) => item.id === officerId);
        for (const city of state.cities) city.stationedOfficers = city.stationedOfficers.filter((id) => id !== officerId);
        officer.cityId = source.id;
        officer.status = 'stationed';
        if (!source.stationedOfficers.includes(officerId)) source.stationedOfficers.push(officerId);
      }
      const before = troopLedger(state);
      const totalSelected = officerIds.reduce((sum, id) => sum + state.officers.find((officer) => officer.id === id).troops, 0);
      const troops = explicit ? Math.max(count, Math.floor(totalSelected / 2)) : undefined;
      const result = dispatchCommand(state, {
        type: 'dispatchExpedition',
        factionId: state.activeFactionId,
        sourceCityId: source.id,
        targetCityId: 'city-004',
        commanderId: officerIds[0],
        officerIds,
        supplyFood: 200,
        ...(troops === undefined ? {} : { troops }),
      });
      assert.equal(result.outcome, 'applied', result.reason);
      const attackers = result.state.battle.units.filter((unit) => unit.factionId === state.activeFactionId);
      assert.equal(attackers.length, count);
      assert.equal(attackers.reduce((sum, unit) => sum + unit.troops, 0), troops ?? totalSelected);
      assert.equal(troopLedger(result.state), before);
      assert.deepEqual(validateStateInvariants(result.state), { valid: true, errors: [] });
    }
  }

  const fallback = makeBattle(60, { defenderIds: [], targetGarrison: 600 });
  const neutral = fallback.battle.units.find((unit) => unit.officerId === null);
  assert.equal(neutral.troops, 600);
  assert.equal(neutral.factionId, null);

  const cooldownState = game(61);
  const target = cooldownState.cities.find((city) => city.id === 'city-004');
  target.garrison = 0;
  target.defense = 0;
  const settled = act(cooldownState, {
    type: 'dispatchExpedition',
    factionId: cooldownState.activeFactionId,
    sourceCityId: 'city-001',
    targetCityId: target.id,
    commanderId: 'officer-001',
    officerIds: ['officer-001'],
    supplyFood: 20,
  });
  assert.equal(settled.cities.find((city) => city.id === 'city-001').cooldownMonths, 1);
  settled.cities.find((city) => city.id === target.id).factionId = null;
  reject(settled, {
    type: 'dispatchExpedition',
    factionId: settled.activeFactionId,
    sourceCityId: 'city-001',
    targetCityId: target.id,
    commanderId: 'officer-002',
  }, 'starving or city cooldown');

  const ordinary = makeBattle(62);
  assert.equal(ordinary.cities.find((city) => city.id === 'city-001').cooldownMonths, 1);
  assert.equal(ordinary.cities.find((city) => city.id === 'city-004').cooldownMonths ?? 0, 0);
});

test('3 explicit troop allocation clamps every officer and conserves the requested force', () => {
  const state = game(303);
  const ids = ['officer-001', 'officer-002', 'officer-003'];
  ids.forEach((id, index) => {
    const officer = state.officers.find((item) => item.id === id);
    officer.status = 'stationed';
    officer.cityId = 'city-001';
    officer.troops = [100, 100, 10][index];
    officer.expeditionUnitId = null;
    if (!state.cities[0].stationedOfficers.includes(id)) state.cities[0].stationedOfficers.push(id);
  });
  const beforeGarrison = state.cities.find(({ id }) => id === 'city-001').garrison;
  const result = dispatchCommand(state, {
    type: 'dispatchExpedition', factionId: state.activeFactionId, sourceCityId: 'city-001', targetCityId: 'city-004',
    commanderId: ids[0], officerIds: ids, troops: 209, supplyFood: 10,
  });
  assert.equal(result.outcome, 'applied', result.reason);
  const carried = result.state.battle.units.filter(({ officerId }) => ids.includes(officerId)).map(({ troops }) => troops);
  assert.ok(carried.every((troops, index) => troops >= 0 && troops <= [100, 100, 10][index]));
  assert.equal(carried.reduce((sum, troops) => sum + troops, 0), 209);
  assert.equal(result.state.cities.find(({ id }) => id === 'city-001').garrison, beforeGarrison + 1);
  assert.deepEqual(validateStateInvariants(result.state), { valid: true, errors: [] });
});

test('4 two-versus-two duel resolution applies morale to every participating unit', () => {
  let resolved;
  for (let seed = 1; seed <= 200 && !resolved; seed += 1) {
    const state = makeBattle(seed, { attackerIds: ['officer-001', 'officer-002'], defenderIds: ['officer-011', 'officer-012'] });
    const attackers = state.battle.units.filter(({ factionId }) => factionId === state.battle.attackerFactionId);
    const defenders = state.battle.units.filter(({ factionId }) => factionId !== state.battle.attackerFactionId);
    attackers.forEach((unit, index) => { unit.troops = 600; unit.maxTroops = 600; unit.morale = 80; unit.x = 2; unit.y = 2 + index; });
    defenders.forEach((unit, index) => { unit.troops = 600; unit.maxTroops = 600; unit.morale = 80; unit.x = 3; unit.y = 2 + index; });
    state.battle.activeFactionId = state.battle.attackerFactionId;
    const offer = dispatchCommand(state, { type: 'battleChallengeDuel', challengerUnitId: attackers[0].id, challengedUnitId: defenders[0].id });
    assert.equal(offer.outcome, 'applied', offer.reason);
    const accepted = dispatchCommand(offer.state, { type: 'battleRespondDuel', response: 'accept' });
    const result = dispatchCommand(accepted.state, { type: 'duelAction', factionId: state.battle.attackerFactionId, action: 'strike', skipToEnd: true });
    const duel = result.state.battle.activeDuel;
    if (duel.winnerUnitId) {
      const loserFaction = result.state.battle.units.find(({ id }) => id !== duel.winnerUnitId && (id === duel.challengerId || id === duel.defenderId)).factionId;
      const winnerFaction = result.state.battle.units.find(({ id }) => id === duel.winnerUnitId).factionId;
      assert.ok(result.state.battle.units.filter(({ factionId }) => factionId === loserFaction).every(({ morale }) => morale === 60));
      assert.ok(result.state.battle.units.filter(({ factionId }) => factionId === winnerFaction).every(({ morale }) => morale === 95));
      resolved = result.state;
    }
  }
  assert.ok(resolved);
  assert.deepEqual(validateStateInvariants(resolved), { valid: true, errors: [] });
});

test('5 prisoner release synchronizes equipment ownership and preserves invariants', () => {
  const state = game(305);
  const active = state.activeFactionId;
  const prisoner = state.officers.find(({ factionId, status }) => factionId !== active && status === 'stationed');
  const from = state.cities.find(({ id }) => id === prisoner.cityId);
  from.stationedOfficers = from.stationedOfficers.filter((id) => id !== prisoner.id);
  prisoner.status = 'captured';
  prisoner.captorFactionId = active;
  prisoner.cityId = null;
  const gear = state.equipment.find(({ holderOfficerId }) => holderOfficerId === prisoner.id);
  if (gear) {
    gear.ownerType = 'officer';
    gear.ownerFactionId = prisoner.factionId;
    gear.ownerCityId = null;
  }
  const result = dispatchCommand(state, { type: 'releasePrisoner', factionId: active, officerId: prisoner.id });
  assert.equal(result.outcome, 'applied', result.reason);
  for (const item of result.state.equipment.filter(({ holderOfficerId }) => holderOfficerId === prisoner.id)) {
    assert.equal(item.ownerType, 'officer');
    assert.equal(item.ownerFactionId, prisoner.factionId);
    assert.equal(item.ownerCityId, prisoner.cityId);
  }
  assert.deepEqual(validateStateInvariants(result.state), { valid: true, errors: [] });
});

test('6 surrender transfers city-vault equipment and keeps ownership invariants valid', () => {
  let success;
  for (let seed = 1; seed <= 200 && !success; seed += 1) {
    const state = game(seed);
    const active = state.activeFactionId;
    const targetFaction = 'faction-002';
    const target = state.cities.find(({ id }) => id === 'city-004');
    for (const city of state.cities) {
      if (city.factionId === targetFaction) {
        for (const officerId of city.stationedOfficers) {
          const officer = state.officers.find(({ id }) => id === officerId);
          officer.status = 'inactive';
          officer.cityId = null;
          officer.factionId = null;
        }
        city.factionId = null;
        city.stationedOfficers = [];
      }
    }
    target.factionId = targetFaction;
    target.garrison = 80;
    const ruler = state.officers.find(({ id }) => id === state.factions.find(({ id }) => id === targetFaction).rulerOfficerId);
    ruler.status = 'stationed';
    ruler.cityId = target.id;
    ruler.factionId = targetFaction;
    ruler.troops = 0;
    target.stationedOfficers = [ruler.id];
    const vault = state.equipment.find(({ ownerType }) => ownerType === 'cityVault');
    vault.ownerCityId = target.id;
    vault.ownerFactionId = targetFaction;
    const result = dispatchCommand(state, { type: 'demandSurrender', factionId: active, targetFactionId: targetFaction });
    if (result.outcome === 'applied' && result.eventLog.some(({ type }) => type === 'event-faction-surrendered')) success = result.state;
  }
  assert.ok(success);
  const transferred = success.equipment.find(({ ownerCityId }) => ownerCityId === 'city-004');
  assert.equal(transferred.ownerType, 'cityVault');
  assert.equal(transferred.ownerFactionId, success.activeFactionId);
  assert.equal(transferred.ownerCityId, 'city-004');
  assert.deepEqual(validateStateInvariants(success), { valid: true, errors: [] });
});

test('7 movement, ranges, counters, line of sight, gates, camps and zero-garrison settlement are complete', () => {
  const movement = { mobile: 6, guard: 4, archer: 4, naval: 5 };
  const plainDistance = { mobile: 6, guard: 4, archer: 4, naval: 2 };
  const ranges = { mobile: 1, guard: 1, archer: 3, naval: 2 };
  for (const troopType of Object.keys(movement)) {
    const state = makeBattle(70);
    const { attacker, defender } = configureAttack(state);
    const officer = state.officers.find((item) => item.id === attacker.officerId);
    officer.troopType = troopType;
    officer.equipmentIds = [];
    attacker.x = 4;
    attacker.y = 3;
    defender.x = 8;
    defender.y = 6;
    const reachable = computeReachableTiles(state, attacker.id);
    assert.ok(reachable.some((point) => Math.abs(point.x - attacker.x) + Math.abs(point.y - attacker.y) === plainDistance[troopType]));
    assert.ok(reachable.every((point) => Math.abs(point.x - attacker.x) + Math.abs(point.y - attacker.y) <= movement[troopType]));
    defender.x = attacker.x + ranges[troopType];
    defender.y = attacker.y;
    assert.equal(previewCommand(state, {
      type: 'battleAttack',
      attackerUnitId: attacker.id,
      defenderUnitId: defender.id,
    }).valid, true);
    defender.x += 1;
    assert.equal(previewCommand(state, {
      type: 'battleAttack',
      attackerUnitId: attacker.id,
      defenderUnitId: defender.id,
    }).valid, false);
  }

  const matrixState = makeBattle(71);
  const { attacker, defender } = configureAttack(matrixState);
  const attackerOfficer = matrixState.officers.find((item) => item.id === attacker.officerId);
  const defenderOfficer = matrixState.officers.find((item) => item.id === defender.officerId);
  attackerOfficer.troopType = 'mobile';
  defenderOfficer.troopType = 'archer';
  const mobileVsArcher = computeNationalStrike(matrixState, matrixState.battle, attacker, defender, 1).rawDamage;
  defenderOfficer.troopType = 'naval';
  const mobileVsNaval = computeNationalStrike(matrixState, matrixState.battle, attacker, defender, 1).rawDamage;
  assert.ok(mobileVsArcher > mobileVsNaval);
  attackerOfficer.troopType = 'guard';
  defenderOfficer.troopType = 'mobile';
  const guardVsMobile = computeNationalStrike(matrixState, matrixState.battle, attacker, defender, 1).rawDamage;
  defenderOfficer.troopType = 'archer';
  const guardVsArcher = computeNationalStrike(matrixState, matrixState.battle, attacker, defender, 1).rawDamage;
  assert.ok(guardVsArcher > guardVsMobile);

  const wallState = makeBattle(72);
  const wallUnits = configureAttack(wallState);
  wallUnits.attacker.x = 0;
  wallUnits.attacker.y = 0;
  wallUnits.defender.x = 8;
  wallUnits.defender.y = 6;
  wallState.battle.tiles.find((tile) => tile.x === 1 && tile.y === 0).terrain = 'wall';
  assert.ok(!computeReachableTiles(wallState, wallUnits.attacker.id).some((point) => point.x === 1 && point.y === 0));

  const sightState = makeBattle(73);
  const sightUnits = configureAttack(sightState);
  sightState.officers.find((item) => item.id === sightUnits.attacker.officerId).troopType = 'archer';
  sightUnits.attacker.x = 0;
  sightUnits.attacker.y = 0;
  sightUnits.defender.x = 2;
  sightUnits.defender.y = 1;
  sightState.battle.tiles.find((tile) => tile.x === 1 && tile.y === 0).terrain = 'wall';
  assert.equal(previewCommand(sightState, {
    type: 'battleAttack',
    attackerUnitId: sightUnits.attacker.id,
    defenderUnitId: sightUnits.defender.id,
  }).valid, false);
  sightState.battle.tiles.find((tile) => tile.x === 1 && tile.y === 0).terrain = 'plain';
  sightState.battle.tiles.find((tile) => tile.x === 1 && tile.y === 1).terrain = 'wall';
  assert.equal(previewCommand(sightState, {
    type: 'battleAttack',
    attackerUnitId: sightUnits.attacker.id,
    defenderUnitId: sightUnits.defender.id,
  }).valid, true);

  let gateState = makeBattle(74);
  const gate = gateState.battle.gates[0];
  const gateAttacker = gateState.battle.units.find((unit) => unit.factionId === gateState.battle.attackerFactionId);
  gateAttacker.x = gate.x - 1;
  gateAttacker.y = gate.y;
  gateState.officers.find((item) => item.id === gateAttacker.officerId).troopType = 'guard';
  assert.ok(!computeReachableTiles(gateState, gateAttacker.id).some((point) => point.x === gate.x && point.y === gate.y));
  while (gateState.battle && gateState.battle.gates.find((item) => item.x === gate.x && item.y === gate.y).gateHp > 0) {
    gateState.battle.activeFactionId = gateState.battle.attackerFactionId;
    gateState.battle.units.find((unit) => unit.id === gateAttacker.id).acted = false;
    gateState = act(gateState, {
      type: 'battleAttack',
      attackerUnitId: gateAttacker.id,
      defenderUnitId: `gate:${gate.x},${gate.y}`,
    });
  }
  assert.equal(gateState.battle.gates.find((item) => item.x === gate.x && item.y === gate.y).gateHp, 0);
  assert.ok(computeReachableTiles(gateState, gateAttacker.id).some((point) => point.x === gate.x && point.y === gate.y));

  const attackerCampState = makeBattle(75);
  const attackerCampUnit = attackerCampState.battle.units.find((unit) => unit.factionId === attackerCampState.battle.attackerFactionId);
  const defenderCamp = attackerCampState.battle.defenderCamp;
  for (const item of attackerCampState.battle.gates) item.gateHp = 0;
  attackerCampState.battle.gateDefense = 0;
  attackerCampUnit.x = defenderCamp.x - 1;
  attackerCampUnit.y = defenderCamp.y;
  attackerCampUnit.acted = false;
  attackerCampState.battle.activeFactionId = attackerCampUnit.factionId;
  const attackerCampResult = dispatchCommand(attackerCampState, {
    type: 'battleMove',
    unitId: attackerCampUnit.id,
    x: defenderCamp.x,
    y: defenderCamp.y,
  });
  assert.equal(attackerCampResult.outcome, 'applied', attackerCampResult.reason);
  assert.equal(attackerCampResult.state.battle, null);
  assert.equal(attackerCampResult.state.cities.find((city) => city.id === 'city-004').factionId, 'faction-001');

  const defenderCampState = makeBattle(76);
  const defendingUnit = defenderCampState.battle.units.find((unit) => unit.factionId !== defenderCampState.battle.attackerFactionId);
  const attackerCamp = defenderCampState.battle.attackerCamp;
  defendingUnit.x = attackerCamp.x + 1;
  defendingUnit.y = attackerCamp.y;
  defendingUnit.acted = false;
  defenderCampState.battle.activeFactionId = defendingUnit.factionId;
  const defenderCampResult = dispatchCommand(defenderCampState, {
    type: 'battleMove',
    unitId: defendingUnit.id,
    x: attackerCamp.x,
    y: attackerCamp.y,
  });
  assert.equal(defenderCampResult.outcome, 'applied', defenderCampResult.reason);
  assert.equal(defenderCampResult.state.battle, null);
  assert.notEqual(defenderCampResult.state.cities.find((city) => city.id === 'city-004').factionId, 'faction-001');

  const emptyState = game(77);
  const emptyTarget = emptyState.cities.find((city) => city.id === 'city-004');
  emptyTarget.garrison = 0;
  emptyTarget.defense = 80;
  emptyTarget.order = 70;
  emptyTarget.stationedOfficers = [];
  const capturedEquipment = emptyState.equipment.find((item) => item.ownerType === 'lost');
  capturedEquipment.ownerType = 'cityVault';
  capturedEquipment.ownerCityId = emptyTarget.id;
  capturedEquipment.ownerFactionId = emptyTarget.factionId;
  capturedEquipment.discoveryCityId = emptyTarget.id;
  const beforeTroops = troopLedger(emptyState);
  const otherCooldowns = new Map(emptyState.cities.filter((city) => !['city-001', emptyTarget.id].includes(city.id)).map((city) => [city.id, city.cooldownMonths]));
  const emptyResult = dispatchCommand(emptyState, {
    type: 'dispatchExpedition',
    factionId: emptyState.activeFactionId,
    sourceCityId: 'city-001',
    targetCityId: emptyTarget.id,
    commanderId: 'officer-001',
    officerIds: ['officer-001'],
    supplyFood: 20,
  });
  assert.equal(emptyResult.outcome, 'applied', emptyResult.reason);
  const emptySettled = emptyResult.state;
  assert.equal(emptySettled.battle, null);
  assert.equal(emptySettled.phase, 'strategic');
  assert.equal(troopLedger(emptySettled), beforeTroops);
  assert.equal(emptySettled.cities.find((city) => city.id === emptyTarget.id).factionId, emptyState.activeFactionId);
  assert.ok(emptySettled.cities.find((city) => city.id === emptyTarget.id).order < 70);
  assert.equal(emptySettled.cities.find((city) => city.id === emptyTarget.id).cooldownMonths, 1);
  assert.equal(emptySettled.cities.find((city) => city.id === 'city-001').cooldownMonths, 1);
  assert.ok([...otherCooldowns].every(([id, cooldown]) => emptySettled.cities.find((city) => city.id === id).cooldownMonths === cooldown));
  assert.equal(emptySettled.equipment.find((item) => item.id === capturedEquipment.id).ownerFactionId, emptyState.activeFactionId);
  assert.equal(new Set(emptySettled.equipment.map((item) => item.id)).size, 18);
  assert.deepEqual(validateStateInvariants(emptySettled), { valid: true, errors: [] });

  const fiveCity = createGame('modernized', 77);
  fiveCity.cities.find((city) => city.id === 'city-003').garrison = 0;
  fiveCity.cities.find((city) => city.id === 'city-003').defense = 40;
  const fiveCityResult = dispatchCommand(fiveCity, {
    type: 'dispatchExpedition',
    factionId: fiveCity.activeFactionId,
    sourceCityId: 'city-002',
    targetCityId: 'city-003',
    commanderId: 'officer-003',
    troops: 100,
    supplyFood: 10,
  });
  assert.equal(fiveCityResult.outcome, 'applied', fiveCityResult.reason);
  assert.equal(fiveCityResult.state.scenarioId, 'five-city');
  assert.ok(fiveCityResult.state.battle);
});

test('central-citadel attacker AI breaks a real gate, crosses the wall and captures the camp', () => {
  let state = makeBattle(78, { attackerIds: ['officer-001', 'officer-002', 'officer-003', 'officer-004'] });
  assert.equal(state.battle.mapTemplate, 'central-citadel');
  assert.ok(state.battle.units.filter((unit) => unit.factionId === state.battle.attackerFactionId)
    .every((unit) => unit.x === 0));
  const attackerFactionId = state.battle.attackerFactionId;
  let attackedGate = false;
  let brokeGate = false;
  let crossedWall = false;
  for (let guard = 0; state.battle && guard < 240; guard += 1) {
    const command = chooseBattleAiCommand(state, 'advanced');
    if (command.type === 'battleAttack' && command.defenderUnitId.startsWith('gate:')) attackedGate = true;
    const result = dispatchCommand(state, command);
    assert.equal(result.outcome, 'applied', `${command.type}: ${result.reason}`);
    state = result.state;
    if (state.battle) {
      brokeGate ||= state.battle.gates.some((gate) => gate.gateHp === 0);
      crossedWall ||= state.battle.units.some((unit) => unit.factionId === attackerFactionId && unit.x >= 4);
    }
  }
  assert.equal(attackedGate, true);
  assert.equal(brokeGate, true);
  assert.equal(crossedWall, true);
  assert.equal(state.battle, null);
  assert.equal(state.cities.find((city) => city.id === 'city-004').factionId, attackerFactionId);
});

test('4 calibrated attacks cover 600 and 1 troop samples, TTK, counterattack, morale and statuses', () => {
  const sixHundred = attackSample({ attackerTroops: 600 });
  const one = attackSample({ attackerTroops: 1 });
  assert.ok(sixHundred.damage >= 135 && sixHundred.damage <= 150, `600 troop damage was ${sixHundred.damage}`);
  assert.ok(one.damage >= 1 && one.damage <= 7, `1 troop damage was ${one.damage}`);
  assert.ok(sixHundred.preview.damageBounds.min <= sixHundred.damage && sixHundred.damage <= sixHundred.preview.damageBounds.max);
  assert.ok(one.preview.damageBounds.min <= one.damage && one.damage <= one.preview.damageBounds.max);

  const counterState = makeBattle(18);
  const counterUnits = configureAttack(counterState, 600, 1000);
  const defenderAfterExpectedHit = { ...counterUnits.defender, troops: counterUnits.defender.troops - sixHundred.damage };
  const counterPlan = computeNationalStrike(counterState, counterState.battle, defenderAfterExpectedHit, counterUnits.attacker, 1);
  assert.equal(sixHundred.counter, Math.max(1, Math.floor(counterPlan.rawDamage * 0.60)));

  let ttkState = makeBattle(81);
  configureAttack(ttkState, 600, 600);
  let turns = 0;
  while (ttkState.battle && turns < 10) {
    const attacker = ttkState.battle.units.find((unit) => unit.factionId === ttkState.battle.attackerFactionId);
    const defender = ttkState.battle.units.find((unit) => unit.factionId !== ttkState.battle.attackerFactionId);
    attacker.acted = false;
    ttkState.battle.activeFactionId = attacker.factionId;
    ttkState = act(ttkState, {
      type: 'battleAttack',
      attackerUnitId: attacker.id,
      defenderUnitId: defender.id,
    });
    turns += 1;
  }
  assert.ok(turns >= 4 && turns <= 6, `TTK was ${turns}`);

  const lowMorale = attackSample({ seed: 82, attackerMorale: 20 }).damage;
  const highMorale = attackSample({ seed: 82, attackerMorale: 100 }).damage;
  assert.ok(highMorale > lowMorale);
  const baseline = attackSample({ seed: 83 }).damage;
  const disruptedAttack = attackSample({ seed: 83, attackerEffects: ['disrupted'] }).damage;
  const ralliedAttack = attackSample({ seed: 83, attackerEffects: ['rallied'] }).damage;
  const disruptedDefense = attackSample({ seed: 83, defenderEffects: ['disrupted'] }).damage;
  const fortifiedDefense = attackSample({ seed: 83, defenderEffects: ['fortified'] }).damage;
  assert.ok(disruptedAttack < baseline);
  assert.ok(ralliedAttack > baseline);
  assert.ok(disruptedDefense > baseline);
  assert.ok(fortifiedDefense < baseline);
});

test('5 all nine tactics apply their real numeric effects through dispatchCommand', () => {
  assert.deepEqual(game().tactics.map((item) => item.id), ALL_TACTICS);
  assert.ok(nationalTacticChance(85, 65, 2, 1, 10, 12, 2) >= 10);

  const fireForest = successfulTactic('tactic-fire', { terrain: 'forest' });
  const fireForestTarget = fireForest.state.battle.units.find((unit) => unit.id === fireForest.targetId);
  assert.ok(fireForest.damage >= Math.floor(fireForest.targetBefore * 0.18));
  assert.ok(fireForest.damage <= Math.floor(fireForest.targetBefore * 0.35));
  assert.deepEqual(fireForestTarget.statusEffects.find((effect) => effect.kind === 'burning'), { kind: 'burning', remainingRounds: 2 });
  const fireWater = successfulTactic('tactic-fire', { terrain: 'water' });
  assert.ok(fireWater.damage >= Math.floor(fireWater.targetBefore * 0.04));
  assert.ok(fireWater.damage <= Math.floor(fireWater.targetBefore * 0.125));

  const floodWater = successfulTactic('tactic-flood', { terrain: 'water' });
  const floodTarget = floodWater.state.battle.units.find((unit) => unit.id === floodWater.targetId);
  assert.ok(floodWater.damage >= Math.floor(floodWater.targetBefore * 0.06));
  assert.ok(floodWater.damage <= Math.floor(floodWater.targetBefore * 0.22));
  assert.deepEqual(floodTarget.statusEffects.find((effect) => effect.kind === 'slowed'), { kind: 'slowed', remainingRounds: 2 });
  assert.deepEqual({ x: floodTarget.x, y: floodTarget.y }, { x: floodWater.positionBefore.x + 1, y: floodWater.positionBefore.y });
  const floodDry = successfulTactic('tactic-flood', { terrain: 'plain' });
  const floodDryTarget = floodDry.state.battle.units.find((unit) => unit.id === floodDry.targetId);
  assert.ok(floodDry.damage >= Math.floor(floodDry.targetBefore * 0.03));
  assert.ok(floodDry.damage <= Math.floor(floodDry.targetBefore * 0.11));
  assert.deepEqual(floodDryTarget.statusEffects.find((effect) => effect.kind === 'slowed'), { kind: 'slowed', remainingRounds: 2 });
  const blockedFlood = successfulTactic('tactic-flood', {
    terrain: 'water',
    setup: ({ state, target }) => {
      state.battle.tiles.find((tile) => tile.x === target.x + 1 && tile.y === target.y).terrain = 'wall';
    },
  });
  const blockedFloodTarget = blockedFlood.state.battle.units.find((unit) => unit.id === blockedFlood.targetId);
  assert.deepEqual({ x: blockedFloodTarget.x, y: blockedFloodTarget.y }, blockedFlood.positionBefore);

  const ambush = successfulTactic('tactic-ambush', { terrain: 'mountain' });
  const ambushTarget = ambush.state.battle.units.find((unit) => unit.id === ambush.targetId);
  assert.ok(ambush.damage >= Math.floor(ambush.targetBefore * 0.08));
  assert.ok(ambush.damage <= Math.floor(ambush.targetBefore * 0.25));
  assert.equal(ambushTarget.morale, ambush.moraleBefore - 10);
  const invalidAmbush = makeBattle(90);
  const invalidAmbushUnits = configureAttack(invalidAmbush);
  invalidAmbush.officers.find((item) => item.id === invalidAmbushUnits.attacker.officerId).tacticIds = ALL_TACTICS.slice();
  reject(invalidAmbush, {
    type: 'battleUseTactic',
    unitId: invalidAmbushUnits.attacker.id,
    targetUnitId: invalidAmbushUnits.defender.id,
    tacticId: 'tactic-ambush',
  }, 'invalid tactic terrain');

  const rockfall = successfulTactic('tactic-rockfall', { terrain: 'mountain' });
  assert.ok(rockfall.damage >= Math.floor(rockfall.targetBefore * 0.10));
  assert.ok(rockfall.damage <= Math.floor(rockfall.targetBefore * 0.28));
  const invalidRockfall = makeBattle(91);
  const invalidRockfallUnits = configureAttack(invalidRockfall);
  const invalidRockfallOfficer = invalidRockfall.officers.find((item) => item.id === invalidRockfallUnits.attacker.officerId);
  invalidRockfallOfficer.tacticIds = ALL_TACTICS.slice();
  invalidRockfallOfficer.baseAttributes.intellect = 100;
  reject(invalidRockfall, {
    type: 'battleUseTactic',
    unitId: invalidRockfallUnits.attacker.id,
    targetUnitId: invalidRockfallUnits.defender.id,
    tacticId: 'tactic-rockfall',
  }, 'invalid tactic terrain');

  const disrupt = successfulTactic('tactic-disrupt');
  const disruptTarget = disrupt.state.battle.units.find((unit) => unit.id === disrupt.targetId);
  assert.ok(disrupt.damage >= 0 && disrupt.damage <= Math.floor(disrupt.targetBefore * 0.05));
  assert.deepEqual(disruptTarget.statusEffects.find((effect) => effect.kind === 'disrupted'), { kind: 'disrupted', remainingRounds: 2 });

  const feint = successfulTactic('tactic-feint');
  const feintTarget = feint.state.battle.units.find((unit) => unit.id === feint.targetId);
  assert.equal(feint.damage, 0);
  assert.ok(feint.moraleBefore - feintTarget.morale >= 15 && feint.moraleBefore - feintTarget.morale <= 25);
  assert.deepEqual({ x: feintTarget.x, y: feintTarget.y }, { x: feint.positionBefore.x + 1, y: feint.positionBefore.y });

  const rally = successfulTactic('tactic-rally', { support: true });
  const rallyTarget = rally.state.battle.units.find((unit) => unit.id === rally.targetId);
  assert.equal(rally.damage, 0);
  assert.equal(rallyTarget.morale, Math.min(100, rally.moraleBefore + 15));
  assert.deepEqual(rallyTarget.statusEffects.find((effect) => effect.kind === 'rallied'), { kind: 'rallied', remainingRounds: 2 });

  const normalHeal = successfulTactic('tactic-heal', {
    support: true,
    targetTroops: 200,
    targetInitialTroops: 400,
  });
  const normalHealTarget = normalHeal.state.battle.units.find((unit) => unit.id === normalHeal.targetId);
  assert.equal(normalHeal.damage, 0);
  assert.equal(normalHealTarget.troops, 240);
  normalHeal.state.officers.find((item) => item.id === normalHealTarget.officerId).troopLimit = 2000;
  assert.ok(normalHealTarget.troops <= normalHealTarget.initialTroops);

  const aidState = game();
  const aid = aidState.equipment.find((item) => item.category === 'aid');
  const boostedHeal = successfulTactic('tactic-heal', {
    support: true,
    actorEquipment: [aid.id],
    targetTroops: 200,
    targetInitialTroops: 400,
  });
  const boostedHealTarget = boostedHeal.state.battle.units.find((unit) => unit.id === boostedHeal.targetId);
  assert.equal(boostedHealTarget.troops, 260);
  assert.ok(boostedHealTarget.troops - boostedHeal.targetBefore <= 80);

  let repaired;
  for (let seed = 1; seed <= 200 && !repaired; seed += 1) {
    const state = makeBattle(seed, { defenderIds: ['officer-011', 'officer-012'] });
    const actor = state.battle.units.find((unit) => unit.officerId === 'officer-011');
    const target = state.battle.units.find((unit) => unit.officerId === 'officer-012');
    const officer = state.officers.find((item) => item.id === actor.officerId);
    officer.tacticIds = ALL_TACTICS.slice();
    officer.baseAttributes.intellect = 100;
    officer.stamina = 100;
    actor.stamina = 100;
    actor.acted = false;
    const gate = state.battle.gates[0];
    gate.gateHp -= 20;
    state.battle.gateDefense = state.battle.gates.reduce((sum, item) => sum + item.gateHp, 0);
    actor.x = gate.x + 1;
    actor.y = gate.y;
    target.x = gate.x + 2;
    target.y = gate.y;
    state.battle.activeFactionId = actor.factionId;
    const beforeGate = gate.gateHp;
    const result = dispatchCommand(state, {
      type: 'battleUseTactic',
      unitId: actor.id,
      targetUnitId: target.id,
      tacticId: 'tactic-repair',
    });
    const resolution = result.eventLog.find((entry) => entry.type === 'event-tactic-resolve');
    if (result.outcome === 'applied' && resolution.success) repaired = { state: result.state, targetId: target.id, gate, beforeGate };
  }
  assert.ok(repaired);
  const repairedTarget = repaired.state.battle.units.find((unit) => unit.id === repaired.targetId);
  const repairedGate = repaired.state.battle.gates.find((item) => item.x === repaired.gate.x && item.y === repaired.gate.y);
  assert.deepEqual(repairedTarget.statusEffects.find((effect) => effect.kind === 'fortified'), { kind: 'fortified', remainingRounds: 2 });
  assert.equal(repairedGate.gateHp, repaired.beforeGate + 10);
  assert.equal(repaired.state.battle.gateDefense, repaired.state.battle.gates.reduce((sum, item) => sum + item.gateHp, 0));
});

test('6 duel matrix covers rejection, decline, locking, actions, retreat logs, ten-round outcomes and morale', () => {
  const invalid = makeBattle(100);
  const invalidUnits = configureAttack(invalid);
  invalid.officers.find((item) => item.id === invalidUnits.attacker.officerId).baseAttributes.martial = 100;
  invalid.officers.find((item) => item.id === invalidUnits.defender.officerId).baseAttributes.martial = 1;
  reject(invalid, {
    type: 'battleChallengeDuel',
    challengerUnitId: invalidUnits.attacker.id,
    challengedUnitId: invalidUnits.defender.id,
  }, 'invalid duel');

  const declinedBase = makeBattle(101, { defenderIds: ['officer-011', 'officer-012'] });
  const declinedUnits = configureAttack(declinedBase);
  declinedBase.battle.units.find((unit) => unit.officerId === 'officer-012').morale = 70;
  const beforeTroops = declinedBase.battle.units.map((unit) => [unit.id, unit.troops]);
  const beforeMorale = new Map(declinedBase.battle.units.filter((unit) => unit.factionId === declinedUnits.defender.factionId).map((unit) => [unit.id, unit.morale]));
  let declined = act(declinedBase, {
    type: 'battleChallengeDuel',
    challengerUnitId: declinedUnits.attacker.id,
    challengedUnitId: declinedUnits.defender.id,
  });
  declined = act(declined, { type: 'battleRespondDuel', response: 'decline' });
  assert.deepEqual(declined.battle.units.map((unit) => [unit.id, unit.troops]), beforeTroops);
  assert.ok(declined.battle.units.filter((unit) => unit.factionId === declinedUnits.defender.factionId).every((unit) => unit.morale === beforeMorale.get(unit.id) - 8));
  assert.ok(declined.battle.duelDeclinedFactions.includes(declinedUnits.defender.factionId));

  for (const action of ['steady', 'strike', 'guard', 'retreat']) {
    const state = startDuel(110 + action.length);
    reject(state, { type: 'duelAction', factionId: 'not-a-faction', action }, 'invalid duel faction');
    reject(state, { type: 'battleEndTurn' }, 'active duel');
    const cursor = state.prng.cursor;
    const result = dispatchCommand(state, {
      type: 'duelAction',
      factionId: state.battle.attackerFactionId,
      action,
    });
    assert.equal(result.outcome, 'applied', result.reason);
    assert.ok(result.state.prng.cursor >= cursor + 5);
    assert.ok(result.eventLog.some((entry) => entry.type === 'event-duel-action' && entry.action === action));
    assert.ok(result.state.battle.activeDuel.log.length >= 1);
  }

  let retreatLogged = false;
  for (let seed = 1; seed <= 300 && !retreatLogged; seed += 1) {
    const state = startDuel(seed);
    const result = dispatchCommand(state, {
      type: 'duelAction',
      factionId: state.battle.attackerFactionId,
      action: 'retreat',
    });
    retreatLogged = result.state.battle.activeDuel.log.some((entry) => entry.includes('退回'));
  }
  assert.equal(retreatLogged, true);

  let victory;
  for (let seed = 1; seed <= 200 && !victory; seed += 1) {
    const state = startDuel(seed);
    const duel = state.battle.activeDuel;
    const loserCandidates = [duel.challengerId, duel.defenderId];
    const troopsBefore = new Map(state.battle.units.map((unit) => [unit.id, unit.troops]));
    const moraleBefore = new Map(state.battle.units.map((unit) => [unit.id, unit.morale]));
    const cursor = state.prng.cursor;
    const result = dispatchCommand(state, {
      type: 'duelAction',
      factionId: state.battle.attackerFactionId,
      action: 'strike',
      skipToEnd: true,
    });
    const resolved = result.state.battle.activeDuel;
    assert.equal(resolved.status, 'resolved');
    assert.ok(resolved.round <= 10);
    assert.ok(resolved.log.length <= 10);
    assert.ok(result.state.prng.cursor >= cursor + resolved.log.length * 5);
    if (resolved.winnerUnitId) {
      const loserId = loserCandidates.find((id) => id !== resolved.winnerUnitId);
      const loser = result.state.battle.units.find((unit) => unit.id === loserId);
      const winner = result.state.battle.units.find((unit) => unit.id === resolved.winnerUnitId);
      const lossRatio = (troopsBefore.get(loserId) - loser.troops) / troopsBefore.get(loserId);
      assert.ok(lossRatio >= 0.25 && lossRatio <= 0.40);
      assert.equal(loser.morale, Math.max(0, moraleBefore.get(loserId) - 20));
      assert.equal(winner.morale, Math.min(100, moraleBefore.get(resolved.winnerUnitId) + 15));
      victory = result.state;
    }
  }
  assert.ok(victory);

  let draw;
  for (let seed = 1; seed <= 500 && !draw; seed += 1) {
    const state = startDuel(seed);
    const duel = state.battle.activeDuel;
    duel.round = 10;
    duel.challengerHp = 100;
    duel.defenderHp = 100;
    duel.challengerMartial = 50;
    duel.defenderMartial = 50;
    const troopsBefore = new Map(state.battle.units.map((unit) => [unit.id, unit.troops]));
    const moraleBefore = new Map(state.battle.units.map((unit) => [unit.id, unit.morale]));
    const result = dispatchCommand(state, {
      type: 'duelAction',
      factionId: state.battle.attackerFactionId,
      action: 'guard',
    });
    if (result.state.battle.activeDuel.winnerUnitId === null) {
      assert.ok(result.state.battle.units.every((unit) => unit.troops === troopsBefore.get(unit.id)));
      assert.ok(result.state.battle.units.every((unit) => unit.morale === Math.max(0, moraleBefore.get(unit.id) - 2)));
      draw = result.state;
    }
  }
  assert.ok(draw);
});

test('7 withdrawal limits, supply exhaustion, XP, level growth, captures and equipment loot settle completely', () => {
  for (const reason of ['round-limit', 'supply-empty']) {
    const state = makeBattle(reason === 'round-limit' ? 120 : 121);
    const attacker = state.battle.units.find((unit) => unit.factionId === state.battle.attackerFactionId);
    state.battle.activeFactionId = state.battle.defenderFactionId;
    state.battle.round = reason === 'round-limit' ? 30 : 1;
    state.battle.attackerSupply = reason === 'round-limit' ? 999 : 1;
    const before = attacker.troops;
    const result = dispatchCommand(state, { type: 'battleEndTurn' });
    assert.equal(result.outcome, 'applied', result.reason);
    assert.equal(result.state.battle, null);
    assert.equal(result.state.phase, 'strategic');
    assert.ok(result.state.officers.find((officer) => officer.id === attacker.officerId).troops <= before);
    assert.ok(result.eventLog.some((entry) => entry.type === 'event-battle-settlement'));
  }

  let state = game(122);
  const target = placeDefenders(state, ['officer-011']);
  target.order = 80;
  target.defense = 0;
  const defenderOfficer = state.officers.find((officer) => officer.id === 'officer-011');
  const looted = state.equipment.find((item) => item.ownerType === 'lost');
  looted.ownerType = 'officer';
  looted.ownerFactionId = defenderOfficer.factionId;
  looted.ownerCityId = target.id;
  looted.holderOfficerId = defenderOfficer.id;
  defenderOfficer.equipmentIds.push(looted.id);
  const vault = state.equipment.find((item) => item.ownerType === 'cityVault' && item.ownerFactionId !== state.activeFactionId);
  vault.ownerCityId = target.id;
  vault.ownerFactionId = defenderOfficer.factionId;
  for (const city of state.cities) {
    if (city.factionId === defenderOfficer.factionId && city.id !== target.id) city.factionId = 'faction-003';
  }
  state = act(state, {
    type: 'dispatchExpedition',
    factionId: state.activeFactionId,
    sourceCityId: 'city-001',
    targetCityId: target.id,
    commanderId: 'officer-001',
    officerIds: ['officer-001'],
    supplyFood: 100,
  });
  const { attacker, defender } = configureAttack(state, 600, 1);
  const advancingOfficer = state.officers.find((officer) => officer.id === attacker.officerId);
  advancingOfficer.experience = 199;
  advancingOfficer.level = 1;
  const oldAttributes = { ...advancingOfficer.baseAttributes };
  const oldTroopLimit = advancingOfficer.troopLimit;
  const oldOrder = state.cities.find((city) => city.id === target.id).order;
  const attack = dispatchCommand(state, {
    type: 'battleAttack',
    attackerUnitId: attacker.id,
    defenderUnitId: defender.id,
  });
  assert.equal(attack.outcome, 'applied', attack.reason);
  assert.equal(attack.state.battle, null);
  const settlement = attack.eventLog.find((entry) => entry.type === 'event-battle-settlement');
  const expectedExperience = applyExperienceGain(199, 1, Math.floor(attacker.damageDealt / 4) + 40, [100, 200, 350, 500], oldAttributes.martial);
  const advanced = attack.state.officers.find((officer) => officer.id === advancingOfficer.id);
  assert.equal(advanced.experience, expectedExperience.experience);
  assert.equal(advanced.level, 2);
  assert.equal(advanced.baseAttributes.command, oldAttributes.command + 1);
  assert.equal(advanced.baseAttributes.martial, oldAttributes.martial + 1);
  assert.equal(advanced.baseAttributes.charisma, oldAttributes.charisma + 1);
  assert.equal(advanced.troopLimit, officerCarryCap(advanced));
  assert.notEqual(advanced.troopLimit, oldTroopLimit);
  assert.equal(attack.state.awards.filter((key) => key.includes(advanced.id)).length, 1);
  assert.equal(settlement.attackerWon, true);

  const captured = attack.state.officers.find((officer) => officer.id === defenderOfficer.id);
  assert.equal(captured.status, 'captured');
  assert.equal(captured.captorFactionId, attack.state.activeFactionId);
  const lootedAfter = attack.state.equipment.find((item) => item.id === looted.id);
  assert.equal(lootedAfter.ownerType, 'cityVault');
  assert.equal(lootedAfter.ownerFactionId, attack.state.activeFactionId);
  assert.equal(lootedAfter.ownerCityId, target.id);
  assert.ok(attack.eventLog.some((entry) => entry.type === 'event-equipment-looted' && entry.equipmentId === looted.id));
  assert.equal(attack.state.equipment.find((item) => item.id === vault.id).ownerFactionId, attack.state.activeFactionId);
  assert.equal(new Set(attack.state.equipment.map((item) => item.id)).size, 18);
  assert.ok(attack.state.cities.find((city) => city.id === target.id).order < oldOrder);
  assert.equal(attack.state.cities.find((city) => city.id === target.id).cooldownMonths, 1);
  assert.deepEqual(validateStateInvariants(attack.state), { valid: true, errors: [] });
});

test('8 invariant checks and three identical seeded replays remain byte deterministic', () => {
  const replay = (seed) => {
    let state = game(seed);
    assert.deepEqual(validateStateInvariants(state), { valid: true, errors: [] });
    state.cities.find((city) => city.id === 'city-004').garrison = 0;
    state.cities.find((city) => city.id === 'city-004').defense = 0;
    state = act(state, {
      type: 'dispatchExpedition',
      factionId: state.activeFactionId,
      sourceCityId: 'city-001',
      targetCityId: 'city-004',
      commanderId: 'officer-001',
      officerIds: ['officer-001', 'officer-002'],
      troops: 300,
      supplyFood: 40,
    });
    assert.deepEqual(validateStateInvariants(state), { valid: true, errors: [] });
    state.factions.find((faction) => faction.id === state.activeFactionId).commandsRemaining = Math.min(
      state.factions.find((faction) => faction.id === state.activeFactionId).commandsRemaining,
      8,
    );
    return JSON.stringify(state);
  };
  const bytes = [replay(144), replay(144), replay(144)];
  assert.equal(bytes[1], bytes[0]);
  assert.equal(bytes[2], bytes[0]);

  const strategic = game(8);
  const loaded = loadSave(serializeSave(strategic));
  assert.equal(loaded.economyModel, 'seasonal-v2');
  assert.equal(loaded.contentRevision, 'v2.0-b');
  assert.deepEqual(validateStateInvariants(loaded), { valid: true, errors: [] });
});
