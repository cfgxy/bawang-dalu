import type { RuleMode, Terrain } from './types.js';

export function advanceCalendar(year: number, month0: number, seat: number, totalSeats: number) {
  const nextSeat = seat + 1;
  if (nextSeat < totalSeats) return { year, month0, seat: nextSeat };
  const nextMonth = month0 + 1;
  return { year: nextMonth >= 12 ? year + 1 : year, month0: nextMonth >= 12 ? 0 : nextMonth, seat: 0 };
}

export function seasonalBranch(month0: number, busy: boolean, latched: boolean) {
  if (busy) return { branch: 'wait', latched } as const;
  if (latched) return { branch: 'advance', latched: false } as const;
  if (month0 === 3) return { branch: 'commerce', latched: true } as const;
  if (month0 === 9) return { branch: 'food', latched: true } as const;
  return { branch: 'routine', latched: true } as const;
}

export function creditCityInventory(current: number, gain: number) {
  return Math.max(0, Math.min(9999, current + gain));
}

// Callers can supply verified coefficients for an isolated comparison; gameplay uses M2 defaults.
export function calculateCityOutput(population: number, index: number, factor: number, current: number, kind: 'gold' | 'food', selector: number, mode: RuleMode, coefficients?: { base: number; divisor: number }) {
  const safePopulation = Math.max(0, population);
  const base = coefficients?.base ?? 1;
  const divisor = coefficients?.divisor ?? 10;
  const rate = Math.max(0, base + Math.floor(Math.max(0, index) / divisor));
  const scale = kind === 'gold' ? 80 : 60;
  const band = factor < 51 ? 0 : factor < 71 ? 1 : factor < 81 ? 2 : factor < 91 ? 3 : factor < 100 ? 4 : 5;
  const v = Math.floor((safePopulation * rate) / scale);
  const bonusPercent = 50 + band * 10;
  const selectorBonus = coefficients ? 0 : Math.max(0, selector) * 2;
  const raw = Math.floor((v * (bonusPercent + selectorBonus)) / 100);
  const increment = mode === 'classic' ? raw : Math.max(0, Math.min(9999, raw));
  return creditCityInventory(current, increment);
}

export function paidDevelopmentLots(gold: number, currentField: number) {
  const available = Math.max(0, Math.floor((10000 - Math.max(0, currentField)) / 100) * 100);
  return Math.max(0, Math.min(Math.floor(Math.max(0, gold) / 20) * 100, available));
}

export function tacticTierForIntellect(intellect: number) {
  if (intellect < 40) return 0;
  if (intellect < 60) return 1;
  if (intellect < 75) return 2;
  if (intellect < 85) return 3;
  return 4;
}

export function isFourWayAdjacent(a: { x: number; y: number }, b: { x: number; y: number }, _mode: RuleMode = 'classic') {
  const dx = Math.abs(a.x - b.x);
  const dy = Math.abs(a.y - b.y);
  return dx + dy === 1;
}

export function tacticChancePercent(distance: number, actorStat: number, targetStat: number, actorLevel: number, targetLevel: number, modeBonus: number, mode: RuleMode, distanceCoefficient?: number) {
  if (distance >= 6 || distance < 0) return 0;
  const distanceBonus = distanceCoefficient ?? (6 - distance) * 5;
  const statBonus = Math.max(0, actorStat - targetStat);
  const levelBonus = 2 * Math.max(0, actorLevel - targetLevel);
  const raw = distanceBonus + statBonus + levelBonus + modeBonus;
  return Math.max(5, Math.min(95, raw));
}

export function tacticDamage(actorStat: number, targetTroops: number, roll0to5: number, terrainClass: number, _mode: RuleMode) {
  if (terrainClass === 5) return 0;
  const roll = Math.max(0, Math.min(5, roll0to5));
  const raw = Math.floor(Math.max(0, actorStat) * (30 + roll) / 10);
  return Math.max(0, Math.min(Math.max(0, targetTroops), raw));
}

export function applyExperienceGain(currentExp: number, currentLevel: number, damage: number, thresholds: number[], currentAttr: number) {
  const beforeCap = Math.max(0, currentExp) + Math.max(0, Math.floor(damage / 2));
  const experience = Math.min(49999, beforeCap);
  let level = Math.max(0, currentLevel);
  const threshold = thresholds[level] ?? Infinity;
  if (level < thresholds.length && beforeCap >= threshold) level += 1;
  const growth = currentAttr < 51 ? 6 : currentAttr < 71 ? 5 : currentAttr < 81 ? 4 : currentAttr < 90 ? 2 : 0;
  const leveledUp = level > currentLevel;
  return { experience, level, attribute: leveledUp ? currentAttr + growth : currentAttr, leveledUp };
}

export function duelStrikeDamage(targetHp: number, roll0to9: number) {
  return Math.max(0, Math.max(0, targetHp) - (5 + Math.max(0, Math.min(9, roll0to9))));
}

export function duelRoundResolution(challengerHp: number, challengedHp: number) {
  if (challengerHp <= 0 && challengedHp <= 0) return 'tie' as const;
  if (challengerHp <= 0) return 'challenged-win' as const;
  if (challengedHp <= 0) return 'challenger-win' as const;
  return 'ongoing' as const;
}

export function aiSelectNeighborCity(candidates: Array<{ id: string; factionId: string | null; occupiedSlotScore: number }>, targetFactionId: string | null = null) {
  const own = candidates.filter((candidate) => targetFactionId !== null && candidate.factionId === targetFactionId && candidate.occupiedSlotScore < 10);
  if (own.length > 0) return own.reduce((best, candidate) => candidate.occupiedSlotScore < best.occupiedSlotScore ? candidate : best).id;
  const neutral = candidates.filter((candidate) => candidate.factionId === null);
  return neutral.length > 0 ? neutral[neutral.length - 1]!.id : null;
}

export function aiShouldTriggerTacticalRetreat(ownTroops: number, opposingTroops: number, threshold: number, roll0to99: number) {
  if (!(ownTroops < 200 && ownTroops + 400 < opposingTroops)) return { shouldAttempt: false, chance: 0 };
  const chance = Math.max(0, Math.min(100, threshold));
  return { shouldAttempt: roll0to99 >= 0 && roll0to99 < chance, chance };
}

export const terrainKinds: Terrain[] = ['plain', 'water', 'mountain'];
