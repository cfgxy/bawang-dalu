export interface FactionAiPersonality {
  factionId: string;
  name: string;
  archetype: string;
  openingDomesticMonths: number;
  aggression: number;
  developmentBias: number;
  diplomacyBias: number;
  minPowerRatio: { normal: number; vulnerable: number; capital: number };
  postCampaignCooldownMonths: number;
  sourceGarrisonFloor: number;
  minRetainedOfficers: number;
  foodReserveMonths: number;
  minSourceDefense: number;
  historicalRivals: string[];
  historicalAffinities: Record<string, number>;
  retreatResolve: number;
}

const profiles: Record<string, FactionAiPersonality> = {
  'faction-001': { factionId: 'faction-001', name: '曹操', archetype: 'pragmatic-hegemon', openingDomesticMonths: 2, aggression: .62, developmentBias: 1.22, diplomacyBias: .70, minPowerRatio: { normal: 2.35, vulnerable: 1.40, capital: 3.60 }, postCampaignCooldownMonths: 2, sourceGarrisonFloor: 450, minRetainedOfficers: 1, foodReserveMonths: 4, minSourceDefense: 20, historicalRivals: ['faction-002'], historicalAffinities: { 'faction-003': .2 }, retreatResolve: .55 },
  'faction-002': { factionId: 'faction-002', name: '袁绍', archetype: 'proud-warlord', openingDomesticMonths: 3, aggression: .68, developmentBias: 1.12, diplomacyBias: .42, minPowerRatio: { normal: 2.75, vulnerable: 1.65, capital: 4.00 }, postCampaignCooldownMonths: 3, sourceGarrisonFloor: 600, minRetainedOfficers: 1, foodReserveMonths: 4, minSourceDefense: 22, historicalRivals: ['faction-001'], historicalAffinities: { 'faction-006': .35, 'faction-004': .25 }, retreatResolve: .50 },
  'faction-006': { factionId: 'faction-006', name: '刘备', archetype: 'benevolent-survivor', openingDomesticMonths: 4, aggression: .34, developmentBias: 1.32, diplomacyBias: .90, minPowerRatio: { normal: 2.70, vulnerable: 1.65, capital: 4.20 }, postCampaignCooldownMonths: 3, sourceGarrisonFloor: 550, minRetainedOfficers: 1, foodReserveMonths: 4, minSourceDefense: 22, historicalRivals: ['faction-001'], historicalAffinities: { 'faction-003': .55, 'faction-004': .65, 'faction-002': .30 }, retreatResolve: .62 },
  'faction-003': { factionId: 'faction-003', name: '孙权', archetype: 'maritime-consolidator', openingDomesticMonths: 3, aggression: .48, developmentBias: 1.28, diplomacyBias: .75, minPowerRatio: { normal: 2.55, vulnerable: 1.55, capital: 4.00 }, postCampaignCooldownMonths: 3, sourceGarrisonFloor: 600, minRetainedOfficers: 1, foodReserveMonths: 4, minSourceDefense: 25, historicalRivals: ['faction-004', 'faction-001'], historicalAffinities: { 'faction-006': .45 }, retreatResolve: .58 },
  'faction-004': { factionId: 'faction-004', name: '刘表', archetype: 'conservative-governor', openingDomesticMonths: 5, aggression: .22, developmentBias: 1.42, diplomacyBias: .85, minPowerRatio: { normal: 3.00, vulnerable: 1.85, capital: 4.40 }, postCampaignCooldownMonths: 4, sourceGarrisonFloor: 650, minRetainedOfficers: 1, foodReserveMonths: 5, minSourceDefense: 25, historicalRivals: ['faction-003'], historicalAffinities: { 'faction-006': .65, 'faction-002': .25 }, retreatResolve: .45 },
  'faction-005': { factionId: 'faction-005', name: '刘璋', archetype: 'isolationist-lord', openingDomesticMonths: 6, aggression: .18, developmentBias: 1.48, diplomacyBias: .82, minPowerRatio: { normal: 3.20, vulnerable: 2.00, capital: 4.60 }, postCampaignCooldownMonths: 5, sourceGarrisonFloor: 650, minRetainedOfficers: 1, foodReserveMonths: 5, minSourceDefense: 25, historicalRivals: [], historicalAffinities: { 'faction-004': .35, 'faction-006': .35 }, retreatResolve: .42 },
};
const fallback: FactionAiPersonality = { factionId: 'custom-faction-007', name: '自定义势力', archetype: 'custom', openingDomesticMonths: 3, aggression: .50, developmentBias: 1.20, diplomacyBias: .70, minPowerRatio: { normal: 2.50, vulnerable: 1.50, capital: 3.80 }, postCampaignCooldownMonths: 2, sourceGarrisonFloor: 500, minRetainedOfficers: 1, foodReserveMonths: 4, minSourceDefense: 20, historicalRivals: [], historicalAffinities: {}, retreatResolve: .55 };

/** Returns a fresh profile so callers cannot mutate the shared personality table. */
export function getFactionAiPersonality(factionId: string): FactionAiPersonality {
  const source = profiles[factionId] ?? fallback;
  return { ...source, minPowerRatio: { ...source.minPowerRatio }, historicalRivals: [...source.historicalRivals], historicalAffinities: { ...source.historicalAffinities } };
}

export function computeUnitWithdrawThresholds(input: { moraleThreshold?: number; troopRatioThreshold?: number; isRuler?: boolean; safeRetreat?: boolean; martial?: number; retreatResolve?: number }) {
  const resolve = input.retreatResolve ?? .55;
  let moraleThreshold = input.moraleThreshold ?? 25;
  let troopRatioThreshold = input.troopRatioThreshold ?? .22;
  if (input.isRuler && input.safeRetreat !== false) { moraleThreshold += 5; troopRatioThreshold += .05; }
  if ((input.martial ?? 0) >= 85) { moraleThreshold -= 5; troopRatioThreshold -= .04; }
  moraleThreshold += (0.55 - resolve) * 10;
  troopRatioThreshold += (0.55 - resolve) * .08;
  return {
    moraleThreshold: Math.max(18, Math.min(35, moraleThreshold)),
    troopRatioThreshold: Math.max(.15, Math.min(.30, troopRatioThreshold)),
  };
}

// Kept structural and dependency-free for the battle AI. The combat worker may supply richer context.
export function shouldUnitTacticalWithdraw(input: { morale?: number; troops: number; initialTroops?: number; round?: number; moraleThreshold?: number; troopRatioThreshold?: number; isRuler?: boolean; safeRetreat?: boolean; martial?: number; retreatResolve?: number; canMedicineRescue?: boolean }): boolean {
  const initial = Math.max(1, input.initialTroops ?? input.troops);
  const thresholds = computeUnitWithdrawThresholds(input);
  const moraleThreshold = thresholds.moraleThreshold;
  const troopRatioThreshold = thresholds.troopRatioThreshold;
  const morale = input.morale ?? 80;
  if (input.canMedicineRescue && morale > moraleThreshold) return false;
  const worn = (input.round ?? 0) >= 2 || input.troops < initial || morale <= moraleThreshold;
  return worn && (morale <= moraleThreshold || input.troops / initial <= troopRatioThreshold);
}
export function shouldArmyTacticalRetreat(input: { avgMorale: number; ownForce: number; initialForce: number; rivalForce: number; safeRetreat?: boolean }): boolean {
  return Boolean(input.safeRetreat) && (input.avgMorale <= 28 || input.ownForce / Math.max(1, input.initialForce) <= .28 && input.ownForce * 1.8 < input.rivalForce);
}
