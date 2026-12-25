import type { BattleTile, City, Terrain } from './types.js';
export { createV3CityBattleMap, v3CityMapIds } from './v3CityMaps.js';

export type BattleMapTemplate = 'central-citadel' | 'jiangdong-waterfront' | 'bashu-mountain-pass' | 'northern-plains';

export interface BattleMap {
  width: 9;
  height: 7;
  template: BattleMapTemplate;
  tiles: BattleTile[];
  attackerCamp: { x: number; y: number };
  defenderCamp: { x: number; y: number };
  attackerSpawn: Array<{ x: number; y: number }>;
  defenderSpawn: Array<{ x: number; y: number }>;
  gates: Array<{ x: number; y: number; gateHp: number; maxGateHp: number }>;
}

export function mapTemplateForCity(city: Pick<City, 'region' | 'rank'>): BattleMapTemplate {
  const region = city.region ?? '';
  if (region.includes('江东') || region.includes('扬州')) return 'jiangdong-waterfront';
  if (region.includes('益州') || region.includes('巴蜀') || city.rank === 'pass') return 'bashu-mountain-pass';
  if (region.includes('河北') || region.includes('冀')) return 'northern-plains';
  return 'central-citadel';
}

function tile(x: number, y: number, terrain: Terrain): BattleTile { return { x, y, terrain }; }

export function generateBattleMap(template: BattleMapTemplate, _seed = 1, defense = 50): BattleMap {
  const tiles: BattleTile[] = [];
  for (let y = 0; y < 7; y += 1) for (let x = 0; x < 9; x += 1) tiles.push(tile(x, y, 'plain'));
  const put = (x: number, y: number, terrain: Terrain) => {
    const target = tiles.find((item) => item.x === x && item.y === y);
    if (target) target.terrain = terrain;
  };
  const gates: BattleMap['gates'] = [];
  if (template === 'central-citadel') {
    for (let y = 0; y < 7; y += 1) put(4, y, 'wall');
    for (const y of [2, 4]) {
      put(4, y, 'gate');
      const gateHp = Math.max(80, Math.min(150, Math.round(80 + defense * 0.7)));
      gates.push({ x: 4, y, gateHp, maxGateHp: gateHp });
    }
  }
  if (template === 'jiangdong-waterfront') {
    for (let y = 0; y < 7; y += 1) for (const x of [3, 4, 5]) put(x, y, 'water');
    const waterBanks: Array<[number, number]> = [[2, 2], [2, 4], [6, 2], [6, 4]];
    for (const [x, y] of waterBanks) put(x, y, 'water');
    for (const y of [1, 5]) for (const x of [3, 4, 5]) put(x, y, 'plain');
  }
  if (template === 'bashu-mountain-pass') {
    const mountains: Array<[number, number]> = [[2, 0], [3, 0], [5, 0], [6, 0], [2, 1], [5, 1], [6, 1], [2, 2], [5, 2], [6, 2], [2, 4], [5, 4], [6, 4], [2, 5], [5, 5], [6, 5]];
    const forests: Array<[number, number]> = [[3, 1], [3, 2], [3, 4], [3, 5], [4, 0], [4, 1], [4, 2], [4, 4], [4, 5], [4, 6], [5, 6], [6, 6]];
    mountains.forEach(([x, y]) => put(x, y, 'mountain'));
    forests.forEach(([x, y]) => put(x, y, 'forest'));
  }
  if (template === 'northern-plains') {
    const mountains: Array<[number, number]> = [[2, 1], [2, 5], [6, 1], [6, 5]];
    const forests: Array<[number, number]> = [[1, 1], [1, 5], [3, 2], [3, 4], [5, 2], [5, 4]];
    for (const [x, y] of mountains) put(x, y, 'mountain');
    for (const [x, y] of forests) put(x, y, 'forest');
  }
  put(1, 3, 'camp');
  put(7, 3, 'camp');
  return {
    width: 9,
    height: 7,
    template,
    tiles,
    attackerCamp: { x: 1, y: 3 },
    defenderCamp: { x: 7, y: 3 },
    attackerSpawn: [{ x: 0, y: 1 }, { x: 0, y: 2 }, { x: 0, y: 3 }, { x: 0, y: 4 }, { x: 0, y: 5 }],
    defenderSpawn: [{ x: 7, y: 1 }, { x: 7, y: 2 }, { x: 7, y: 4 }, { x: 7, y: 5 }, { x: 8, y: 3 }],
    gates,
  };
}

export const createBattleMap = generateBattleMap;
