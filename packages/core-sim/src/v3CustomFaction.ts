import type { Officer, TroopType } from './types.js';
import { officerCarryCap } from './nationalEconomy.js';

export const CUSTOM_SITE_CITY_IDS = ['city-004', 'city-008', 'city-012', 'city-016', 'city-020', 'city-024'] as const;
export const CUSTOM_FLAG_COLORS = [0xD32F2F, 0x1976D2, 0x388E3C, 0xF57C00, 0x7B1FA2, 0x00838F, 0x5D4037, 0x455A64] as const;
export const CUSTOM_FLAG_PATTERNS = ['plain', 'cross', 'stripe', 'chevron', 'diamond', 'wave', 'sun', 'cloud'] as const;
export type CustomRetainerKey = 'cavalry' | 'civil' | 'archer';
export interface CustomFactionConfig {
  name: string; flagColor: number; flagPattern: number;
  attributes: { martial: number; intellect: number; command: number; defense: number; politics: number; charisma: number };
  siteCityId: (typeof CUSTOM_SITE_CITY_IDS)[number] | 'random';
  retainers: [CustomRetainerKey, CustomRetainerKey];
}
export const CUSTOM_RETAINERS: Readonly<Record<CustomRetainerKey, { attributes: [number, number, number, number, number, number]; troopType: TroopType; tacticIds: string[] }>> = {
  cavalry: { attributes: [80, 55, 75, 70, 50, 60], troopType: 'mobile', tacticIds: ['tactic-disrupt'] },
  civil: { attributes: [50, 75, 60, 55, 80, 70], troopType: 'guard', tacticIds: ['tactic-repair'] },
  archer: { attributes: [70, 70, 70, 65, 60, 55], troopType: 'archer', tacticIds: ['tactic-rally'] },
};
const keys = new Set<CustomRetainerKey>(['cavalry', 'civil', 'archer']);
export function validateCustomFactionConfig(config: CustomFactionConfig, existingNames: readonly string[] | ReadonlySet<string> = []): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  if (!config || typeof config !== 'object') return { valid: false, errors: ['配置缺失'] };
  const name = typeof config.name === 'string' ? config.name.trim() : '';
  if (name.length < 2 || name.length > 8 || /[\u0000-\u001f\u007f]/.test(name)) errors.push('名称长度或字符非法');
  if ((Array.isArray(existingNames) ? existingNames : [...existingNames]).some((item) => item.trim() === name)) errors.push('名称已存在');
  if (!Number.isInteger(config.flagColor) || config.flagColor < 0 || config.flagColor > 7) errors.push('旗色非法');
  if (!Number.isInteger(config.flagPattern) || config.flagPattern < 0 || config.flagPattern > 7) errors.push('旗纹非法');
  const attrs = config.attributes;
  const values = attrs ? Object.values(attrs) : [];
  if (!attrs || values.length !== 6 || values.some((value) => !Number.isInteger(value) || value < 50 || value > 90) || values.reduce((sum, value) => sum + Number(value), 0) !== 420) errors.push('六维属性非法');
  if (!(config.siteCityId === 'random' || (typeof config.siteCityId === 'string' && (CUSTOM_SITE_CITY_IDS as readonly string[]).includes(config.siteCityId)))) errors.push('选址非法');
  if (!Array.isArray(config.retainers) || config.retainers.length !== 2 || !keys.has(config.retainers[0]) || !keys.has(config.retainers[1]) || config.retainers[0] === config.retainers[1]) errors.push('随从配置非法');
  return { valid: errors.length === 0, errors };
}

export function customOfficerFromConfig(id: string, name: string, factionId: string, cityId: string, attributes: [number, number, number, number, number, number], troopType: TroopType, tacticIds: string[], ruler = false): Officer {
  const [martial, intellect, command, defense, politics, charisma] = attributes;
  return { id, name, factionId, cityId, expeditionUnitId: null, captorFactionId: null, status: 'stationed', baseAttributes: { martial, intellect, command, defense, politics, charisma }, archetype: ruler ? 'ruler' : 'commander', loyalty: 80, experience: 0, level: 0, troopLimit: officerCarryCap({ baseAttributes: { command }, level: 0 }), troops: 0, stamina: 100, troopType, tacticIds: tacticIds.slice(), equipmentIds: [], statusEffects: [], morale: 80, compatibility: 50, discovered: true, discoveryCityId: cityId, availableFromYear: 200, shakenMonths: 0 };
}
