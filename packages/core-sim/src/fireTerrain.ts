import type { Battle, BattleTile } from './types.js';
export type FireFlammability = 'none' | 'normal' | 'high';
export function getFireFlammability(tile: Pick<BattleTile, 'terrain' | 'surface' | 'fuel' | 'structure'>): FireFlammability {
  if (tile.terrain === 'water' || tile.terrain === 'wall' || tile.terrain === 'gate' || ['water', 'river', 'shoal'].includes(tile.surface ?? '') || tile.structure === 'gate') return 'none';
  if (tile.terrain === 'forest' || tile.surface === 'grass' || (tile.fuel ?? 0) >= 2) return 'high';
  return (tile.fuel ?? 0) === 1 || tile.surface === 'village' ? 'normal' : 'none';
}
export function isTileIgnitable(battle: Battle, point: { x: number; y: number }, round = battle.round) {
  const tile = battle.tiles.find((value) => value.x === point.x && value.y === point.y);
  return Boolean(tile && getFireFlammability(tile) !== 'none' && tile.burnState !== 'burning'
    && round >= (tile.fireCooldownUntilRound ?? 0) && !(tile.wetThrough !== null && tile.wetThrough !== undefined && tile.wetThrough >= round));
}
