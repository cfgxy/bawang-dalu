import type { City, Officer, State } from './types.js';
import { clamp, seasonalFoodIncome, seasonalGoldIncome } from './nationalEconomy.js';

export interface LevyPreview {
  levyCap: number;
  maxAffordableAmount: number;
  goldCost: number;
  foodCost: number;
  orderDelta: number;
  populationDelta: number;
}

export function previewLevyV36(city: City, officer: Officer, garrisonCap = 10000, requestedAmount?: number): LevyPreview {
  const raw = Math.floor(Math.floor(city.population / 250)
    * (0.5 + clamp(0, 100, city.order ?? 50) / 100)
    * (0.6 + clamp(1, 100, officer.baseAttributes.command) / 100));
  const baseCap = clamp(30, 1500, Math.floor(raw / 10) * 10);
  const space = Math.max(0, garrisonCap - city.garrison);
  const reserve = Math.floor(Math.max(0, city.population - 5000) / 10);
  const levyCap = (city.order ?? 50) < 20 ? 0 : Math.floor(Math.min(baseCap, space, reserve) / 10) * 10;
  const affordable = Math.min(levyCap, Math.floor(city.gold / 0.2), Math.floor(city.food / 0.08));
  const maxAffordableAmount = Math.floor(affordable / 10) * 10;
  const amount = requestedAmount === undefined ? maxAffordableAmount : requestedAmount;
  if (!Number.isInteger(amount) || amount < 0) throw new RangeError('requestedAmount must be a non-negative integer');
  return {
    levyCap,
    maxAffordableAmount,
    goldCost: Math.ceil(amount * 0.2),
    foodCost: Math.ceil(amount * 0.08),
    orderDelta: amount ? Math.max(1, Math.min(8, Math.ceil(amount / 80))) : 0,
    populationDelta: -amount,
  };
}

export function computeSeasonalGoldV36(population: number, commerce: number, order: number, cityMultiplier = 1) {
  return seasonalGoldIncome(population, commerce, order, cityMultiplier);
}
export function computeSeasonalFoodV36(population: number, farm: number, order: number, cityMultiplier = 1) {
  return seasonalFoodIncome(population, farm, order, cityMultiplier);
}
export function computeFactionOrderBudget(state: State, factionId: string) {
  const faction = state.factions.find((item) => item.id === factionId);
  const ownCityCount = state.cities.filter((city) => city.factionId === factionId).length;
  const orderCap = ownCityCount * 5;
  const idleOfficerCount = state.officers.filter((officer) => officer.factionId === factionId && officer.status === 'stationed' && !officer.actedStrategicThisTurn).length;
  const remainingCap = Math.max(0, orderCap - (faction?.ordersUsedThisTurn ?? 0));
  return { orderCap, idleOfficerCount, availableOrders: Math.min(remainingCap, idleOfficerCount), ownCityCount, ordersUsedThisTurn: faction?.ordersUsedThisTurn ?? 0 };
}
