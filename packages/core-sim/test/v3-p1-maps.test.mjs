import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, createV3CityBattleMap, computeReachableTiles, previewCommand, dispatchCommand } from '../dist/index.js';

const ids = Array.from({ length: 24 }, (_, index) => `city-${String(index + 1).padStart(3, '0')}`);
const key = (x, y) => `${x},${y}`;
const tileAt = (map, x, y) => map.tiles.find((tile) => tile.x === x && tile.y === y);
function hasThreeFuelRun(map) {
  const fuel = new Set(map.tiles.filter((tile) => tile.fuel >= 2).map((tile) => key(tile.x, tile.y)));
  return [...fuel].some((id) => {
    const [x,y] = id.split(',').map(Number);
    return fuel.has(key(x+1,y)) && fuel.has(key(x+2,y)) || fuel.has(key(x,y+1)) && fuel.has(key(x,y+2));
  });
}

function signature(map, flipX, flipY) {
  return map.tiles.map((tile) => {
    const x = flipX ? 8 - tile.x : tile.x;
    const y = flipY ? 6 - tile.y : tile.y;
    return [x, y, tile.terrain, tile.fuel, tile.structure, tile.hasWarehouse ? 1 : 0].join(':');
  }).sort().join('|');
}

function canReachBreach(map, start, troopType) {
  const costs = {
    mobile: { plain:1, water:3, mountain:3, forest:2, wall:Infinity, gate:1, camp:1 },
    guard: { plain:1, water:3, mountain:2, forest:2, wall:Infinity, gate:1, camp:1 },
    archer: { plain:1, water:3, mountain:2, forest:2, wall:Infinity, gate:1, camp:1 },
    naval: { plain:2, water:1, mountain:3, forest:3, wall:Infinity, gate:2, camp:2 },
  }[troopType];
  const tiles = new Map(map.tiles.map((tile) => [key(tile.x,tile.y), tile]));
  const gates = map.gates.map((gate) => key(gate.x, gate.y));
  const distances = new Map([[key(start.x,start.y),0]]); const queue = [{ point:start, cost:0 }];
  while (queue.length) {
    queue.sort((a,b) => a.cost-b.cost);
    const { point, cost } = queue.shift();
    if (cost !== distances.get(key(point.x,point.y))) continue;
    if (gates.some((gate) => { const [x,y] = gate.split(',').map(Number); return Math.abs(x-point.x)+Math.abs(y-point.y) === 1; })) return true;
    if (!gates.length && point.x === map.defenderCamp.x && point.y === map.defenderCamp.y) return true;
    for (const [x,y] of [[point.x+1,point.y],[point.x-1,point.y],[point.x,point.y+1],[point.x,point.y-1]]) {
      const id = key(x,y);
      const tile = tiles.get(id); if (!tile || gates.includes(id)) continue;
      const nextCost = cost + costs[tile.terrain];
      if (nextCost >= (distances.get(id) ?? Infinity)) continue;
      distances.set(id,nextCost); queue.push({ point:{x,y}, cost:nextCost });
    }
  }
  return false;
}

test('v3-p1 defines 24 distinct normalized 9x7 maps with metadata and legal attack routes', () => {
  const normalized = new Set();
  for (const id of ids) {
    const map = createV3CityBattleMap(id, 100);
    assert.equal(map.tiles.length, 63, id);
    assert.equal(new Set(map.tiles.map((tile) => key(tile.x, tile.y))).size, 63, id);
    assert.deepEqual(map.attackerCamp, { x: 1, y: 3 });
    assert.deepEqual(map.defenderCamp, { x: 7, y: 3 });
    assert.ok(map.tiles.every((tile) => tile.surface && [0,1,2,3].includes(tile.fuel) && 'structure' in tile && tile.burnState === 'dry' && tile.ttl === 0 && tile.bornRound === null && tile.rootId === null && tile.spent === false && tile.wetThrough === null && typeof tile.hasWarehouse === 'boolean' && tile.warehouseDetonated === false), id);
    assert.ok(map.tiles.some((tile) => tile.fuel >= 2), `${id} fuel`);
    assert.ok(hasThreeFuelRun(map), `${id} contiguous fuel`);
    for (const tile of map.tiles) {
      if (tile.hasWarehouse) assert.equal(tile.fuel, 3, `${id} warehouse fuel`);
      if (['water','mountain','wall','gate','camp'].includes(tile.terrain) || ['bridge','stone-road','stone-embankment'].includes(tile.structure)) assert.equal(tile.fuel, 0, `${id} nonflammable ${tile.x},${tile.y}`);
      else if (tile.terrain === 'plain' && !tile.hasWarehouse && !tile.structure) assert.equal(tile.fuel, 1, `${id} base plain ${tile.x},${tile.y}`);
      if (tile.fuel === 2 || tile.structure === 'dead-forest') assert.equal(tile.terrain, 'forest', `${id} forest terrain ${tile.x},${tile.y}`);
    }
    for (const troopType of ['mobile','guard','archer','naval']) for (const spawn of map.attackerSpawn) {
      assert.ok(canReachBreach(map, spawn, troopType), `${id} ${troopType} spawn ${spawn.x},${spawn.y}`);
    }
    const variants = [signature(map,false,false), signature(map,true,false), signature(map,false,true), signature(map,true,true)];
    normalized.add(variants.sort()[0]);
  }
  assert.equal(normalized.size, 24);
});

test('four production coordinate drafts keep their specified landmarks', () => {
  const xuchang = createV3CityBattleMap('city-001', 100);
  assert.deepEqual(xuchang.gates.map(({x,y}) => `${x},${y}`), ['6,2','6,4']);
  assert.deepEqual(xuchang.gates.map(({gateHp}) => gateHp), [150,150]);
  for (let x=2; x<=5; x++) assert.equal(tileAt(xuchang,x,3).surface, 'stone');
  for (let x=2; x<=5; x++) assert.equal(tileAt(xuchang,x,2).fuel, 3);
  assert.equal(tileAt(xuchang,5,2).hasWarehouse, true);
  for (let x=3; x<=5; x++) assert.equal(tileAt(xuchang,x,4).fuel, 2);

  const chaisang = createV3CityBattleMap('city-012', 80);
  for (const [x,y] of [[2,0],[3,0],[4,0],[5,0],[6,0],[2,6],[3,6],[4,6],[5,6],[6,6],[3,2],[5,2]]) assert.equal(tileAt(chaisang,x,y).terrain, 'water');
  assert.equal(tileAt(chaisang,4,2).structure, 'bridge');
  for (let x=2; x<=5; x++) assert.equal(tileAt(chaisang,x,3).fuel, 3);
  assert.equal(tileAt(chaisang,5,3).hasWarehouse, true);
  for (let x=2; x<=5; x++) assert.equal(tileAt(chaisang,x,4).fuel, 3);

  const luoyang = createV3CityBattleMap('city-002', 50);
  assert.equal(tileAt(luoyang,3,5).fuel,3); assert.equal(tileAt(luoyang,3,5).hasWarehouse,true);
  const ye = createV3CityBattleMap('city-005',50);
  assert.equal(tileAt(ye,5,5).hasWarehouse,true);
  const nanpi = createV3CityBattleMap('city-006',50);
  assert.equal(tileAt(nanpi,4,6).hasWarehouse,true);assert.equal(tileAt(nanpi,4,6).fuel,3);
  assert.equal(tileAt(nanpi,6,6).fuel,1);
  const beiping = createV3CityBattleMap('city-007',50);
  assert.equal(tileAt(beiping,6,2).fuel,3);
  const wu = createV3CityBattleMap('city-010',50);
  for(let x=1;x<=4;x++){assert.equal(tileAt(wu,4,x).terrain,'forest');assert.equal(tileAt(wu,4,x).fuel,2);}
  assert.equal(tileAt(wu,4,5).fuel,3);assert.equal(tileAt(wu,4,5).hasWarehouse,true);
  const kuaiji = createV3CityBattleMap('city-011',50);
  assert.equal(tileAt(kuaiji,5,4).terrain,'plain');assert.equal(tileAt(kuaiji,5,4).structure,'ferry-shore');
  const chengdu = createV3CityBattleMap('city-017',50);
  assert.equal(tileAt(chengdu,4,5).fuel,3);assert.equal(tileAt(chengdu,4,5).hasWarehouse,true);

  const zitong = createV3CityBattleMap('city-018', 90);
  for (const y of [0,1,2,4,5,6]) assert.equal(tileAt(zitong,3,y).terrain, 'mountain');
  assert.deepEqual(zitong.gates.map(({x,y}) => `${x},${y}`), ['5,3']);
  for (let y=1; y<=5; y++) {assert.equal(tileAt(zitong,2,y).fuel, 3);assert.equal(tileAt(zitong,2,y).terrain,'forest');}
  for (let y=2; y<=4; y++) assert.equal(tileAt(zitong,4,y).fuel, 3);

  const xiaopei = createV3CityBattleMap('city-021', 50);
  for (let x=2; x<=6; x++) assert.equal(tileAt(xiaopei,x,3).surface, 'stone');
  for (let y=1; y<=5; y++) assert.equal(tileAt(xiaopei,4,y).surface, 'stone');
  for (const [x,y] of [[3,2],[5,4]]) assert.equal(tileAt(xiaopei,x,y).terrain, 'mountain');
  for (const [x,y] of [[2,1],[3,1],[5,1],[6,1],[2,5],[3,5],[2,6],[3,6],[4,6]]) assert.equal(tileAt(xiaopei,x,y).fuel, 3);
  const xiapi=createV3CityBattleMap('city-023',50);
  for(let y=1;y<=5;y++)assert.equal(tileAt(xiapi,5,y).fuel,3);
  assert.equal(tileAt(xiapi,5,5).hasWarehouse,true);
});

test('v3-p1 defenders cross live friendly gates without stopping and dead units do not block', () => {
  const state = createGame('classic', 1, { scenarioId: 'national-campaign', ruleset: 'v3-p1' });
  const map = createV3CityBattleMap('city-001', 40);
  state.phase = 'battle';
  const officer = state.officers[0]; officer.troopType = 'mobile';
  state.battle = {
    id: 'test', type: 'siege', scenarioId: 'national-campaign', ruleset: 'v3-p1', mapRevision: 'v3-p1-24maps',
    attackerFactionId: 'faction-002', defenderFactionId: 'faction-001', activeFactionId: 'faction-001',
    sourceCityId: 'city-002', targetCityId: 'city-001', round: 1, turnLimit: 30,
    gateDefense: map.gates.reduce((sum, gate) => sum + gate.gateHp, 0), gates: map.gates, tiles: map.tiles,
    units: [
      { id:'defender', officerId:officer.id, factionId:'faction-001', x:5, y:2, troops:100, stamina:100, acted:false, statusEffects:[] },
      { id:'dead', officerId:null, factionId:'faction-002', x:4, y:2, troops:0, stamina:100, acted:false, statusEffects:[] },
    ], pendingDuel:null,
  };
  const reachable = computeReachableTiles(state, 'defender');
  assert.ok(reachable.some((point) => point.x === 7 && point.y === 2));
  assert.ok(!reachable.some((point) => point.x === 6 && point.y === 2));
  assert.equal(previewCommand(state, { type:'battleAttack', attackerUnitId:'defender', defenderUnitId:'gate:6,2' }).valid, false);
  assert.equal(previewCommand(state, { type:'battleMove', unitId:'defender', x:4, y:2 }).valid, true);

  state.battle.activeFactionId = 'faction-002';
  state.battle.units[0].factionId = 'faction-002';
  state.battle.units[0].x = 5;
  state.battle.units[0].troops = 1000;
  state.battle.units[1].factionId = 'faction-001';
  state.battle.units[1].troops = 100;
  state.battle.gates[0].gateHp = 1;
  state.battle.gateDefense = state.battle.gates.reduce((sum, gate) => sum + gate.gateHp, 0);
  const breached = dispatchCommand(state, { type:'battleAttack', attackerUnitId:'defender', defenderUnitId:'gate:6,2' });
  assert.equal(breached.outcome, 'applied');
  assert.equal(breached.state.battle.gates[0].gateHp, 0);
  assert.equal(breached.state.battle.gateDefense, breached.state.battle.gates[1].gateHp);
  assert.equal(tileAt(breached.state.battle,6,2).terrain, 'plain');
  assert.equal(tileAt(breached.state.battle,6,2).surface, 'stone');
  assert.equal(tileAt(breached.state.battle,6,2).fuel, 0);
});

test('createGame defaults both scenarios to v2 rules', () => {
  assert.equal(createGame('classic', 1).ruleset, 'v2');
  assert.equal(createGame('classic', 1, { scenarioId:'national-campaign' }).ruleset, 'v2');
});

test('only explicit national v3-p1 expeditions load the fixed city map revision', () => {
  const command = { type:'dispatchExpedition', factionId:'faction-001', sourceCityId:'city-001', targetCityId:'city-004', commanderId:'officer-001' };
  const v3 = dispatchCommand(createGame('classic', 1, { scenarioId:'national-campaign', ruleset:'v3-p1' }), command);
  assert.equal(v3.outcome, 'applied');
  assert.equal(v3.state.battle.targetCityId, 'city-004');
  assert.equal(v3.state.battle.mapTemplate, 'city-004');
  assert.equal(v3.state.battle.mapRevision, 'v3-p1-24maps');
  const v2 = dispatchCommand(createGame('classic', 1, { scenarioId:'national-campaign' }), command);
  assert.equal(v2.outcome, 'applied');
  assert.notEqual(v2.state.battle.mapTemplate, 'city-004');
  assert.equal(v2.state.battle.mapRevision, undefined);
});
