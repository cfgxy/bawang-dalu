import type { Command, Point } from '@bawang-dalu/core-sim';
import type { Session } from './controller.js';
import type { Speed } from './controls.js';
import { tacticNameLabel, traitLabel, troopLabel } from './labels.js';

export type CombatSequence = {
  key: number; speed: Speed; kind: string; attacker: string; defender: string; attackerName: string; defenderName: string;
  attackerTroopType: string; defenderTroopType: string; from: Point; to: Point; cols: number; rows: number;
  isGateTarget: boolean; gateBroken: boolean; damage: number; counterDamage: number; moraleDelta: number;
  chainAssists: number; triggeredTraits: string[]; success: boolean; tacticId: string; tacticName: string;
  text: string; staminaAfter: number; isFinalBlow: boolean; finalBattleSnapshot?: Session; durationMs: number;
  recovered: number; woundedTroops: number; killedTroops: number; healingItems: number; maxHealingItems: number;
};

export function buildCombatSequence(previous: Session, next: Session, command: Command, speed: Speed): CombatSequence | null {
  const supported = ['battleAttack', 'battleUseTactic', 'battleBorrowWind', 'battleQuenchWater', 'battleDouseFire', 'battleUseItem'];
  if (!supported.includes(command.type)) return null;
  const tactic = command.type === 'battleUseTactic';
  const battleBefore = previous.state.battle;
  const battleAfter = next.state.battle;
  if (!battleBefore) return null;
  const attack = command.type === 'battleAttack';
  const unitId = 'unitId' in command ? command.unitId : attack ? command.attackerUnitId : '';
  const attackerBefore = battleBefore.units.find((unit) => unit.id === unitId);
  const attackerAfter = battleAfter?.units.find((unit) => unit.id === unitId);
  if (!attackerBefore) return null;
  const targetId = attack ? command.defenderUnitId : tactic ? command.targetUnitId : undefined;
  const gateMatch = attack ? targetId?.match(/^gate:(\d+),(\d+)$/) : null;
  const defenderBefore = battleBefore.units.find((unit) => unit.id === targetId);
  const defenderAfter = battleAfter?.units.find((unit) => unit.id === targetId);
  const point = (command.type === 'battleUseTactic' && command.targetPoint) ? command.targetPoint
    : command.type === 'battleQuenchWater' || command.type === 'battleDouseFire' ? { x: command.x, y: command.y }
    : defenderBefore ? { x: defenderBefore.x, y: defenderBefore.y }
    : gateMatch ? { x: Number(gateMatch[1]), y: Number(gateMatch[2]) }
    : { x: attackerBefore.x, y: attackerBefore.y };
  const from = ('moveTo' in command ? command.moveTo : undefined) ?? { x: attackerBefore.x, y: attackerBefore.y };
  const expectedEvent = attack ? 'event-attack-resolve' : tactic ? 'event-tactic-resolve' : command.type === 'battleBorrowWind' ? 'event-wind-borrow' : command.type === 'battleUseItem' ? 'event-item-use' : 'event-fire-quench';
  const entry = next.eventLog.slice(previous.eventLog.length).find((event) => event.type === expectedEvent)
    ?? next.eventLog.slice(previous.eventLog.length).find((event) => typeof event.type === 'string' && event.type.startsWith('event-') && !['event-move-commit', 'event-attack-resolve', 'event-tactic-resolve'].includes(event.type));
  const damage = typeof entry?.damage === 'number' ? entry.damage : 0;
  const recovered = typeof entry?.recovered === 'number' ? entry.recovered : typeof entry?.amount === 'number' && command.type === 'battleUseItem' ? entry.amount : 0;
  const success = !tactic || entry?.success === true;
  const tacticId = tactic ? command.tacticId : command.type === 'battleBorrowWind' ? 'battleBorrowWind' : command.type;
  const tacticName = tactic ? previous.state.tactics.find((item) => item.id === tacticId)?.name ?? tacticNameLabel[tacticId] ?? '计谋'
    : command.type === 'battleBorrowWind' ? '借风' : command.type === 'battleQuenchWater' ? '水计灭火' : command.type === 'battleDouseFire' ? '扑灭邻火' : command.type === 'battleUseItem' ? '敷药' : '';
  const staminaCost = tactic ? (tacticId === 'tactic-fire' ? 15 : previous.state.tactics.find((item) => item.id === tacticId)?.staminaCost ?? 0)
    : command.type === 'battleBorrowWind' ? 24 : command.type === 'battleUseItem' ? 10 : 0;
  const staminaAfter = attackerAfter?.stamina ?? Math.max(0, attackerBefore.stamina - staminaCost);
  const triggerBefore = battleBefore.traitTriggers ?? {};
  const triggerAfter = battleAfter?.traitTriggers ?? triggerBefore;
  const triggeredTraits = Object.entries(triggerAfter).flatMap(([id, traits]) => traits.filter((trait) => !(triggerBefore[id] ?? []).includes(trait)).map((trait) => traitLabel[trait as keyof typeof traitLabel] ?? trait));
  const officerById = (id?: string) => previous.state.officers.find((officer) => officer.id === id);
  const attackerOfficer = officerById(attackerBefore.officerId ?? undefined);
  const defenderOfficer = officerById(defenderBefore?.officerId ?? undefined);
  const nextGate = gateMatch ? battleAfter?.gates?.find((gate) => gate.x === Number(gateMatch[1]) && gate.y === Number(gateMatch[2])) : undefined;
  const gateBroken = Boolean(gateMatch && nextGate && nextGate.gateHp <= 0);
  const counterDamage = Math.max(0, attackerBefore.troops - (attackerAfter?.troops ?? attackerBefore.troops));
  const final = Boolean(battleBefore && !battleAfter);
  const key = next.eventLog.length;
  const healingTarget = tactic && tacticId === 'tactic-heal' ? defenderAfter ?? defenderBefore : attackerAfter ?? attackerBefore;
  const remainingWounded = typeof entry?.woundedTroops === 'number' ? entry.woundedTroops : healingTarget?.woundedTroops ?? 0;
  const killedTroops = typeof entry?.killedTroops === 'number' ? entry.killedTroops : healingTarget?.killedTroops ?? 0;
  const healingItems = typeof entry?.healingItems === 'number' ? entry.healingItems : healingTarget?.healingItems ?? 0;
  const maxHealingItems = typeof entry?.maxHealingItems === 'number' ? entry.maxHealingItems : healingTarget?.maxHealingItems ?? 2;
  const text = !success ? `${tacticName} · 计未成 · 尚余体力 ${staminaAfter}`
    : command.type === 'battleBorrowWind' ? '借风 · 改换风向'
    : command.type === 'battleQuenchWater' || command.type === 'battleDouseFire' ? `${tacticName} · 灭火`
    : command.type === 'battleUseItem' ? `敷药救回 ${recovered} 伤兵 · 剩 ${healingItems}/${maxHealingItems} · +${recovered} 伤兵归队`
    : tacticId === 'tactic-heal' ? `急救救回 ${recovered} 伤兵 · +${recovered} 伤兵归队`
    : `${tactic ? tacticName : '普攻'} · ${damage ? `−${damage} 兵` : '得手'}`;
  return { key, speed, kind: command.type, attacker: attackerBefore.officerId ?? attackerBefore.id, defender: defenderBefore?.officerId ?? (gateMatch ? '城门' : targetId ?? tacticName),
    attackerName: attackerOfficer?.name ?? '攻方将领', defenderName: defenderOfficer?.name ?? (gateMatch ? '城门' : '目标'),
    attackerTroopType: troopLabel[attackerOfficer?.troopType ?? 'guard'], defenderTroopType: troopLabel[defenderOfficer?.troopType ?? 'guard'], from, to: point,
    cols: battleBefore.width ?? 9, rows: battleBefore.height ?? 7, isGateTarget: Boolean(gateMatch), gateBroken, damage, counterDamage,
    moraleDelta: (defenderAfter?.morale ?? 0) - (defenderBefore?.morale ?? 0), chainAssists: Array.isArray(entry?.chainAssists) ? entry.chainAssists.length : 0,
    triggeredTraits, success, tacticId: tactic ? tacticId : '', tacticName, text, staminaAfter, isFinalBlow: final,
    recovered, woundedTroops: remainingWounded, killedTroops, healingItems, maxHealingItems,
    ...(final ? { finalBattleSnapshot: { ...previous, state: { ...previous.state, battle: battleBefore } } } : {}),
    durationMs: speed === 'skip' ? 0 : speed === '2x' ? 380 : 750 };
}
