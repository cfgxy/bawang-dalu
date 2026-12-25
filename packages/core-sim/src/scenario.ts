import { historicalMetadata, historicalRoster } from './historicalOfficers.js';
import { seedPrng } from './prng.js';
import { tacticTierForIntellect } from './m1Formulas.js';
import { createNationalGame, SCENARIO_START_YEAR } from './nationalScenario.js';
import type { City, Edge, Equipment, Faction, GameOptions, Officer, State, Tactic, RuleMode, DerivedAttributes } from './types.js';

const names = ['曹操', '夏侯惇', '荀彧', '许褚', '郭嘉', '庞统', '赵云', '诸葛亮', '刘备', '关羽', '张飞', '简雍'];

export function createSliceScenario(ruleMode: RuleMode = 'classic', seed = 1, options: GameOptions = {}): State {
  const edges: Edge[] = [
    { id: 'edge-001', from: 'city-001', to: 'city-002', transitLoss: 5 },
    { id: 'edge-002', from: 'city-002', to: 'city-003', transitLoss: 5 },
    { id: 'edge-003', from: 'city-003', to: 'city-004', transitLoss: 5 },
    { id: 'edge-004', from: 'city-004', to: 'city-005', transitLoss: 5 },
    { id: 'edge-005', from: 'city-005', to: 'city-001', transitLoss: 5 },
  ];
  const cityInfo: Array<[string, string, string | null, number, boolean, string[]]> = [
    ['city-001', '许昌', 'faction-001', 60, true, ['officer-001', 'officer-002']],
    ['city-002', '陈留', 'faction-001', 40, true, ['officer-003', 'officer-004']],
    ['city-003', '新野', null, 0, false, []],
    ['city-004', '襄阳', 'faction-002', 40, true, ['officer-009', 'officer-010']],
    ['city-005', '江陵', 'faction-002', 60, true, ['officer-011', 'officer-012']],
  ];
  const cities: City[] = cityInfo.map(([id, name, factionId, defense, fortified, stationedOfficers]) => ({
    id, name, factionId, defense, fortified, stationedOfficers: [...stationedOfficers], population: 800,
    farm: 50, commerce: 50, food: 700, gold: 500, garrison: id === 'city-003' ? 35 : 180,
    edges: edges.filter((edge) => edge.from === id || edge.to === id).map((edge) => edge.id),
  }));
  const factions: Faction[] = [
    { id: 'faction-001', name: '曹操军', rulerOfficerId: 'officer-001', successorOfficerId: 'officer-002', player: true, endedTurn: false, commandsRemaining: 4 },
    { id: 'faction-002', name: '刘备军', rulerOfficerId: 'officer-009', successorOfficerId: 'officer-010', player: false, endedTurn: false, commandsRemaining: 4 },
  ];
  const officers: Officer[] = names.map((name, index) => {
    const id = `officer-${String(index + 1).padStart(3, '0')}`;
    const stationedCity = cities.find((city) => city.stationedOfficers.includes(id));
    const factionId = stationedCity?.factionId ?? null;
    const experience = id === 'officer-001' ? 95 : 0;
    const intellect = 45 + (index % 5) * 10;
    return {
      id, name, ...historicalMetadata(historicalRoster.find(([candidate]) => candidate === name)!),
      factionId, cityId: stationedCity?.id ?? null, expeditionUnitId: null, captorFactionId: null, loyalty: 75,
      status: stationedCity ? 'stationed' : 'inactive',
      baseAttributes: { martial: 55 + (index % 5) * 5, intellect, command: 50 + (index % 4) * 5, defense: 30 + (index % 5) * 4 },
      experience, level: 0, troopLimit: 220, troops: stationedCity ? 130 : 0, stamina: 100,
      troopType: index % 2 === 0 ? 'mobile' : 'guard', tacticIds: tacticTierForIntellect(intellect) > 0 ? ['tactic-disrupt'] : [],
      equipmentIds: id === 'officer-001' ? ['equipment-001'] : [], statusEffects: [],
    };
  });
  const equipment: Equipment[] = [{ id: 'equipment-001', name: '玄铠', category: 'armor', defenseModifier: 12, holderOfficerId: 'officer-001' }];
  const tactics: Tactic[] = [
    { id: 'tactic-disrupt', name: '扰乱', category: 'control', range: 2, staminaCost: 12 },
    { id: 'tactic-rally', name: '鼓舞', category: 'support', range: 2, staminaCost: 10 },
  ];
  return {
    version: 1, ruleMode, year: SCENARIO_START_YEAR, month: 0, step: 0, phase: 'strategic', ended: false,
    scenarioId: 'five-city', aiDifficulty: 'standard', diplomacy: [{ factionIds: ['faction-001', 'faction-002'], status: 'war', truceRemainingMonths: 0 }],
    activeFactionId: 'faction-001', cities, factions, officers, equipment, tactics, edges,
    battle: null, prng: seedPrng(seed), events: [], lastRestorePoint: { kind: 'month-start', month: 0, step: 0 },
    undoState: null, undoAudit: [], awards: [],
  };
}

export function listScenarios() {
  return [{ id: 'five-city', cityCount: 5, factionCount: 2 }, { id: 'national-campaign', cityCount: 24, factionCount: 6 }] as const;
}

export function createGame(ruleMode: RuleMode = 'classic', seed = 1, options: GameOptions = {}): State {
  if (options.scenarioId === 'national-campaign') {
    const state = createNationalGame(ruleMode, seed, options);
    Object.defineProperty(state, 'ruleset', { value: options.ruleset ?? 'v2', writable: true, configurable: true, enumerable: options.ruleset === 'v3-p1' || options.ruleset === 'v3-p2' });
    if (options.mapRevision) state.mapRevision = options.mapRevision;
    return state;
  }
  const state = createSliceScenario(ruleMode, seed, options);
  Object.defineProperty(state, 'ruleset', { value: options.ruleset ?? 'v2', writable: true, configurable: true, enumerable: options.ruleset === 'v3-p1' || options.ruleset === 'v3-p2' });
  if (options.mapRevision) state.mapRevision = options.mapRevision;
  if (options.aiDifficulty) state.aiDifficulty = options.aiDifficulty;
  if (options.ruleset === 'v3-p2') state.gameRules = { noAgingDeath: true, noBattleDeath: true, resourceTier: 'standard', ...(options.gameRules ?? {}) };
  if (options.playerFactionId !== undefined) {
    if (!state.factions.some(({ id }) => id === options.playerFactionId)) throw new RangeError('Unknown player faction');
    for (const faction of state.factions) faction.player = faction.id === options.playerFactionId;
    state.activeFactionId = options.playerFactionId;
  }
  return state;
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
