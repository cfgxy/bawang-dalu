import { createNationalGame, SCENARIO_START_YEAR } from './nationalScenario.js';
import type { GameOptions, RuleMode, State, DerivedAttributes } from './types.js';

export { SCENARIO_START_YEAR };

export function createSliceScenario(ruleMode: RuleMode = 'classic', seed = 1, options: GameOptions = {}): State {
  return createNationalGame(ruleMode, seed, options);
}

export function listScenarios() {
  return [{ id: 'national-campaign', cityCount: 24, factionCount: 6 }] as const;
}

export function createGame(ruleMode: RuleMode = 'classic', seed = 1, options: GameOptions = {}): State {
  return createNationalGame(ruleMode, seed, options);
}

export function derivedOfficerAttributes(state: State, officerId: string): DerivedAttributes {
  const officer = state.officers.find((item) => item.id === officerId);
  if (!officer) throw new Error(`Unknown officer ${officerId}`);
  const battleUnit = state.battle?.units.find((unit) => unit.officerId === officerId);
  const effects = battleUnit?.statusEffects ?? officer.statusEffects;
  const equipment = state.equipment.filter((item) => officer.equipmentIds.includes(item.id));
  const armor = equipment.find((item) => item.category === 'armor')?.defenseModifier ?? 0;
  const weapon = equipment.find((item) => item.category === 'weapon')?.martialModifier ?? 0;
  const rallied = effects.some((effect) => effect.kind === 'rallied');
  const disrupted = effects.some((effect) => effect.kind === 'disrupted');
  return {
    martial: Math.max(0, officer.baseAttributes.martial + weapon + (rallied ? 8 : 0) - (disrupted ? 8 : 0)),
    intellect: officer.baseAttributes.intellect, command: officer.baseAttributes.command,
    defense: Math.max(0, officer.baseAttributes.defense + armor),
    troopLimit: officer.troopLimit, stamina: Math.max(0, officer.stamina + (rallied ? 20 : 0) - (disrupted ? 20 : 0)),
  };
}
