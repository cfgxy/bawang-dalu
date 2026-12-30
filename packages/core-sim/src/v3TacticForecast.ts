import { tacticTierForIntellect } from './m1Formulas.js';
import { officerCarryCap } from './nationalEconomy.js';
import { hasTriggeredTrait, traitIdForOfficer } from './v3Traits.js';
import { normalizeUnitCasualties } from './casualtyLedger.js';
import type { Battle, BattleUnit, Command, State, TacticFactor, TacticForecast, Terrain } from './types.js';
type Point = { x: number; y: number };
const tacticIds = ['tactic-fire', 'tactic-flood', 'tactic-ambush', 'tactic-rockfall', 'tactic-disrupt', 'tactic-feint', 'tactic-rally', 'tactic-heal', 'tactic-repair'];
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
const distance = (a: Point, b: Point) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
const unit = (state: State, id?: string) => state.battle?.units.find((item) => item.id === id);
const officer = (state: State, item?: BattleUnit) => state.officers.find((value) => value.id === item?.officerId);
const tile = (battle: Battle, point: Point) => battle.tiles.find((value) => value.x === point.x && value.y === point.y);

export function computeFireDirectDamage(targetTroops: number, fuel: number): number {
  return Math.floor(Math.max(0, targetTroops) * (6 + 2 * fuel) / 100);
}

export function computeTacticDamage(tacticId: string, targetTroops: number, terrain: Terrain, roll0To99: number): number {
  const roll = clamp(Math.floor(roll0To99), 0, 99) / 100;
  const ranges: Record<string, [number, number]> = {
    'tactic-fire': [.08, .25], 'tactic-flood': [.06, .22], 'tactic-ambush': [.08, .25],
    'tactic-rockfall': [.10, .28], 'tactic-disrupt': [0, .05],
  };
  const range = ranges[tacticId];
  if (!range) return 0;
  let multiplier = range[0] + roll * (range[1] - range[0]);
  if (tacticId === 'tactic-fire' && terrain === 'forest') multiplier = Math.min(.35, multiplier + .10);
  if (tacticId === 'tactic-fire' && terrain === 'water' || tacticId === 'tactic-flood' && terrain !== 'water') multiplier *= .5;
  return Math.floor(Math.max(0, targetTroops) * multiplier);
}

export function computeTacticDamageBounds(tacticId: string, targetTroops: number, terrain: Terrain, _fuel: number): { min: number; max: number } {
  if (tacticId === 'tactic-fire') {
    const direct = computeFireDirectDamage(targetTroops, _fuel);
    return { min: direct, max: direct };
  }
  return { min: computeTacticDamage(tacticId, targetTroops, terrain, 0), max: computeTacticDamage(tacticId, targetTroops, terrain, 99) };
}

export function computeTacticOdds(state: State, actorOrId: BattleUnit | string, targetOrOptions?: BattleUnit | string | { target?: BattleUnit | string | undefined; targetPoint?: Point | undefined; tacticId?: string }, tacticIdArg?: string, targetPointArg?: Point) {
  const actor = typeof actorOrId === 'string' ? unit(state, actorOrId) : actorOrId;
  const options = typeof targetOrOptions === 'object' && targetOrOptions && !('id' in targetOrOptions) ? targetOrOptions : undefined;
  let target: BattleUnit | undefined;
  if (options?.target) target = typeof options.target === 'string' ? unit(state, options.target) : options.target;
  else if (typeof targetOrOptions === 'string') target = unit(state, targetOrOptions);
  else if (targetOrOptions && 'id' in targetOrOptions) target = targetOrOptions;
  const tacticId = options?.tacticId ?? tacticIdArg;
  const point = options?.targetPoint ?? targetPointArg ?? (target ? { x: target.x, y: target.y } : undefined);
  const battle = state.battle;
  const data = state.tactics.find((value) => value.id === tacticId);
  const caster = officer(state, actor); const victim = officer(state, target);
  const factors: TacticFactor[] = [];
  if (!actor || !battle || !caster || !data || !tacticId) return { chance: 0, factors, reason: 'invalid tactic' };
  if (['tactic-rally', 'tactic-heal', 'tactic-repair'].includes(tacticId)) return { chance: 100, factors, reason: undefined };
  const terrain = point ? tile(battle, point)?.terrain : undefined;
  const targetInt = target ? victim?.baseAttributes.intellect ?? 0 : 60;
  const targetLevel = target ? victim?.level ?? 0 : 0;
  const add = (key: string, label: string, delta: number) => factors.push({ key, label, delta });
  add('base', '基础命中', 62);
  const intellect = Math.floor((caster.baseAttributes.intellect - targetInt) / 2); add('intellect', '智谋差', intellect);
  const level = 3 * (caster.level - targetLevel); add('level', '等级差', level);
  let terrainBonus = 0;
  if (tacticId === 'tactic-fire') {
    const fuel = point ? tile(battle, point)?.fuel ?? 0 : 0;
    terrainBonus = terrain === 'water' ? -15 : fuel >= 3 ? 15 : fuel === 2 || terrain === 'forest' ? 10 : 0;
    add('terrain', terrain === 'water' ? '水域' : fuel >= 3 ? '干草强燃' : fuel === 2 || terrain === 'forest' ? '燃料/林地' : '燃料', terrainBonus);
  } else if (tacticId === 'tactic-flood') {
    const near = Boolean(point && battle.tiles.some((value) => value.terrain === 'water' && distance(value, point) <= 1)); terrainBonus = near ? 10 : 0; add('terrain', '邻近水域', terrainBonus);
  } else if (tacticId === 'tactic-ambush') {
    terrainBonus = terrain === 'mountain' ? 12 : terrain === 'forest' ? 8 : 0; add('terrain', terrain === 'mountain' ? '山地' : '林地', terrainBonus);
  } else if (tacticId === 'tactic-rockfall') { terrainBonus = terrain === 'mountain' ? 10 : 0; add('terrain', '山地', terrainBonus); }
  const specialist = Math.min(12, (caster.equipmentIds.some((id) => (state.equipment.find((item) => item.id === id)?.intellectModifier ?? 0) !== 0) ? 8 : 0) + (caster.archetype === 'strategist' ? 4 : 0));
  add('specialist', '智谋名器/谋士', specialist);
  const actorTrait = traitIdForOfficer(caster.id); const targetTrait = target?.officerId ? traitIdForOfficer(target.officerId) : undefined;
  const triggeredTraits: string[] = []; let traitDelta = 0;
  if (actorTrait === 'red-flame' && tacticId === 'tactic-fire' && point && (terrain === 'forest' || tile(battle, point)?.surface === 'grass' || tile(battle, point)?.fuel === 3) && !hasTriggeredTrait(battle.traitTriggers, caster.id, actorTrait)) { traitDelta += 8; triggeredTraits.push(actorTrait); }
  if (actorTrait === 'stratagem' && tacticId === 'tactic-ambush' && !hasTriggeredTrait(battle.traitTriggers, caster.id, actorTrait)) { traitDelta += 8; triggeredTraits.push(actorTrait); }
  if (targetTrait === 'foresight' && !hasTriggeredTrait(battle.traitTriggers, target!.officerId!, targetTrait)) { traitDelta -= 8; triggeredTraits.push(targetTrait); }
  traitDelta = clamp(traitDelta, -10, 10); add('traits', '特技修正', traitDelta);
  const range = target ? distance(actor, target) : point ? distance(actor, point) : 1;
  const distDelta = -3 * Math.max(0, range - 1); add('distance', '距离衰减', distDelta);
  return { chance: clamp(factors.reduce((sum, factor) => sum + factor.delta, 0), 15, 90), factors, triggeredTraits };
}

export function previewTacticForecast(state: State, command: Extract<Command, { type: 'battleUseTactic' | 'battleBorrowWind' }>): TacticForecast {
  if ('moveTo' in command && command.moveTo && state.battle) {
    const moved = state.battle.units.map((item) => item.id === command.unitId ? { ...item, x: command.moveTo!.x, y: command.moveTo!.y } : item);
    state = { ...state, battle: { ...state.battle, units: moved } };
  }
  const battle = state.battle; const actor = unit(state, command.unitId); const actorOfficer = officer(state, actor);
  const isWind = command.type === 'battleBorrowWind';
  const tacticId = isWind ? undefined : command.tacticId;
  const target = !isWind && command.targetUnitId ? unit(state, command.targetUnitId) : undefined;
  const targetPoint = isWind ? undefined : command.targetPoint ?? (target ? { x: target.x, y: target.y } : undefined);
  const fallback = (valid: boolean, reason?: string): TacticForecast => ({ valid, ...(reason ? { reason } : {}), chance: null, factors: [], damageBounds: null, effectSummary: isWind ? '必成 · 改换风向' : '计谋效果', staminaCost: isWind ? 20 : tacticId === 'tactic-fire' ? 15 : state.tactics.find((value) => value.id === tacticId)?.staminaCost ?? 0, staminaAfter: actor ? Math.max(0, actor.stamina - (isWind ? 20 : tacticId === 'tactic-fire' ? 15 : state.tactics.find((value) => value.id === tacticId)?.staminaCost ?? 0)) : 0, consumesAction: true, triggeredTraits: [] });
  if (!battle || !actor || !actorOfficer) return fallback(false, 'invalid tactic');
  if (isWind) {
    const currentWind = battle.windOverride?.dir ?? battle.naturalWind;
    const skyBonus = traitIdForOfficer(actorOfficer.id) === 'observe-sky' && !hasTriggeredTrait(battle.traitTriggers, actorOfficer.id, 'observe-sky');
    const invalid = actor.acted || actor.troops <= 0 || actor.eliminated || actor.factionId !== battle.activeFactionId || actorOfficer.baseAttributes.intellect < 90 || !actorOfficer.tacticIds.some((id) => id === 'tactic-fire' || id === 'tactic-flood') || actor.stamina < (skyBonus ? 18 : 24);
    const unavailable = !currentWind || command.direction === currentWind || (battle.windUsedSides ?? []).includes(actor.factionId === battle.attackerFactionId ? 'attacker' : 'defender') || battle.windOverride?.lockedRound === battle.round;
    if (invalid) return fallback(false, 'invalid wind command');
    if (unavailable) return fallback(false, 'wind unavailable');
    return { ...fallback(true), chance: null, staminaCost: skyBonus ? 18 : 24, staminaAfter: actor.stamina - (skyBonus ? 18 : 24), effectSummary: '必成 · 改换风向' };
  }
  if (!tacticId || !tacticIds.includes(tacticId)) return fallback(false, 'invalid tactic');
  const fireOccupant = tacticId === 'tactic-fire' && targetPoint ? battle.units.find((item) => item.x === targetPoint.x && item.y === targetPoint.y && item.troops > 0 && item.factionId !== actor.factionId) : undefined;
  const odds = computeTacticOdds(state, actor, { target: target ?? fireOccupant, targetPoint, tacticId });
  const ally = ['tactic-rally', 'tactic-heal', 'tactic-repair'].includes(tacticId);
  let reason: string | undefined;
  const data = state.tactics.find((value) => value.id === tacticId);
  if (actor.acted || actor.troops <= 0 || actor.eliminated || actor.factionId !== battle.activeFactionId) reason = 'invalid tactic';
  else if (!actorOfficer.tacticIds.includes(tacticId) || data && actor.stamina < (tacticId === 'tactic-fire' ? 15 : data.staminaCost)) reason = 'invalid tactic';
  else if (target && distance(actor, target) > (data?.range ?? 0)) reason = 'invalid tactic';
  if (ally && (!target || target.factionId !== actor.factionId)) reason = 'invalid tactic target';
  else if (!ally && (!target || target.factionId === actor.factionId) && tacticId !== 'tactic-fire') reason = 'invalid tactic target';
  const normalized = target ? normalizeUnitCasualties(target) : undefined;
  const healMax = normalized?.maxTroops ?? 0;
  const healRawCap = target ? Math.min(Math.ceil(healMax * ((actorOfficer.equipmentIds.some((id) => state.equipment.find((item) => item.id === id)?.category === 'aid') || actorOfficer.id === 'officer-096') ? .15 : .10)), 80) : 0;
  const wounded = normalized?.woundedTroops ?? 0;
  const recoverableWounded = target && tacticId === 'tactic-heal' ? Math.min(healRawCap, wounded, Math.max(0, healMax - (normalized?.troops ?? 0))) : undefined;
  if (tacticId === 'tactic-heal' && target && (target.eliminated || (normalized?.troops ?? 0) <= 0 || (recoverableWounded ?? 0) <= 0)) reason = 'no wounded troops';
  else if (tacticId === 'tactic-rally' && target && target.stamina >= 100 && (target.morale ?? 80) >= 100 && target.statusEffects.some((value) => value.kind === 'rallied')) reason = 'target already rallied';
  else if (tacticId === 'tactic-repair' && target?.statusEffects.some((value) => value.kind === 'fortified') && !(battle.type === 'siege' && actor.factionId === battle.defenderFactionId && (battle.gates ?? []).some((gate) => gate.gateHp < gate.maxGateHp && distance(actor, gate) <= 2))) reason = 'target already fortified';
  else if (tacticId === 'tactic-fire' && (!targetPoint || !tile(battle, targetPoint))) reason = 'invalid fire target';
  else if (tacticId === 'tactic-rockfall' && targetPoint && tile(battle, targetPoint)?.terrain !== 'mountain'
    || tacticId === 'tactic-ambush' && targetPoint && !['mountain', 'forest'].includes(tile(battle, targetPoint)?.terrain ?? '')) reason = 'invalid tactic terrain';
  else if (tacticTierForIntellect(actorOfficer.baseAttributes.intellect) < (({ 'tactic-fire': 1, 'tactic-disrupt': 1, 'tactic-rally': 1, 'tactic-repair': 1, 'tactic-flood': 2, 'tactic-ambush': 2, 'tactic-rockfall': 2, 'tactic-feint': 2, 'tactic-heal': 2 } as Record<string, number>)[tacticId] ?? 1)) reason = 'insufficient tactic tier';
  const damageTarget = target ?? fireOccupant;
  const targetTile = targetPoint ? tile(battle, targetPoint) : undefined;
  const damage = damageTarget && targetTile ? computeTacticDamageBounds(tacticId, damageTarget.troops, targetTile.terrain, targetTile.fuel ?? 1) : null;
  const fireSpreadRisk = tacticId === 'tactic-fire' ? { affectedTiles: battle.tiles.filter((value) => targetPoint && distance(value, targetPoint) <= 2 && (value.fuel ?? 0) > 0).length, threatensWarehouse: battle.tiles.some((value) => value.hasWarehouse && targetPoint && distance(value, targetPoint) <= 2), threatensFriendly: battle.units.some((value) => value.factionId === actor.factionId && targetPoint && distance(value, targetPoint) <= 2) } : undefined;
  return { valid: !reason, ...(reason ? { reason } : {}), chance: odds.chance, factors: odds.factors, damageBounds: tacticId === 'tactic-heal' ? null : damage, effectSummary: tacticId === 'tactic-fire' ? '点燃目标区域并可能引发蔓延' : tacticId.replace('tactic-', ''), staminaCost: tacticId === 'tactic-fire' ? 15 : state.tactics.find((value) => value.id === tacticId)?.staminaCost ?? 0, staminaAfter: actor.stamina - (tacticId === 'tactic-fire' ? 15 : state.tactics.find((value) => value.id === tacticId)?.staminaCost ?? 0), consumesAction: true, ...(fireSpreadRisk ? { fireSpreadRisk } : {}), ...(recoverableWounded !== undefined ? { recoverableWounded } : {}), triggeredTraits: odds.triggeredTraits ?? [] };
}
