import { seedPrng } from './prng.js';
import { tacticTierForIntellect } from './m1Formulas.js';
import type { City, Edge, Equipment, Faction, Officer, State, Tactic, BattleUnit, DerivedAttributes, RuleMode } from './types.js';

const names = ['林岳', '沈舟', '周珩', '陆明', '韩策', '许远', '顾宁', '唐恪', '苏峻', '严韬', '叶昭', '程远'];

export function createSliceScenario(ruleMode: RuleMode = 'classic', seed = 1): State {
  const edges: Edge[] = [
    { id: 'edge-001', from: 'city-001', to: 'city-002', transitLoss: 5 },
    { id: 'edge-002', from: 'city-002', to: 'city-003', transitLoss: 5 },
    { id: 'edge-003', from: 'city-003', to: 'city-004', transitLoss: 5 },
    { id: 'edge-004', from: 'city-004', to: 'city-005', transitLoss: 5 },
    { id: 'edge-005', from: 'city-005', to: 'city-001', transitLoss: 5 },
  ];
  const cityInfo: Array<[string, string, string | null, number, boolean, string[]]> = [
    ['city-001', '东望城', 'faction-001', 60, true, ['officer-001', 'officer-002']],
    ['city-002', '清河镇', 'faction-001', 40, true, ['officer-003', 'officer-004']],
    ['city-003', '石桥驿', null, 0, false, []],
    ['city-004', '西岭寨', 'faction-002', 40, true, ['officer-009', 'officer-010']],
    ['city-005', '北关城', 'faction-002', 60, true, ['officer-011', 'officer-012']],
  ];
  const cities: City[] = cityInfo.map(([id, name, factionId, defense, fortified, stationedOfficers]) => ({
    id, name, factionId, defense, fortified, stationedOfficers: [...stationedOfficers], population: 800,
    farm: 50, commerce: 50, food: 700, gold: 500, garrison: id === 'city-003' ? 35 : 180,
    edges: edges.filter((edge) => edge.from === id || edge.to === id).map((edge) => edge.id),
  }));
  const factions: Faction[] = [
    { id: 'faction-001', name: '苍岚军', rulerOfficerId: 'officer-001', successorOfficerId: 'officer-002', player: true, endedTurn: false, commandsRemaining: 4 },
    { id: 'faction-002', name: '玄岳军', rulerOfficerId: 'officer-009', successorOfficerId: 'officer-010', player: false, endedTurn: false, commandsRemaining: 4 },
  ];
  const officers: Officer[] = names.map((name, index) => {
    const id = `officer-${String(index + 1).padStart(3, '0')}`;
    const stationedCity = cities.find((city) => city.stationedOfficers.includes(id));
    const factionId = stationedCity?.factionId ?? null;
    const experience = id === 'officer-001' ? 95 : 0;
    const intellect = 45 + (index % 5) * 10;
    return {
      id, name, factionId, cityId: stationedCity?.id ?? null, expeditionUnitId: null,
      status: stationedCity ? 'stationed' : 'inactive',
      baseAttributes: { martial: 55 + (index % 5) * 5, intellect, command: 50 + (index % 4) * 5, defense: 30 + (index % 5) * 4 },
      experience, level: 0, troopLimit: 220, troops: stationedCity ? 130 : 0, stamina: 100,
      troopType: index % 2 === 0 ? 'mobile' : 'guard', tacticIds: tacticTierForIntellect(intellect) > 0 ? ['tactic-disrupt'] : [],
      equipmentIds: id === 'officer-001' ? ['equipment-001'] : [], statusEffects: [],
    } as Officer;
  });
  const equipment: Equipment[] = [{ id: 'equipment-001', name: '玄铁甲', defenseModifier: 12, holderOfficerId: 'officer-001' }];
  const tactics: Tactic[] = [
    { id: 'tactic-disrupt', name: '扰阵', category: 'control', range: 2, staminaCost: 12 },
    { id: 'tactic-rally', name: '振军', category: 'support', range: 2, staminaCost: 10 },
  ];
  const tiles = [];
  for (let y = 0; y < 5; y += 1) for (let x = 0; x < 7; x += 1) {
    const terrain = (x + y) % 5 === 0 ? 'water' : (x * 2 + y) % 6 === 0 ? 'mountain' : 'plain';
    tiles.push({ x, y, terrain });
  }
  return {
    version: 1, ruleMode, year: 1, month: 0, step: 0, phase: 'strategic', ended: false,
    activeFactionId: 'faction-001', cities, factions, officers, equipment, tactics, edges,
    battle: null, prng: seedPrng(seed), events: [], lastRestorePoint: { kind: 'month-start', month: 0, step: 0 },
    undoState: null, awards: [],
  };
}

export const createGame = createSliceScenario;

export function derivedOfficerAttributes(state: State, officerId: string): DerivedAttributes {
  const officer = state.officers.find((item) => item.id === officerId);
  if (!officer) throw new Error(`Unknown officer ${officerId}`);
  const battleUnit = state.battle?.units.find((unit) => unit.officerId === officerId);
  const effects = battleUnit?.statusEffects ?? officer.statusEffects;
  const equipmentBonus = officer.equipmentIds.reduce((sum, id) => sum + (state.equipment.find((item) => item.id === id)?.defenseModifier ?? 0), 0);
  const rallied = effects.some((effect) => effect.kind === 'rallied');
  const disrupted = effects.some((effect) => effect.kind === 'disrupted');
  return {
    martial: Math.max(0, officer.baseAttributes.martial + (rallied ? 8 : 0) - (disrupted ? 8 : 0)),
    intellect: officer.baseAttributes.intellect, command: officer.baseAttributes.command,
    defense: Math.max(0, officer.baseAttributes.defense + equipmentBonus),
    troopLimit: officer.troopLimit, stamina: Math.max(0, officer.stamina + (rallied ? 20 : 0) - (disrupted ? 20 : 0)),
  };
}
