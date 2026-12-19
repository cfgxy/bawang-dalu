import { drawUint32 } from './prng.js';
import { calculateCityOutput, creditCityInventory } from './m1Formulas.js';
import type { Command, City, Faction, Officer, State, SimEvent, Transition, CommandPreview, BattleUnit } from './types.js';

export function cloneState<T>(value: T): T { return JSON.parse(JSON.stringify(value)) as T; }
export function event(state: State, type: string, extra: Record<string, unknown> = {}): SimEvent { return { type, step: state.step + 1, ...extra }; }
export function illegal(state: State, reason: string): Transition { return { outcome: 'invalid', state, eventLog: [{ type: 'event-illegal-command', step: state.step, reason }], reason }; }
function applied(state: State, item: State, events: SimEvent[]): Transition { item.step += 1; item.events.push(...events); return { outcome: 'applied', state: item, eventLog: events }; }
function factionFor(state: State, factionId: string) { return state.factions.find((faction) => faction.id === factionId); }
function cityFor(state: State, cityId: string) { return state.cities.find((city) => city.id === cityId); }
function edgeFor(state: State, from: string, to: string) { return state.edges.find((edge) => (edge.from === from && edge.to === to) || (edge.from === to && edge.to === from)); }
function commandGate(state: State, factionId: string) {
  const faction = factionFor(state, factionId);
  if (state.phase !== 'strategic') return 'not strategic phase';
  if (!faction || faction.id !== state.activeFactionId) return 'out-of-turn faction';
  if (faction.commandsRemaining <= 0) return 'no commands remaining';
  if (faction.endedTurn) return 'faction turn ended';
  return null;
}
function saveUndo(before: State, next: State) {
  if (next.ruleMode === 'modernized') next.undoState = cloneState({ ...before, undoState: null });
}

function monthlySettlement(next: State) {
  for (const city of next.cities) {
    const stationed = next.officers.filter((officer) => officer.status === 'stationed' && officer.cityId === city.id);
    const consumption = city.garrison + stationed.reduce((sum, officer) => sum + Math.max(1, Math.floor(officer.troops / 50)), 0);
    const shortFood = city.food < consumption;
    city.food -= Math.min(city.food, consumption);
    if (shortFood) city.garrison = Math.max(0, city.garrison - 20);
    city.food = calculateCityOutput(city.population, city.farm, city.commerce, city.food, 'food', 0, next.ruleMode);
    city.gold = calculateCityOutput(city.population, city.commerce, city.farm, city.gold, 'gold', 0, next.ruleMode);
  }
  next.month += 1;
  if (next.month >= 12) { next.month = 0; next.year += 1; }
  for (const faction of next.factions) { if (!faction.ended) { faction.endedTurn = false; faction.commandsRemaining = 4; } }
  next.activeFactionId = next.factions.find((faction) => !faction.ended)?.id ?? next.activeFactionId;
  next.lastRestorePoint = { kind: 'month-start', month: next.month, step: next.step + 1 };
  next.undoState = null;
}

function endTurn(state: State, command: Extract<Command, { type: 'endFactionTurn' }>): Transition {
  const gate = command.factionId !== state.activeFactionId ? 'out-of-turn faction' : null;
  if (gate) return illegal(state, gate);
  const next = cloneState(state); const faction = factionFor(next, command.factionId)!;
  faction.endedTurn = true;
  const living = next.factions.filter((item) => !item.ended);
  const nextFaction = living.find((item) => !item.endedTurn);
  const events: SimEvent[] = [event(state, 'event-turn-handoff', { factionId: command.factionId })];
  if (nextFaction) next.activeFactionId = nextFaction.id;
  else { monthlySettlement(next); events.push(event(state, 'event-month-open', { month: next.month })); }
  next.undoState = null;
  return applied(state, next, events);
}

function dispatch(state: State, command: Extract<Command, { type: 'dispatchExpedition' }>): Transition {
  const gate = commandGate(state, command.factionId); if (gate) return illegal(state, gate);
  const source = cityFor(state, command.sourceCityId); const target = cityFor(state, command.targetCityId);
  if (!source || !target || source.factionId !== command.factionId) return illegal(state, 'invalid source');
  if (target.factionId === command.factionId) return illegal(state, 'friendly target');
  if (!edgeFor(state, source.id, target.id)) return illegal(state, 'unregistered route');
  const commander = state.officers.find((officer) => officer.id === command.commanderId);
  if (!commander || commander.status !== 'stationed' || commander.cityId !== source.id || commander.factionId !== command.factionId) return illegal(state, 'invalid commander');
  const troops = command.troops ?? Math.min(commander.troops, source.garrison);
  if (!Number.isInteger(troops) || troops <= 0 || troops > commander.troops || troops > source.garrison) return illegal(state, 'insufficient troops');
  const next = cloneState(state); const sourceNext = cityFor(next, source.id)!; const targetNext = cityFor(next, target.id)!;
  saveUndo(state, next); next.lastRestorePoint = { kind: 'pre-dispatch', month: next.month, step: next.step + 1 };
  sourceNext.garrison -= troops; const attacker = next.officers.find((officer) => officer.id === commander.id)!;
  sourceNext.stationedOfficers = sourceNext.stationedOfficers.filter((id) => id !== attacker.id);
  attacker.status = 'on-expedition'; attacker.cityId = null; attacker.expeditionUnitId = 'unit-attacker'; attacker.troops = troops;
  const defender = targetNext.stationedOfficers.length > 0 ? next.officers.find((officer) => officer.id === targetNext.stationedOfficers[0]) : undefined;
  const units: BattleUnit[] = [{ id: 'unit-attacker', officerId: attacker.id, factionId: command.factionId, x: 1, y: 2, troops, stamina: attacker.stamina, acted: false, statusEffects: [] }];
  if (defender) {
    targetNext.stationedOfficers = targetNext.stationedOfficers.filter((id) => id !== defender.id);
    const def = defender; def.status = 'on-expedition'; def.cityId = null; def.expeditionUnitId = 'unit-defender';
    units.push({ id: 'unit-defender', officerId: def.id, factionId: def.factionId, x: 2, y: 2, troops: def.troops, stamina: def.stamina, acted: false, statusEffects: [] });
  } else units.push({ id: 'unit-neutral', officerId: null, factionId: null, x: 2, y: 2, troops: targetNext.garrison, stamina: 100, acted: false, statusEffects: [] });
  next.battle = { id: `battle-${next.step + 1}`, type: target.defense > 0 ? 'siege' : 'field', attackerFactionId: command.factionId, defenderFactionId: target.factionId, sourceCityId: source.id, targetCityId: target.id, activeFactionId: command.factionId, round: 1, turnLimit: 30, gateDefense: target.defense, tiles: Array.from({ length: 35 }, (_, index) => ({ x: index % 7, y: Math.floor(index / 7), terrain: index % 5 === 0 ? 'water' : index % 6 === 0 ? 'mountain' : 'plain' })), units, pendingDuel: null };
  next.phase = 'battle'; next.undoState = null;
  factionFor(next, command.factionId)!.commandsRemaining -= 1;
  return applied(state, next, [event(state, 'event-dispatch-departure'), event(state, 'event-battle-encounter', { battleType: next.battle.type })]);
}

function domestic(state: State, command: Extract<Command, { type: 'developFarm' | 'developCommerce' | 'levyTroops' }>): Transition {
  const gate = commandGate(state, command.factionId); if (gate) return illegal(state, gate);
  const city = cityFor(state, command.cityId); if (!city || city.factionId !== command.factionId) return illegal(state, 'city not owned');
  if (command.type === 'levyTroops' && (!Number.isInteger(command.amount) || command.amount < 1 || city.food < command.amount || city.garrison + command.amount > 10000)) return illegal(state, 'invalid levy');
  if (command.type !== 'levyTroops' && city.gold < 20) return illegal(state, 'development unavailable');
  const next = cloneState(state); saveUndo(state, next); const target = cityFor(next, city.id)!; const faction = factionFor(next, command.factionId)!;
  faction.commandsRemaining -= 1; if (command.type === 'levyTroops') { target.food -= command.amount; target.garrison += command.amount; } else { target.gold -= 20; if (command.type === 'developFarm') target.farm = Math.min(100, target.farm + 1); else target.commerce = Math.min(100, target.commerce + 1); }
  return applied(state, next, [event(state, 'event-command-commit', { command: command.type })]);
}

function transport(state: State, command: Extract<Command, { type: 'transportSupply' }>): Transition {
  const gate = commandGate(state, command.factionId); if (gate) return illegal(state, gate);
  const from = cityFor(state, command.fromCityId); const to = cityFor(state, command.toCityId);
  const edge = from && to ? edgeFor(state, from.id, to.id) : undefined;
  if (!from || !to || !edge || from.factionId !== command.factionId || to.factionId !== command.factionId || !Number.isInteger(command.amount) || command.amount < 1 || from.food < command.amount) return illegal(state, 'invalid transport');
  const next = cloneState(state); saveUndo(state, next); const source = cityFor(next, from.id)!; const target = cityFor(next, to.id)!; const faction = factionFor(next, command.factionId)!;
  source.food -= command.amount; target.food = creditCityInventory(target.food, Math.max(0, command.amount - edge.transitLoss)); faction.commandsRemaining -= 1;
  return applied(state, next, [event(state, 'event-command-commit', { command: command.type })]);
}
function recruit(state: State, command: Extract<Command, { type: 'recruitOfficer' }>): Transition {
  const gate = commandGate(state, command.factionId); if (gate) return illegal(state, gate); const city = cityFor(state, command.cityId);
  const officer = state.officers.find((item) => item.id === command.officerId);
  if (!city || city.factionId !== command.factionId || city.stationedOfficers.length >= 4 || !officer || officer.status !== 'inactive' || officer.factionId !== null) return illegal(state, 'invalid recruit');
  const next = cloneState(state); saveUndo(state, next); const target = cityFor(next, city.id)!; const person = next.officers.find((item) => item.id === officer.id)!; target.stationedOfficers.push(person.id); person.status = 'stationed'; person.factionId = command.factionId; person.cityId = city.id; person.troops = 0; person.stamina = 100; factionFor(next, command.factionId)!.commandsRemaining -= 1;
  return applied(state, next, [event(state, 'event-command-commit', { command: command.type })]);
}
function transferEquipment(state: State, command: Extract<Command, { type: 'transferEquipment' }>): Transition {
  const gate = commandGate(state, command.factionId); if (gate) return illegal(state, gate); const equipment = state.equipment.find((item) => item.id === command.equipmentId); const officer = state.officers.find((item) => item.id === command.officerId);
  if (!equipment || !officer || officer.factionId !== command.factionId || officer.status !== 'stationed') return illegal(state, 'invalid equipment transfer');
  const next = cloneState(state); saveUndo(state, next); const item = next.equipment.find((value) => value.id === equipment.id)!; if (item.holderOfficerId) { const old = next.officers.find((value) => value.id === item.holderOfficerId); if (old) old.equipmentIds = old.equipmentIds.filter((id) => id !== item.id); } item.holderOfficerId = officer.id; const recipient = next.officers.find((value) => value.id === officer.id)!; if (!recipient.equipmentIds.includes(item.id)) recipient.equipmentIds.push(item.id); factionFor(next, command.factionId)!.commandsRemaining -= 1;
  return applied(state, next, [event(state, 'event-command-commit', { command: command.type })]);
}
function changeTroopType(state: State, command: Extract<Command, { type: 'changeTroopType' }>): Transition {
  const gate = commandGate(state, command.factionId); if (gate) return illegal(state, gate); const officer = state.officers.find((item) => item.id === command.officerId);
  if (!officer || officer.status !== 'stationed' || officer.factionId !== command.factionId) return illegal(state, 'invalid troop type change');
  const next = cloneState(state); saveUndo(state, next); next.officers.find((item) => item.id === officer.id)!.troopType = command.troopType; factionFor(next, command.factionId)!.commandsRemaining -= 1;
  return applied(state, next, [event(state, 'event-command-commit', { command: command.type })]);
}

export function previewStrategicCommand(state: State, command: Command): CommandPreview {
  if (command.type === 'sample' || command.type === 'cancel') return { valid: true };
  // Dispatch already clones before every write; the dry run discards its transition.
  const result = dispatchStrategicCommand(state, command);
  return result.outcome === 'invalid' ? { valid: false, reason: result.reason ?? 'illegal command' } : { valid: true };
}

export function dispatchStrategicCommand(state: State, command: Command): Transition {
  if (state.phase === 'ended') return illegal(state, 'game ended');
  if (command.type === 'endFactionTurn') return endTurn(state, command);
  if (command.type === 'dispatchExpedition') return dispatch(state, command);
  if (command.type === 'developFarm' || command.type === 'developCommerce' || command.type === 'levyTroops') return domestic(state, command);
  if (command.type === 'batchDomestic') {
    if (state.ruleMode !== 'modernized') return illegal(state, 'batch only modernized');
    if (command.commands.length === 0) return illegal(state, 'empty batch');
    let simulated = cloneState(state); simulated.undoState = null;
    for (const child of command.commands) {
      if (child.type !== 'developFarm' && child.type !== 'developCommerce' && child.type !== 'levyTroops') return illegal(state, 'unsupported batch command');
      const result = domestic(simulated, child);
      if (result.outcome !== 'applied') return illegal(state, 'batch precheck failed');
      simulated = result.state;
    }
    const next = cloneState(simulated); next.step = state.step; next.events = state.events.slice(); next.undoState = cloneState({ ...state, undoState: null });
    return applied(state, next, [event(state, 'event-command-commit', { command: 'batchDomestic' })]);
  }
  if (command.type === 'undoLastCommand') {
    if (state.ruleMode !== 'modernized' || !state.undoState) return illegal(state, 'undo sealed');
    const next = cloneState(state.undoState); next.undoState = null; next.events = state.events.slice();
    return applied(state, next, [event(state, 'event-undo-accepted')]);
  }
  if (command.type === 'transportSupply') return transport(state, command);
  if (command.type === 'recruitOfficer') return recruit(state, command);
  if (command.type === 'transferEquipment') return transferEquipment(state, command);
  if (command.type === 'changeTroopType') return changeTroopType(state, command);
  return illegal(state, 'unsupported strategic command');
}