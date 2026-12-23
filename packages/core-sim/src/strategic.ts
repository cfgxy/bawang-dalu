import { drawUint32 } from './prng.js';
import { creditCityInventory } from './m1Formulas.js';
import { activeOfficer, factionTurnOrder, relationBetween, returnPrisoner, rollOverMonth, settleFactions } from './factions.js';
import type { Command, DelegationPolicy, DomesticCommand, State, SimEvent, Transition, CommandPreview, BattleUnit } from './types.js';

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
      pendingDuel: state.battle.pendingDuel && { ...state.battle.pendingDuel },
    },
    prng: { ...state.prng }, lastRestorePoint: { ...state.lastRestorePoint },
    events: state.events.map((entry) => JSON.parse(JSON.stringify(entry)) as SimEvent),
    undoState: state.undoState && cloneState(state.undoState),
    undoAudit: state.undoAudit.map((entry) => ({ ...entry })), awards: state.awards.slice(),
  };
  return copy as T;
}

// Strategic transitions replace or seal undo; the history is appended only at commit.
function strategicDraft(state: State) { return cloneState({ ...state, events: [], undoState: null }); }
export function event(state: State, type: string, extra: Record<string, unknown> = {}): SimEvent { return { type, step: state.step + 1, ...extra }; }
export function illegal(state: State, reason: string): Transition { return { outcome: 'invalid', state, eventLog: [{ type: 'event-illegal-command', step: state.step, reason }], reason }; }
function applied(state: State, item: State, events: SimEvent[]): Transition { item.step += 1; item.events = state.events.concat(events); return { outcome: 'applied', state: item, eventLog: events }; }
function factionFor(state: State, factionId: string) { return state.factions.find((faction) => faction.id === factionId); }
function cityFor(state: State, cityId: string) { return state.cities.find((city) => city.id === cityId); }
function edgeFor(state: State, from: string, to: string) { return state.edges.find((edge) => (edge.from === from && edge.to === to) || (edge.from === to && edge.to === from)); }
function commandGate(state: State, factionId: string, requiresQuota = true) {
  const faction = factionFor(state, factionId);
  if (state.phase !== 'strategic') return 'not strategic phase';
  if (!faction || faction.id !== state.activeFactionId) return 'out-of-turn faction';
  if (requiresQuota && faction.commandsRemaining <= 0) return 'no commands remaining';
  if (faction.ended || faction.endedTurn) return 'faction turn ended';
  return null;
}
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

function dispatch(state: State, command: Extract<Command, { type: 'dispatchExpedition' }>): Transition {
  const gate = commandGate(state, command.factionId); if (gate) return illegal(state, gate);
  const source = cityFor(state, command.sourceCityId); const target = cityFor(state, command.targetCityId);
  if (!source || !target || source.factionId !== command.factionId) return illegal(state, 'invalid source');
  if (target.factionId === command.factionId) return illegal(state, 'friendly target');
  if (!edgeFor(state, source.id, target.id)) return illegal(state, 'unregistered route');
  if (target.factionId && relationBetween(state, command.factionId, target.factionId)?.status === 'truce') return illegal(state, 'active truce');
  const commander = state.officers.find((officer) => officer.id === command.commanderId);
  if (!commander || commander.status !== 'stationed' || commander.cityId !== source.id || commander.factionId !== command.factionId) return illegal(state, 'invalid commander');
  const troops = command.troops ?? Math.min(commander.troops, source.garrison);
  if (!Number.isInteger(troops) || troops <= 0 || troops > commander.troops || troops > source.garrison) return illegal(state, 'insufficient troops');
  const next = strategicDraft(state); const sourceNext = cityFor(next, source.id)!; const targetNext = cityFor(next, target.id)!;
  next.lastRestorePoint = { kind: 'pre-dispatch', month: next.month, step: next.step + 1 };
  sourceNext.garrison -= troops; const attacker = next.officers.find((officer) => officer.id === commander.id)!;
  sourceNext.stationedOfficers = sourceNext.stationedOfficers.filter((id) => id !== attacker.id);
  attacker.status = 'on-expedition'; attacker.cityId = null; attacker.expeditionUnitId = 'unit-attacker'; attacker.troops = troops;
  const defender = targetNext.stationedOfficers.length > 0 ? next.officers.find((officer) => officer.id === targetNext.stationedOfficers[0]) : undefined;
  const units: BattleUnit[] = [{ id: 'unit-attacker', officerId: attacker.id, factionId: command.factionId, x: 1, y: 2, troops, stamina: attacker.stamina, acted: false, statusEffects: [] }];
  const defenderX = state.scenarioId === 'national-campaign' ? 4 : 2;
  if (defender) {
    targetNext.stationedOfficers = targetNext.stationedOfficers.filter((id) => id !== defender.id);
    const def = defender; def.status = 'on-expedition'; def.cityId = null; def.expeditionUnitId = 'unit-defender';
    units.push({ id: 'unit-defender', officerId: def.id, factionId: def.factionId, x: defenderX, y: 2, troops: def.troops, stamina: def.stamina, acted: false, statusEffects: [] });
  } else units.push({ id: 'unit-neutral', officerId: null, factionId: targetNext.factionId, x: defenderX, y: 2, troops: targetNext.garrison, stamina: 100, acted: false, statusEffects: [] });
  const sides = { attackerFactionId: command.factionId, defenderFactionId: target.factionId, sourceCityId: source.id, targetCityId: target.id };
  next.battle = { id: `battle-${next.step + 1}`, type: target.defense > 0 ? 'siege' : 'field', ...sides, activeFactionId: command.factionId, round: 1, turnLimit: 30, gateDefense: target.defense, tiles: Array.from({ length: 35 }, (_, index) => ({ x: index % 7, y: Math.floor(index / 7), terrain: index % 5 === 0 ? 'water' : index % 6 === 0 ? 'mountain' : 'plain' })), units, pendingDuel: null, attackerInitialTroops: troops, defenderInitialTroops: units[1]!.troops };
  next.phase = 'battle'; next.undoState = null;
  factionFor(next, command.factionId)!.commandsRemaining -= 1;
  return applied(state, next, [event(state, 'event-dispatch-departure', { ...sides, commanderId: commander.id, troops }),
    event(state, 'event-battle-encounter', { ...sides, battleType: next.battle.type })]);
}

const defenseCap = 100;
const defenseCost = 30;

function isDomestic(command: Command): command is DomesticCommand {
  return command.type === 'developFarm' || command.type === 'developCommerce' || command.type === 'levyTroops' || command.type === 'buildDefense';
}

// Mutates only a caller-owned draft; batches discard it wholesale on failure.
function performDomestic(draft: State, command: DomesticCommand, apply = true) {
  const gate = commandGate(draft, command.factionId); if (gate) return gate;
  const city = cityFor(draft, command.cityId); if (!city || city.factionId !== command.factionId) return 'city not owned';
  if (command.type === 'levyTroops') {
    if (!Number.isInteger(command.amount) || command.amount < 1 || city.food < command.amount || city.garrison + command.amount > 10000) return 'invalid levy';
    if (apply) { city.food -= command.amount; city.garrison += command.amount; }
  } else if (command.type === 'buildDefense') {
    if (city.gold < defenseCost || city.defense >= defenseCap) return 'defense unavailable';
    if (apply) { city.gold -= defenseCost; city.defense = Math.min(defenseCap, city.defense + 10); city.fortified = true; }
  } else {
    if (city.gold < 20) return 'development unavailable';
    if (apply) {
      city.gold -= 20;
      if (command.type === 'developFarm') city.farm = Math.min(100, city.farm + 1);
      else city.commerce = Math.min(100, city.commerce + 1);
    }
  }
  if (apply) factionFor(draft, command.factionId)!.commandsRemaining -= 1;
  return null;
}

const policies: readonly DelegationPolicy[] = ['balanced', 'farm', 'commerce', 'defense'];
function setDelegation(state: State, command: Extract<Command, { type: 'setDelegation' | 'clearDelegation' }>): Transition {
  const gate = commandGate(state, command.factionId, false); if (gate) return illegal(state, gate);
  const city = cityFor(state, command.cityId);
  if (!city || city.factionId !== command.factionId) return illegal(state, 'city not owned');
  if (command.type === 'setDelegation' && !policies.includes(command.policy)) return illegal(state, 'invalid delegation policy');
  const next = strategicDraft(state); saveUndo(state, next);
  cityFor(next, city.id)!.delegation = command.type === 'setDelegation' ? command.policy : null;
  // Configuring a policy is not a domestic action; only enacted orders spend quota.
  return applied(state, next, [event(state, 'event-command-commit', { command: command.type, factionId: command.factionId, cityId: city.id })]);
}

function runDelegation(next: State, factionId: string): SimEvent[] {
  const events: SimEvent[] = [];
  for (const city of next.cities) {
    const policy = city.delegation;
    if (!policy || city.factionId !== factionId) continue;
    if (factionFor(next, factionId)!.commandsRemaining <= 0) break;
    const options = (['developFarm', 'developCommerce', 'buildDefense'] as const)
      .filter((type) => type === 'developFarm' ? city.farm < 100 : type === 'developCommerce' ? city.commerce < 100 : city.defense < defenseCap);
    const stat = (type: typeof options[number]) => type === 'developFarm' ? city.farm : type === 'developCommerce' ? city.commerce : city.defense;
    const preferred = policy === 'farm' ? 'developFarm' : policy === 'commerce' ? 'developCommerce' : 'buildDefense';
    const orders = policy === 'balanced' ? options.sort((a, b) => stat(a) - stat(b)) : options.filter((type) => type === preferred);
    for (const type of orders) {
      if (performDomestic(next, { type, factionId, cityId: city.id })) continue;
      const details = { command: type, factionId, cityId: city.id };
      events.push(event(next, 'event-delegation-executed', details));
      break;
    }
  }
  return events;
}

function transport(state: State, command: Extract<Command, { type: 'transportSupply' }>): Transition {
  const gate = commandGate(state, command.factionId); if (gate) return illegal(state, gate);
  const from = cityFor(state, command.fromCityId); const to = cityFor(state, command.toCityId);
  const edge = from && to ? edgeFor(state, from.id, to.id) : undefined;
  if (!from || !to || !edge || from.factionId !== command.factionId || to.factionId !== command.factionId || !Number.isInteger(command.amount) || command.amount < 1 || from.food < command.amount) return illegal(state, 'invalid transport');
  const next = strategicDraft(state); saveUndo(state, next); const source = cityFor(next, from.id)!; const target = cityFor(next, to.id)!; const faction = factionFor(next, command.factionId)!;
  source.food -= command.amount; target.food = creditCityInventory(target.food, Math.max(0, command.amount - edge.transitLoss)); faction.commandsRemaining -= 1;
  return applied(state, next, [event(state, 'event-command-commit', { command: command.type, factionId: command.factionId, cityId: from.id, targetCityId: to.id })]);
}
function recruit(state: State, command: Extract<Command, { type: 'recruitOfficer' }>): Transition {
  const gate = commandGate(state, command.factionId); if (gate) return illegal(state, gate); const city = cityFor(state, command.cityId);
  const officer = state.officers.find((item) => item.id === command.officerId);
  if (!city || city.factionId !== command.factionId || city.stationedOfficers.length >= 4 || !officer || officer.status !== 'inactive' || officer.factionId !== null) return illegal(state, 'invalid recruit');
  const next = strategicDraft(state); saveUndo(state, next); const target = cityFor(next, city.id)!; const person = next.officers.find((item) => item.id === officer.id)!; target.stationedOfficers.push(person.id); person.status = 'stationed'; person.factionId = command.factionId; person.cityId = city.id; person.troops = 0; person.stamina = 100; factionFor(next, command.factionId)!.commandsRemaining -= 1;
  return applied(state, next, [event(state, 'event-command-commit', { command: command.type, factionId: command.factionId, cityId: city.id, officerId: officer.id })]);
}
function transferEquipment(state: State, command: Extract<Command, { type: 'transferEquipment' }>): Transition {
  const gate = commandGate(state, command.factionId); if (gate) return illegal(state, gate); const equipment = state.equipment.find((item) => item.id === command.equipmentId); const officer = state.officers.find((item) => item.id === command.officerId);
  if (!equipment || !officer || officer.factionId !== command.factionId || officer.status !== 'stationed') return illegal(state, 'invalid equipment transfer');
  const holder = equipment.holderOfficerId ? state.officers.find((item) => item.id === equipment.holderOfficerId) : undefined;
  if (holder && (holder.factionId !== command.factionId || holder.status !== 'stationed' || holder.id === officer.id)) return illegal(state, 'invalid equipment transfer');
  if (officer.equipmentIds.some((id) => id !== equipment.id && state.equipment.find((item) => item.id === id)?.category === equipment.category)) return illegal(state, 'equipment slot occupied');
  const next = strategicDraft(state); saveUndo(state, next); const item = next.equipment.find((value) => value.id === equipment.id)!; if (item.holderOfficerId) { const old = next.officers.find((value) => value.id === item.holderOfficerId); if (old) old.equipmentIds = old.equipmentIds.filter((id) => id !== item.id); } item.holderOfficerId = officer.id; const recipient = next.officers.find((value) => value.id === officer.id)!; if (!recipient.equipmentIds.includes(item.id)) recipient.equipmentIds.push(item.id); factionFor(next, command.factionId)!.commandsRemaining -= 1;
  return applied(state, next, [event(state, 'event-command-commit', { command: command.type, factionId: command.factionId, cityId: officer.cityId, officerId: officer.id })]);
}
function changeTroopType(state: State, command: Extract<Command, { type: 'changeTroopType' }>): Transition {
  const gate = commandGate(state, command.factionId); if (gate) return illegal(state, gate); const officer = state.officers.find((item) => item.id === command.officerId);
  if (!officer || officer.status !== 'stationed' || officer.factionId !== command.factionId || !(['mobile', 'guard', 'naval'] as const).includes(command.troopType)) return illegal(state, 'invalid troop type change');
  const next = strategicDraft(state); saveUndo(state, next); next.officers.find((item) => item.id === officer.id)!.troopType = command.troopType; factionFor(next, command.factionId)!.commandsRemaining -= 1;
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
    return { chance: percent(50 + (charisma - prisoner.loyalty) / 2), treasury: null } as const;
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
  factionFor(next, command.factionId)!.commandsRemaining -= 1;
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
  factionFor(next, command.factionId)!.commandsRemaining -= 1;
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
    return reason ? { valid: false, reason } : { valid: true };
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
  if (command.type === 'endFactionTurn') return endTurn(state, command);
  if (command.type === 'dispatchExpedition') return dispatch(state, command);
  if (command.type === 'setDelegation' || command.type === 'clearDelegation') return setDelegation(state, command);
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
  if (command.type === 'recruitOfficer') return recruit(state, command);
  if (command.type === 'transferEquipment') return transferEquipment(state, command);
  if (command.type === 'changeTroopType') return changeTroopType(state, command);
  return illegal(state, 'unsupported strategic command');
}