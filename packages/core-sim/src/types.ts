import type { PrngSnapshot } from './prng.js';

export type RuleMode = 'classic' | 'modernized';
export type Terrain = 'plain' | 'water' | 'mountain';
export type TroopType = 'mobile' | 'guard';
export type OfficerStatus = 'stationed' | 'on-expedition' | 'inactive' | 'captured';
export type Phase = 'strategic' | 'battle' | 'ended';
export type BattleType = 'field' | 'siege';
export type StatusEffect = { kind: 'disrupted' | 'rallied'; remainingRounds: number };

export interface City {
  id: string; name: string; factionId: string | null; defense: number; fortified: boolean;
  stationedOfficers: string[]; population: number; farm: number; commerce: number;
  food: number; gold: number; garrison: number; edges: string[];
}
export interface Faction { id: string; name: string; rulerOfficerId: string; successorOfficerId: string; player: boolean; endedTurn: boolean; commandsRemaining: number; ended?: boolean; }
export interface Officer {
  id: string; name: string; factionId: string | null; cityId: string | null; expeditionUnitId: string | null;
  status: OfficerStatus; baseAttributes: { martial: number; intellect: number; command: number; defense: number };
  experience: number; level: number; troopLimit: number; troops: number; stamina: number; troopType: TroopType;
  tacticIds: string[]; equipmentIds: string[]; statusEffects: StatusEffect[];
}
export interface Equipment { id: string; name: string; defenseModifier: number; holderOfficerId: string | null; }
export interface Tactic { id: string; name: string; category: 'control' | 'support'; range: number; staminaCost: number; }
export interface Edge { id: string; from: string; to: string; transitLoss: number; }
export interface BattleTile { x: number; y: number; terrain: Terrain; }
export interface BattleUnit { id: string; officerId: string | null; factionId: string | null; x: number; y: number; troops: number; stamina: number; acted: boolean; statusEffects: StatusEffect[]; }
export interface PendingDuel { challengerUnitId: string; challengedUnitId: string; }
export interface Battle { id: string; type: BattleType; attackerFactionId: string; defenderFactionId: string | null; sourceCityId: string; targetCityId: string; activeFactionId: string; round: number; turnLimit: number; gateDefense: number; tiles: BattleTile[]; units: BattleUnit[]; pendingDuel: PendingDuel | null; }
export interface RestorePoint { kind: 'month-start' | 'pre-dispatch' | 'post-battle'; month: number; step: number; }
export interface SimEvent { type: string; step: number; [key: string]: unknown; }
export interface EventLog { readonly events: readonly SimEvent[]; }
export interface State {
  version: 1; ruleMode: RuleMode; year: number; month: number; step: number; phase: Phase; ended: boolean;
  activeFactionId: string; cities: City[]; factions: Faction[]; officers: Officer[]; equipment: Equipment[];
  tactics: Tactic[]; edges: Edge[]; battle: Battle | null; prng: PrngSnapshot; events: SimEvent[];
  lastRestorePoint: RestorePoint; undoState: State | null; awards: string[];
}
export type Command =
  | { type: 'sample' } | { type: 'cancel' }
  | { type: 'developFarm' | 'developCommerce'; factionId: string; cityId: string }
  | { type: 'levyTroops'; factionId: string; cityId: string; amount: number }
  | { type: 'transportSupply'; factionId: string; fromCityId: string; toCityId: string; amount: number }
  | { type: 'recruitOfficer'; factionId: string; cityId: string; officerId: string }
  | { type: 'transferEquipment'; factionId: string; equipmentId: string; officerId: string }
  | { type: 'changeTroopType'; factionId: string; officerId: string; troopType: TroopType }
  | { type: 'dispatchExpedition'; factionId: string; sourceCityId: string; targetCityId: string; commanderId: string; troops?: number }
  | { type: 'endFactionTurn'; factionId: string }
  | { type: 'batchDomestic'; factionId: string; commands: Array<Extract<Command, { type: 'developFarm' | 'developCommerce' | 'levyTroops' }>> }
  | { type: 'undoLastCommand' }
  | { type: 'battleMove'; unitId: string; x: number; y: number }
  | { type: 'battleAttack'; attackerUnitId: string; defenderUnitId: string }
  | { type: 'battleUseTactic'; unitId: string; targetUnitId: string; tacticId: string }
  | { type: 'battleChallengeDuel'; challengerUnitId: string; challengedUnitId: string }
  | { type: 'battleRespondDuel'; response: 'accept' | 'decline' }
  | { type: 'battleRetreat'; unitId?: string }
  | { type: 'battleEndTurn' };
export interface Transition { outcome: 'applied' | 'invalid' | 'cancelled'; state: State; eventLog: SimEvent[]; reason?: string; }
export interface CommandPreview { valid: boolean; reason?: string; damageBounds?: { min: number; max: number }; successProbability?: number; reachable?: Array<{ x: number; y: number }>; }
export interface ValidationResult { valid: boolean; errors: string[]; }
export interface SaveEnvelope { saveVersion: 1; ruleMode: RuleMode; state: Omit<State, 'undoState'>; prng: PrngSnapshot; stateDigest: string; }
export class SaveRejectedError extends Error { readonly eventType: 'event-save-rejected' | 'event-load-rejected'; constructor(message: string, eventType: 'event-save-rejected' | 'event-load-rejected') { super(message); this.name = 'SaveRejectedError'; this.eventType = eventType; } }
export interface DerivedAttributes { martial: number; intellect: number; command: number; defense: number; troopLimit: number; stamina: number; }
