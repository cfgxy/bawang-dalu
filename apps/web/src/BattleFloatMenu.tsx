import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { previewTacticForecast } from '@bawang-dalu/core-sim';
import type { Point, State, Tactic } from '@bawang-dalu/core-sim';
import type { Session } from './controller.js';
import { playerPreview } from './controls.js';
import { reasonLabel } from './labels.js';

export type BattleAction = 'attack' | 'tactic' | 'duel' | 'item' | 'extinguish' | 'water-quench' | 'douse' | 'wait' | 'cancel';
export type BattleMenuPhase = 'idle' | 'selected' | 'action_menu' | 'target_select' | 'target_confirm';
export type BattleSubmenu = 'tactics' | 'wind-directions' | 'extinguish' | null;

export function BattleFloatMenu({ state, session, actorId, moveTo, anchor, submenu, tactics, selectedTactic, onAction, onChooseTactic, onWind, onWindDirection, onClose, onBack }: {
  state: State; session: Session; actorId: string; moveTo: Point | null; anchor: Point; phase: BattleMenuPhase; submenu: BattleSubmenu;
  tactics: Tactic[]; selectedTactic?: Tactic | undefined; onAction: (action: BattleAction) => void; onChooseTactic: (id: string) => void;
  onWind: () => void; onWindDirection: (direction: 'n' | 'e' | 's' | 'w') => void; onClose: () => void; onBack: () => void;
}) {
  const ref = useRef<HTMLElement>(null);
  const [position, setPosition] = useState<{ left?: number; top?: number; maxHeight?: number }>({});
  useLayoutEffect(() => {
    const menu = ref.current;
    const board = menu?.parentElement;
    if (!menu || !board) return;
    const place = () => {
      const isCompact = window.innerWidth <= 640 || (window.innerWidth <= 900 && window.innerHeight <= 440);
      if (isCompact) { setPosition({}); return; }
      const box = board.getBoundingClientRect();
      const width = menu.offsetWidth, height = menu.offsetHeight;
      const cols = state.battle?.width ?? 7, rows = state.battle?.height ?? 5;
      const tileLeft = (anchor.x / cols) * box.width;
      const tileRight = ((anchor.x + 1) / cols) * box.width;
      const tileTop = (anchor.y / rows) * box.height;
      const minLeft = Math.max(6, 6 - box.left);
      const minTop = Math.max(6, 6 - box.top);
      const maxLeft = Math.min(box.width - width - 6, window.innerWidth - box.left - width - 6);
      const maxTop = Math.min(box.height - height - 6, window.innerHeight - box.top - height - 6);
      const left = tileRight + 6 + width <= maxLeft ? tileRight + 6 : tileLeft - width - 6 >= minLeft ? tileLeft - width - 6 : Math.max(minLeft, Math.min(maxLeft, tileRight + 6));
      setPosition({
        left: Math.max(minLeft, Math.min(maxLeft, left)),
        top: Math.max(minTop, Math.min(maxTop, tileTop)),
        maxHeight: Math.max(120, Math.min(box.height - 12, window.innerHeight - 12)),
      });
    };
    place();
    const observer = new ResizeObserver(place); observer.observe(board); observer.observe(menu);
    window.addEventListener('resize', place);
    return () => { observer.disconnect(); window.removeEventListener('resize', place); };
  }, [anchor.x, anchor.y, state.battle?.width, state.battle?.height, submenu, tactics.length]);
  const style = { left: position.left, top: position.top } as CSSProperties;
  const button = (id: string, label: ReactNode, onClick: () => void, disabled = false, reason?: string) => <button type="button" key={id} data-testid={id} disabled={disabled} title={disabled ? reasonLabel(reason) : undefined} onClick={onClick}>{label}</button>;
  const moveOption = moveTo ? { moveTo } : {};
  const attackTargets = (state.battle?.units ?? []).some((unit) => unit.factionId !== state.battle?.activeFactionId && unit.troops > 0 && !unit.eliminated && playerPreview(session, { type: 'battleAttack', attackerUnitId: actorId, defenderUnitId: unit.id, ...moveOption }).valid)
    || (state.battle?.gates ?? []).some((gate) => gate.gateHp > 0 && playerPreview(session, { type: 'battleAttack', attackerUnitId: actorId, defenderUnitId: `gate:${gate.x},${gate.y}`, ...moveOption }).valid);
  const hasTacticTarget = (tactic: Tactic) => tactic.id === 'tactic-fire'
    ? (state.battle?.tiles ?? []).some((tile) => playerPreview(session, { type: 'battleUseTactic', unitId: actorId, tacticId: tactic.id, targetPoint: { x: tile.x, y: tile.y }, ...moveOption }).valid)
    : (state.battle?.units ?? []).some((unit) => unit.troops > 0 && !unit.eliminated && playerPreview(session, { type: 'battleUseTactic', unitId: actorId, tacticId: tactic.id, targetUnitId: unit.id, ...moveOption }).valid);
  const duelTargets = (state.battle?.units ?? []).some((unit) => unit.factionId !== state.battle?.activeFactionId && unit.troops > 0 && !unit.eliminated && playerPreview(session, { type: 'battleChallengeDuel', challengerUnitId: actorId, challengedUnitId: unit.id, ...moveOption }).valid);
  const itemPreview = playerPreview(session, { type: 'battleUseItem', unitId: actorId, itemKind: 'medicine', ...moveOption });
  const windPreview = playerPreview(session, { type: 'battleBorrowWind', unitId: actorId, direction: 'n', ...moveOption });
  const waterAvailable = (state.battle?.tiles ?? []).some((tile) => playerPreview(session, { type: 'battleQuenchWater', unitId: actorId, x: tile.x, y: tile.y, ...moveOption }).valid);
  const douseAvailable = (state.battle?.tiles ?? []).some((tile) => playerPreview(session, { type: 'battleDouseFire', unitId: actorId, x: tile.x, y: tile.y, ...moveOption }).valid);
  const actor = state.battle?.units.find((unit) => unit.id === actorId);
  return <section ref={ref} className="battle-float-menu" data-testid="battle-float-menu" style={style} aria-label="战术指令">
    {submenu === 'tactics' ? <>
      <header className="battle-float-sticky-header"><strong>计谋</strong>{button('float-menu-back', '返回', onBack)}</header>
      <div className="battle-float-options">{tactics.map((tactic) => {
        const commands = tactic.id === 'tactic-fire'
          ? (state.battle?.tiles ?? []).map((tile) => ({ type: 'battleUseTactic' as const, unitId: actorId, tacticId: tactic.id, targetPoint: { x: tile.x, y: tile.y }, ...moveOption }))
          : (state.battle?.units ?? []).map((unit) => ({ type: 'battleUseTactic' as const, unitId: actorId, tacticId: tactic.id, targetUnitId: unit.id, ...moveOption }));
        const forecasts = commands.map((command) => previewTacticForecast(state, command));
        const valid = forecasts.filter((forecast) => forecast.valid);
        const available = valid.length > 0;
        const disabledLabel = actor && actor.stamina < tactic.staminaCost ? '体力不足' : '当前无合法目标';
        const chances = valid.map((forecast) => forecast.chance).filter((chance): chance is number => chance !== null);
        const minChance = chances.length ? Math.min(...chances) : 100;
        const maxChance = chances.length ? Math.max(...chances) : 100;
        const range = minChance === 100 && maxChance === 100 ? '必中 100%'
          : minChance === maxChance ? `命中 ${minChance}%` : `命中 ${minChance}%–${maxChance}%`;
        const reason = valid.length ? '' : forecasts.find((forecast) => forecast.reason)?.reason;
        const recoverable = tactic.id === 'tactic-heal' ? Math.max(0, valid.reduce((max, forecast) => Math.max(max, forecast.recoverableWounded ?? 0), 0)) : 0; // 目标{valid.length}
        return button(`float-tactic-${tactic.id}`, <><b>{tactic.name}</b><small>{tactic.id === 'tactic-heal' ? recoverable > 0 ? `可救伤兵 +${recoverable}` : '无伤兵可救' : `体${tactic.staminaCost} · 射程${tactic.range} · 目标${valid.length} · ${available ? range : reason ? reasonLabel(reason) : disabledLabel}`}</small></>, () => onChooseTactic(tactic.id), !available, reason ?? disabledLabel);
      })}{button('float-tactic-wind', <><b>借风 ▸</b><small>必成 · 改换风向</small></>, onWind, !windPreview.valid)}</div>
    </> : submenu === 'wind-directions' ? <>
      <header className="battle-float-sticky-header"><strong>借风</strong>{button('float-menu-back', '返回', onBack)}</header>
      <div className="battle-float-options">{(['n', 'e', 's', 'w'] as const).map((direction, index) => { const check = playerPreview(session, { type: 'battleBorrowWind', unitId: actorId, direction, ...moveOption }); return <span title={check.valid ? undefined : reasonLabel(check.reason)} key={direction}>{button(`float-wind-${direction}`, ['北 ↑', '东 →', '南 ↓', '西 ←'][index], () => onWindDirection(direction), !check.valid, check.reason)}</span>; })}</div>
    </> : submenu === 'extinguish' ? <>
      <header className="battle-float-sticky-header"><strong>灭火</strong>{button('float-menu-back', '返回', onBack)}</header>
      <div className="battle-float-options">{button('float-extinguish-water', '水计灭火', () => onAction('water-quench'), !waterAvailable)}{button('float-extinguish-douse', '扑灭邻火', () => onAction('douse'), !douseAvailable)}</div>
    </> : <><header className="battle-float-sticky-header"><strong>战术指令</strong>{button('float-menu-close', '收起', onClose)}</header><div className="battle-float-options">
      {button('float-action-attack', '攻击', () => onAction('attack'), !attackTargets, '无可攻击目标')}
      {button('float-action-tactic', '计谋 ▸', () => onAction('tactic'), !tactics.some(hasTacticTarget), '无可施计目标')}
      {button('float-action-duel', '单挑', () => onAction('duel'), !duelTargets, '无可单挑目标')}
      {button('float-action-item', <><b>敷药 {actor?.healingItems ?? 0}/{actor?.maxHealingItems ?? 2}</b><small>{itemPreview.valid ? `可救伤兵 +${itemPreview.recoverableWounded ?? 0}` : reasonLabel(itemPreview.reason)}</small></>, () => onAction('item'), !itemPreview.valid, itemPreview.reason)}
      {button('float-action-extinguish', '灭火', () => onAction('extinguish'), !waterAvailable && !douseAvailable, '附近无可扑灭火势')}
      {button('float-action-wait', '待机', () => onAction('wait'))}
      {button('float-action-cancel', '取消', () => onAction('cancel'))}
    </div></>}
  </section>;
}
