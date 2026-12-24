import type { ActiveDuel, Battle, BattleUnit } from './types.js';
import { clamp } from './nationalEconomy.js';

export type DuelAction = 'steady' | 'strike' | 'guard' | 'retreat';

export function canTriggerDuel(
  battle: Battle,
  challenger: BattleUnit,
  defender: BattleUnit,
  challengerMartial: number,
  defenderMartial: number,
): boolean {
  return !battle.duelDeclinedFactions?.includes(challenger.factionId ?? '')
    && !battle.duelDeclinedFactions?.includes(defender.factionId ?? '')
    && challenger.troops >= 100
    && defender.troops >= 100
    && challenger.factionId === battle.activeFactionId
    && Math.abs(challengerMartial - defenderMartial) <= 30
    && challenger.factionId !== defender.factionId
    && challenger.officerId !== null
    && defender.officerId !== null
    && !challenger.acted
    && Math.abs(challenger.x - defender.x) + Math.abs(challenger.y - defender.y) === 1;
}

export function createActiveDuel(
  challenger: BattleUnit,
  defender: BattleUnit,
  challengerMartial: number,
  defenderMartial: number,
): ActiveDuel {
  return {
    round: 1,
    maxRounds: 10,
    challengerId: challenger.id,
    defenderId: defender.id,
    challengerStamina: 100,
    defenderStamina: 100,
    challengerHp: 100,
    defenderHp: 100,
    challengerMartial,
    defenderMartial,
    log: [],
    status: 'active',
    winnerUnitId: null,
  };
}

export function resolveDuelRound(
  duel: ActiveDuel,
  challengerAction: DuelAction,
  defenderAction: DuelAction,
  rollMove = 0,
  rollHitA = 0,
  rollHitB = 0,
  rollDmgA = 0,
  rollDmgB = 0,
): ActiveDuel {
  const next = { ...duel, log: duel.log.slice() };
  const moveBonus = challengerAction === 'steady' ? 8 : challengerAction === 'strike' ? -8 : 0;
  const hit = (mA: number, mB: number, stamina: number, bonus: number, roll: number) => (
    roll % 100 < clamp(15, 95, 55 + Math.floor((mA - mB) / 2) + Math.floor(stamina / 10) + bonus - (stamina < 30 ? 10 : 0))
  );
  const retreat = (action: DuelAction, stamina: number, roll: number) => (
    action === 'retreat' && roll % 100 < clamp(20, 80, 40 + stamina / 2 - Math.abs(next.challengerMartial - next.defenderMartial))
  );

  if (retreat(challengerAction, next.challengerStamina, rollMove)) {
    next.status = 'resolved'; next.winnerUnitId = next.defenderId; next.reason = 'retreat';
    next.log.push(`第${next.round}轮：挑战方鸣金退回`);
  } else if (retreat(defenderAction, next.defenderStamina, rollMove)) {
    next.status = 'resolved'; next.winnerUnitId = next.challengerId; next.reason = 'retreat';
    next.log.push(`第${next.round}轮：应战方鸣金退回`);
  } else {
    const hitA = hit(next.challengerMartial, next.defenderMartial, next.challengerStamina, moveBonus, rollHitA);
    const hitB = hit(next.defenderMartial, next.challengerMartial, next.defenderStamina, defenderAction === 'steady' ? 8 : defenderAction === 'strike' ? -8 : 0, rollHitB);
    const dmgA = (challengerAction === 'strike' ? 15 : 9) + rollDmgA % 8;
    const dmgB = (defenderAction === 'strike' ? 15 : 9) + rollDmgB % 8;
    next.defenderHp = Math.max(0, next.defenderHp - (hitA ? Math.floor(dmgA * (defenderAction === 'guard' ? .55 : 1)) : 0));
    next.challengerHp = Math.max(0, next.challengerHp - (hitB ? Math.floor(dmgB * (challengerAction === 'guard' ? .55 : 1)) : 0));
    next.challengerStamina = Math.max(0, next.challengerStamina - (challengerAction === 'strike' ? 12 : 8));
    next.defenderStamina = Math.max(0, next.defenderStamina - (defenderAction === 'strike' ? 12 : 8));
    next.log.push(`第${next.round}轮：挑战方${challengerAction}${hitA ? '命中' : '未中'}，应战方${defenderAction}${hitB ? '命中' : '未中'}；体力${next.challengerStamina}/${next.defenderStamina}`);
    if (next.challengerHp === 0 || next.defenderHp === 0 || next.round >= next.maxRounds) {
      next.status = 'resolved';
      next.winnerUnitId = next.challengerHp === next.defenderHp ? null : next.challengerHp > next.defenderHp ? next.challengerId : next.defenderId;
      next.reason = next.round >= next.maxRounds ? 'max-rounds' : 'hp-zero';
    } else next.round += 1;
  }
  return next;
}
