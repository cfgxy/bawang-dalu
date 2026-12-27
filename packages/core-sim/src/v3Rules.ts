import type { Battle, BattleUnit, City, Officer, ResourceTier, Ruleset, State, TroopType } from './types.js';
import { createV3CityBattleMap } from './battleMaps.js';

export const CONTENT_VERSION = 'v3.3.0' as const;

// Supply is charged once per completed battle round; ceil keeps small forces from being free.
export const V3_ATTACKER_SUPPLY_DIVISOR = 100;
export const V3_DEFENDER_SUPPLY_DIVISOR = 120;
export const V3_DEFAULT_SUPPLY_ROUNDS = 9;
export const V3_GARRISON_MOBILIZE_CAP = 600;
export const V3_GARRISON_MOBILIZE_RATIO = 0.5;
export const V3_SEASONAL_OVERFLOW_TRIM = 0.22;
export const V3_GOLD_POPULATION_DIVISOR = 16;
export const V3_FOOD_POPULATION_DIVISOR = 20;
export const V3_WALL_COVER_MULTIPLIER = 0.85;
export const V3_STARVATION_ATTACK_MULTIPLIER = 0.75;
export const V3_STARVATION_DEFENSE_MULTIPLIER = 1.25;
export const V3_ASSIST_DAMAGE_MULTIPLIER = 0.12;
export const V3_GUARDED_GATE_DAMAGE_MULTIPLIER = 0.8;
export const V3_GATE_COUNTER_MULTIPLIER = 1.1;
export const V3_GATE_SPLASH_MULTIPLIER = 0.3;
export const V3_UNMANNED_GATE_VOLLEY_MULTIPLIER = 0.3;

export function expeditionSupplyCostPerRound(aliveTroops: number, ruleset?: Ruleset): number {
  const alive = Math.max(0, aliveTroops);
  if (!isV3Ruleset(ruleset)) return Math.ceil(alive / 50);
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
    if ((x !== to.x || y !== to.y) && battle.tiles.some((tile) => tile.x === x && tile.y === y && tile.terrain === 'wall')) return true;
  }
  return false;
}

export function wallFireExempt(battle: Battle, unit: RangedUnit, troopType: TroopType, target: Point): boolean {
  // Only defenders firing from an intact gate or its inner edge ignore the wall's cover penalty.
  if (troopType !== 'archer' && troopType !== 'naval' || manhattan(unit, target) < 2) return false;
  const gateSource = battle.tiles.some((tile) => tile.x === unit.x && tile.y === unit.y && tile.terrain === 'gate')
    && battle.gates?.some((gate) => gate.x === unit.x && gate.y === unit.y && gate.gateHp > 0);
  const adjacentInterior = battle.tiles.some((tile) => (tile.terrain === 'wall' || tile.terrain === 'gate') && manhattan(tile, unit) <= 1);
  return unit.factionId === battle.defenderFactionId && Boolean(gateSource || adjacentInterior);
}

export function canRangedFireThroughWall(battle: Battle, unit: RangedUnit, target: Point): boolean {
  return manhattan(unit, target) <= 1
    || unit.troopType !== 'archer' && unit.troopType !== 'naval'
    || !hasWallBetween(battle, unit, target)
    // V3 permits ranged fire across the wall; the strike plan applies cover to attackers.
    || isV3Ruleset(battle.ruleset);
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

export function isV3Ruleset(ruleset: Ruleset | undefined): boolean { return ruleset === 'v3-p1' || ruleset === 'v3-p2'; }
export function isV3State(state: Pick<State, 'scenarioId' | 'ruleset'>): boolean { return state.scenarioId === 'national-campaign' && isV3Ruleset(state.ruleset); }

const resourceTierMultiplier: Record<ResourceTier, number> = { tight: 0.9, standard: 1, abundant: 1.1 };

export function v3FoodSoftCap(city: Pick<City, 'population'>, tier: ResourceTier = 'standard'): number {
  return Math.floor(Math.max(1500, Math.floor(city.population / V3_FOOD_POPULATION_DIVISOR)) * resourceTierMultiplier[tier]);
}

export function v3GoldSoftCap(city: Pick<City, 'population'>, tier: ResourceTier = 'standard'): number {
  return Math.floor(Math.max(1200, Math.floor(city.population / V3_GOLD_POPULATION_DIVISOR)) * resourceTierMultiplier[tier]);
}
