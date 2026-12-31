import type { PrngSnapshot } from './prng.js';

export type RuleMode = 'classic' | 'modernized';
export type Terrain = 'plain' | 'water' | 'mountain' | 'forest' | 'wall' | 'gate' | 'camp';
export type CityRank = 'capital' | 'commandery' | 'pass' | 'neutral';
export type RouteKind = 'road' | 'water' | 'mountain';
export type TroopType = 'mobile' | 'guard' | 'naval' | 'archer';
export type AiDifficulty = 'classic' | 'standard' | 'advanced';
export type ScenarioId = 'national-campaign';
export type FormationId = 'fish' | 'arrow' | 'snake' | 'crane' | 'round';
export type WindDir = 'n' | 'e' | 's' | 'w';
export type ResourceTier = 'tight' | 'standard' | 'abundant';
export interface GameRules { noAgingDeath: boolean; noBattleDeath: boolean; resourceTier: ResourceTier; }
export interface GameOptions { scenarioId?: ScenarioId; playerFactionId?: string; aiDifficulty?: AiDifficulty; gameRules?: Partial<GameRules>; customFaction?: import('./v3CustomFaction.js').CustomFactionConfig; }
export type DelegationPolicy = 'balanced' | 'farm' | 'commerce' | 'defense' | 'pacify';
export type RearDelegationPolicy = 'grain' | 'levy' | 'balanced';
export interface RearDelegationEntry { policy: RearDelegationPolicy; paused?: boolean; pausedReason?: string; }
export interface DiplomaticRelation { factionIds: [string, string]; status: 'war' | 'truce'; truceRemainingMonths: number; }
export interface UndoAuditEntry { step: number; undoneCommandType: string; restoredStep: number; }
export type OfficerStatus = 'stationed' | 'on-expedition' | 'inactive' | 'captured' | 'dead';
export type OfficerArchetype = 'ruler' | 'strategist' | 'warrior' | 'commander' | 'admiral' | 'civil';
export type Phase = 'strategic' | 'prebattle' | 'battle' | 'ended';
export const MAX_BATTLE_OFFICERS = 5;
export interface BattleEconomyLedger {
  preTotal: { troops: number; gold: number; food: number };
  cityVault: { troops: number; gold: number; food: number };
  carried: { troops: number; gold: number; food: number };
  inBattleConsumed: { troops: number; gold: number; food: number };
  winnerRecoveredWounded: { troops: number; gold: number; food: number };
  spoils: { troops: number; gold: number; food: number };
  escapeLoss: { troops: number; gold: number; food: number };
  postWinner: { troops: number; gold: number; food: number };
  postLoserRetreated: { troops: number; gold: number; food: number };
  conserved: boolean;
}
export interface PreBattlePreparation {
  mode: 'active' | 'defense' | 'wave'; controllingFactionId: string; attackerFactionId: string; defenderFactionId: string | null;
  sourceCityId: string; targetCityId: string; waveIndex: number; selectedOfficerIds: string[]; commanderId: string | null;
  troopAllocations: Record<string, number>; troopTypes: Record<string, TroopType>; carriedGold: number; supplyFood: number;
  positions: Record<string, 'gate' | 'inner' | 'flank' | 'front' | 'main' | 'rear'>; retreatCandidates: string[];
  isIsolatedCity: boolean; excludedOfficerIds: string[]; ledger: BattleEconomyLedger; priorBattleSnapshot: Battle | null;
  openedState?: State; expedition?: { factionId: string; sourceCityId: string; targetCityId: string; commanderId: string; officerIds?: string[]; supplyFood?: number; troops?: number; formation?: FormationId };
}
export type BattleType = 'field' | 'siege';
export type StatusEffect = { kind: 'disrupted' | 'rallied' | 'burning' | 'slowed' | 'fortified'; remainingRounds: number };

export interface City {
  id: string; name: string; factionId: string | null; defense: number; fortified: boolean;
  stationedOfficers: string[]; population: number; farm: number; commerce: number;
  food: number; gold: number; garrison: number; edges: string[];
  order?: number; cityMultiplier?: number; starving?: boolean; cooldownMonths?: number;
  x?: number; y?: number; region?: string; rank?: CityRank; delegation?: DelegationPolicy | null;
}
export interface Faction { id: string; name: string; rulerOfficerId: string; successorOfficerId: string | null; player: boolean; endedTurn: boolean; commandsRemaining: number; orderCap?: number; ordersUsedThisTurn?: number; ended?: boolean; }
export interface Officer {
  id: string; name: string; factionId: string | null; cityId: string | null; expeditionUnitId: string | null; captorFactionId: string | null;
  status: OfficerStatus; baseAttributes: { martial: number; intellect: number; command: number; defense: number; politics?: number; charisma?: number };
  courtesyName?: string; bio?: string; archetype?: OfficerArchetype;
  loyalty: number; appearance?: { silhouette: number; palette: number; accessory: number }; portraitSeed?: number;
  experience: number; level: number; troopLimit: number; troops: number; stamina: number; troopType: TroopType;
  tacticIds: string[]; equipmentIds: string[]; statusEffects: StatusEffect[];
  morale?: number; compatibility?: number; nativePlace?: string; sourceRef?: string; discovered?: boolean;
  discoveryCityId?: string | null; availableFromYear?: number; shakenMonths?: number; actedStrategicThisTurn?: boolean;
}
export interface Equipment { id: string; name: string; category: 'weapon' | 'armor' | 'mount' | 'book' | 'aid'; defenseModifier: number; martialModifier?: number; intellectModifier?: number; commandModifier?: number; politicsModifier?: number; movementModifier?: number; holderOfficerId: string | null; ownerType?: 'officer' | 'cityVault' | 'factionVault' | 'lost'; ownerCityId?: string | null; ownerFactionId?: string | null; discoveryCityId?: string | null; }
export interface Tactic { id: string; name: string; category: 'control' | 'support'; range: number; staminaCost: number; effect?: StatusEffect['kind']; }
export interface Edge { id: string; from: string; to: string; transitLoss: number; routeKind?: RouteKind; corridor?: string; }
export interface BattleTile { x: number; y: number; terrain: Terrain; surface?: string; fuel?: 0 | 1 | 2 | 3; structure?: string | null; burnState?: 'dry' | 'burning' | 'charred'; ttl?: number; bornRound?: number | null; rootId?: string | null; spent?: boolean; wetThrough?: number | null; fireCooldownUntilRound?: number; hasWarehouse?: boolean; warehouseDetonated?: boolean; }
export interface BattleUnit { id: string; officerId: string | null; factionId: string | null; x: number; y: number; troops: number; woundedTroops: number; killedTroops: number; stamina: number; morale?: number; initialTroops?: number; damageDealt?: number; tacticSuccesses?: number; acted: boolean; statusEffects: StatusEffect[]; eliminated?: boolean; fate?: 'captured' | 'dead' | 'routed' | 'retreated'; retreatCityId?: string; maxTroops?: number; weaponDurability?: number; maxDurability?: number; healingItems?: number; maxHealingItems?: number; burningTurns?: number; fireCooldownUntilRound?: number; }
export interface PendingDuel { challengerUnitId: string; challengedUnitId: string; }
export interface ActiveDuel {
  round: number; maxRounds: number; challengerId: string; defenderId: string;
  challengerStamina: number; defenderStamina: number; challengerHp: number; defenderHp: number;
  challengerMartial: number; defenderMartial: number; log: string[]; status: 'active' | 'resolved';
  winnerUnitId?: string | null; reason?: string;
}
export interface FireRoot { id: string; createdRound: number; createdOrder: number; tileIds: string[]; rallyTriggered: boolean; }
export interface Battle { id: string; type: BattleType; waveIndex?: number; economyLedger?: BattleEconomyLedger; attackerFactionId: string; defenderFactionId: string | null; commanderIds?: Partial<Record<string, string>>; activeFactionId: string; round: number; turnLimit: number; gateDefense: number; formations?: Partial<Record<string, FormationId>>; formationChangedSides?: string[]; traitTriggers?: Record<string, string[]>; traitMonthlyCommerce?: Record<string, string>; naturalWind?: WindDir; plannedNaturalWind?: WindDir; plannedWindRound?: number; windCursor?: number; fireCursor?: number; windOverride?: { dir: WindDir; remainingEnvSteps: number; lockedRound: number } | null; windUsedSides?: Array<'attacker' | 'defender'>; fireAttempts?: Array<'attacker' | 'defender'>; fireRoots?: FireRoot[]; fireRootSequence?: number; fireRound?: number; fireRoundStartTroops?: Record<string, number>; fireDamageByUnit?: Record<string, number>; fireMoraleByUnit?: Record<string, number>; fireChain?: number; sourceCityId: string; targetCityId: string; maxGateHp?: number; width?: number; height?: number; mapTemplate?: string; attackerSupply?: number; attackerSupplyInitial?: number; attackerCarriedGold?: number; defenderSupply?: number; defenderSupplyInitial?: number; defenderFoodConsumed?: number; attackerStarveRounds?: number; defenderStarveRounds?: number; tiles: BattleTile[]; units: BattleUnit[]; pendingDuel: PendingDuel | null; activeDuel?: ActiveDuel | null; gates?: Array<{ x: number; y: number; gateHp: number; maxGateHp: number }>; attackerCamp?: { x: number; y: number }; defenderCamp?: { x: number; y: number }; duelDeclinedFactions?: string[]; attackerInitialTroops?: number; defenderInitialTroops?: number; }
export interface RestorePoint { kind: 'month-start' | 'pre-dispatch' | 'post-battle'; month: number; step: number; }
export interface SimEvent { type: string; step: number; [key: string]: unknown; }
export interface EventLog { readonly events: readonly SimEvent[]; }
export interface State {
  version: 1; ruleMode: RuleMode; year: number; month: number; step: number; phase: Phase; ended: boolean;
  activeFactionId: string; cities: City[]; factions: Faction[]; officers: Officer[]; equipment: Equipment[];
  tactics: Tactic[]; edges: Edge[]; battle: Battle | null; prng: PrngSnapshot; events: SimEvent[];
  scenarioId: ScenarioId; aiDifficulty: AiDifficulty; diplomacy: DiplomaticRelation[]; prebattle?: PreBattlePreparation | null;
  lastRestorePoint: RestorePoint; undoState: State | null; undoAudit: UndoAuditEntry[]; awards: string[];
  traitMonthlyCommerce?: Record<string, string>;
  searchMissStreaks?: Record<string, number>; searchClues?: Record<string, string[]>;
  rearDelegation?: Record<string, RearDelegationEntry>; rearDelegationCursor?: Record<string, string>;
  gameRules?: GameRules;
  customFactionMeta?: { factionId: string; flagColor: number; flagPattern: number; siteCityId: string; challengeMode: true };
}
export type DomesticCommand =
  | { type: 'developFarm' | 'developCommerce'; factionId: string; cityId: string; officerId?: string }
  | { type: 'pacifyCity'; factionId: string; cityId: string; officerId?: string }
  | { type: 'buildDefense'; factionId: string; cityId: string; officerId?: string }
  | { type: 'levyTroops'; factionId: string; cityId: string; officerId?: string; amount: number };
export type Command =
  | { type: 'sample' } | { type: 'cancel' }
  | DomesticCommand
  | { type: 'setDelegation'; factionId: string; cityId: string; policy: DelegationPolicy }
  | { type: 'clearDelegation'; factionId: string; cityId: string }
  | { type: 'setRearDelegation'; factionId: string; cityId: string; policy: RearDelegationPolicy }
  | { type: 'clearRearDelegation'; factionId: string; cityId?: string }
  | { type: 'persuadePrisoner'; factionId: string; cityId: string; officerId: string }
  | { type: 'releasePrisoner'; factionId: string; officerId: string }
  | { type: 'dismissPrisoner'; factionId: string; officerId: string }
  | { type: 'proposeTruce'; factionId: string; targetFactionId: string; durationMonths: number }
  | { type: 'demandSurrender'; factionId: string; targetFactionId: string }
  | { type: 'transportSupply'; factionId: string; fromCityId: string; toCityId: string; amount: number; resource?: 'food' | 'gold' }
  | { type: 'tradeFood'; factionId: string; cityId: string; amount: number; direction: 'buy' | 'sell' }
  | { type: 'assignTroops'; factionId: string; cityId: string; officerId: string; delta: number }
  | { type: 'refillCityTroops'; factionId: string; cityId: string; officerId?: string }
  | { type: 'moveOfficer'; factionId: string; officerId: string; toCityId: string; withTroops?: boolean }
  | { type: 'searchCity'; factionId: string; cityId: string; officerId?: string }
  | { type: 'rewardOfficer'; factionId: string; officerId: string; reward: 'gold' | 'food'; amount: number }
  | { type: 'transferEquipment'; factionId: string; equipmentId: string; officerId: string }
  | { type: 'recruitOfficer'; factionId: string; cityId: string; officerId: string }
  | { type: 'changeTroopType'; factionId: string; officerId: string; troopType: TroopType }
  | { type: 'dispatchExpedition'; factionId: string; sourceCityId: string; targetCityId: string; commanderId: string; officerIds?: string[]; supplyFood?: number; troops?: number; formation?: FormationId }
  | { type: 'openPrebattle'; factionId: string; sourceCityId: string; targetCityId: string; commanderId: string; officerIds?: string[]; supplyFood?: number; troops?: number; formation?: FormationId }
  | { type: 'updatePrebattle'; selectedOfficerIds?: string[]; commanderId?: string; troopAllocations?: Record<string, number>; troopTypes?: Record<string, TroopType>; carriedGold?: number; supplyFood?: number; positions?: PreBattlePreparation['positions'] }
  | { type: 'confirmPrebattle' | 'cancelPrebattle' | 'retreatPrebattle' | 'surrenderPrebattle'; targetCityId?: string }
  | { type: 'endFactionTurn'; factionId: string }
  | { type: 'batchDomestic'; factionId: string; commands: DomesticCommand[] }
  | { type: 'undoLastCommand' }
  | { type: 'battleMove'; unitId: string; x: number; y: number }
  | { type: 'battleWait'; unitId: string }
  | { type: 'battleAttack'; attackerUnitId: string; defenderUnitId: string; moveTo?: { x: number; y: number } }
  | { type: 'battleUseTactic'; unitId: string; targetUnitId?: string; targetPoint?: { x: number; y: number }; tacticId: string; moveTo?: { x: number; y: number } }
  | { type: 'battleUseItem'; unitId: string; itemKind?: 'medicine'; moveTo?: { x: number; y: number } }
  | { type: 'battleBorrowWind'; unitId: string; direction: WindDir; moveTo?: { x: number; y: number } }
  | { type: 'battleQuenchWater'; unitId: string; x: number; y: number; moveTo?: { x: number; y: number } }
  | { type: 'battleDouseFire'; unitId: string; x: number; y: number; moveTo?: { x: number; y: number } }
  | { type: 'battleChangeFormation'; formation: FormationId }
  | { type: 'battleChallengeDuel'; challengerUnitId: string; challengedUnitId: string; moveTo?: { x: number; y: number } }
  | { type: 'battleRespondDuel'; response: 'accept' | 'decline' }
  | { type: 'duelAction'; factionId: string; action: 'steady' | 'strike' | 'guard' | 'retreat'; skipToEnd?: boolean }
  | { type: 'battleRetreat'; unitId?: string; targetCityId?: string }
  | { type: 'battleEndTurn' };
export interface Transition { outcome: 'applied' | 'invalid' | 'cancelled'; state: State; eventLog: SimEvent[]; reason?: string; }
export interface CommandPreview { valid: boolean; reason?: string; levyCap?: number; maxAffordableAmount?: number; goldCost?: number; foodCost?: number; orderDelta?: number; populationDelta?: number; damageBounds?: { min: number; max: number }; successProbability?: number; reachable?: Array<{ x: number; y: number }>; chainAssists?: string[]; recoverableWounded?: number; }
export interface TacticFactor { key: string; label: string; delta: number; }
export interface TacticForecast {
  valid: boolean; reason?: string; chance: number | null; factors: TacticFactor[];
  damageBounds: { min: number; max: number } | null; effectSummary: string;
  staminaCost: number; staminaAfter: number; consumesAction: boolean;
  fireSpreadRisk?: { affectedTiles: number; threatensWarehouse: boolean; threatensFriendly: boolean };
  recoverableWounded?: number;
  triggeredTraits: string[];
}
export interface ValidationResult { valid: boolean; errors: string[]; }
export interface SaveEnvelope { saveVersion: 3; contentVersion: string; ruleMode: RuleMode; state: Omit<State, 'undoState'>; prng: PrngSnapshot; stateDigest: string; }
export class SaveRejectedError extends Error { readonly eventType: 'event-save-rejected' | 'event-load-rejected'; constructor(message: string, eventType: 'event-save-rejected' | 'event-load-rejected') { super(message); this.name = 'SaveRejectedError'; this.eventType = eventType; } }
export interface DerivedAttributes { martial: number; intellect: number; command: number; defense: number; troopLimit: number; stamina: number; }
