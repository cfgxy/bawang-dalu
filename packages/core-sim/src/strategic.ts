import { drawUint32 } from './prng.js';
import { maybeSettle } from './battle.js';
import { createV3CityBattleMap } from './battleMaps.js';
import { commandQuotaForCityCount, clamp, marketFoodPrices, monthlyFoodUse, officerCarryCap, tradeFood as calculateTradeFood } from './nationalEconomy.js';
import { monthlyCityConsumption } from './factions.js';
import { creditCityInventory } from './m1Formulas.js';
import { activeOfficer, factionTurnOrder, relationBetween, returnPrisoner, rollOverMonth, settleFactions, syncEquipmentOwnership } from './factions.js';
import { initializeV3FireBattle } from './v3Fire.js';
import { traitIdForOfficer } from './v3Traits.js';
import { validFormation } from './v3Formations.js';
import { computeFactionOrderBudget, previewLevyV36 } from './v3Economy.js';
import { defenderSupplyCostPerRound, expeditionSupplyCostPerRound, V3_DEFAULT_SUPPLY_ROUNDS, V3_GARRISON_MOBILIZE_CAP, V3_GARRISON_MOBILIZE_RATIO } from './v3Rules.js';
import type { BattleEconomyLedger, City, Command, DelegationPolicy, DomesticCommand, PreBattlePreparation, State, SimEvent, Transition, CommandPreview, BattleUnit, BattleTile, RearDelegationPolicy } from './types.js';

export function estimateCityDefenseForce(state: State, cityId: string) {
  const city = state.cities.find((item) => item.id === cityId);
  if (!city) return { stationedOfficers: 0, stationedTroops: 0, projectedMobilized: 0, reserveGarrison: 0, totalFieldTroops: 0, gateCount: 0, wallDefense: 0 };
  const defenders = city.stationedOfficers.map((id) => state.officers.find((item) => item.id === id))
    .filter((item): item is NonNullable<typeof item> => Boolean(item && item.troops > 0))
    .sort((a, b) => (b.baseAttributes.command + b.baseAttributes.martial) - (a.baseAttributes.command + a.baseAttributes.martial)).slice(0, 5);
  let budget = defenders.length ? Math.min(Math.floor(city.garrison * V3_GARRISON_MOBILIZE_RATIO), V3_GARRISON_MOBILIZE_CAP) : 0;
  let projectedMobilized = 0;
  for (const item of defenders.slice().sort((a, b) => b.baseAttributes.command - a.baseAttributes.command || a.id.localeCompare(b.id))) {
    const amount = Math.min(Math.max(0, officerCarryCap(item) - item.troops), city.garrison - projectedMobilized, budget);
    projectedMobilized += amount; budget -= amount;
  }
  const stationedTroops = defenders.reduce((sum, item) => sum + item.troops, 0);
  const map = createV3CityBattleMap(city.id, city.defense);
  return { stationedOfficers: defenders.length, stationedTroops, projectedMobilized, reserveGarrison: Math.max(0, city.garrison - projectedMobilized), totalFieldTroops: defenders.length ? stationedTroops + projectedMobilized : city.garrison, gateCount: map.gates?.length ?? 0, wallDefense: city.defense };
}

function prebattlePlacementTile(battle: NonNullable<State['battle']>, slot: string, reserved: Set<string>, side: 'attacker' | 'defender') {
  const gate = (battle.gates ?? []).slice().sort((a, b) => Math.abs(a.x - 4) + Math.abs(a.y - 3) - (Math.abs(b.x - 4) + Math.abs(b.y - 3)) || a.y - b.y || a.x - b.x)[0] ?? { x: 4, y: 3 };
  const camp = battle.defenderCamp ?? { x: 7, y: 3 };
  return battle.tiles.filter((tile) => tile.terrain !== 'wall' && tile.terrain !== 'water' && tile.terrain !== 'gate'
    && (side === 'attacker' ? tile.x <= 4 : tile.x >= 4) && !reserved.has(`${tile.x},${tile.y}`))
    .sort((a, b) => {
      const score = (tile: BattleTile) => {
        if (side === 'attacker') {
          const penalty = tile.x > 4 ? 100 : 0;
          return slot === 'front' ? penalty + (4 - tile.x) + Math.abs(tile.y - 3) * 0.1
            : slot === 'rear' ? penalty + tile.x + Math.abs(tile.y - 3) * 0.1
              : penalty + Math.abs(tile.y - 3) + Math.abs(tile.x - 2);
        }
        if (slot === 'gate') return (tile.x <= gate.x ? 0 : 100) + Math.abs(tile.x - gate.x) + Math.abs(tile.y - gate.y);
        if (slot === 'inner') return (tile.x < 6 ? 100 : 0) + Math.abs(tile.x - camp.x) + Math.abs(tile.y - camp.y);
        return (tile.x < 4 ? 100 : 0) + (tile.y === 0 || tile.y === 6 ? 0 : 20) + (8 - tile.x);
      };
      return score(a) - score(b) || (side === 'defender' && slot === 'gate' ? Math.abs(a.y - gate.y) - Math.abs(b.y - gate.y) : 0) || a.y - b.y || a.x - b.x;
    })[0];
}

export function cloneState<T>(value: T): T {
  if (!value || typeof value !== 'object' || !('scenarioId' in value) || !('undoState' in value) || !('events' in value) || !('cities' in value)) {
    return JSON.parse(JSON.stringify(value)) as T;
  }
  const state = value as unknown as State;
  const copy: State = {
    ...state,
    cities: state.cities.map((city) => ({ ...city, stationedOfficers: city.stationedOfficers.slice(), edges: city.edges.slice() })),
    factions: state.factions.map((faction) => ({ ...faction })),
    officers: state.officers.map((officer) => {
      const copy = {
        ...officer, baseAttributes: { ...officer.baseAttributes },
        tacticIds: officer.tacticIds.slice(), equipmentIds: officer.equipmentIds.slice(),
        statusEffects: officer.statusEffects.map((effect) => ({ ...effect })),
      };
      if (officer.appearance) copy.appearance = { ...officer.appearance };
      return copy;
    }),
    equipment: state.equipment.map((item) => ({ ...item })),
    tactics: state.tactics.map((tactic) => ({ ...tactic })),
    edges: state.edges.map((edge) => ({ ...edge })),
    diplomacy: state.diplomacy.map((relation) => ({ ...relation, factionIds: [...relation.factionIds] })),
    battle: state.battle && {
      ...state.battle, tiles: state.battle.tiles.map((tile) => ({ ...tile })),
      units: state.battle.units.map((unit) => ({ ...unit, statusEffects: unit.statusEffects.map((effect) => ({ ...effect })) })),
      ...(state.battle.gates ? { gates: state.battle.gates.map((gate) => ({ ...gate })) } : {}),
      ...(state.battle.windOverride ? { windOverride: { ...state.battle.windOverride } } : {}),
      ...(state.battle.windUsedSides ? { windUsedSides: state.battle.windUsedSides.slice() } : {}),
      ...(state.battle.fireAttempts ? { fireAttempts: state.battle.fireAttempts.slice() } : {}),
      ...(state.battle.formations ? { formations: { ...state.battle.formations } } : {}),
      ...(state.battle.formationChangedSides ? { formationChangedSides: state.battle.formationChangedSides.slice() } : {}),
      ...(state.battle.traitTriggers ? { traitTriggers: Object.fromEntries(Object.entries(state.battle.traitTriggers).map(([id, traits]) => [id, traits.slice()])) } : {}),
      ...(state.battle.traitMonthlyCommerce ? { traitMonthlyCommerce: { ...state.battle.traitMonthlyCommerce } } : {}),
      ...(state.battle.fireRoots ? { fireRoots: state.battle.fireRoots.map((root) => ({ ...root, tileIds: root.tileIds.slice() })) } : {}),
      ...(state.battle.fireRoundStartTroops ? { fireRoundStartTroops: { ...state.battle.fireRoundStartTroops } } : {}),
      ...(state.battle.fireDamageByUnit ? { fireDamageByUnit: { ...state.battle.fireDamageByUnit } } : {}),
      ...(state.battle.fireMoraleByUnit ? { fireMoraleByUnit: { ...state.battle.fireMoraleByUnit } } : {}),
      ...(state.battle.attackerCamp ? { attackerCamp: { ...state.battle.attackerCamp } } : {}),
      ...(state.battle.defenderCamp ? { defenderCamp: { ...state.battle.defenderCamp } } : {}),
      ...(state.battle.duelDeclinedFactions ? { duelDeclinedFactions: state.battle.duelDeclinedFactions.slice() } : {}),
      pendingDuel: state.battle.pendingDuel && { ...state.battle.pendingDuel },
      activeDuel: state.battle.activeDuel ? { ...state.battle.activeDuel, log: state.battle.activeDuel.log.slice() } : null,
    },
    prng: { ...state.prng }, lastRestorePoint: { ...state.lastRestorePoint },
    prebattle: state.prebattle ? JSON.parse(JSON.stringify(state.prebattle)) as PreBattlePreparation : null,
    events: state.events.map((entry) => JSON.parse(JSON.stringify(entry)) as SimEvent),
    undoState: state.undoState && cloneState(state.undoState),
    undoAudit: state.undoAudit.map((entry) => ({ ...entry })), awards: state.awards.slice(),
  };
  if (state.gameRules) copy.gameRules = { ...state.gameRules };
  if (state.searchMissStreaks) copy.searchMissStreaks = { ...state.searchMissStreaks };
  if (state.searchClues) copy.searchClues = Object.fromEntries(Object.entries(state.searchClues).map(([key, value]) => [key, value.slice()]));
  if (state.rearDelegation) copy.rearDelegation = Object.fromEntries(Object.entries(state.rearDelegation).map(([key, value]) => [key, { ...value }]));
  if (state.rearDelegationCursor) copy.rearDelegationCursor = { ...state.rearDelegationCursor };
  if (state.customFactionMeta) copy.customFactionMeta = { ...state.customFactionMeta };
  return copy as T;
}

// Strategic transitions replace or seal undo; the history is appended only at commit.
function strategicDraft(state: State) { return cloneState({ ...state, events: [], undoState: null }); }
export function event(state: State, type: string, extra: Record<string, unknown> = {}): SimEvent { return { type, step: state.step + 1, ...extra }; }
export function illegal(state: State, reason: string): Transition { return { outcome: 'invalid', state, eventLog: [{ type: 'event-illegal-command', step: state.step, reason }], reason }; }
function applied(state: State, item: State, events: SimEvent[]): Transition {
  syncEquipmentOwnership(item);
  for (const faction of item.factions) { const budget = computeFactionOrderBudget(item, faction.id); faction.orderCap = budget.orderCap; faction.commandsRemaining = budget.availableOrders; }
  item.step += 1;
  item.events = state.events.concat(events);
  return { outcome: 'applied', state: item, eventLog: events };
}
function factionFor(state: State, factionId: string) { return state.factions.find((faction) => faction.id === factionId); }
function cityFor(state: State, cityId: string) { return state.cities.find((city) => city.id === cityId); }
function edgeFor(state: State, from: string, to: string) { return state.edges.find((edge) => (edge.from === from && edge.to === to) || (edge.from === to && edge.to === from)); }
function commandGate(state: State, factionId: string, requiresQuota = true) {
  const faction = factionFor(state, factionId);
  if (state.phase !== 'strategic') return 'not strategic phase';
  if (!faction || faction.id !== state.activeFactionId) return 'out-of-turn faction';
  if (requiresQuota && computeFactionOrderBudget(state, factionId).availableOrders <= 0) return 'no commands remaining';
  if (faction.ended || faction.endedTurn) return 'faction turn ended';
  return null;
}
function consumeStrategicOrder(state: State, factionId: string, preferredOfficerId?: string) {
  const faction = factionFor(state, factionId); if (!faction) return;
  const officer = state.officers.find((item) => item.id === preferredOfficerId && item.factionId === factionId && item.status === 'stationed' && !item.actedStrategicThisTurn)
    ?? state.officers.find((item) => item.factionId === factionId && item.status === 'stationed' && !item.actedStrategicThisTurn);
  if (officer) officer.actedStrategicThisTurn = true;
  faction.ordersUsedThisTurn = (faction.ordersUsedThisTurn ?? 0) + 1;
  const budget = computeFactionOrderBudget(state, factionId); faction.orderCap = budget.orderCap; faction.commandsRemaining = budget.availableOrders;
}
function commandOfficer(command: object): string | undefined { return 'officerId' in command && typeof command.officerId === 'string' ? command.officerId : undefined; }
function saveUndo(before: State, next: State) {
  if (next.ruleMode === 'modernized') next.undoState = strategicDraft(before);
}

function endTurnRejection(state: State, factionId: string) {
  if (state.phase !== 'strategic') return 'not strategic phase';
  if (factionId !== state.activeFactionId || !factionFor(state, factionId)) return 'out-of-turn faction';
  return null;
}

function endTurn(state: State, command: Extract<Command, { type: 'endFactionTurn' }>): Transition {
  const reason = endTurnRejection(state, command.factionId); if (reason) return illegal(state, reason);
  const next = strategicDraft(state); const faction = factionFor(next, command.factionId)!;
  const events = runDelegation(next, faction.id);
  faction.endedTurn = true;
  const nextFaction = factionTurnOrder(next).find((item) => !item.endedTurn);
  events.push(event(state, 'event-turn-handoff', { factionId: command.factionId }));
  if (nextFaction) next.activeFactionId = nextFaction.id;
  else events.push(...rollOverMonth(next));
  next.undoState = null;
  return applied(state, next, events);
}

type DefenderOverride = { officerIds: string[]; commanderId: string | null; skipAutoMobilize: boolean };
function buildExpeditionUnits(next: State, command: Extract<Command, { type: 'dispatchExpedition' }>, source: City, target: City,
  ids: string[], troops: number, totalOfficerTroops: number, defenderOverride?: DefenderOverride) {
  let remainingToAssign = troops;
  const carriedByOfficer = new Map<string, number>();
  if (command.troops !== undefined) {
    for (const id of ids) {
      const officer = next.officers.find((item) => item.id === id)!;
      const carried = Math.min(officer.troops, Math.floor(troops * officer.troops / totalOfficerTroops));
      carriedByOfficer.set(id, carried); remainingToAssign -= carried;
    }
    for (const id of ids) {
      if (remainingToAssign <= 0) break;
      const officer = next.officers.find((item) => item.id === id)!;
      const carried = carriedByOfficer.get(id) ?? 0;
      const additional = Math.min(officer.troops - carried, remainingToAssign);
      carriedByOfficer.set(id, carried + additional); remainingToAssign -= additional;
    }
  }
  const units: BattleUnit[] = [];
  ids.forEach((id, index) => {
    const officer = next.officers.find((item) => item.id === id)!;
    const carried = command.troops === undefined ? officer.troops : carriedByOfficer.get(id) ?? 0;
    remainingToAssign -= command.troops === undefined ? carried : 0;
    source.stationedOfficers = source.stationedOfficers.filter((value) => value !== id);
    officer.status = 'on-expedition'; officer.cityId = null;
    const unitId = index === 0 ? 'unit-attacker' : `unit-attacker-${index + 1}`;
    officer.expeditionUnitId = unitId; officer.troops = carried;
    units.push({ id: unitId, officerId: officer.id, factionId: command.factionId, x: 0, y: Math.min(5, index + 1), troops: carried, woundedTroops: 0, killedTroops: 0, stamina: officer.stamina, acted: false, statusEffects: [] });
  });
  const defenders = (defenderOverride ? defenderOverride.officerIds : target.stationedOfficers).map((id) => next.officers.find((officer) => officer.id === id))
    .filter((officer): officer is NonNullable<typeof officer> => Boolean(officer && officer.troops > 0))
    .sort((a, b) => (b.baseAttributes.command + b.baseAttributes.martial) - (a.baseAttributes.command + a.baseAttributes.martial)).slice(0, 5);
  let mobilized = 0;
  if (!defenderOverride?.skipAutoMobilize && defenders.length > 0 && target.garrison > 0) {
    let mobilizationBudget = Math.min(Math.floor(target.garrison * V3_GARRISON_MOBILIZE_RATIO), V3_GARRISON_MOBILIZE_CAP);
    for (const officer of defenders.slice().sort((a, b) => b.baseAttributes.command - a.baseAttributes.command || a.id.localeCompare(b.id))) {
      const amount = Math.min(Math.max(0, officerCarryCap(officer) - officer.troops), target.garrison, mobilizationBudget);
      if (amount <= 0) continue;
      officer.troops += amount; target.garrison -= amount; mobilized += amount; mobilizationBudget -= amount;
    }
  }
  const defenderIds = new Set(defenders.map((officer) => officer.id));
  target.stationedOfficers = target.stationedOfficers.filter((id) => !defenderIds.has(id));
  defenders.forEach((officer, index) => {
    const unitId = index === 0 ? 'unit-defender' : `unit-defender-${index + 1}`;
    officer.status = 'on-expedition'; officer.cityId = null; officer.expeditionUnitId = unitId;
    units.push({ id: unitId, officerId: officer.id, factionId: officer.factionId, x: 7, y: Math.min(5, index + 1), troops: officer.troops, woundedTroops: 0, killedTroops: 0, stamina: officer.stamina, acted: false, statusEffects: [] });
  });
  if (!defenders.length && target.garrison > 0) {
    units.push({ id: 'unit-neutral', officerId: null, factionId: target.factionId, x: 7, y: 3, troops: target.garrison, woundedTroops: 0, killedTroops: 0, stamina: 100, acted: false, statusEffects: [] });
    target.garrison = 0;
  }
  for (const unit of units) {
    unit.initialTroops = unit.troops; unit.maxTroops = unit.troops; unit.eliminated = false;
    unit.morale = unit.officerId ? next.officers.find((officer) => officer.id === unit.officerId)?.morale ?? 80 : 80;
    unit.damageDealt = 0; unit.tacticSuccesses = 0;
    const officer = unit.officerId ? next.officers.find((item) => item.id === unit.officerId) : undefined;
    unit.maxDurability = (officer?.troopType === 'archer' ? 6 : 8) + (officer?.equipmentIds.some((id) => next.equipment.find((item) => item.id === id)?.category === 'weapon') ? 3 : 0);
    unit.weaponDurability = unit.maxDurability; unit.healingItems = 2; unit.maxHealingItems = 2;
  }
  if (troops < totalOfficerTroops) source.garrison = Math.min(10000, source.garrison + totalOfficerTroops - troops);
  return { units, defenders, mobilized, defenderTroops: units.filter((unit) => unit.factionId !== command.factionId).reduce((sum, unit) => sum + unit.troops, 0) };
}

function applyBattleOpeningTraits(state: State, next: State) {
  if (!next.battle) return;
  const battle = next.battle;
  for (const side of [battle.attackerFactionId, battle.defenderFactionId].filter((id): id is string => Boolean(id))) {
    const commanderId = battle.commanderIds?.[side];
    const own = battle.units.filter((unit) => unit.factionId === side);
    const commanderPresent = Boolean(commanderId && own.some((unit) => unit.officerId === commanderId));
    const trait = commanderPresent ? traitIdForOfficer(commanderId!) : undefined;
    if (commanderId && trait === 'order') {
      for (const unit of own) unit.morale = Math.min(100, (unit.morale ?? 80) + 4);
      battle.traitTriggers![commanderId] = ['order'];
    }
    const popularWillId = own.some((unit) => unit.officerId === 'officer-011') ? 'officer-011' : undefined;
    if (popularWillId && own.length >= 4) {
      for (const unit of own) if (unit.officerId !== commanderId) unit.morale = Math.min(100, (unit.morale ?? 80) + 5);
      battle.traitTriggers![popularWillId] = [...(battle.traitTriggers![popularWillId] ?? []), 'popular-will'];
    }
    if (side === battle.defenderFactionId && commanderId && commanderPresent && trait === 'river-lord') {
      const navalUnits = own.filter((unit) => state.officers.find((officer) => officer.id === unit.officerId)?.troopType === 'naval');
      if (navalUnits.length > 0) {
        for (const unit of navalUnits) unit.morale = Math.min(100, (unit.morale ?? 80) + 6);
        battle.traitTriggers![commanderId] = [...(battle.traitTriggers![commanderId] ?? []), 'river-lord'];
      }
    }
  }
}

function createExpeditionBattle(state: State, next: State, command: Extract<Command, { type: 'dispatchExpedition' }>, source: City, target: City,
  built: ReturnType<typeof buildExpeditionUnits>, supply: number, troops: number, defenderOverride?: DefenderOverride) {
  const { units, defenders, defenderTroops } = built;
  const sides = { attackerFactionId: command.factionId, defenderFactionId: target.factionId, sourceCityId: source.id, targetCityId: target.id };
  const battleMap = createV3CityBattleMap(target.id, target.defense);
  const tiles: BattleTile[] = battleMap.tiles.map((item) => ({ ...item }));
  const gateDefense = battleMap.gates.reduce((sum, gate) => sum + gate.gateHp, 0);
  units.filter((unit) => unit.factionId === command.factionId).forEach((unit, index) => Object.assign(unit, battleMap.attackerSpawn[index] ?? battleMap.attackerSpawn[0]));
  units.filter((unit) => unit.factionId !== command.factionId).forEach((unit, index) => {
    const neutralSpawn = command.officerIds === undefined ? battleMap.defenderCamp : battleMap.defenderSpawn[index] ?? battleMap.defenderSpawn[0];
    Object.assign(unit, unit.officerId ? battleMap.defenderSpawn[index] ?? battleMap.defenderSpawn[0] : neutralSpawn);
  });
  // A defender can spend only the city's current stock, but receives the same nine-round planning horizon.
  const defenderSupply = target.defense > 0 ? Math.min(target.food, defenderSupplyCostPerRound(defenderTroops) * V3_DEFAULT_SUPPLY_ROUNDS) : undefined;
  next.battle = { id: `battle-${next.step + 1}`, type: target.defense > 0 ? 'siege' : 'field', ...sides,
    commanderIds: { [command.factionId]: command.commanderId, ...(target.factionId && defenders[0] ? { [target.factionId]: defenderOverride?.commanderId && defenders.some((officer) => officer.id === defenderOverride.commanderId) ? defenderOverride.commanderId : defenders[0].id } : {}) },
    activeFactionId: command.factionId, round: 1, turnLimit: 30, gateDefense,
    maxGateHp: gateDefense, width: 9, height: 7, mapTemplate: battleMap.template, attackerSupply: supply, attackerSupplyInitial: supply,
    ...(defenderSupply !== undefined ? { defenderSupply, defenderSupplyInitial: defenderSupply, defenderFoodConsumed: 0 } : {}),
    attackerStarveRounds: 0, defenderStarveRounds: 0, tiles, units, pendingDuel: null, activeDuel: null,
    gates: battleMap.gates.map((gate) => ({ ...gate })), attackerCamp: { ...battleMap.attackerCamp }, defenderCamp: { ...battleMap.defenderCamp }, duelDeclinedFactions: [],
    attackerInitialTroops: troops, defenderInitialTroops: defenderTroops,
    formations: { [command.factionId]: command.formation ?? 'fish', ...(target.factionId ? { [target.factionId]: 'fish' as const } : {}) }, formationChangedSides: [], traitTriggers: Object.fromEntries(units.filter((unit) => unit.officerId).map((unit) => [unit.officerId!, []])) };
  const windRoll = drawUint32(next.prng); next.prng = windRoll.next; initializeV3FireBattle(next.battle, windRoll.value);
  const targetVault = next.cities.find((city) => city.id === target.id)!;
  next.battle.economyLedger = { preTotal: {
    troops: next.battle.units.reduce((sum, unit) => sum + unit.troops, 0) + targetVault.garrison,
    gold: targetVault.gold,
    food: supply + targetVault.food,
  }, cityVault: { troops: targetVault.garrison + next.battle.units.filter((unit) => unit.factionId !== command.factionId).reduce((sum, unit) => sum + unit.troops, 0), gold: targetVault.gold, food: targetVault.food },
  carried: { troops: next.battle.units.filter((unit) => unit.factionId === command.factionId).reduce((sum, unit) => sum + unit.troops, 0), gold: 0, food: supply },
  inBattleConsumed: { troops: 0, gold: 0, food: 0 }, winnerRecoveredWounded: { troops: 0, gold: 0, food: 0 },
  spoils: { troops: 0, gold: 0, food: 0 }, escapeLoss: { troops: 0, gold: 0, food: 0 },
  postWinner: { troops: 0, gold: 0, food: 0 }, postLoserRetreated: { troops: 0, gold: 0, food: 0 }, conserved: false };
  applyBattleOpeningTraits(state, next);
  return sides;
}

function dispatch(state: State, command: Extract<Command, { type: 'dispatchExpedition' }>, staged = false, defenderOverride?: DefenderOverride): Transition {
  // Validate against the input snapshot before drafting so every rejected command is mutation-free.
  const gate = commandGate(state, command.factionId); if (gate) return illegal(state, gate);
  if (command.formation !== undefined && !validFormation(command.formation)) return illegal(state, 'invalid formation');
  const source = cityFor(state, command.sourceCityId); const target = cityFor(state, command.targetCityId);
  if (!source || !target || source.factionId !== command.factionId) return illegal(state, 'invalid source');
  const playerFactionId = state.factions.find((faction) => faction.player)?.id;
  if (source.starving === true || (source.cooldownMonths ?? 0) > 0) return illegal(state, 'starving or city cooldown');
  if (target.factionId === command.factionId) return illegal(state, 'friendly target');
  if (!edgeFor(state, source.id, target.id)) return illegal(state, 'unregistered route');
  if (target.factionId && relationBetween(state, command.factionId, target.factionId)?.status === 'truce') return illegal(state, 'active truce');
  if (!staged && target.factionId === playerFactionId && command.factionId !== playerFactionId) return openPrebattle(state, { ...command, type: 'openPrebattle' });
  const commander = state.officers.find((officer) => officer.id === command.commanderId);
  const ids = [...new Set(command.officerIds ?? [command.commanderId])];
  if (ids.length < 1 || ids.length > 5 || !ids.includes(command.commanderId)) return illegal(state, 'invalid officer group');
  const officers = ids.map((id) => state.officers.find((officer) => officer.id === id));
  if (!commander || officers.some((officer) => !officer || officer.status !== 'stationed' || officer.cityId !== source.id || officer.factionId !== command.factionId || officer.troops <= 0)) return illegal(state, 'invalid commander');
  const totalOfficerTroops = officers.reduce((sum, officer) => sum + (officer?.troops ?? 0), 0);
  const troops = command.troops ?? totalOfficerTroops;
  if (!Number.isInteger(troops) || troops <= 0 || troops > totalOfficerTroops) return illegal(state, 'insufficient troops');
  const supply = command.supplyFood ?? Math.min(source.food, Math.max(45, expeditionSupplyCostPerRound(troops) * V3_DEFAULT_SUPPLY_ROUNDS));
  if (!Number.isInteger(supply) || supply < Math.max(1, Math.ceil(troops / 100)) || supply > source.food) return illegal(state, 'insufficient supply');
  // Once validated, charge supply and build both sides on the isolated draft before publishing the battle.
  const next = strategicDraft(state); const sourceNext = cityFor(next, source.id)!; const targetNext = cityFor(next, target.id)!;
  next.lastRestorePoint = { kind: 'pre-dispatch', month: next.month, step: next.step + 1 };
  sourceNext.cooldownMonths = 1;
  sourceNext.food -= supply;
  const built = buildExpeditionUnits(next, command, sourceNext, targetNext, ids, troops, totalOfficerTroops, defenderOverride);
  const { mobilized, defenderTroops } = built;
  const sides = createExpeditionBattle(state, next, command, source, target, built, supply, troops, defenderOverride);
  next.phase = 'battle';
  next.undoState = null;
  consumeStrategicOrder(next, command.factionId, command.commanderId);
  const events = [
    event(state, 'event-dispatch-departure', { ...sides, commanderId: commander.id, officerIds: ids, troops, supplyFood: supply }),
    event(state, 'event-battle-encounter', { ...sides, battleType: next.battle!.type }),
  ];
  if (mobilized > 0) events.push(event(state, 'event-garrison-mobilized', { cityId: target.id, factionId: target.factionId, amount: mobilized }));
  if (defenderTroops === 0) events.push(...maybeSettle(next).events);
  return applied(state, next, events);
}

const defenseCap = 100;
const defenseCost = 30;

function isDomestic(command: Command): command is DomesticCommand {
  return command.type === 'developFarm' || command.type === 'developCommerce' || command.type === 'pacifyCity' || command.type === 'levyTroops' || command.type === 'buildDefense';
}

function isNational(_state: State) { return true; }
function nationalWorker(draft: State, city: ReturnType<typeof cityFor>, command: DomesticCommand) {
  if (!city) return undefined;
  const officers = draft.officers.filter((officer) => officer.status === 'stationed' && officer.cityId === city.id && officer.factionId === city.factionId && officer.stamina >= 15 && !officer.actedStrategicThisTurn);
  const explicitOfficerId = (command as DomesticCommand & { officerId?: string }).officerId;
  const chosen = explicitOfficerId ? officers.find((officer) => officer.id === explicitOfficerId) : officers.sort((a, b) => {
    const score = (officer: typeof a) => command.type === 'buildDefense' ? officer.baseAttributes.command : command.type === 'pacifyCity' ? (officer.baseAttributes.charisma ?? 50) : (officer.baseAttributes.politics ?? 50);
    return score(b) - score(a) || a.id.localeCompare(b.id);
  })[0];
  return chosen;
}

// Mutates only a caller-owned draft; batches discard it wholesale on failure.
function performDomestic(draft: State, command: DomesticCommand, apply = true) {
  const gate = commandGate(draft, command.factionId); if (gate) return gate;
  const city = cityFor(draft, command.cityId); if (!city || city.factionId !== command.factionId) return 'city not owned';
  if (isNational(draft)) {
    if (command.officerId && draft.officers.find((officer) => officer.id === command.officerId)?.actedStrategicThisTurn) return '该将领本回合已执行政令';
    const worker = command.type === 'levyTroops' ? draft.officers.find((officer) => officer.id === command.officerId && officer.status === 'stationed' && officer.cityId === city.id && officer.factionId === city.factionId && !officer.actedStrategicThisTurn) : nationalWorker(draft, city, command);
    if (command.type !== 'levyTroops' && !worker) return 'no qualified stationed officer';
    if (command.type !== 'levyTroops' && worker?.actedStrategicThisTurn) return '该将领本回合已执行政令';
    if (command.type === 'levyTroops') {
      if (!worker) return command.officerId ? '该将领本回合已执行政令' : 'no qualified stationed officer';
      if (city.starving) return 'city starving';
      const preview = previewLevyV36(city, worker);
      if (!Number.isInteger(command.amount) || command.amount <= 0 || command.amount % 10 !== 0 || command.amount > preview.levyCap || command.amount > preview.maxAffordableAmount) return 'invalid levy';
      if (apply) { city.gold -= Math.ceil(command.amount * .2); city.food -= Math.ceil(command.amount * .08); city.garrison += command.amount; city.population -= command.amount; city.order = Math.max(0, (city.order ?? 50) - Math.max(1, Math.min(8, Math.ceil(command.amount / 80)))); }
    } else if (command.type === 'developFarm' || command.type === 'developCommerce') {
      const costGold = command.type === 'developFarm' ? 20 : 25, costFood = command.type === 'developFarm' ? 10 : 5;
      if (city.gold < costGold || city.food < costFood || city.farm >= 100 && command.type === 'developFarm' || city.commerce >= 100 && command.type === 'developCommerce') return 'development unavailable';
      const politics = worker!.baseAttributes.politics ?? 50, charisma = worker!.baseAttributes.charisma ?? 50;
      const bonus = clamp(0, 6, Math.floor(politics / 30) + Math.floor(charisma / 50));
      const amount = clamp(8, 22, 8 + bonus + Math.floor(worker!.stamina / 50));
      if (apply) {
        city.gold -= costGold; city.food -= costFood;
        if (command.type === 'developFarm') city.farm = Math.min(100, city.farm + amount);
        else {
          const key = `${draft.year}-${draft.month}`;
          const bonus = worker!.id === 'officer-003' && draft.traitMonthlyCommerce?.[worker!.id] !== key ? 2 : 0;
          city.commerce = Math.min(100, city.commerce + amount + bonus);
          if (bonus) draft.traitMonthlyCommerce = { ...(draft.traitMonthlyCommerce ?? {}), [worker!.id]: key };
        }
        worker!.stamina -= 15;
      }
    } else if (command.type === 'pacifyCity') {
      if (city.gold < 10 || city.food < 20) return 'pacify unavailable';
      const charisma = worker!.baseAttributes.charisma ?? 50, politics = worker!.baseAttributes.politics ?? 50;
      const amount = clamp(8, 22, 10 + Math.floor(charisma / 12) + Math.floor(politics / 25));
      if (apply) { city.gold -= 10; city.food -= 20; city.order = Math.min(100, (city.order ?? 50) + amount); city.population = Math.min(9999999, city.population + Math.floor(200 + charisma * 4)); worker!.stamina -= 15; }
    } else {
      if (city.gold < 30 || city.food < 5 || city.defense >= defenseCap) return 'defense unavailable';
      const amount = clamp(8, 22, 8 + Math.floor(worker!.baseAttributes.command / 30) + Math.floor((worker!.baseAttributes.politics ?? 50) / 50));
      if (apply) { city.gold -= 30; city.food -= 5; city.defense = Math.min(defenseCap, city.defense + amount); city.fortified = true; worker!.stamina -= 15; }
    }
    if (apply) consumeStrategicOrder(draft, command.factionId, worker?.id);
    return null;
  }
  if (command.type === 'levyTroops') {
    if (!Number.isInteger(command.amount) || command.amount < 1 || city.food < command.amount || city.garrison + command.amount > 10000) return 'invalid levy';
    if (apply) { city.food -= command.amount; city.garrison += command.amount; }
  } else if (command.type === 'buildDefense') {
    if (city.gold < defenseCost || city.defense >= defenseCap) return 'defense unavailable';
    if (apply) { city.gold -= defenseCost; city.defense = Math.min(defenseCap, city.defense + 10); city.fortified = true; }
  } else {
    if (city.gold < 20) return 'development unavailable';
    if (apply) { city.gold -= 20; if (command.type === 'developFarm') city.farm = Math.min(100, city.farm + 1); else if (command.type === 'developCommerce') city.commerce = Math.min(100, city.commerce + 1); }
  }
  if (apply) consumeStrategicOrder(draft, command.factionId);
  return null;
}

const policies: readonly DelegationPolicy[] = ['balanced', 'farm', 'commerce', 'defense', 'pacify'];
function rearCityAssessment(state: State, city: State['cities'][number], factionId: string, ignorePaused = false) {
  const entry = state.rearDelegation?.[city.id];
  if (city.factionId !== factionId) return { cityId: city.id, status: 'excluded' as const, reason: '非本方城池' };
  if (entry?.paused && !ignorePaused) return { cityId: city.id, status: 'paused' as const, reason: entry.pausedReason ?? '已暂停' };
  const adjacent = city.edges.map((edgeId) => state.edges.find((edge) => edge.id === edgeId)).map((edge) => edge && (edge.from === city.id ? edge.to : edge.to === city.id ? edge.from : undefined)).filter((id): id is string => Boolean(id));
  if (adjacent.some((id) => state.cities.find((item) => item.id === id)?.factionId !== factionId)) return { cityId: city.id, status: 'excluded' as const, reason: '邻境出现非己方城池' };
  if (state.battle && (state.battle.sourceCityId === city.id || state.battle.targetCityId === city.id)) return { cityId: city.id, status: 'excluded' as const, reason: '城池正在战斗锁定' };
  if ((city.cooldownMonths ?? 0) !== 0) return { cityId: city.id, status: 'excluded' as const, reason: '城池冷却中' };
  if (!state.officers.some((officer) => officer.status === 'stationed' && officer.cityId === city.id && officer.factionId === factionId && officer.stamina >= 15)) return { cityId: city.id, status: 'excluded' as const, reason: '无体力足够的驻城武将' };
  return { cityId: city.id, status: 'eligible' as const, reason: '符合后方委任条件' };
}
export function evaluateRearCities(state: State, factionId: string) {
  return state.cities.filter((city) => city.factionId === factionId).map((city) => rearCityAssessment(state, city, factionId));
}
function setDelegation(state: State, command: Extract<Command, { type: 'setDelegation' | 'clearDelegation' }>): Transition {
  const gate = commandGate(state, command.factionId, false); if (gate) return illegal(state, gate);
  const city = cityFor(state, command.cityId);
  if (!city || city.factionId !== command.factionId) return illegal(state, 'city not owned');
  if (command.type === 'setDelegation' && !policies.includes(command.policy)) return illegal(state, 'invalid delegation policy');
  const next = strategicDraft(state); saveUndo(state, next);
  cityFor(next, city.id)!.delegation = command.type === 'setDelegation' ? command.policy : null;
  if (next.rearDelegation) delete next.rearDelegation[city.id];
  // Configuring a policy is not a domestic action; only enacted orders spend quota.
  return applied(state, next, [event(state, 'event-command-commit', { command: command.type, factionId: command.factionId, cityId: city.id })]);
}

function setRearDelegation(state: State, command: Extract<Command, { type: 'setRearDelegation' | 'clearRearDelegation' }>): Transition {
  const gate = commandGate(state, command.factionId, false); if (gate) return illegal(state, gate);
  const next = strategicDraft(state);
  if (command.type === 'clearRearDelegation') {
    if (command.cityId) delete next.rearDelegation?.[command.cityId];
    else for (const city of next.cities) if (city.factionId === command.factionId) delete next.rearDelegation?.[city.id];
    return applied(state, next, [event(state, 'event-rear-delegation-cleared', { factionId: command.factionId, cityId: command.cityId ?? null })]);
  }
  const city = cityFor(next, command.cityId); const assessment = city && rearCityAssessment(next, city, command.factionId, true);
  if (!city || assessment?.status !== 'eligible' || !['grain', 'levy', 'balanced'].includes(command.policy)) return illegal(state, assessment?.reason ?? 'invalid rear delegation');
  city.delegation = null;
  next.rearDelegation = { ...(next.rearDelegation ?? {}), [city.id]: { policy: command.policy } };
  return applied(state, next, [event(state, 'event-rear-delegation-set', { factionId: command.factionId, cityId: city.id, policy: command.policy })]);
}

function runDelegation(next: State, factionId: string): SimEvent[] {
  const events: SimEvent[] = [];
  for (const city of next.cities) {
    const policy = city.delegation;
    if (!policy || city.factionId !== factionId) continue;
    if (factionFor(next, factionId)!.commandsRemaining <= 0) break;
    const options: DomesticCommand['type'][] = (['developFarm', 'developCommerce', 'buildDefense', ...(isNational(next) ? ['pacifyCity'] : [])] as DomesticCommand['type'][])
      .filter((type) => type === 'developFarm' ? city.farm < 100 : type === 'developCommerce' ? city.commerce < 100 : type === 'buildDefense' ? city.defense < defenseCap : (city.order ?? 50) < 100);
    const stat = (type: typeof options[number]) => type === 'developFarm' ? city.farm : type === 'developCommerce' ? city.commerce : type === 'pacifyCity' ? (city.order ?? 50) : city.defense;
    const preferred = (policy === 'farm' ? 'developFarm' : policy === 'commerce' ? 'developCommerce' : policy === 'defense' ? 'buildDefense' : policy === 'pacify' ? 'pacifyCity' : undefined) as DomesticCommand['type'] | undefined;
    const orders = policy === 'balanced' ? options.sort((a, b) => stat(a) - stat(b)) : options.filter((type) => type === preferred);
    for (const type of orders) {
      const delegationCommand = type === 'levyTroops' ? { type, factionId, cityId: city.id, amount: 0 } : { type, factionId, cityId: city.id };
      if (performDomestic(next, delegationCommand as DomesticCommand)) continue;
      const details = { command: type, factionId, cityId: city.id };
      events.push(event(next, 'event-delegation-executed', details));
      break;
    }
  }
  const configured = Object.entries(next.rearDelegation ?? {}).filter(([cityId, entry]) => Boolean(entry) && next.cities.some((city) => city.id === cityId));
  for (const [cityId, entry] of configured) {
    const city = cityFor(next, cityId); if (!city || city.factionId !== factionId) continue;
    const assessment = rearCityAssessment(next, city, factionId);
    if (assessment.status === 'excluded' && assessment.reason === '邻境出现非己方城池') {
      next.rearDelegation![cityId] = { ...entry, paused: true, pausedReason: '邻境出现非己方城池，已自动暂停' };
    }
  }
  if (![0, 3, 6, 9].includes(next.month) || factionFor(next, factionId)!.commandsRemaining <= 0) return events;
  const entries = Object.entries(next.rearDelegation ?? {}).filter(([cityId, entry]) => next.cities.find((city) => city.id === cityId)?.factionId === factionId && !entry.paused);
  const ordered = entries.sort(([a], [b]) => a.localeCompare(b));
  if (!ordered.length) return events;
  const cursor = next.rearDelegationCursor?.[factionId];
  const start = cursor ? Math.max(0, ordered.findIndex(([cityId]) => cityId > cursor) % ordered.length) : 0;
  for (let index = 0; index < ordered.length && factionFor(next, factionId)!.commandsRemaining > 0; index += 1) {
    const [cityId, entry] = ordered[(start + index) % ordered.length]!; const city = cityFor(next, cityId)!;
    if (rearCityAssessment(next, city, factionId).status !== 'eligible') continue;
    let type: DomesticCommand['type'] = entry.policy === 'grain' ? 'developFarm' : entry.policy === 'levy' ? 'levyTroops' : ((city.order ?? 50) < 60 ? 'pacifyCity' : city.farm <= city.commerce ? (city.farm < 100 ? 'developFarm' : 'developCommerce') : (city.commerce < 100 ? 'developCommerce' : 'developFarm'));
    if (entry.policy === 'balanced' && city.farm >= 100 && city.commerce >= 100 && (city.order ?? 50) >= 60) type = 'buildDefense';
    const candidates = type === 'levyTroops' ? [undefined] : next.officers.filter((officer) => officer.status === 'stationed' && officer.cityId === city.id && officer.factionId === factionId && officer.stamina >= 15).map((officer) => officer.id);
    let best: { command: DomesticCommand; delta: number; stamina: number; id: string } | undefined;
    for (const officerId of candidates) {
      const command = type === 'levyTroops' ? { type, factionId, cityId, amount: 50 } as DomesticCommand : { type, factionId, cityId, officerId } as DomesticCommand;
      const scratch = strategicDraft(next); const before = cityFor(scratch, cityId)!; const reason = performDomestic(scratch, command, true); if (reason) continue;
      const after = cityFor(scratch, cityId)!; const delta = type === 'developFarm' ? after.farm - before.farm : type === 'developCommerce' ? after.commerce - before.commerce : type === 'pacifyCity' ? (after.order ?? 0) - (before.order ?? 0) : type === 'buildDefense' ? after.defense - before.defense : after.garrison - before.garrison;
      const officer = officerId ? next.officers.find((item) => item.id === officerId)! : undefined; const candidate = { command, delta, stamina: officer?.stamina ?? 0, id: officerId ?? '' };
      if (!best || candidate.delta > best.delta || candidate.delta === best.delta && (candidate.stamina > best.stamina || candidate.stamina === best.stamina && candidate.id < best.id)) best = candidate;
    }
    if (!best) { events.push(event(next, 'event-rear-delegation-skipped', { factionId, cityId, policy: entry.policy, reason: '没有可执行的委任指令' })); next.rearDelegationCursor = { ...(next.rearDelegationCursor ?? {}), [factionId]: cityId }; continue; }
    const preview = strategicDraft(next); const reason = performDomestic(preview, best.command, true);
    const monthsToNextOct = (9 - next.month + 12) % 12; const post = cityFor(preview, cityId)!;
    const postFoodUse = monthlyFoodUse(post, preview.officers.filter((officer) => officer.status === 'stationed' && officer.cityId === cityId).reduce((sum, officer) => sum + officer.troops, 0));
    if (reason || post.gold < 50 || (post.order ?? 50) < 50 || post.food < Math.max(3, monthsToNextOct + 1) * postFoodUse) {
      events.push(event(next, 'event-rear-delegation-skipped', { factionId, cityId, policy: entry.policy, reason: reason ?? '触发资源安全底线' }));
    } else {
      Object.assign(next, preview); events.push(event(next, 'event-rear-delegation-executed', { factionId, cityId, policy: entry.policy, command: best.command.type }));
    }
    next.rearDelegationCursor = { ...(next.rearDelegationCursor ?? {}), [factionId]: cityId };
  }
  next.undoState = null;
  return events;
}

function pathDistance(state: State, fromId: string, toId: string, factionId: string): number | undefined {
  const queue: Array<[string, number]> = [[fromId, 0]], seen = new Set([fromId]);
  while (queue.length) {
    const [current, distance] = queue.shift()!; if (current === toId) return distance;
    const city = cityFor(state, current); if (!city) continue;
    for (const edgeId of city.edges) {
      const edge = state.edges.find((item) => item.id === edgeId); if (!edge) continue;
      const next = edge.from === current ? edge.to : edge.to === current ? edge.from : null;
      if (next && !seen.has(next) && cityFor(state, next)?.factionId === factionId) { seen.add(next); queue.push([next, distance + 1]); }
    }
  }
  return undefined;
}
export function previewTransportSupply(state: State, factionId: string, fromCityId: string, toCityId: string, amount: number, resource: 'food' | 'gold' = 'food') {
  const from = cityFor(state, fromCityId), to = cityFor(state, toCityId);
  const distance = from && to ? pathDistance(state, from.id, to.id, factionId) : undefined;
  if (!from || !to || distance === undefined || distance < 1 || from.factionId !== factionId || to.factionId !== factionId || !Number.isInteger(amount) || amount < 1 || (resource === 'food' ? from.food : from.gold) < amount) return { reachable: false, distance: null, loss: 0, netArrival: 0 };
  const loss = isNational(state)
    ? Math.max(1, Math.ceil(amount * Math.min(.25, .05 + .02 * (distance - 1))))
    : distance === 1
      ? state.edges.find((edge) => edge.from === from.id && edge.to === to.id || edge.from === to.id && edge.to === from.id)?.transitLoss ?? 0
      : Math.max(1, Math.ceil(amount * Math.min(.25, .05 + .02 * (distance - 1))));
  return { reachable: true, distance, loss, netArrival: Math.max(0, amount - loss) };
}
function transport(state: State, command: Extract<Command, { type: 'transportSupply' }>): Transition {
  const gate = commandGate(state, command.factionId); if (gate) return illegal(state, gate);
  const from = cityFor(state, command.fromCityId); const to = cityFor(state, command.toCityId);
  const resource = command.resource ?? 'food';
  const preview = previewTransportSupply(state, command.factionId, command.fromCityId, command.toCityId, command.amount, resource);
  if (!from || !to || !preview.reachable) return illegal(state, 'invalid transport');
  const loss = preview.loss;
  const next = strategicDraft(state); saveUndo(state, next); const source = cityFor(next, from.id)!; const target = cityFor(next, to.id)!; const faction = factionFor(next, command.factionId)!;
  if (resource === 'food') { source.food -= command.amount; target.food = Math.min(999999, target.food + Math.max(0, command.amount - loss)); }
  else { source.gold -= command.amount; target.gold = Math.min(999999, target.gold + Math.max(0, command.amount - loss)); }
  consumeStrategicOrder(next, command.factionId, commandOfficer(command));
  return applied(state, next, [event(state, 'event-command-commit', { command: command.type, factionId: command.factionId, cityId: from.id, targetCityId: to.id, amount: command.amount, resource, loss })]);
}
function trade(state: State, command: Extract<Command, { type: 'tradeFood' }>): Transition {
  const gate = commandGate(state, command.factionId); if (gate) return illegal(state, gate);
  const city = cityFor(state, command.cityId); if (!isNational(state) || !city || city.factionId !== command.factionId) return illegal(state, 'invalid market city');
  const used = state.events.filter((entry) => entry.type === 'event-market-trade' && entry.cityId === city.id && entry.year === state.year && entry.month === state.month).reduce((sum, entry) => sum + Number(entry.amount ?? 0), 0);
  if (used + command.amount > Math.floor(city.population / 100)) return illegal(state, 'monthly market limit');
  let detail; try { detail = calculateTradeFood(city, state.month, command.amount, command.direction, monthlyCityConsumption(state, city)); } catch { return illegal(state, 'invalid market trade'); }
  if (command.direction === 'buy' && city.gold + detail.goldDelta < 0 || command.direction === 'sell' && city.food + detail.foodDelta < 0) return illegal(state, 'insufficient market resource');
  const next = strategicDraft(state); saveUndo(state, next); const target = cityFor(next, city.id)!; target.gold = Math.min(999999, target.gold + detail.goldDelta); target.food = Math.min(999999, target.food + detail.foodDelta); consumeStrategicOrder(next, command.factionId, commandOfficer(command));
  return applied(state, next, [event(state, 'event-market-trade', { command: command.type, factionId: command.factionId, cityId: city.id, amount: command.amount, direction: command.direction, year: state.year, month: state.month, buyPrice: detail.buyPrice, sellPrice: detail.sellPrice })]);
}
function assignTroops(state: State, command: Extract<Command, { type: 'assignTroops' }>): Transition {
  const gate = commandGate(state, command.factionId); if (gate) return illegal(state, gate); const city = cityFor(state, command.cityId); const officer = state.officers.find((item) => item.id === command.officerId);
  if (!isNational(state) || !city || city.factionId !== command.factionId || !officer || officer.status !== 'stationed' || officer.cityId !== city.id || !Number.isInteger(command.delta) || command.delta === 0) return illegal(state, 'invalid troop assignment');
  const amount = Math.abs(command.delta), cap = officerCarryCap(officer);
  const foodCost = Math.max(1, Math.ceil(Math.abs(command.delta) / 100));
  if (city.food < foodCost) return illegal(state, 'insufficient food for troop assignment');
  if (command.delta > 0 && (city.garrison < amount || officer.troops + amount > cap)) return illegal(state, 'troop carry cap');
  if (command.delta < 0 && (officer.troops < amount || city.garrison + amount > 10000)) return illegal(state, 'invalid troop return');
  const next = strategicDraft(state); saveUndo(state, next); const c = cityFor(next, city.id)!; const o = next.officers.find((item) => item.id === officer.id)!;
  if (command.delta > 0) { c.garrison -= amount; o.troops += amount; } else { o.troops -= amount; c.garrison += amount; }
  c.food -= foodCost; consumeStrategicOrder(next, command.factionId, commandOfficer(command));
  return applied(state, next, [event(state, 'event-command-commit', { command: command.type, officerId: officer.id, cityId: city.id, delta: command.delta })]);
}
function refillCityTroops(state: State, command: Extract<Command, { type: 'refillCityTroops' }>): Transition {
  const gate = commandGate(state, command.factionId);
  if (gate) return illegal(state, gate);
  const city = cityFor(state, command.cityId);
  if (!city || city.factionId !== command.factionId) return illegal(state, 'invalid refill city');
  const candidates = state.officers.filter((officer) => officer.status === 'stationed' && officer.factionId === command.factionId && officer.cityId === city.id
    && !officer.actedStrategicThisTurn && (command.officerId === undefined || officer.id === command.officerId))
    .sort((a, b) => b.baseAttributes.command - a.baseAttributes.command || a.id.localeCompare(b.id));
  if (command.officerId !== undefined && !candidates.some((officer) => officer.id === command.officerId)) return illegal(state, 'invalid refill officer');
  if (candidates.length === 0) return illegal(state, '驻将均已满编');
  if (city.garrison <= 0) return illegal(state, '城中无预备守军，请先征募守军');
  let remaining = city.garrison;
  let total = 0;
  for (const officer of candidates) {
    const amount = Math.min(Math.max(0, officerCarryCap(officer) - officer.troops), remaining);
    total += amount;
    remaining -= amount;
  }
  if (total <= 0) return illegal(state, '驻将均已满编');
  // Food is charged per 100 transferred; cap the transfer before applying it so
  // low-garrison cities never fail the command just because a fixed step is too large.
  total = Math.min(total, city.food * 100);
  if (total <= 0) return illegal(state, '粮草不足');
  const next = strategicDraft(state); saveUndo(state, next);
  const target = cityFor(next, city.id)!;
  let left = total;
  const moved: Array<{ officerId: string; amount: number }> = [];
  for (const officer of candidates) {
    if (left <= 0 || target.garrison <= 0) break;
    const person = next.officers.find((item) => item.id === officer.id)!;
    const amount = Math.min(Math.max(0, officerCarryCap(person) - person.troops), target.garrison, left);
    if (amount <= 0) continue;
    person.troops += amount; target.garrison -= amount; left -= amount;
    moved.push({ officerId: person.id, amount });
  }
  const transferred = moved.reduce((sum, item) => sum + item.amount, 0);
  const foodCost = Math.ceil(transferred / 100);
  target.food -= foodCost;
  consumeStrategicOrder(next, command.factionId, commandOfficer(command));
  return applied(state, next, [event(state, 'event-command-commit', { command: command.type, factionId: command.factionId, cityId: city.id, transferred, foodCost, officers: moved })]);
}
function moveOfficer(state: State, command: Extract<Command, { type: 'moveOfficer' }>): Transition {
  const gate = commandGate(state, command.factionId); if (gate) return illegal(state, gate); const officer = state.officers.find((item) => item.id === command.officerId); const target = cityFor(state, command.toCityId);
  if (!isNational(state) || !officer || officer.status !== 'stationed' || officer.factionId !== command.factionId || !officer.cityId || !target || target.factionId !== command.factionId || target.stationedOfficers.length >= 6) return illegal(state, 'invalid officer movement');
  const d = pathDistance(state, officer.cityId, target.id, command.factionId); if (!d || d < 1) return illegal(state, 'cities not connected');
  const source = cityFor(state, officer.cityId)!; const withTroops = command.withTroops !== false; const cost = withTroops ? Math.max(1, Math.ceil((officer.troops + 50) / 40) * d) : d;
  if (!withTroops && source.garrison + officer.troops > 10000 || source.food < cost) return illegal(state, 'insufficient movement food');
  const next = strategicDraft(state); saveUndo(state, next); const from = cityFor(next, source.id)!; const to = cityFor(next, target.id)!; const person = next.officers.find((item) => item.id === officer.id)!;
  from.stationedOfficers = from.stationedOfficers.filter((id) => id !== person.id); to.stationedOfficers.push(person.id); from.food -= cost; person.cityId = to.id; if (!withTroops) { from.garrison += person.troops; person.troops = 0; }
  consumeStrategicOrder(next, command.factionId, commandOfficer(command));
  return applied(state, next, [event(state, 'event-command-commit', { command: command.type, officerId: person.id, fromCityId: from.id, toCityId: to.id, distance: d, foodCost: cost })]);
}
function selectWorker(state: State, city: ReturnType<typeof cityFor>, explicit?: string) {
  if (!city) return undefined;
  const valid = state.officers.filter((officer) => officer.status === 'stationed' && officer.cityId === city.id && officer.factionId === city.factionId && officer.stamina >= 15 && !officer.actedStrategicThisTurn);
  return (explicit ? state.officers.find((item) => item.id === explicit && item.status === 'stationed' && item.cityId === city.id && item.factionId === city.factionId && item.stamina >= 15 && !item.actedStrategicThisTurn) : valid.sort((a, b) => (b.baseAttributes.politics ?? 0) + (b.baseAttributes.charisma ?? 0) - (a.baseAttributes.politics ?? 0) - (a.baseAttributes.charisma ?? 0) || a.id.localeCompare(b.id))[0]);
}
function searchCity(state: State, command: Extract<Command, { type: 'searchCity' }>): Transition {
  const gate = commandGate(state, command.factionId); if (gate) return illegal(state, gate); const city = cityFor(state, command.cityId); const worker = selectWorker(state, city, command.officerId);
  if (!isNational(state) || !city || city.factionId !== command.factionId || !worker || city.gold < 20 || city.food < 10) return illegal(state, 'invalid search');
  const next = strategicDraft(state); saveUndo(state, next); const c = cityFor(next, city.id)!; const person = next.officers.find((item) => item.id === worker.id)!; c.gold -= 20; c.food -= 10; person.stamina -= 15; consumeStrategicOrder(next, command.factionId, commandOfficer(command));
  const candidate = next.officers.filter((item) => item.status === 'inactive' && !item.discovered && item.discoveryCityId === city.id && state.year >= (item.availableFromYear ?? 200)).sort((a, b) => a.id.localeCompare(b.id))[0];
  const gear = next.equipment.filter((item) => item.ownerType === 'lost' && item.discoveryCityId === city.id).sort((a, b) => a.id.localeCompare(b.id))[0];
  const events: SimEvent[] = [];
  if (candidate) {
    candidate.discovered = true;
    next.searchMissStreaks = { ...(next.searchMissStreaks ?? {}), [command.factionId]: 0 };
    events.push(event(state, 'event-officer-discovered', { officerId: candidate.id, cityId: city.id }));
  } else if (gear) {
    gear.ownerType = 'cityVault'; gear.ownerCityId = city.id; gear.ownerFactionId = command.factionId; gear.discoveryCityId = city.id;
    next.searchMissStreaks = { ...(next.searchMissStreaks ?? {}), [command.factionId]: (next.searchMissStreaks?.[command.factionId] ?? 0) + 1 };
    events.push(event(state, 'event-equipment-discovered', { equipmentId: gear.id, cityId: city.id }));
  } else {
    const draw = drawUint32(next.prng); next.prng = draw.next; const gain = draw.value % 100 < 35 ? 25 + (draw.value % 21) : 0;
    if (gain) c.gold = Math.min(999999, c.gold + gain);
    if (gain > 0) {
      next.searchMissStreaks = { ...(next.searchMissStreaks ?? {}), [command.factionId]: (next.searchMissStreaks?.[command.factionId] ?? 0) + 1 };
      events.push(event(state, 'event-search-empty', { cityId: city.id, gain }));
    } else {
      const streak = (next.searchMissStreaks?.[command.factionId] ?? 0) + 1;
      const refundGold = Math.min(Math.floor(20 / 2), 2 + Math.floor(person.baseAttributes.intellect / 25));
      const clues = next.searchClues?.[command.factionId] ?? [];
      let clueCityId: string | null = null;
      if (streak >= 2) {
        const queue: Array<[string, number]> = [[city.id, 0]], seen = new Set([city.id]); const candidates: Array<{ cityId: string; officerId: string; distance: number }> = [];
        while (queue.length) {
          const [current, distance] = queue.shift()!;
          if (distance > 0) {
            for (const officer of next.officers.filter((item) => item.status === 'inactive' && !item.discovered && item.discoveryCityId === current && next.year >= (item.availableFromYear ?? 200))) {
              if (!clues.includes(current)) candidates.push({ cityId: current, officerId: officer.id, distance });
            }
          }
          const currentCity = cityFor(next, current); if (!currentCity) continue;
          const adjacent = currentCity.edges.map((edgeId) => next.edges.find((edge) => edge.id === edgeId)).map((edge) => edge && (edge.from === current ? edge.to : edge.to === current ? edge.from : undefined)).filter((id): id is string => Boolean(id));
          for (const id of adjacent.sort()) if (!seen.has(id)) { seen.add(id); queue.push([id, distance + 1]); }
        }
        candidates.sort((a, b) => a.distance - b.distance || a.cityId.localeCompare(b.cityId) || a.officerId.localeCompare(b.officerId));
        clueCityId = candidates[0]?.cityId ?? null;
      }
      if (clueCityId) {
        next.searchMissStreaks = { ...(next.searchMissStreaks ?? {}), [command.factionId]: 0 };
        next.searchClues = { ...(next.searchClues ?? {}), [command.factionId]: [...clues, clueCityId] };
        events.push(event(state, 'event-search-empty', { cityId: city.id, gain: 0, paidGold: 20, refundGold: 0, clueCityId }));
      } else {
        c.gold = Math.min(999999, c.gold + refundGold);
        next.searchMissStreaks = { ...(next.searchMissStreaks ?? {}), [command.factionId]: streak === 1 ? 1 : 0 };
        events.push(event(state, 'event-search-empty', { cityId: city.id, gain: 0, paidGold: 20, refundGold, clueCityId: null, ...(streak >= 2 ? { clueMessage: '当前无可核线索' } : {}) }));
      }
    }
  }
  next.undoState = null;
  return applied(state, next, events);
}
function rewardOfficer(state: State, command: Extract<Command, { type: 'rewardOfficer' }>): Transition {
  const gate = commandGate(state, command.factionId); if (gate) return illegal(state, gate); const officer = state.officers.find((item) => item.id === command.officerId); const city = officer?.cityId ? cityFor(state, officer.cityId) : undefined;
  const ruler = state.officers.find((item) => item.id === factionFor(state, command.factionId)?.rulerOfficerId);
  if (!isNational(state) || !officer || officer.status !== 'stationed' || officer.factionId !== command.factionId || !city || !Number.isInteger(command.amount) || command.amount <= 0) return illegal(state, 'invalid reward');
  if (officer.id === ruler?.id) return illegal(state, 'cannot reward ruler');
  if (officer.loyalty >= 100) return illegal(state, 'loyalty already full');
  const cost = command.reward === 'gold' ? 20 + Math.ceil(command.amount / 10) : command.amount;
  if (command.reward === 'gold' && city.gold < cost || command.reward === 'food' && (command.amount < 30 || city.food < cost)) return illegal(state, 'insufficient reward resource');
  const next = strategicDraft(state); saveUndo(state, next); const c = cityFor(next, city.id)!; const person = next.officers.find((item) => item.id === officer.id)!;
  if (command.reward === 'gold') { c.gold -= cost; person.loyalty = Math.min(100, person.loyalty + clamp(5, 20, 5 + Math.floor((ruler?.baseAttributes.charisma ?? 50) / 20) + Math.floor(command.amount / 50))); } else { c.food -= cost; person.loyalty = Math.min(100, person.loyalty + 5); }
  person.shakenMonths = 0; consumeStrategicOrder(next, command.factionId, commandOfficer(command));
  return applied(state, next, [event(state, 'event-officer-rewarded', { officerId: person.id, reward: command.reward, amount: command.amount })]);
}

function recruit(state: State, command: Extract<Command, { type: 'recruitOfficer' }>): Transition {
  const gate = commandGate(state, command.factionId); if (gate) return illegal(state, gate); const city = cityFor(state, command.cityId);
  const officer = state.officers.find((item) => item.id === command.officerId);
  const targetCity = officer?.discoveryCityId ? cityFor(state, officer.discoveryCityId) : undefined;
  if (!city || city.factionId !== command.factionId || city.stationedOfficers.length >= (isNational(state) ? 6 : 4) || !officer || officer.status !== 'inactive' || officer.factionId !== null
    || isNational(state) && (!officer.discovered || !targetCity || targetCity.factionId !== command.factionId && !targetCity.edges.some((edgeId) => city.edges.includes(edgeId)) || city.gold < 30 || city.food < 10)) return illegal(state, 'invalid recruit');
  if (!isNational(state)) {
    const next = strategicDraft(state); saveUndo(state, next); const target = cityFor(next, city.id)!; const person = next.officers.find((item) => item.id === officer.id)!; target.stationedOfficers.push(person.id); person.status = 'stationed'; person.factionId = command.factionId; person.cityId = city.id; person.troops = 0; person.stamina = 100; consumeStrategicOrder(next, command.factionId, commandOfficer(command));
    return applied(state, next, [event(state, 'event-command-commit', { command: command.type, factionId: command.factionId, cityId: city.id, officerId: officer.id })]);
  }
  const recruiter = state.officers.filter((item) => item.status === 'stationed' && item.cityId === city.id && item.factionId === command.factionId).sort((a, b) => (b.baseAttributes.charisma ?? 50) - (a.baseAttributes.charisma ?? 50))[0];
  if (!recruiter) return illegal(state, 'no stationed recruiter');
  const ruler = state.officers.find((item) => item.id === factionFor(state, command.factionId)!.rulerOfficerId);
  const chance = clamp(5, 90, 45 + Math.floor(((recruiter?.baseAttributes.charisma ?? 50) + (ruler?.baseAttributes.charisma ?? 50)) / 4) + Math.floor((city.order ?? 50) / 10) + 10 - Math.floor(officer.loyalty / 2) - Math.abs((recruiter?.compatibility ?? 50) - (officer.compatibility ?? 50)) * 2);
  const next = strategicDraft(state); saveUndo(state, next); const target = cityFor(next, city.id)!; const person = next.officers.find((item) => item.id === officer.id)!; const draw = drawUint32(next.prng); next.prng = draw.next; target.gold -= 30; target.food -= 10; consumeStrategicOrder(next, command.factionId, commandOfficer(command));
  if (draw.value % 100 < chance) { target.stationedOfficers.push(person.id); person.status = 'stationed'; person.factionId = command.factionId; person.cityId = city.id; person.troops = 0; person.stamina = 100; return applied(state, next, [event(state, 'event-officer-recruited', { factionId: command.factionId, officerId: person.id, cityId: city.id, chance })]); }
  return applied(state, next, [event(state, 'event-legal-attempt-failed', { command: command.type, officerId: person.id, cityId: city.id, chance })]);
}
function transferEquipment(state: State, command: Extract<Command, { type: 'transferEquipment' }>): Transition {
  const gate = commandGate(state, command.factionId); if (gate) return illegal(state, gate); const equipment = state.equipment.find((item) => item.id === command.equipmentId); const officer = state.officers.find((item) => item.id === command.officerId);
  if (!equipment || !officer || officer.factionId !== command.factionId || officer.status !== 'stationed' || isNational(state) && (equipment.ownerType === 'lost' || equipment.ownerFactionId !== command.factionId || equipment.ownerType === 'cityVault' && equipment.ownerCityId !== officer.cityId)) return illegal(state, 'invalid equipment transfer');
  const holder = equipment.holderOfficerId ? state.officers.find((item) => item.id === equipment.holderOfficerId) : undefined;
  if (holder && (holder.factionId !== command.factionId || holder.status !== 'stationed' || holder.id === officer.id || isNational(state) && pathDistance(state, holder.cityId!, officer.cityId!, command.factionId) === undefined)) return illegal(state, 'invalid equipment transfer');
  if (officer.equipmentIds.some((id) => id !== equipment.id && state.equipment.find((item) => item.id === id)?.category === equipment.category)) return illegal(state, 'equipment slot occupied');
  const next = strategicDraft(state); saveUndo(state, next); const item = next.equipment.find((value) => value.id === equipment.id)!; if (item.holderOfficerId) { const old = next.officers.find((value) => value.id === item.holderOfficerId); if (old) old.equipmentIds = old.equipmentIds.filter((id) => id !== item.id); } item.holderOfficerId = officer.id; item.ownerType = 'officer'; item.ownerCityId = officer.cityId; item.ownerFactionId = command.factionId; const recipient = next.officers.find((value) => value.id === officer.id)!; if (!recipient.equipmentIds.includes(item.id)) recipient.equipmentIds.push(item.id); consumeStrategicOrder(next, command.factionId, commandOfficer(command));
  return applied(state, next, [event(state, 'event-command-commit', { command: command.type, factionId: command.factionId, cityId: officer.cityId, officerId: officer.id })]);
}
function changeTroopType(state: State, command: Extract<Command, { type: 'changeTroopType' }>): Transition {
  const gate = commandGate(state, command.factionId); if (gate) return illegal(state, gate); const officer = state.officers.find((item) => item.id === command.officerId);
  if (!officer || officer.status !== 'stationed' || officer.factionId !== command.factionId || !(['mobile', 'guard', 'naval', 'archer'] as const).includes(command.troopType)) return illegal(state, 'invalid troop type change');
  if (officer.troopType === command.troopType) return illegal(state, 'same troop type');
  const next = strategicDraft(state); saveUndo(state, next); next.officers.find((item) => item.id === officer.id)!.troopType = command.troopType; consumeStrategicOrder(next, command.factionId, commandOfficer(command));
  return applied(state, next, [event(state, 'event-command-commit', { command: command.type, factionId: command.factionId, cityId: officer.cityId, officerId: officer.id })]);
}

type PersuasionCommand = Extract<Command, { type: 'persuadePrisoner' | 'demandSurrender' | 'proposeTruce' }>;
const truceGold = 60;
const percent = (value: number) => Math.min(95, Math.max(5, Math.floor(value)));

function persuasionPlan(state: State, command: PersuasionCommand) {
  const gate = commandGate(state, command.factionId); if (gate) return { reason: gate } as const;
  const own = state.cities.filter((city) => city.factionId === command.factionId);
  const leader = state.officers.find((officer) => officer.id === factionFor(state, command.factionId)?.rulerOfficerId);
  const charisma = leader?.baseAttributes.charisma ?? 50;
  if (command.type === 'persuadePrisoner') {
    const city = own.find(({ id }) => id === command.cityId);
    const prisoner = state.officers.find(({ id }) => id === command.officerId);
    if (!city || city.stationedOfficers.length >= 4 || prisoner?.status !== 'captured' || prisoner.captorFactionId !== command.factionId) return { reason: 'invalid prisoner or city' } as const;
    const recruiter = state.officers.filter(({ id }) => city.stationedOfficers.includes(id)).sort((a, b) => (b.baseAttributes.charisma ?? 50) - (a.baseAttributes.charisma ?? 50))[0];
    const rulerPrisoner = state.factions.some((faction) => faction.rulerOfficerId === prisoner.id);
    const compatibilityGap = Math.abs((recruiter?.compatibility ?? leader?.compatibility ?? 50) - (prisoner.compatibility ?? 50));
    const chance = Math.max(5, Math.min(90, 38 + ((recruiter?.baseAttributes.charisma ?? charisma) + charisma) / 5 + (city.order ?? 50) / 10 - prisoner.loyalty * .45 - compatibilityGap * .35 - (rulerPrisoner ? 25 : 0)));
    return { chance: Math.floor(chance), treasury: null } as const;
  }
  const target = factionFor(state, command.targetFactionId);
  const rival = state.cities.filter((city) => city.factionId === command.targetFactionId);
  if (!target || target.ended || target.id === command.factionId || rival.length === 0 || own.length === 0) return { reason: 'invalid diplomatic target' } as const;
  const opposingLeader = state.officers.find(({ id }) => id === target.rulerOfficerId);
  if (command.type === 'proposeTruce') {
    if (!Number.isInteger(command.durationMonths) || command.durationMonths < 1 || command.durationMonths > 12) return { reason: 'invalid truce duration' } as const;
    if (relationBetween(state, command.factionId, target.id)?.status === 'truce') return { reason: 'active truce' } as const;
    const treasury = own.find((city) => city.gold >= truceGold);
    if (!treasury) return { reason: 'insufficient truce gold' } as const;
    return { chance: percent(60 + (charisma - (opposingLeader?.baseAttributes.charisma ?? 50)) / 2 - 2 * (command.durationMonths - 1)), treasury: treasury.id } as const;
  }
  const garrison = (cities: typeof own) => cities.reduce((sum, city) => sum + city.garrison, 0);
  const ownForce = garrison(own), rivalForce = garrison(rival);
  if (rival.length > 2 || rival.length >= own.length || rivalForce >= ownForce || !own.some((a) => rival.some((b) => edgeFor(state, a.id, b.id)))) return { reason: 'target not critically weaker and adjacent' } as const;
  return { chance: percent(35 + 35 * (ownForce - rivalForce) / ownForce + (charisma - (opposingLeader?.baseAttributes.charisma ?? 50)) / 3), treasury: null } as const;
}

function attemptPersuasion(state: State, command: PersuasionCommand): Transition {
  const plan = persuasionPlan(state, command); if ('reason' in plan) return illegal(state, plan.reason);
  const next = strategicDraft(state);
  next.undoState = null;
  consumeStrategicOrder(next, command.factionId, commandOfficer(command));
  if (plan.treasury) cityFor(next, plan.treasury)!.gold -= truceGold;
  const draw = drawUint32(next.prng); next.prng = draw.next;
  const success = draw.value % 100 < plan.chance;
  const events: SimEvent[] = [];
  if (!success) events.push(event(state, 'event-legal-attempt-failed', { command: command.type, factionId: command.factionId,
    ...('targetFactionId' in command ? { targetFactionId: command.targetFactionId } : { cityId: command.cityId, officerId: command.officerId }) }));
  if (command.type === 'persuadePrisoner') {
    const officer = next.officers.find(({ id }) => id === command.officerId)!;
    if (success) {
      officer.captorFactionId = null; officer.status = 'stationed'; officer.factionId = command.factionId; officer.cityId = command.cityId;
      cityFor(next, command.cityId)!.stationedOfficers.push(officer.id);
    }
    events.push(event(state, success ? 'event-prisoner-persuaded' : 'event-prisoner-persuade-failed', { officerId: officer.id, factionId: command.factionId, cityId: command.cityId }));
  } else if (command.type === 'proposeTruce') {
    if (success) {
      let relation = relationBetween(next, command.factionId, command.targetFactionId);
      if (!relation) {
        const factionIds: [string, string] = command.factionId < command.targetFactionId ? [command.factionId, command.targetFactionId] : [command.targetFactionId, command.factionId];
        relation = { factionIds, status: 'war', truceRemainingMonths: 0 };
        next.diplomacy.push(relation);
      }
      relation.status = 'truce'; relation.truceRemainingMonths = command.durationMonths;
      events.push(event(state, 'event-truce-agreed', { factionId: command.factionId, targetFactionId: command.targetFactionId, durationMonths: command.durationMonths }));
    }
  } else if (success) {
    const cityIds = next.cities.filter((city) => city.factionId === command.targetFactionId).map(({ id }) => id);
    for (const city of next.cities) if (cityIds.includes(city.id)) { city.factionId = command.factionId; city.delegation = null; }
    for (const officer of next.officers) if (officer.factionId === command.targetFactionId) {
      officer.factionId = command.factionId;
      if (officer.captorFactionId === command.factionId) returnPrisoner(next, officer);
    }
    events.push(event(state, 'event-faction-surrendered', { factionId: command.targetFactionId, toFactionId: command.factionId, cityIds }), ...settleFactions(next));
  }
  return applied(state, next, events);
}

function disposePrisoner(state: State, command: Extract<Command, { type: 'releasePrisoner' | 'dismissPrisoner' }>): Transition {
  const gate = commandGate(state, command.factionId); if (gate) return illegal(state, gate);
  const officer = state.officers.find(({ id }) => id === command.officerId);
  if (officer?.status !== 'captured' || officer.captorFactionId !== command.factionId) return illegal(state, 'invalid prisoner');
  const next = strategicDraft(state); saveUndo(state, next);
  const exile = command.type === 'dismissPrisoner';
  returnPrisoner(next, next.officers.find(({ id }) => id === officer.id)!, exile);
  consumeStrategicOrder(next, command.factionId, commandOfficer(command));
  return applied(state, next, [event(state, exile ? 'event-prisoner-dismissed' : 'event-prisoner-released', { officerId: officer.id, factionId: command.factionId, command: command.type })]);
}

function undoableEvent(state: State) {
  const prior = state.undoState;
  if (!prior || state.ruleMode !== 'modernized' || state.phase !== 'strategic' || prior.step !== state.step - 1
    || prior.year !== state.year || prior.month !== state.month || prior.activeFactionId !== state.activeFactionId || prior.prng.cursor !== state.prng.cursor) return undefined;
  for (let i = state.events.length - 1; i >= 0; i -= 1) {
    const entry = state.events[i]!;
    if (entry.step === state.step && typeof entry.command === 'string') return entry;
  }
  return undefined;
}

export function previewStrategicCommand(state: State, command: Command): CommandPreview {
  if (command.type === 'sample' || command.type === 'cancel') return { valid: true };
  if (command.type === 'proposeTruce' || command.type === 'demandSurrender' || command.type === 'persuadePrisoner') {
    const plan = persuasionPlan(state, command);
    return 'reason' in plan ? { valid: false, reason: plan.reason } : { valid: true, successProbability: plan.chance / 100 };
  }
  if (command.type === 'undoLastCommand') return undoableEvent(state) ? { valid: true } : { valid: false, reason: 'undo sealed' };
  if (command.type === 'endFactionTurn' || isDomestic(command)) {
    const reason = state.phase === 'ended' ? 'game ended' : command.type === 'endFactionTurn'
      ? endTurnRejection(state, command.factionId) : performDomestic(state, command, false);
    if (reason) return { valid: false, reason };
    if (command.type === 'levyTroops') {
      const city = cityFor(state, command.cityId); const officer = state.officers.find((item) => item.id === command.officerId);
      if (city && officer) return { valid: true, ...previewLevyV36(city, officer, 10000, command.amount) };
    }
    return { valid: true };
  }
  // Other strategic commands only need an isolated scratch draft for legality.
  const result = dispatchStrategicCommand({ ...state, events: [], undoState: null, undoAudit: [], awards: [] }, command);
  return result.outcome === 'invalid' ? { valid: false, reason: result.reason ?? 'illegal command' } : { valid: true };
}

export function dispatchStrategicCommand(state: State, command: Command): Transition {
  if (command.type === 'undoLastCommand') {
    const prior = state.undoState;
    const previous = undoableEvent(state);
    if (!prior || !previous) {
      return { outcome: 'invalid', state, reason: 'undo sealed', eventLog: [{ type: 'event-undo-sealed', step: state.step, reason: 'undo sealed' }] };
    }
    const next = strategicDraft(prior); next.step = state.step;
    const audit = { step: state.step + 1, undoneCommandType: previous.command as string, restoredStep: prior.step };
    next.undoAudit = [...state.undoAudit, audit];
    return applied(state, next, [event(state, 'event-undo-accepted', audit)]);
  }
  if (state.phase === 'ended') return illegal(state, 'game ended');
  if (command.type === 'openPrebattle') return openPrebattle(state, command);
  if (state.phase === 'prebattle') return prebattleCommand(state, command);
  const actingOfficerId = command.type === 'developFarm' || command.type === 'developCommerce' || command.type === 'pacifyCity' || command.type === 'buildDefense' || command.type === 'levyTroops' || command.type === 'assignTroops' || command.type === 'refillCityTroops' || command.type === 'transferEquipment' || command.type === 'searchCity' || command.type === 'rewardOfficer' || command.type === 'moveOfficer' || command.type === 'changeTroopType' ? command.officerId : undefined;
  if (actingOfficerId && state.officers.find((officer) => officer.id === actingOfficerId)?.actedStrategicThisTurn) return illegal(state, '该将领本回合已执行政令');
  if (command.type === 'endFactionTurn') return endTurn(state, command);
  if (command.type === 'dispatchExpedition') return dispatch(state, command);
  if (command.type === 'setDelegation' || command.type === 'clearDelegation') return setDelegation(state, command);
  if (command.type === 'setRearDelegation' || command.type === 'clearRearDelegation') return setRearDelegation(state, command);
  if (command.type === 'proposeTruce' || command.type === 'demandSurrender' || command.type === 'persuadePrisoner') return attemptPersuasion(state, command);
  if (command.type === 'releasePrisoner' || command.type === 'dismissPrisoner') return disposePrisoner(state, command);
  if (isDomestic(command) || command.type === 'batchDomestic') {
    const next = strategicDraft(state);
    if (command.type === 'batchDomestic') {
      if (state.ruleMode !== 'modernized') return illegal(state, 'batch only modernized');
      if (!command.commands.length) return illegal(state, 'empty batch');
      for (const [index, child] of command.commands.entries()) {
        if (!isDomestic(child)) return illegal(state, 'unsupported batch command');
        const reason = child.factionId === command.factionId ? performDomestic(next, child) : 'out-of-turn faction';
        if (reason) return { ...illegal(state, 'batch precheck failed'), eventLog: [{ type: 'event-illegal-command', step: state.step, reason: 'batch precheck failed', failedIndex: index, detail: reason }] };
      }
    } else {
      const reason = performDomestic(next, command); if (reason) return illegal(state, reason);
    }
    saveUndo(state, next);
    const details = command.type === 'batchDomestic'
      ? { cityIds: [...new Set(command.commands.map(({ cityId }) => cityId))], orders: command.commands.map(({ type, cityId }) => ({ command: type, cityId })) }
      : { cityId: command.cityId };
    return applied(state, next, [event(state, 'event-command-commit', { command: command.type, factionId: command.factionId, ...details })]);
  }
  if (command.type === 'transportSupply') return transport(state, command);
  if (command.type === 'tradeFood') return trade(state, command);
  if (command.type === 'assignTroops') return assignTroops(state, command);
  if (command.type === 'refillCityTroops') return refillCityTroops(state, command);
  if (command.type === 'moveOfficer') return moveOfficer(state, command);
  if (command.type === 'searchCity') return searchCity(state, command);
  if (command.type === 'rewardOfficer') return rewardOfficer(state, command);
  if (command.type === 'recruitOfficer') return recruit(state, command);
  if (command.type === 'transferEquipment') return transferEquipment(state, command);
  if (command.type === 'changeTroopType') return changeTroopType(state, command);
  return illegal(state, 'unsupported strategic command');
}

export function findConnectedFriendlyRetreatCities(state: State, factionId: string, fromCityId: string): string[] {
  if (!state.cities.some((city) => city.id === fromCityId)) return [];
  const distances = new Map<string, number>([[fromCityId, 0]]), queue = [fromCityId];
  while (queue.length) {
    const id = queue.shift()!, city = state.cities.find((item) => item.id === id);
    for (const edgeId of city?.edges ?? []) {
      const edge = state.edges.find((item) => item.id === edgeId);
      const otherId = edge?.from === id ? edge.to : edge?.to === id ? edge.from : undefined;
      const other = otherId ? state.cities.find((item) => item.id === otherId) : undefined;
      if (other && other.id !== fromCityId && other.factionId === factionId && !distances.has(other.id)) {
        distances.set(other.id, distances.get(id)! + 1); queue.push(other.id);
      }
    }
  }
  return [...distances].filter(([id]) => id !== fromCityId).sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0])).map(([id]) => id);
}

function zeroLedger(): BattleEconomyLedger {
  const z = () => ({ troops: 0, gold: 0, food: 0 });
  return { preTotal: z(), cityVault: z(), carried: z(), inBattleConsumed: z(), winnerRecoveredWounded: z(), spoils: z(), escapeLoss: z(), postWinner: z(), postLoserRetreated: z(), conserved: true };
}
function closePrebattleLedger(ledger: BattleEconomyLedger): BattleEconomyLedger {
  const closed = JSON.parse(JSON.stringify(ledger)) as BattleEconomyLedger;
  closed.postWinner = { ...closed.preTotal };
  closed.postLoserRetreated = { troops: 0, gold: 0, food: 0 };
  closed.escapeLoss = { troops: 0, gold: 0, food: 0 };
  closed.inBattleConsumed = { troops: 0, gold: 0, food: 0 };
  closed.conserved = (['troops', 'gold', 'food'] as const).every((resource) => closed.postWinner[resource] === closed.preTotal[resource]);
  return closed;
}
function openPrebattle(state: State, command: Extract<Command, { type: 'openPrebattle' }>): Transition {
  if (state.phase !== 'strategic') return illegal(state, '当前无法进入战前准备');
  const gate = commandGate(state, command.factionId);
  if (gate) return illegal(state, gate === 'out-of-turn faction' ? '当前非本方回合' : gate === 'no commands remaining' ? '政令不足' : gate === 'faction turn ended' ? '本方回合已结束' : gate);
  const source = cityFor(state, command.sourceCityId), target = cityFor(state, command.targetCityId);
  if (!source || source.factionId !== command.factionId) return illegal(state, '请选择己方出征城池');
  if (!target || target.factionId === command.factionId) return illegal(state, '不能对己方城池出征');
  if (!edgeFor(state, source.id, target.id)) return illegal(state, '目标城池与出发城不相邻');
  if (source.starving === true) return illegal(state, '本城粮草不足');
  if ((source.cooldownMonths ?? 0) > 0) return illegal(state, '本城尚在整备');
  if (target.factionId && relationBetween(state, command.factionId, target.factionId)?.status === 'truce') return illegal(state, '停战中 · 暂不可出征');
  const score = (id: string) => { const officer = state.officers.find((item) => item.id === id)!; return officer.baseAttributes.command + officer.baseAttributes.martial; };
  const stationed = source.stationedOfficers.map((id) => state.officers.find((item) => item.id === id)).filter((item): item is NonNullable<typeof item> => Boolean(item && item.status === 'stationed' && item.cityId === source.id && item.factionId === command.factionId));
  let attackerIds = command.officerIds?.length ? [...new Set(command.officerIds)] : command.commanderId ? [command.commanderId] : stationed.filter((item) => item.troops > 0).sort((a, b) => score(b.id) - score(a.id) || a.id.localeCompare(b.id)).slice(0, 5).map((item) => item.id);
  if (!attackerIds.length && !command.officerIds?.length && !command.commanderId) attackerIds = stationed.sort((a, b) => score(b.id) - score(a.id) || a.id.localeCompare(b.id)).slice(0, 5).map((item) => item.id);
  if (!attackerIds.length) return illegal(state, '没有可出阵的驻将');
  if (attackerIds.length > 5) return illegal(state, '最多出阵 5 人');
  const attackers = attackerIds.map((id) => state.officers.find((item) => item.id === id));
  if (attackers.some((item) => !item || item.status !== 'stationed' || item.cityId !== source.id || item.factionId !== command.factionId)) return illegal(state, '出征将领不在出发城');
  const selectedTroops = attackers.reduce((sum, item) => sum + item!.troops, 0);
  if (source.garrison + selectedTroops <= 0) return illegal(state, '出发城兵力不足，无法出征');
  const supplyBasis = Math.max(1, selectedTroops);
  const minFood = Math.max(1, Math.ceil(supplyBasis / 100));
  if (source.food < minFood) return illegal(state, '本城粮草不足');
  const initialSupplyFood = command.supplyFood !== undefined && Number.isInteger(command.supplyFood) && command.supplyFood >= minFood && command.supplyFood <= source.food
    ? command.supplyFood : Math.min(source.food, Math.max(minFood, expeditionSupplyCostPerRound(supplyBasis) * V3_DEFAULT_SUPPLY_ROUNDS));
  const attackerCommanderId = attackerIds.includes(command.commanderId) ? command.commanderId : attackerIds[0]!;
  const playerFactionId = state.factions.find((f) => f.player)?.id;
  const isPassiveDefense = Boolean(target.factionId && target.factionId === playerFactionId && command.factionId !== playerFactionId);
  const mode = isPassiveDefense ? 'defense' : 'active';
  const controllingFactionId = isPassiveDefense ? target.factionId! : command.factionId;
  const defenders = isPassiveDefense ? target.stationedOfficers.map((id) => state.officers.find((item) => item.id === id))
    .filter((item): item is NonNullable<typeof item> => Boolean(item && item.status === 'stationed' && item.cityId === target.id && item.factionId === target.factionId)) : [];
  const rankedDefenders = defenders.filter((item) => item.troops > 0).sort((a, b) => score(b.id) - score(a.id) || a.id.localeCompare(b.id));
  const defenderIds = (rankedDefenders.length ? rankedDefenders : defenders.sort((a, b) => score(b.id) - score(a.id) || a.id.localeCompare(b.id))).slice(0, 5).map((item) => item.id);
  const candidates = isPassiveDefense ? findConnectedFriendlyRetreatCities(state, target.factionId!, target.id) : [];
  const expedition = isPassiveDefense ? { ...command, commanderId: attackerCommanderId, officerIds: attackerIds } : { ...command, commanderId: attackerCommanderId, officerIds: attackerIds, supplyFood: initialSupplyFood };
  const next = strategicDraft(state);
  const p: PreBattlePreparation = { mode, controllingFactionId,
    attackerFactionId: command.factionId, defenderFactionId: target.factionId, sourceCityId: source.id, targetCityId: target.id, waveIndex: 1,
    selectedOfficerIds: isPassiveDefense ? defenderIds : attackerIds, commanderId: isPassiveDefense ? defenderIds[0] ?? null : attackerCommanderId, troopAllocations: {}, troopTypes: {},
    carriedGold: 0, supplyFood: isPassiveDefense ? 0 : initialSupplyFood, positions: {}, retreatCandidates: candidates, isIsolatedCity: isPassiveDefense && candidates.length === 0,
    excludedOfficerIds: [], ledger: zeroLedger(), priorBattleSnapshot: null, openedState: JSON.parse(JSON.stringify(state)), expedition };
  p.ledger.preTotal = {
    troops: source.garrison + state.officers.filter((officer) => officer.status === 'stationed' && officer.cityId === source.id).reduce((sum, officer) => sum + officer.troops, 0)
      + target.garrison + state.officers.filter((officer) => officer.status === 'stationed' && officer.cityId === target.id).reduce((sum, officer) => sum + officer.troops, 0),
    gold: source.gold + target.gold, food: source.food + target.food,
  };
  p.ledger.cityVault = { troops: source.garrison + target.garrison, gold: source.gold + target.gold, food: source.food + target.food };
  p.ledger.postWinner = { ...p.ledger.preTotal };
  next.prebattle = p; next.phase = 'prebattle'; next.battle = null; next.undoState = null;
  return applied(state, next, [event(state, 'event-prebattle-opened', { mode, sourceCityId: source.id, targetCityId: target.id })]);
}
function prebattleCommand(state: State, command: Command): Transition {
  const prep = state.prebattle;
  if (!prep) return illegal(state, 'missing prebattle');
  if (command.type === 'cancelPrebattle') {
    if (prep.mode !== 'active') return illegal(state, '被动守城不可取消，请选择死战、撤退或投降');
    return prep.openedState ? applied(state, { ...prep.openedState, step: state.step + 1, undoState: null }, [event(state, 'event-prebattle-cancelled', {})]) : illegal(state, '无法还原战前状态');
  }
  if (command.type === 'updatePrebattle') {
    const uniqueIds = [...new Set(command.selectedOfficerIds ?? prep.selectedOfficerIds)];
    const active = prep.mode === 'active';
    if (uniqueIds.length > 5) return illegal(state, '最多出阵 5 人');
    if (active && uniqueIds.length === 0) return illegal(state, '至少选择 1 名出阵将领');
    const city = cityFor(state, active ? prep.sourceCityId : prep.targetCityId);
    const factionId = active ? prep.attackerFactionId : prep.defenderFactionId;
    if (!city || !factionId || uniqueIds.some((id) => !state.officers.some((officer) => officer.id === id && officer.status === 'stationed' && officer.cityId === city.id && officer.factionId === factionId && (prep.mode !== 'wave' || !prep.excludedOfficerIds.includes(id))))) return illegal(state, prep.mode === 'wave' ? '已退场将领不可重复上阵' : active ? '战前将领不在出征城' : '守城将领不在目标城');
    const commanderId = uniqueIds.length ? command.commanderId !== undefined ? command.commanderId : prep.commanderId : null;
    if (uniqueIds.length && (!commanderId || !uniqueIds.includes(commanderId))) return illegal(state, '主将必须在出阵名单中');
    if (!uniqueIds.length && commanderId !== null) return illegal(state, '主将必须在出阵名单中');
    const allocation = command.troopAllocations ?? prep.troopAllocations;
    const selected = new Set(uniqueIds);
    if (Object.entries(allocation).some(([id, amount]) => !selected.has(id) || !Number.isSafeInteger(amount) || amount < 0)) return illegal(state, '兵力调配无效');
    if (Object.entries(allocation).some(([id, amount]) => amount > (state.officers.find((officer) => officer.id === id)?.troopLimit ?? -1))) return illegal(state, '调配兵力超过将领带兵上限');
    const originallySelectedTroops = state.officers.filter((officer) => selected.has(officer.id)).reduce((sum, officer) => sum + officer.troops, 0);
    const allocated = uniqueIds.reduce((sum, id) => sum + (allocation[id] ?? state.officers.find((officer) => officer.id === id)!.troops), 0);
    if (allocated > city.garrison + originallySelectedTroops) return illegal(state, '调配兵力超过城内现有兵力');
    const carriedGold = command.carriedGold ?? prep.carriedGold, supplyFood = command.supplyFood ?? prep.supplyFood;
    if (active && (!Number.isSafeInteger(carriedGold) || carriedGold < 0 || carriedGold > city.gold || !Number.isSafeInteger(supplyFood) || supplyFood < 0 || supplyFood > city.food)) return illegal(state, '携带钱粮超过城库');
    const positions = command.positions ?? prep.positions;
    const allowed: string[] = active ? ['front', 'main', 'rear'] : ['gate', 'inner', 'flank'];
    if (uniqueIds.some((id) => positions[id] !== undefined && !allowed.includes(positions[id]!))) return illegal(state, '战术站位不适用于当前阵营');
    const next = strategicDraft(state), draftPrep = next.prebattle!;
    const draftCity = cityFor(next, city.id)!;
    draftPrep.selectedOfficerIds = uniqueIds; draftPrep.commanderId = uniqueIds.length ? commanderId! : null; draftPrep.troopAllocations = { ...allocation };
    draftPrep.troopTypes = { ...prep.troopTypes, ...(command.troopTypes ?? {}) }; draftPrep.positions = { ...positions };
    if (active) { draftPrep.carriedGold = carriedGold; draftPrep.supplyFood = supplyFood; }
    const allocatedActual = uniqueIds.reduce((sum, id) => {
      const officer = next.officers.find((item) => item.id === id)!;
      officer.troops = allocation[id] ?? officer.troops;
      if (command.troopTypes?.[id]) officer.troopType = command.troopTypes[id];
      return sum + officer.troops;
    }, 0);
    draftCity.garrison = city.garrison + originallySelectedTroops - allocatedActual;
    return applied(state, next, [event(state, 'event-prebattle-updated', { selectedOfficerIds: uniqueIds, troopAllocations: draftPrep.troopAllocations, carriedGold: draftPrep.carriedGold, supplyFood: draftPrep.supplyFood })]);
  }
  if (command.type === 'retreatPrebattle') {
    if (prep.mode === 'active') return illegal(state, '主动出征不可执行守城撤退');
    if (prep.isIsolatedCity) return illegal(state, '孤城无连通己方城池可撤退');
    const targetCityId = command.targetCityId ?? prep.retreatCandidates[0];
    if (!targetCityId || !prep.retreatCandidates.includes(targetCityId)) return illegal(state, '目标不在连通撤退城池内');
    const next = strategicDraft(state);
    const occupied = cityFor(next, prep.targetCityId)!;
    const retreatCity = cityFor(next, targetCityId)!;
    const defenderIds = [...occupied.stationedOfficers];
    let retreatedTroops = 0;
    for (const officerId of defenderIds) {
      const officer = next.officers.find((item) => item.id === officerId);
      if (!officer || officer.factionId !== prep.defenderFactionId || officer.status !== 'stationed' || officer.cityId !== occupied.id) continue;
      occupied.stationedOfficers = occupied.stationedOfficers.filter((id) => id !== officerId);
      if (!retreatCity.stationedOfficers.includes(officerId)) retreatCity.stationedOfficers.push(officerId);
      officer.cityId = retreatCity.id;
      retreatedTroops += officer.troops;
    }
    const attackerIds = prep.expedition?.officerIds ?? (prep.expedition?.commanderId ? [prep.expedition.commanderId] : []);
    const attackers = next.officers.filter((officer) => attackerIds.includes(officer.id)
      && officer.factionId === prep.attackerFactionId && officer.status === 'stationed' && officer.cityId === prep.sourceCityId);
    for (const officer of attackers) {
      const source = cityFor(next, prep.sourceCityId)!;
      source.stationedOfficers = source.stationedOfficers.filter((id) => id !== officer.id);
      if (!occupied.stationedOfficers.includes(officer.id)) occupied.stationedOfficers.push(officer.id);
      officer.cityId = occupied.id;
    }
    occupied.factionId = prep.attackerFactionId;
    cityFor(next, prep.sourceCityId)!.cooldownMonths = 1;
    consumeStrategicOrder(next, prep.attackerFactionId, prep.expedition?.commanderId);
    // The source retains its uncommitted assets; the occupied city and its vault pass to the attacker.
    next.phase = 'strategic'; next.prebattle = null;
    const ledger = closePrebattleLedger(prep.ledger);
    ledger.postLoserRetreated = { troops: retreatedTroops, gold: 0, food: 0 };
    ledger.postWinner = { troops: Math.max(0, ledger.preTotal.troops - retreatedTroops), gold: ledger.preTotal.gold, food: ledger.preTotal.food };
    ledger.conserved = (['troops', 'gold', 'food'] as const).every((resource) => ledger.postWinner[resource] + ledger.postLoserRetreated[resource] + ledger.escapeLoss[resource] + ledger.inBattleConsumed[resource] === ledger.preTotal[resource]);
    return applied(state, next, [event(state, 'event-prebattle-retreated', { targetCityId, ledger }), event(state, 'event-battle-settled', { outcome: 'retreat-prebattle', ledger })]);
  }
  if (command.type === 'surrenderPrebattle') {
    if (prep.mode === 'active') return illegal(state, '主动出征不可执行守城投降');
    if (!prep.isIsolatedCity) return illegal(state, '尚有连通撤退城池，不可投降');
    const next = strategicDraft(state), target = cityFor(next, prep.targetCityId)!;
    const surrenderedFactionId = target.factionId;
    for (const officerId of target.stationedOfficers) {
      const officer = next.officers.find((item) => item.id === officerId);
      if (!officer || officer.factionId !== surrenderedFactionId) continue;
      officer.status = 'captured'; officer.captorFactionId = prep.attackerFactionId; officer.cityId = null; officer.expeditionUnitId = null;
    }
    target.stationedOfficers = [];
    target.factionId = prep.attackerFactionId;
    cityFor(next, prep.sourceCityId)!.cooldownMonths = 1;
    consumeStrategicOrder(next, prep.attackerFactionId, prep.expedition?.commanderId);
    next.phase = 'strategic'; next.prebattle = null;
    const ledger = closePrebattleLedger(prep.ledger);
    return applied(state, next, [event(state, 'event-prebattle-surrendered', { targetCityId: target.id, factionId: prep.attackerFactionId, surrenderedFactionId, ledger }), event(state, 'event-battle-settled', { outcome: 'surrender-prebattle', ledger })]);
  }
  if (command.type === 'confirmPrebattle') {
    if (prep.mode === 'wave' && prep.priorBattleSnapshot) {
      const next = strategicDraft(state);
      const battle = JSON.parse(JSON.stringify(prep.priorBattleSnapshot)) as NonNullable<State['battle']>;
      const target = cityFor(next, prep.targetCityId);
      if (!target || target.food <= 0) return illegal(state, '守城粮草不足');
      const reserveIds = prep.selectedOfficerIds.filter((id) => !prep.excludedOfficerIds.includes(id));
      if (!reserveIds.length && target.garrison <= 0) return illegal(state, '没有可用守军');
      const reserved = new Set(battle.units.filter((unit) => unit.troops > 0 && !unit.eliminated).map((unit) => `${unit.x},${unit.y}`));
      for (const [index, officerId] of reserveIds.entries()) {
        const officer = next.officers.find((item) => item.id === officerId);
        if (!officer || officer.status !== 'stationed' || officer.cityId !== target.id || officer.troops <= 0) continue;
        target.stationedOfficers = target.stationedOfficers.filter((id) => id !== officerId);
        const old = battle.units.filter((unit) => unit.factionId === prep.defenderFactionId && unit.eliminated)[index];
        const fallback = prebattlePlacementTile(battle, 'inner', reserved, 'defender');
        officer.status = 'on-expedition'; officer.cityId = null; officer.expeditionUnitId = `wave-${prep.waveIndex}-${officer.id}`;
        const amount = prep.troopAllocations[officerId] ?? officer.troops;
        if (battle.economyLedger) { battle.economyLedger.preTotal.troops += amount; battle.economyLedger.cityVault.troops += amount; }
        const slot = prep.positions[officerId];
        const slotPosition = prebattlePlacementTile(battle, slot ?? ['gate', 'inner', 'flank'][index % 3] ?? 'inner', reserved, 'defender');
        const oldTile = old && battle.tiles.find((tile) => tile.x === old.x && tile.y === old.y);
        const position = slotPosition ?? (old && old.x >= 4 && oldTile && oldTile.terrain !== 'wall' && oldTile.terrain !== 'water' && oldTile.terrain !== 'gate' && !reserved.has(`${old.x},${old.y}`) ? old : fallback);
        if (!position) return illegal(state, '没有可用守军位置');
        const unit: BattleUnit = { id: officer.expeditionUnitId, officerId, factionId: prep.defenderFactionId, x: position.x, y: position.y,
          troops: amount, initialTroops: amount, maxTroops: officer.troopLimit, woundedTroops: 0, killedTroops: 0, stamina: officer.stamina, acted: false, statusEffects: [],
          weaponDurability: 0, maxDurability: 0, healingItems: 2, maxHealingItems: 2 };
        battle.units.push(unit);
        reserved.add(`${position.x},${position.y}`);
      }
      if (!battle.units.some((unit) => unit.factionId === prep.defenderFactionId && unit.troops > 0) && target.garrison > 0) {
        const amount = target.garrison; target.garrison = 0;
        const position = prebattlePlacementTile(battle, 'inner', reserved, 'defender');
        if (!position) return illegal(state, '没有可用守军位置');
        battle.units.push({ id: `wave-${prep.waveIndex}-garrison`, officerId: null, factionId: prep.defenderFactionId, x: position.x, y: position.y,
          troops: amount, initialTroops: amount, maxTroops: amount, woundedTroops: 0, killedTroops: 0, stamina: 100, acted: false, statusEffects: [],
          weaponDurability: 0, maxDurability: 0, healingItems: 0, maxHealingItems: 0 });
      }
      battle.activeFactionId = prep.attackerFactionId;
      battle.waveIndex = prep.waveIndex;
      battle.defenderInitialTroops = battle.units.filter((unit) => unit.factionId === prep.defenderFactionId).reduce((sum, unit) => sum + unit.troops, 0);
      battle.attackerCarriedGold = prep.carriedGold; battle.attackerSupply = prep.supplyFood;
      next.battle = battle; next.phase = 'battle'; next.prebattle = null;
      return applied(state, next, [event(state, 'event-siege-wave-started', { waveIndex: prep.waveIndex, defenderUnitIds: reserveIds })]);
    }
    if (!prep.expedition) return illegal(state, 'missing expedition');
    if (prep.selectedOfficerIds.length > 5 || prep.mode === 'active' && prep.selectedOfficerIds.length < 1) return illegal(state, prep.mode === 'active' && prep.selectedOfficerIds.length < 1 ? '至少选择 1 名出阵将领' : '最多出阵 5 人');
    const staged = strategicDraft(state); staged.phase = 'strategic'; staged.prebattle = null; staged.battle = prep.priorBattleSnapshot;
    const source = cityFor(staged, prep.sourceCityId)!;
    if (prep.mode === 'active') {
      if (prep.selectedOfficerIds.some((id) => (staged.officers.find((officer) => officer.id === id)?.troops ?? 0) <= 0)) return illegal(state, '请为每位出阵将领分配兵力');
      if (prep.carriedGold > source.gold) return illegal(state, '携带钱粮超过城库');
    }
    const troops = prep.mode === 'active' ? prep.selectedOfficerIds.reduce((sum, id) => sum + (staged.officers.find((officer) => officer.id === id)?.troops ?? 0), 0) : prep.expedition.troops ?? prep.expedition.officerIds?.reduce((sum, id) => sum + (staged.officers.find((officer) => officer.id === id)?.troops ?? 0), 0) ?? 0;
    if (prep.mode === 'active' && prep.supplyFood !== 0 && (prep.supplyFood < Math.max(1, Math.ceil(troops / 100)) || prep.supplyFood > source.food)) return illegal(state, '随军粮草不足或超出城库');
    if (prep.mode === 'active') source.gold -= prep.carriedGold;
    const { supplyFood: _initialSupplyFood, ...activeExpedition } = prep.expedition;
    const dispatchCommand = prep.mode === 'active'
      ? { type: 'dispatchExpedition' as const, ...activeExpedition, commanderId: prep.commanderId ?? prep.expedition.commanderId, officerIds: prep.selectedOfficerIds, troops, ...(prep.supplyFood ? { supplyFood: prep.supplyFood } : {}) }
      : { type: 'dispatchExpedition' as const, ...prep.expedition };
    const defenderOverride = prep.mode === 'defense' ? { officerIds: prep.selectedOfficerIds, commanderId: prep.commanderId, skipAutoMobilize: Object.keys(prep.troopAllocations).length > 0 } : undefined;
    const result = dispatch(staged, dispatchCommand, true, defenderOverride);
    if (result.outcome !== 'applied' || !result.state.battle) return result;
    const battle = result.state.battle;
    if (prep.mode === 'active') { battle.attackerCarriedGold = prep.carriedGold; if (battle.economyLedger) { battle.economyLedger.preTotal.gold += prep.carriedGold; battle.economyLedger.carried.gold += prep.carriedGold; } }
    const reserved = new Set(battle.units.filter((unit) => unit.troops > 0).map((unit) => `${unit.x},${unit.y}`));
    const slots = prep.mode === 'active' ? ['front', 'main', 'rear'] : ['gate', 'inner', 'flank'];
    for (const officerId of prep.selectedOfficerIds) {
      const placementFactionId = prep.mode === 'active' ? prep.attackerFactionId : prep.defenderFactionId;
      const unit = battle.units.find((item) => item.officerId === officerId && item.factionId === placementFactionId);
      const slot = prep.positions[officerId] ?? slots[prep.selectedOfficerIds.indexOf(officerId) % slots.length] ?? 'main';
      if (!unit) continue;
      const tile = prebattlePlacementTile(battle, slot, reserved, prep.mode === 'active' ? 'attacker' : 'defender');
      if (tile) { reserved.delete(`${unit.x},${unit.y}`); unit.x = tile.x; unit.y = tile.y; reserved.add(`${tile.x},${tile.y}`); }
    }
    return result;
  }
  return illegal(state, '战前准备期间无法执行该命令');
}
