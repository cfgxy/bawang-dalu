import type { Battle, BattleUnit, City, Officer, ResourceTier, State, TroopType } from './types.js';
import { createV3CityBattleMap } from './battleMaps.js';

export const CONTENT_VERSION = 'v3.4.0' as const;

// Supply is charged once per completed battle round; ceil keeps small forces from being free.
export const V3_ATTACKER_SUPPLY_DIVISOR = 100;
export const V3_DEFENDER_SUPPLY_DIVISOR = 120;
export const V3_DEFAULT_SUPPLY_ROUNDS = 9;
export const V3_GARRISON_MOBILIZE_CAP = 600;
export const V3_GARRISON_MOBILIZE_RATIO = 0.5;
export const V3_SEASONAL_OVERFLOW_TRIM = 0.22;
export const V3_GOLD_POPULATION_DIVISOR = 16;
export const V3_FOOD_POPULATION_DIVISOR = 20;
export const V3_WALL_COVER_MULTIPLIER = 0.75;
export const V3_STARVATION_ATTACK_MULTIPLIER = 0.75;
export const V3_STARVATION_DEFENSE_MULTIPLIER = 1.25;
export const V3_ASSIST_DAMAGE_MULTIPLIER = 0.12;
export const V3_GUARDED_GATE_DAMAGE_MULTIPLIER = 0.7;
export const V3_GATE_COUNTER_MULTIPLIER = 1.1;
export const V3_GATE_SPLASH_MULTIPLIER = 0.3;
export const V3_UNMANNED_GATE_VOLLEY_MULTIPLIER = 0.3;

export function expeditionSupplyCostPerRound(aliveTroops: number): number {
  const alive = Math.max(0, aliveTroops);
  return Math.max(1, Math.ceil(alive / V3_ATTACKER_SUPPLY_DIVISOR));
}

export function defenderSupplyCostPerRound(aliveTroops: number): number {
  return Math.max(1, Math.ceil(Math.max(0, aliveTroops) / V3_DEFENDER_SUPPLY_DIVISOR));
}

type Point = Pick<BattleUnit, 'x' | 'y'>;
type RangedUnit = Pick<BattleUnit, 'x' | 'y' | 'factionId'> & { troopType: TroopType };
const manhattan = (left: Point, right: Point) => Math.abs(left.x - right.x) + Math.abs(left.y - right.y);

export function hasWallBetween(battle: Battle, from: Point, to: Point): boolean {
  // Bresenham checks intermediate tiles only; a unit standing on a wall endpoint is still targetable.
  let x = from.x, y = from.y;
  const dx = Math.abs(to.x - x), dy = Math.abs(to.y - y), sx = x < to.x ? 1 : -1, sy = y < to.y ? 1 : -1;
  let err = dx - dy;
  while (x !== to.x || y !== to.y) {
    const twice = 2 * err;
    if (twice > -dy) { err -= dy; x += sx; }
    if (twice < dx) { err += dx; y += sy; }
    if ((x !== to.x || y !== to.y) && battle.tiles.some((tile) => tile.x === x && tile.y === y && (tile.terrain === 'wall' || tile.terrain === 'gate' && battle.gates?.some((gate) => gate.x === x && gate.y === y && gate.gateHp > 0)))) return true;
  }
  return false;
}


export function resolveGateDefense(battle: Battle, attacker: Pick<BattleUnit, 'x' | 'y' | 'factionId'>, defender: Pick<BattleUnit, 'x' | 'y' | 'factionId'>, targetTile: Point) {
  const gate = battle.gates?.find((item) => item.x === targetTile.x && item.y === targetTile.y && item.gateHp > 0);
  const attackerGate = battle.gates?.some((item) => item.x === attacker.x && item.y === attacker.y && item.gateHp > 0) ?? false;
  const wallCover = defender.factionId === battle.defenderFactionId && (battle.gates?.some((item) => item.gateHp > 0) ?? false)
    && hasWallBetween(battle, attacker, defender);
  return {
    intact: Boolean(gate),
    attackMultiplier: attackerGate && attacker.factionId === battle.defenderFactionId ? V3_GATE_COUNTER_MULTIPLIER : 1,
    damageMultiplier: gate && defender.factionId === battle.defenderFactionId ? V3_GUARDED_GATE_DAMAGE_MULTIPLIER : 1,
    wallCoverMultiplier: wallCover ? V3_WALL_COVER_MULTIPLIER : 1,
    protectedByGate: Boolean(gate || wallCover),
  };
}

export function wallFireExempt(battle: Battle, unit: RangedUnit, troopType: TroopType, target: Point): boolean {
  // Only defenders firing from an intact gate or its inner edge ignore the wall's cover penalty.
  if (troopType !== 'archer' && troopType !== 'naval' || manhattan(unit, target) < 2) return false;
  const gateSource = battle.tiles.some((tile) => tile.x === unit.x && tile.y === unit.y && tile.terrain === 'gate')
    && battle.gates?.some((gate) => gate.x === unit.x && gate.y === unit.y && gate.gateHp > 0);
  const adjacentInterior = battle.tiles.some((tile) => (tile.terrain === 'wall' || tile.terrain === 'gate') && manhattan(tile, unit) <= 1);
  return unit.factionId === battle.defenderFactionId && Boolean(gateSource || adjacentInterior);
}

export function canRangedFireThroughWall(_battle: Battle, _unit: RangedUnit, _target: Point): boolean {
  // Ranged fire can cross the wall; the strike plan applies cover to attackers.
  return true;
}

export function createBattlePreview(state: State, cityId: string, officerIds: string[], targetCityId?: string) {
  // Use the same city map template as dispatch so preview geometry cannot drift from combat.
  const city = state.cities.find((item) => item.id === cityId);
  const map = createV3CityBattleMap(cityId, city?.defense ?? 0);
  const gateCount = map.gates.filter((gate) => gate.gateHp > 0).length;
  const warehouseCount = map.tiles.filter((tile) => tile.hasWarehouse).length;
  const highFuelCount = map.tiles.filter((tile) => (tile.fuel ?? 0) >= 2).length;
  const officers = officerIds.map((id) => state.officers.find((item) => item.id === id)).filter((item): item is Officer => Boolean(item));
  const formationPower = officers.reduce((sum, officer) => sum + officer.troops * (1 + officer.baseAttributes.command / 500), 0);
  const target = targetCityId ? state.cities.find((item) => item.id === targetCityId) : undefined;
  const targetPower = target ? target.stationedOfficers.reduce((sum, id) => sum + (state.officers.find((item) => item.id === id)?.troops ?? 0), 0) + target.garrison : 0;
  return { map, gateCount, warehouseCount, highFuelCount, formationPower, targetPower };
}

const resourceTierMultiplier: Record<ResourceTier, number> = { tight: 0.9, standard: 1, abundant: 1.1 };

export function v3FoodSoftCap(city: Pick<City, 'population'>, tier: ResourceTier = 'standard'): number {
  return Math.floor(Math.max(1500, Math.floor(city.population / V3_FOOD_POPULATION_DIVISOR)) * resourceTierMultiplier[tier]);
}

export function v3GoldSoftCap(city: Pick<City, 'population'>, tier: ResourceTier = 'standard'): number {
  return Math.floor(Math.max(1200, Math.floor(city.population / V3_GOLD_POPULATION_DIVISOR)) * resourceTierMultiplier[tier]);
}
