import type { BattleTile, Terrain } from './types.js';

type Point = readonly [number, number];
type CityLayout = {
  walls?: readonly [number, readonly number[]]; water?: readonly string[]; mountain?: readonly string[];
  bridge?: readonly string[]; fuel2?: readonly string[]; fuel3?: readonly string[];
  forest3?: readonly string[]; warehouse?: string; structures?: Readonly<Record<string, string>>;
};

// Coordinates use x,y pairs; ranges are inclusive and run along x.
const layouts: Readonly<Record<string, CityLayout>> = {
  'city-001': { walls: [6, [2, 4]], fuel3: ['22-52'], fuel2: ['34-54'], warehouse: '5,2', structures: { '2,3':'stone-road', '3,3':'stone-road', '4,3':'stone-road', '5,3':'stone-road' } },
  'city-002': { walls: [6, [1, 4]], mountain: ['32','42'], bridge: ['44'], fuel3: ['21-51','35-55'], warehouse: '3,5' },
  'city-003': { walls: [5, [2, 5]], mountain: ['30-32'], fuel3: ['23-43','25-45'], warehouse: '4,5', structures: { '2,4':'stone-road' } },
  'city-004': { water: ['40-46'], bridge: ['41','44'], fuel3: ['21-31','51-61'], fuel2: ['52-54'], warehouse: '6,1' },
  'city-005': { walls: [6, [1, 5]], water: ['32-52'], bridge: ['42'], fuel3: ['25-55'], fuel2: ['31','51'], warehouse: '5,5' },
  'city-006': { water: ['31-34','52-55'], bridge: ['33','54'], fuel3: ['23-24','44-46'], warehouse: '4,6' },
  'city-007': { mountain: ['21','34','52','65'], fuel3: ['23-63'], warehouse: '6,2', structures: { '4,3':'waystation' } },
  'city-008': { mountain: ['20-22','24-26','50-51','55-56'], fuel2: ['31-35'], fuel3: ['42-62'], structures: { '2,3':'pass' } },
  'city-009': { walls: [6, [2, 5]], water: ['30-36'], bridge: ['32','35'], fuel3: ['45-55'], fuel2: ['41-43'], warehouse: '5,5' },
  'city-010': { water: ['30-36','50-56'], bridge: ['31','35','52','54'], fuel2: ['41-44'], fuel3: ['45'], warehouse: '4,5' },
  'city-011': { mountain: ['21','31','41','42'], water: ['25-65'], fuel2: ['23-53'], fuel3: ['34-44'], structures: { '5,4':'ferry-shore' } },
  'city-012': { water: ['20-60','26-66','32-52'], bridge: ['42'], fuel3: ['23-53','24-54'], warehouse: '5,3' },
  'city-013': { walls: [6, [1, 4]], water: ['23-53'], bridge: ['33'], fuel2: ['21-51'], fuel3: ['44-54'], warehouse: '5,4' },
  'city-014': { water: ['22-52','44-64'], bridge: ['32','54'], fuel3: ['33-63'], warehouse: '6,3' },
  'city-015': { water: ['50-56'], bridge: ['53'], mountain: ['21','25','62'], fuel2: ['31-35'], fuel3: ['43-44'] },
  'city-016': { walls: [6, [3]], mountain: ['32','34'], fuel3: ['21-51','25-55'], warehouse: '5,1', structures: { '4,3':'stone-embankment' } },
  'city-017': { walls: [6, [2, 3]], water: ['24-54'], bridge: ['44'], fuel3: ['22-52','45-55'], warehouse: '4,5', structures: { '4,5':'warehouse' } },
  'city-018': { walls: [5, [3]], mountain: ['30-32','34-36'], fuel3: ['21-25','42-44'], forest3: ['21-25'] },
  'city-019': { water: ['31-35','35-65'], bridge: ['32','55'], mountain: ['43'], fuel2: ['41-61'], fuel3: ['44-64'], warehouse: '6,4' },
  'city-020': { mountain: ['20-60','26-66'], water: ['34-54'], bridge: ['44'], fuel3: ['22-62'], fuel2: ['35-55'], warehouse: '6,2' },
  'city-021': { fuel3: ['21-31','51-61','25-35','26-46'], mountain: ['32','54'], structures: { '2,3':'stone-road','3,3':'stone-road','4,3':'stone-road','5,3':'stone-road','6,3':'stone-road','4,1':'stone-road','4,2':'stone-road','4,4':'stone-road','4,5':'stone-road' } },
  'city-022': { water: ['31-32','42-44','54-55'], bridge: ['43'], fuel3: ['23-33','53-63'], fuel2: ['25-45'], warehouse: '6,3' },
  'city-023': { walls: [6, [1, 5]], water: ['40-46'], bridge: ['41','45'], fuel3: ['24-34','51-55'], warehouse: '5,5' },
  'city-024': { water: ['21-61','25-65'], bridge: ['31','55'], mountain: ['43'], fuel2: ['32-62'], fuel3: ['24-54'], warehouse: '5,4' },
};

function parseRange(token: string): Point[] {
  const [start, end] = token.split('-');
  const point = (text: string): Point => [Number(text![0]), Number(text![1])];
  const [x1, y1] = point(start!);
  if (!end) return [[x1, y1]];
  const [x2, y2] = point(end);
  if (y1 === y2) return Array.from({ length: x2 - x1 + 1 }, (_, index) => [x1 + index, y1] as const);
  if (x1 === x2) return Array.from({ length: y2 - y1 + 1 }, (_, index) => [x1, y1 + index] as const);
  throw new Error(`Expected straight range: ${token}`);
}
function points(tokens: readonly string[] = []) { return new Set(tokens.flatMap(parseRange).map(([x,y]) => `${x},${y}`)); }
export function createV3CityBattleMap(cityId: string, defense: number) {
  const layout = layouts[cityId];
  if (!layout) throw new RangeError(`Unknown v3 city map: ${cityId}`);
  const water = points(layout.water); const mountains = points(layout.mountain);
  const bridges = points(layout.bridge); const fuel2 = points(layout.fuel2); const fuel3 = points(layout.fuel3); const forest3 = points(layout.forest3);
  const gateYs = layout.walls?.[1] ?? [];
  const gateHp = Math.max(80, Math.min(150, Math.round(80 + 0.7 * defense)));
  const gates = gateYs.map((y) => ({ x: layout.walls![0], y, gateHp, maxGateHp: gateHp }));
  const tiles: BattleTile[] = [];
  for (let y = 0; y < 7; y++) for (let x = 0; x < 9; x++) {
    const key = `${x},${y}`;
    let terrain: Terrain = 'plain';
    if (water.has(key)) terrain = 'water';
    if (mountains.has(key)) terrain = 'mountain';
    if (layout.walls && x === layout.walls[0]) terrain = gateYs.includes(y) ? 'gate' : 'wall';
    if (bridges.has(key)) terrain = 'plain';
    if (key === '1,3' || key === '7,3') terrain = 'camp';
    const structureOverride = layout.structures?.[key];
    const fuel: 0 | 1 | 2 | 3 = water.has(key) || terrain === 'mountain' || terrain === 'wall' || terrain === 'gate' || terrain === 'camp' || bridges.has(key) || structureOverride === 'stone-road' || structureOverride === 'stone-embankment' || structureOverride === 'ferry-shore' ? 0 : layout.warehouse === key || fuel3.has(key) ? 3 : fuel2.has(key) ? 2 : 1;
    const hasWarehouse = layout.warehouse === key;
    const structure = terrain === 'gate' ? 'gate' : terrain === 'wall' ? 'wall' : key === '1,3' || key === '7,3' ? 'camp' : bridges.has(key) ? 'bridge' : structureOverride ?? (hasWarehouse ? 'warehouse' : fuel === 3 ? 'fuel-strip' : fuel === 2 ? 'forest' : null);
    if (fuel === 2 || forest3.has(key)) terrain = 'forest';
    const surface = terrain === 'water' ? 'water' : terrain === 'mountain' ? 'hill' : structure === 'stone-road' || structure === 'bridge' ? 'stone' : fuel === 3 ? 'grass' : fuel === 2 ? 'forest' : 'plain';
    tiles.push({ x, y, terrain, surface, fuel, structure, burnState: 'dry', ttl: 0, bornRound: null, rootId: null, spent: false, wetThrough: null, hasWarehouse, warehouseDetonated: false });
  }
  return {
    width: 9 as const, height: 7 as const, template: cityId, tiles,
    attackerCamp: { x: 1, y: 3 }, defenderCamp: { x: 7, y: 3 },
    attackerSpawn: [{x:0,y:1},{x:0,y:2},{x:0,y:3},{x:0,y:4},{x:0,y:5}],
    defenderSpawn: [{x:7,y:1},{x:7,y:2},{x:7,y:4},{x:7,y:5},{x:8,y:3}], gates,
  };
}

export const v3CityMapIds = Object.keys(layouts);
