import type { City, Officer, Ruleset } from './types.js';

export const clamp = (min: number, max: number, value: number) => Math.min(max, Math.max(min, value));
export function orderMultiplier(order: number): number {
  return order < 40 ? 0.70 : order < 60 ? 0.85 : order < 80 ? 1 : order < 95 ? 1.15 : 1.25;
}
export function seasonalGoldIncome(population: number, commerce: number, order: number, cityMultiplier = 1): number {
  return Math.floor((population / 1000) * (8 + 14 * commerce / 100) * orderMultiplier(order) * cityMultiplier);
}
export function seasonalFoodIncome(population: number, farm: number, order: number, cityMultiplier = 1): number {
  return Math.floor((population / 1000) * (8 + 18 * farm / 100) * orderMultiplier(order) * cityMultiplier);
}
export function officerCarryCap(officer: { baseAttributes: Pick<Officer['baseAttributes'], 'command'>; level: number }, ruleset: Ruleset = 'v2'): number {
  const levelBonus = ruleset === 'v3-p1' || ruleset === 'v3-p2'
    ? officer.level <= 5 ? officer.level * 80 : 400 + (officer.level - 5) * 40
    : officer.level * 80;
  return Math.floor(200 + 6 * officer.baseAttributes.command + levelBonus);
}
export function commandQuotaForCityCount(count: number): number {
  return count <= 3 ? 3 : count === 4 ? 4 : count === 5 ? 5 : count <= 8 ? 7 : 8;
}
const BASE_PRICE = [9, 10, 11, 12, 13, 11, 9, 8, 7, 6, 7, 8] as const;
export function marketFoodPrices(month0: number, order: number, commerce: number) {
  const cityPrice = clamp(4, 20, (BASE_PRICE[((month0 % 12) + 12) % 12] ?? 9) + Math.floor((50 - order) / 20) - Math.floor(commerce / 50));
  return { cityPrice, buyPrice: cityPrice + 1, sellPrice: Math.max(2, cityPrice - 2) };
}
export function monthlyFoodUse(city: Pick<City, 'garrison'>, stationedTroops: number, expeditionTroops = 0): number {
  return Math.ceil((city.garrison + stationedTroops) / 40) + (expeditionTroops > 0 ? Math.ceil(expeditionTroops / 50) : 0);
}
export const EQUIPMENT_CATALOG = [
  ['青龙偃月刀', 'weapon'], ['丈八蛇矛', 'weapon'], ['青釭剑', 'weapon'], ['倚天剑', 'weapon'],
  ['方天画戟', 'weapon'], ['古锭刀', 'weapon'], ['雌雄双股剑', 'weapon'], ['绝影', 'mount'], ['的卢', 'mount'], ['赤兔', 'mount'],
  ['孙子兵法', 'book'], ['太平要术', 'book'], ['遁甲天书', 'book'], ['孟德新书', 'book'], ['蚩尤甲', 'armor'], ['明光铠', 'armor'], ['连环甲', 'armor'], ['医药箱', 'aid'],
] as const;
export function tradeFood(city: Pick<City, 'population' | 'order' | 'commerce' | 'food'>, month0: number, amount: number, direction: 'buy' | 'sell', monthlyUse = 0) {
  if (!Number.isInteger(amount) || amount <= 0 || amount % 10 !== 0) throw new RangeError('amount must be a positive multiple of 10');
  const prices = marketFoodPrices(month0, city.order ?? 50, city.commerce);
  const goldDelta = direction === 'buy' ? -Math.floor(amount / 10) * prices.buyPrice : Math.floor(amount / 10) * prices.sellPrice;
  const foodDelta = direction === 'buy' ? amount : -amount;
  if (direction === 'sell' && city.food + foodDelta < monthlyUse * 2) throw new RangeError('food reserve protected');
  return { ...prices, goldDelta, foodDelta, limit: Math.floor(city.population / 100) };
}
