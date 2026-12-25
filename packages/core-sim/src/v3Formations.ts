import type { FormationId } from './types.js';

export interface FormationProfile { attack: number; defense: number; movement: number; cavalryFirstRound: number; fire: number; counters: FormationId; }
export const formationProfiles: Readonly<Record<FormationId, FormationProfile>> = Object.freeze({
  fish: { attack: 4, defense: 3, movement: 0, cavalryFirstRound: 0, fire: 0, counters: 'arrow' },
  arrow: { attack: 8, defense: -5, movement: 0, cavalryFirstRound: 1, fire: 0, counters: 'snake' },
  snake: { attack: -4, defense: -3, movement: 1, cavalryFirstRound: 0, fire: -10, counters: 'crane' },
  crane: { attack: 5, defense: -2, movement: 0, cavalryFirstRound: 0, fire: -15, counters: 'round' },
  round: { attack: -6, defense: 8, movement: -1, cavalryFirstRound: 0, fire: -5, counters: 'fish' },
});

export function validFormation(value: unknown): value is FormationId { return typeof value === 'string' && Object.hasOwn(formationProfiles, value); }
export function activeFormation(battle: { formations?: Partial<Record<string, FormationId>>; units: Array<{ factionId: string | null; officerId: string | null; troops: number }> }, factionId: string | null, rulerOfficerId?: string): FormationId | undefined {
  if (!factionId || battle.units.filter((unit) => unit.factionId === factionId && unit.officerId && unit.troops > 0).length < 2) return undefined;
  if (rulerOfficerId && !battle.units.some((unit) => unit.factionId === factionId && unit.officerId === rulerOfficerId && unit.troops > 0)) return undefined;
  return battle.formations?.[factionId];
}
export function formationAttackBonus(formation: FormationId | undefined, enemy: FormationId | undefined): number {
  if (!formation) return 0;
  return formationProfiles[formation].attack + (enemy && formationProfiles[formation].counters === enemy ? 4 : 0);
}
