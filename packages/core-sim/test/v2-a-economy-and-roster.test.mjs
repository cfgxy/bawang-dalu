import assert from 'node:assert/strict';
import test from 'node:test';
import {
  commandQuotaForCityCount,
  createGame,
  dispatchCommand,
  loadSave,
  marketFoodPrices,
  monthlyCityConsumption,
  officerCarryCap,
  rollOverMonth,
  seasonalFoodIncome,
  seasonalGoldIncome,
  serializeSave,
  stateDigest,
  validateStateInvariants,
} from '../dist/index.js';

const national = (seed = 7, playerFactionId) => createGame('modernized', seed, {
  scenarioId: 'national-campaign',
  ...(playerFactionId ? { playerFactionId } : {}),
});

function ownCity(state, factionId = state.activeFactionId) {
  return state.cities.find((city) => city.factionId === factionId);
}

function giveCommands(state, count = 99) {
  state.factions.find((faction) => faction.id === state.activeFactionId).commandsRemaining = count;
  return state;
}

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

function longestCommonSubstring(left, right) {
  let longest = 0;
  let previous = new Uint16Array(right.length + 1);
  for (let i = 1; i <= left.length; i += 1) {
    const current = new Uint16Array(right.length + 1);
    for (let j = 1; j <= right.length; j += 1) {
      if (left[i - 1] === right[j - 1]) {
        current[j] = previous[j - 1] + 1;
        longest = Math.max(longest, current[j]);
      }
    }
    previous = current;
  }
  return longest;
}

test('1 seasonal settlement across 24 and 60 peaceful months, development, harvest and starvation gates', () => {
  for (const months of [24, 60]) {
    let state = giveCommands(national(13));
    const developedCityId = ownCity(state).id;
    const workerId = ownCity(state).stationedOfficers[0];
    state = act(state, {
      type: 'developFarm',
      factionId: state.activeFactionId,
      cityId: developedCityId,
      officerId: workerId,
    });
    state = act(state, {
      type: 'developCommerce',
      factionId: state.activeFactionId,
      cityId: developedCityId,
      officerId: workerId,
    });

    const initialGold = state.cities.reduce((sum, city) => sum + city.gold, 0);
    const initialFood = state.cities.reduce((sum, city) => sum + city.food, 0);
    const initialPopulation = new Map(state.cities.map((city) => [city.id, city.population]));
    const harvests = [];
    const shortages = [];
    for (let index = 0; index < months; index += 1) {
      const events = rollOverMonth(state);
      harvests.push(...events.filter((entry) => entry.type === 'event-seasonal-harvest'));
      shortages.push(...events.filter((entry) => entry.type === 'event-food-shortage'));
      assert.ok(state.cities.every((city) => city.food >= 0 && city.starving === false));
      assert.deepEqual(validateStateInvariants(state), { valid: true, errors: [] });
    }

    assert.equal(shortages.length, 0);
    assert.deepEqual(new Set(harvests.map((entry) => `${entry.kind}:${entry.month}`)), new Set(['gold:3', 'food:9']));
    assert.equal(harvests.filter((entry) => entry.kind === 'gold').length, months / 12);
    assert.equal(harvests.filter((entry) => entry.kind === 'food').length, months / 12);
    assert.ok(state.cities.reduce((sum, city) => sum + city.gold, 0) > initialGold);
    assert.ok(state.cities.reduce((sum, city) => sum + city.food, 0) > initialFood);
    assert.ok(state.cities.every((city) => city.population > initialPopulation.get(city.id)));
  }

  const starving = giveCommands(national());
  const city = ownCity(starving);
  city.food = 0;
  city.starving = true;
  reject(starving, {
    type: 'levyTroops',
    factionId: starving.activeFactionId,
    cityId: city.id,
    amount: 10,
  }, 'city starving');
  reject(starving, {
    type: 'dispatchExpedition',
    factionId: starving.activeFactionId,
    sourceCityId: city.id,
    targetCityId: 'city-004',
    commanderId: city.stationedOfficers[0],
  }, 'starving or city cooldown');
  assert.ok(seasonalFoodIncome(city.population, city.farm, city.order) > 0);
  assert.ok(seasonalGoldIncome(city.population, city.commerce, city.order) > 0);
});

test('2 command quota thresholds are 3/4/5/7/8 and occupation does not grant commands mid-month', () => {
  assert.deepEqual(
    [3, 4, 5, 6, 9].map(commandQuotaForCityCount),
    [3, 4, 5, 7, 8],
  );

  let state = national(19);
  const faction = state.factions.find((item) => item.id === state.activeFactionId);
  const initialCityCount = state.cities.filter((city) => city.factionId === faction.id).length;
  faction.commandsRemaining = 3;
  const target = state.cities.find((city) => city.id === 'city-004');
  target.garrison = 0;
  target.defense = 0;
  const result = dispatchCommand(state, {
    type: 'dispatchExpedition',
    factionId: state.activeFactionId,
    sourceCityId: 'city-001',
    targetCityId: target.id,
    commanderId: 'officer-001',
    officerIds: ['officer-001'],
    supplyFood: 20,
  });
  assert.equal(result.outcome, 'applied', result.reason);
  state = result.state;
  assert.equal(state.cities.filter((city) => city.factionId === faction.id).length, initialCityCount + 1);
  assert.equal(state.factions.find((item) => item.id === faction.id).commandsRemaining, 2);
});

test('3 trade spread, seasonal prices, monthly limit, yearly reset, reserve and resource caps', () => {
  let state = giveCommands(national());
  const cityId = ownCity(state).id;
  const city = state.cities.find((item) => item.id === cityId);
  const prices = marketFoodPrices(state.month, city.order, city.commerce);
  const startGold = city.gold;
  const startFood = city.food;

  state = act(state, {
    type: 'tradeFood',
    factionId: state.activeFactionId,
    cityId,
    amount: 10,
    direction: 'buy',
  });
  state = act(state, {
    type: 'tradeFood',
    factionId: state.activeFactionId,
    cityId,
    amount: 10,
    direction: 'sell',
  });
  const roundTrip = state.cities.find((item) => item.id === cityId);
  assert.equal(roundTrip.food, startFood);
  assert.ok(startGold - roundTrip.gold >= 3);
  assert.equal(prices.buyPrice - prices.sellPrice, 3);

  const annualPrices = Array.from({ length: 12 }, (_, month) => marketFoodPrices(month, city.order, city.commerce).cityPrice);
  assert.ok(new Set(annualPrices).size >= 6);
  assert.ok(annualPrices[4] > annualPrices[9]);

  state = giveCommands(national(8));
  const limited = ownCity(state);
  limited.gold = 999_999;
  const limit = Math.floor(limited.population / 100);
  state = act(state, {
    type: 'tradeFood',
    factionId: state.activeFactionId,
    cityId: limited.id,
    amount: limit,
    direction: 'buy',
  });
  reject(state, {
    type: 'tradeFood',
    factionId: state.activeFactionId,
    cityId: limited.id,
    amount: 10,
    direction: 'buy',
  }, 'monthly market limit');
  state.year += 1;
  state.factions.find((item) => item.id === state.activeFactionId).commandsRemaining = 99;
  state = act(state, {
    type: 'tradeFood',
    factionId: state.activeFactionId,
    cityId: limited.id,
    amount: 10,
    direction: 'buy',
  });

  const reserveState = giveCommands(national(9));
  const reserveCity = ownCity(reserveState);
  const monthlyUse = monthlyCityConsumption(reserveState, reserveCity);
  reserveCity.food = monthlyUse * 2 + 10;
  const soldToReserve = act(reserveState, {
    type: 'tradeFood',
    factionId: reserveState.activeFactionId,
    cityId: reserveCity.id,
    amount: 10,
    direction: 'sell',
  });
  assert.equal(soldToReserve.cities.find((item) => item.id === reserveCity.id).food, monthlyUse * 2);
  reject(soldToReserve, {
    type: 'tradeFood',
    factionId: soldToReserve.activeFactionId,
    cityId: reserveCity.id,
    amount: 10,
    direction: 'sell',
  }, 'invalid market trade');

  const foodCapState = giveCommands(national(10));
  const foodCapCity = ownCity(foodCapState);
  foodCapCity.food = 999_995;
  foodCapCity.gold = 999_999;
  const foodCapped = act(foodCapState, {
    type: 'tradeFood',
    factionId: foodCapState.activeFactionId,
    cityId: foodCapCity.id,
    amount: 10,
    direction: 'buy',
  });
  assert.equal(foodCapped.cities.find((item) => item.id === foodCapCity.id).food, 999_999);

  const goldCapState = giveCommands(national(11));
  const goldCapCity = ownCity(goldCapState);
  goldCapCity.gold = 999_998;
  goldCapCity.food = 999_999;
  const goldCapped = act(goldCapState, {
    type: 'tradeFood',
    factionId: goldCapState.activeFactionId,
    cityId: goldCapCity.id,
    amount: 10,
    direction: 'sell',
  });
  assert.equal(goldCapped.cities.find((item) => item.id === goldCapCity.id).gold, 999_999);
});

test('4 officer attributes scale domestic work, spend 15 stamina, recover monthly and delegation sorts order', () => {
  const commands = [
    ['developFarm', 'farm', 'politics'],
    ['developCommerce', 'commerce', 'politics'],
    ['pacifyCity', 'order', 'charisma'],
    ['buildDefense', 'defense', 'command'],
  ];
  for (const [type, field, attribute] of commands) {
    const run = (value) => {
      const state = giveCommands(national(14));
      const city = ownCity(state);
      const officer = state.officers.find((item) => item.id === city.stationedOfficers[0]);
      city.farm = 10;
      city.commerce = 10;
      city.order = 10;
      city.defense = 0;
      city.gold = 999_999;
      city.food = 999_999;
      officer.baseAttributes[attribute] = value;
      const before = city[field];
      const next = act(state, {
        type,
        factionId: state.activeFactionId,
        cityId: city.id,
        officerId: officer.id,
      });
      const updated = next.cities.find((item) => item.id === city.id);
      assert.equal(next.officers.find((item) => item.id === officer.id).stamina, 85);
      return updated[field] - before;
    };
    assert.ok(run(100) > run(1), `${type} must scale with ${attribute}`);
  }

  let state = giveCommands(national(15));
  const city = ownCity(state);
  const officerId = city.stationedOfficers[0];
  for (const type of ['developFarm', 'developCommerce', 'pacifyCity', 'buildDefense']) {
    state = act(state, {
      type,
      factionId: state.activeFactionId,
      cityId: city.id,
      officerId,
    });
  }
  assert.equal(state.officers.find((item) => item.id === officerId).stamina, 40);
  rollOverMonth(state);
  assert.equal(state.officers.find((item) => item.id === officerId).stamina, 62);

  state = giveCommands(national(16));
  const delegated = ownCity(state);
  delegated.farm = 90;
  delegated.commerce = 80;
  delegated.defense = 70;
  delegated.order = 10;
  delegated.gold = 999_999;
  delegated.food = 999_999;
  state = act(state, {
    type: 'setDelegation',
    factionId: state.activeFactionId,
    cityId: delegated.id,
    policy: 'balanced',
  });
  const result = dispatchCommand(state, { type: 'endFactionTurn', factionId: state.activeFactionId });
  assert.equal(result.outcome, 'applied', result.reason);
  assert.ok(result.eventLog.some((entry) => entry.type === 'event-delegation-executed' && entry.command === 'pacifyCity'));
});

test('5 levy, assignment, BFS officer movement and multi-hop food and gold transport enforce all limits', () => {
  let state = giveCommands(national(20));
  const city = state.cities.find((item) => item.id === 'city-001');
  const officer = state.officers.find((item) => item.id === 'officer-001');
  const initialTotal = city.garrison + officer.troops;
  state = act(state, {
    type: 'levyTroops',
    factionId: state.activeFactionId,
    cityId: city.id,
    amount: 100,
  });
  state = act(state, {
    type: 'assignTroops',
    factionId: state.activeFactionId,
    cityId: city.id,
    officerId: officer.id,
    delta: 100,
  });
  const assignedCity = state.cities.find((item) => item.id === city.id);
  const assignedOfficer = state.officers.find((item) => item.id === officer.id);
  assert.equal(assignedCity.garrison + assignedOfficer.troops, initialTotal + 100);
  assert.ok(assignedOfficer.troops <= officerCarryCap(assignedOfficer));

  assignedCity.food = 0;
  reject(state, {
    type: 'assignTroops',
    factionId: state.activeFactionId,
    cityId: city.id,
    officerId: officer.id,
    delta: 10,
  }, 'insufficient food for troop assignment');
  reject(state, {
    type: 'assignTroops',
    factionId: state.activeFactionId,
    cityId: city.id,
    officerId: officer.id,
    delta: -10,
  }, 'insufficient food for troop assignment');

  assignedCity.food = 999_999;
  assignedCity.garrison = 10_000;
  reject(state, {
    type: 'assignTroops',
    factionId: state.activeFactionId,
    cityId: city.id,
    officerId: officer.id,
    delta: -10,
  }, 'invalid troop return');

  const carriedState = giveCommands(national(21));
  const carriedOfficer = carriedState.officers.find((item) => item.id === 'officer-001');
  const carriedFood = carriedState.cities.find((item) => item.id === 'city-001').food;
  const carried = act(carriedState, {
    type: 'moveOfficer',
    factionId: carriedState.activeFactionId,
    officerId: carriedOfficer.id,
    toCityId: 'city-003',
    withTroops: true,
  });
  assert.equal(carried.officers.find((item) => item.id === carriedOfficer.id).cityId, 'city-003');
  assert.ok(carried.officers.find((item) => item.id === carriedOfficer.id).troops > 0);
  assert.ok(carried.cities.find((item) => item.id === 'city-001').food < carriedFood);
  assert.equal(carried.events.at(-1).distance, 2);

  const lightState = giveCommands(national(22));
  const lightOfficer = lightState.officers.find((item) => item.id === 'officer-001');
  const lightTroops = lightOfficer.troops;
  const light = act(lightState, {
    type: 'moveOfficer',
    factionId: lightState.activeFactionId,
    officerId: lightOfficer.id,
    toCityId: 'city-003',
    withTroops: false,
  });
  assert.equal(light.officers.find((item) => item.id === lightOfficer.id).troops, 0);
  assert.equal(light.cities.find((item) => item.id === 'city-001').garrison, 1200 + lightTroops);

  const blockedMove = giveCommands(national(23));
  blockedMove.cities.find((item) => item.id === 'city-001').garrison = 10_000;
  reject(blockedMove, {
    type: 'moveOfficer',
    factionId: blockedMove.activeFactionId,
    officerId: 'officer-001',
    toCityId: 'city-003',
    withTroops: false,
  }, 'insufficient movement food');

  for (const resource of ['food', 'gold']) {
    const transportState = giveCommands(national(resource === 'food' ? 24 : 25));
    const source = transportState.cities.find((item) => item.id === 'city-001');
    const target = transportState.cities.find((item) => item.id === 'city-003');
    const sourceBefore = source[resource];
    const targetBefore = target[resource];
    const transported = act(transportState, {
      type: 'transportSupply',
      factionId: transportState.activeFactionId,
      fromCityId: source.id,
      toCityId: target.id,
      amount: 100,
      resource,
    });
    const sourceAfter = transported.cities.find((item) => item.id === source.id)[resource];
    const targetAfter = transported.cities.find((item) => item.id === target.id)[resource];
    assert.equal(sourceAfter, sourceBefore - 100);
    assert.ok(targetAfter > targetBefore && targetAfter < targetBefore + 100);
    assert.equal(transported.events.at(-1).loss, targetBefore + 100 - targetAfter);
    assert.ok(transported.events.at(-1).loss >= 1 && transported.events.at(-1).loss <= 25);
  }
});

test('6 officer-061 discovery, failed and successful recruitment, reward, assignment, movement and expedition chain', () => {
  let failed = giveCommands(national(1, 'faction-004'));
  const failedCity = failed.cities.find((item) => item.id === 'city-013');
  const failedSearcher = failedCity.stationedOfficers[0];
  failed = act(failed, {
    type: 'searchCity',
    factionId: failed.activeFactionId,
    cityId: failedCity.id,
    officerId: failedSearcher,
  });
  const beforeFailure = failed.cities.find((item) => item.id === failedCity.id);
  const goldBeforeFailure = beforeFailure.gold;
  const foodBeforeFailure = beforeFailure.food;
  const commandsBeforeFailure = failed.factions.find((item) => item.id === failed.activeFactionId).commandsRemaining;
  const failedRecruitment = dispatchCommand(failed, {
    type: 'recruitOfficer',
    factionId: failed.activeFactionId,
    cityId: failedCity.id,
    officerId: 'officer-061',
  });
  assert.equal(failedRecruitment.outcome, 'applied');
  assert.ok(failedRecruitment.eventLog.some((entry) => entry.type === 'event-legal-attempt-failed'));
  assert.equal(failedRecruitment.state.cities.find((item) => item.id === failedCity.id).gold, goldBeforeFailure - 30);
  assert.equal(failedRecruitment.state.cities.find((item) => item.id === failedCity.id).food, foodBeforeFailure - 10);
  assert.equal(failedRecruitment.state.factions.find((item) => item.id === failed.activeFactionId).commandsRemaining, commandsBeforeFailure - 1);

  const noRecruiter = giveCommands(national(2, 'faction-004'));
  const noRecruiterCity = noRecruiter.cities.find((item) => item.id === 'city-013');
  noRecruiter.officers.find((item) => item.id === 'officer-061').discovered = true;
  for (const officerId of noRecruiterCity.stationedOfficers) {
    noRecruiter.officers.find((item) => item.id === officerId).cityId = null;
  }
  noRecruiterCity.stationedOfficers = [];
  reject(noRecruiter, {
    type: 'recruitOfficer',
    factionId: noRecruiter.activeFactionId,
    cityId: noRecruiterCity.id,
    officerId: 'officer-061',
  }, 'no stationed recruiter');

  let state = giveCommands(national(6, 'faction-004'));
  const city = state.cities.find((item) => item.id === 'city-013');
  const candidate = state.officers.find((item) => item.id === 'officer-061');
  assert.equal(candidate.discoveryCityId, city.id);
  state = act(state, {
    type: 'searchCity',
    factionId: state.activeFactionId,
    cityId: city.id,
    officerId: city.stationedOfficers[0],
  });
  assert.equal(state.officers.find((item) => item.id === candidate.id).discovered, true);
  state = act(state, {
    type: 'recruitOfficer',
    factionId: state.activeFactionId,
    cityId: city.id,
    officerId: candidate.id,
  });
  const recruited = state.officers.find((item) => item.id === candidate.id);
  assert.equal(recruited.status, 'stationed');
  assert.equal(recruited.cityId, city.id);

  recruited.loyalty = 40;
  recruited.shakenMonths = 2;
  const loyaltyBefore = recruited.loyalty;
  state = act(state, {
    type: 'rewardOfficer',
    factionId: state.activeFactionId,
    officerId: recruited.id,
    reward: 'gold',
    amount: 50,
  });
  assert.ok(state.officers.find((item) => item.id === recruited.id).loyalty > loyaltyBefore);
  assert.equal(state.officers.find((item) => item.id === recruited.id).shakenMonths, 0);

  state = act(state, {
    type: 'assignTroops',
    factionId: state.activeFactionId,
    cityId: city.id,
    officerId: recruited.id,
    delta: 100,
  });
  state = act(state, {
    type: 'moveOfficer',
    factionId: state.activeFactionId,
    officerId: recruited.id,
    toCityId: 'city-014',
    withTroops: true,
  });
  state = act(state, {
    type: 'dispatchExpedition',
    factionId: state.activeFactionId,
    sourceCityId: 'city-014',
    targetCityId: 'city-012',
    commanderId: recruited.id,
    officerIds: [recruited.id],
    supplyFood: 20,
  });
  assert.equal(state.phase, 'battle');
  assert.equal(state.battle.units.find((unit) => unit.officerId === recruited.id).troops, 100);
  state.factions.find((item) => item.id === state.activeFactionId).commandsRemaining = 3;
  assert.deepEqual(validateStateInvariants(state), { valid: true, errors: [] });
});

test('7 all 18 equipment records have unique ownership and enforce discovery and transfer boundaries', () => {
  const state = giveCommands(national(30));
  assert.equal(state.equipment.length, 18);
  assert.equal(new Set(state.equipment.map((item) => item.id)).size, 18);
  assert.deepEqual(
    Object.fromEntries(['officer', 'cityVault', 'lost'].map((kind) => [kind, state.equipment.filter((item) => item.ownerType === kind).length])),
    { officer: 5, cityVault: 4, lost: 9 },
  );

  const recipient = state.officers.find((item) => item.id === 'officer-002');
  const lost = state.equipment.find((item) => item.ownerType === 'lost');
  reject(state, {
    type: 'transferEquipment',
    factionId: state.activeFactionId,
    equipmentId: lost.id,
    officerId: recipient.id,
  }, 'invalid equipment transfer');

  const rivalOfficer = state.officers.find((item) => item.id === 'officer-011');
  const owned = state.equipment.find((item) => item.ownerFactionId === state.activeFactionId && item.ownerType === 'cityVault');
  reject(state, {
    type: 'transferEquipment',
    factionId: state.activeFactionId,
    equipmentId: owned.id,
    officerId: rivalOfficer.id,
  }, 'invalid equipment transfer');

  const otherCityVault = state.equipment.find((item) => item.ownerType === 'cityVault' && item.ownerCityId === 'city-002');
  reject(state, {
    type: 'transferEquipment',
    factionId: state.activeFactionId,
    equipmentId: otherCityVault.id,
    officerId: recipient.id,
  }, 'invalid equipment transfer');

  let discoveredState = giveCommands(national(31));
  const searchCity = discoveredState.cities.find((item) => item.id === 'city-001');
  for (const officer of discoveredState.officers) {
    if (officer.discoveryCityId === searchCity.id) officer.discovered = true;
  }
  const discoverable = discoveredState.equipment.find((item) => item.ownerType === 'lost' && item.discoveryCityId === searchCity.id);
  discoveredState = act(discoveredState, {
    type: 'searchCity',
    factionId: discoveredState.activeFactionId,
    cityId: searchCity.id,
    officerId: searchCity.stationedOfficers[1],
  });
  const found = discoveredState.equipment.find((item) => item.id === discoverable.id);
  assert.equal(found.ownerType, 'cityVault');
  assert.equal(found.ownerFactionId, discoveredState.activeFactionId);
  assert.equal(found.ownerCityId, searchCity.id);
  discoveredState = act(discoveredState, {
    type: 'transferEquipment',
    factionId: discoveredState.activeFactionId,
    equipmentId: found.id,
    officerId: searchCity.stationedOfficers[1],
  });
  assert.equal(discoveredState.equipment.find((item) => item.id === found.id).ownerType, 'officer');
  assert.equal(discoveredState.equipment.find((item) => item.id === found.id).holderOfficerId, searchCity.stationedOfficers[1]);
  assert.equal(new Set(discoveredState.equipment.map((item) => item.id)).size, 18);
});

test('8 real v1 save migration fills missing fields, continues 20 legal commands across a month and resaves deterministically', () => {
  const original = national(40);
  const envelope = JSON.parse(serializeSave(original));
  envelope.saveVersion = 1;
  delete envelope.economyModel;
  delete envelope.contentRevision;
  delete envelope.state.economyModel;
  delete envelope.state.contentRevision;
  for (const city of envelope.state.cities) {
    delete city.order;
    delete city.cityMultiplier;
    delete city.starving;
    delete city.cooldownMonths;
  }
  for (const officer of envelope.state.officers) {
    delete officer.morale;
    delete officer.compatibility;
    delete officer.nativePlace;
    delete officer.sourceRef;
    delete officer.discovered;
    delete officer.discoveryCityId;
    delete officer.availableFromYear;
    delete officer.shakenMonths;
  }
  for (const equipment of envelope.state.equipment) {
    delete equipment.ownerType;
    delete equipment.ownerFactionId;
    delete equipment.ownerCityId;
    delete equipment.discoveryCityId;
  }
  envelope.stateDigest = stateDigest(envelope.state);

  let state = loadSave(JSON.stringify(envelope));
  assert.equal(state.economyModel, 'seasonal-v2');
  assert.equal(state.contentRevision, 'v2.0-b');
  assert.ok(state.events.some((entry) => entry.type === 'event-save-migrated' && entry.warnings.length > 0));
  assert.ok(state.cities.every((city) => Number.isInteger(city.order) && Number.isInteger(city.cooldownMonths)));
  assert.ok(state.officers.every((officer) => typeof officer.sourceRef === 'string' && Number.isInteger(officer.availableFromYear)));

  for (let index = 0; index < 20; index += 1) {
    if (index === 10) rollOverMonth(state);
    giveCommands(state);
    const city = ownCity(state);
    city.gold = 999_999;
    state = act(state, {
      type: 'tradeFood',
      factionId: state.activeFactionId,
      cityId: city.id,
      amount: 10,
      direction: 'buy',
    });
  }
  state.factions.find((item) => item.id === state.activeFactionId).commandsRemaining = commandQuotaForCityCount(
    state.cities.filter((city) => city.factionId === state.activeFactionId).length,
  );
  assert.deepEqual(validateStateInvariants(state), { valid: true, errors: [] });
  const bytes1 = serializeSave(state);
  const bytes2 = serializeSave(loadSave(bytes1));
  const bytes3 = serializeSave(loadSave(bytes2));
  assert.equal(JSON.parse(bytes1).saveVersion, 2);
  assert.equal(bytes2, bytes1);
  assert.equal(bytes3, bytes1);
});

test('9 roster strictly audits 96 officers, biographies, sources, troop types, discovery years and forbidden text', () => {
  const state = national();
  assert.equal(state.officers.length, 96);
  assert.equal(new Set(state.officers.map((item) => item.id)).size, 96);
  assert.equal(new Set(state.officers.map((item) => item.name)).size, 96);
  assert.ok(state.officers.every((item) => item.bio.length >= 70 && item.bio.length <= 120));
  const cjkExtension = new RegExp('[\\u{3400}-\\u{4dbf}]', 'u');
  assert.ok(state.officers.every((item) => !cjkExtension.test(item.bio)));
  assert.ok(state.officers.every((item) => !/第\d+条|建安\d{3}|籍贯|未知/u.test(item.bio)));
  assert.ok(state.officers.every((item) => item.compatibility >= 0 && item.compatibility <= 100));
  assert.ok(new Set(state.officers.map((item) => item.sourceRef)).size >= 25);

  const troopCounts = Object.fromEntries(['guard', 'mobile', 'archer', 'naval'].map((kind) => [
    kind,
    state.officers.filter((item) => item.troopType === kind).length,
  ]));
  assert.ok(Object.values(troopCounts).every((count) => count > 0));
  assert.ok(troopCounts.archer >= 6);

  const lateOfficers = state.officers.filter((item) => Number(item.id.slice(-3)) >= 61);
  assert.equal(lateOfficers.length, 36);
  assert.ok(lateOfficers.every((item) => state.cities.some((city) => city.id === item.discoveryCityId)));
  assert.ok(lateOfficers.every((item) => item.availableFromYear >= 200 && item.availableFromYear <= 201));

  let longest = 0;
  for (let left = 0; left < state.officers.length; left += 1) {
    for (let right = left + 1; right < state.officers.length; right += 1) {
      longest = Math.max(longest, longestCommonSubstring(state.officers[left].bio, state.officers[right].bio));
    }
  }
  assert.ok(longest < 18, `longest repeated biography fragment was ${longest}`);

  const forbidden = new RegExp([
    ['霸', '王'].join(''),
    ['nam', 'co'].join(''),
    ['占', '位'].join(''),
  ].join('|'), 'iu');
  const kana = new RegExp('[\\u{3040}-\\u{30ff}]', 'u');
  const allText = JSON.stringify(state);
  assert.equal(forbidden.test(allText), false);
  assert.equal(kana.test(allText), false);
});
