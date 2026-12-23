import type { BattleTile, City, Terrain } from './types.js';

export type BattleMapTemplate = 'central-citadel' | 'jiangdong-waterfront' | 'bashu-mountain-pass' | 'northern-plains';
export interface BattleMap { width: 9; height: 7; template: BattleMapTemplate; tiles: BattleTile[]; attackerCamp: { x: number; y: number }; defenderCamp: { x: number; y: number }; attackerSpawn: Array<{ x: number; y: number }>; defenderSpawn: Array<{ x: number; y: number }>; gates: Array<{ x: number; y: number; gateHp: number; maxGateHp: number }>; }

export function mapTemplateForCity(city: Pick<City, 'region' | 'rank'>): BattleMapTemplate {
  const region = city.region ?? '';
  if (region.includes('江东') || region.includes('扬州')) return 'jiangdong-waterfront';
  if (region.includes('益州') || region.includes('巴蜀') || city.rank === 'pass') return 'bashu-mountain-pass';
  if (region.includes('河北') || region.includes('冀')) return 'northern-plains';
  return 'central-citadel';
}
function tile(x: number, y: number, terrain: Terrain): BattleTile { return { x, y, terrain }; }
export function generateBattleMap(template: BattleMapTemplate, seed = 1, defense = 50): BattleMap {
  const width = 9 as const, height = 7 as const;
  const tiles: BattleTile[] = [];
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) tiles.push(tile(x, y, 'plain'));
  const put = (x: number, y: number, terrain: Terrain) => { const item = tiles.find((t) => t.x === x && t.y === y); if (item) item.terrain = terrain; };
  const gates: Array<{ x: number; y: number; gateHp: number; maxGateHp: number }> = [];
  if (template === 'central-citadel') {
    for (let y = 0; y < height; y += 1) put(4, y, 'wall');
    for (const y of [2, 4]) { put(4, y, 'gate'); gates.push({ x: 4, y, gateHp: Math.max(80, Math.min(150, Math.round(80 + defense * .7))), maxGateHp: Math.max(80, Math.min(150, Math.round(80 + defense * .7))) }); }
    put(1, 3, 'camp'); put(7, 3, 'camp');
  } else if (template === 'jiangdong-waterfront') {
    for (let y = 0; y < height; y += 1) for (let x = 3; x <= 5; x += 1) put(x, y, 'water');
    for (let y = 1; y <= 5; y += 2) put(3, y, 'plain');
    for (let y = 0; y < height; y += 1) put(5, y, y % 2 ? 'plain' : 'water');
    put(1, 3, 'camp'); put(7, 3, 'camp');
  } else if (template === 'bashu-mountain-pass') {
    for (const [x, y] of [[2,0],[2,1],[2,5],[2,6],[6,0],[6,1],[6,5],[6,6],[3,1],[5,5]]) put(x!, y!, 'mountain');
    for (const [x, y] of [[1,1],[1,5],[3,0],[3,6],[5,0],[5,6],[7,1],[7,5],[4,1],[4,5]]) put(x!, y!, 'forest');
    put(1, 3, 'camp'); put(7, 3, 'camp');
  } else {
    for (const [x, y] of [[2,1],[2,5],[6,1],[6,5],[4,1],[4,5]]) put(x!, y!, 'mountain');
    for (const [x, y] of [[1,1],[1,5],[3,2],[3,4],[5,2],[5,4],[7,1],[7,5]]) put(x!, y!, 'forest');
    put(1, 3, 'camp'); put(7, 3, 'camp');
  }
  return { width, height, template, tiles, attackerCamp: { x: 1, y: 3 }, defenderCamp: { x: 7, y: 3 }, attackerSpawn: [{ x: 0, y: 1 }, { x: 0, y: 2 }, { x: 0, y: 3 }, { x: 0, y: 4 }, { x: 0, y: 5 }], defenderSpawn: [{ x: 7, y: 1 }, { x: 7, y: 2 }, { x: 7, y: 4 }, { x: 7, y: 5 }, { x: 8, y: 3 }], gates };
}
export const createBattleMap = generateBattleMap;
