import { drawUint32 } from './prng.js';
import type { ActiveDuel, Battle, BattleUnit, State } from './types.js';
import { clamp } from './nationalEconomy.js';

export type DuelAction = 'steady' | 'strike' | 'guard' | 'retreat';
export function canTriggerDuel(battle: Battle, challenger: BattleUnit, defender: BattleUnit, declinedThisMonth = false): boolean {
  return !declinedThisMonth && challenger.troops >= 100 && defender.troops >= 100 && challenger.factionId !== defender.factionId
    && challenger.officerId !== null && defender.officerId !== null && Math.abs((challenger.stamina ?? 0) - (defender.stamina ?? 0)) <= 30
    && Math.abs(challenger.x - defender.x) + Math.abs(challenger.y - defender.y) === 1;
}
export function createActiveDuel(challenger: BattleUnit, defender: BattleUnit, challengerMartial: number, defenderMartial: number): ActiveDuel {
  return { round: 1, maxRounds: 10, challengerId: challenger.id, defenderId: defender.id, challengerStamina: 100, defenderStamina: 100, challengerHp: 100, defenderHp: 100, challengerMartial, defenderMartial, log: [], status: 'active', winnerUnitId: null };
}
export function declineDuel(state: State, factionId: string): State {
  const next = JSON.parse(JSON.stringify(state)) as State;
  const battle = next.battle; if (!battle) return state;
  for (const unit of battle.units.filter((item) => item.factionId === factionId)) unit.statusEffects = [...unit.statusEffects.filter((e) => e.kind !== 'disrupted'), { kind: 'disrupted', remainingRounds: 1 }];
  return next;
}
export function resolveDuelRound(duel: ActiveDuel, challengerAction: DuelAction, defenderAction: DuelAction, random = 0): ActiveDuel {
  const next = { ...duel, log: duel.log.slice() };
  const damage = (action: DuelAction, martial: number, guarded: boolean) => {
    if (action === 'retreat') return 0;
    const base = action === 'strike' ? 15 + Math.floor(martial / 12) : 9 + Math.floor(martial / 20);
    return Math.max(1, Math.floor(base * (guarded ? .55 : 1) * (0.85 + (random % 31) / 100)));
  };
  if (challengerAction === 'retreat' || defenderAction === 'retreat') {
    const chance = clamp(20, 80, 40 + next.challengerStamina / 2 - Math.abs(next.challengerMartial - next.defenderMartial));
    if (random % 100 < chance) { next.status = 'resolved'; next.reason = 'retreat'; next.winnerUnitId = defenderAction === 'retreat' ? next.challengerId : next.defenderId; next.log.push(`第${next.round}轮鸣金退回`); return next; }
  }
  next.defenderHp = Math.max(0, next.defenderHp - damage(challengerAction, next.challengerMartial, defenderAction === 'guard'));
  next.challengerHp = Math.max(0, next.challengerHp - damage(defenderAction, next.defenderMartial, challengerAction === 'guard'));
  next.challengerStamina = Math.max(0, next.challengerStamina - 8); next.defenderStamina = Math.max(0, next.defenderStamina - 8);
  next.log.push(`第${next.round}轮：${challengerAction} 对 ${defenderAction}，双方交锋`);
  if (next.challengerHp === 0 || next.defenderHp === 0 || next.round >= next.maxRounds) { next.status = 'resolved'; next.winnerUnitId = next.challengerHp === next.defenderHp ? null : next.challengerHp > next.defenderHp ? next.challengerId : next.defenderId; next.reason = next.round >= next.maxRounds ? 'max-rounds' : 'hp-zero'; }
  else next.round += 1;
  return next;
}
export function acceptDuel(state: State, challengerId?: string, defenderId?: string): State {
  const next = JSON.parse(JSON.stringify(state)) as State; const battle = next.battle; if (!battle) return state;
  const pending = battle.pendingDuel; const c = battle.units.find((u) => u.id === (challengerId ?? pending?.challengerUnitId)); const d = battle.units.find((u) => u.id === (defenderId ?? pending?.challengedUnitId));
  if (!c || !d) return state; battle.activeDuel = createActiveDuel(c, d, 50, 50); battle.pendingDuel = null; return next;
}
export function runDuelAction(state: State, action: DuelAction, opponentAction: DuelAction = 'steady', skipToEnd = false): State {
  const next = JSON.parse(JSON.stringify(state)) as State; const duel = next.battle?.activeDuel; if (!duel) return state;
  let current = duel; let seed = next.prng.state;
  do { current = resolveDuelRound(current, action, opponentAction, seed); seed = (seed * 1664525 + 1013904223) >>> 0; } while (skipToEnd && current.status === 'active');
  if (next.battle) next.battle.activeDuel = current; next.prng = { ...next.prng, state: seed, cursor: next.prng.cursor + 1 }; return next;
}
