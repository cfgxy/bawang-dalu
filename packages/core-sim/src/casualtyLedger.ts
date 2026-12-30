import type { BattleUnit } from './types.js';

export type NormalizedUnitCasualties = {
  woundedTroops: number;
  killedTroops: number;
  baseline: number;
};

/** Read casualty fields from current and legacy units without allowing NaN into plans. */
export function normalizeUnitCasualties(unit: Pick<BattleUnit, 'troops' | 'initialTroops' | 'maxTroops' | 'woundedTroops' | 'killedTroops'>): NormalizedUnitCasualties {
  const troops = Number.isFinite(unit.troops) ? unit.troops : 0;
  const initial = Number.isFinite(unit.initialTroops) ? unit.initialTroops! : undefined;
  const maximum = Number.isFinite(unit.maxTroops) ? unit.maxTroops! : undefined;
  const baseline = Math.max(0, initial ?? maximum ?? troops);
  const woundedTroops = Number.isFinite(unit.woundedTroops) ? unit.woundedTroops! : 0;
  const killedTroops = Number.isFinite(unit.killedTroops) ? unit.killedTroops! : Math.max(0, baseline - troops);
  return { woundedTroops, killedTroops, baseline };
}
