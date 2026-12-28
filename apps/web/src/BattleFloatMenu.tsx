import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import type { Point, State, Tactic } from '@bawang-dalu/core-sim';
import type { Session } from './controller.js';
import { playerPreview } from './controls.js';

export type BattleAction = 'attack' | 'tactic' | 'duel' | 'item' | 'extinguish' | 'water-quench' | 'douse' | 'wait' | 'cancel';
export type BattleMenuPhase = 'idle' | 'selected' | 'action_menu' | 'target_select' | 'target_confirm';
export type BattleSubmenu = 'tactics' | 'wind-directions' | 'extinguish' | null;

export function BattleFloatMenu({ state, session, actorId, moveTo, anchor, submenu, tactics, selectedTactic, onAction, onChooseTactic, onWind, onWindDirection, onClose }: {
  state: State; session: Session; actorId: string; moveTo: Point | null; anchor: Point; phase: BattleMenuPhase; submenu: BattleSubmenu;
  tactics: Tactic[]; selectedTactic?: Tactic | undefined; onAction: (action: BattleAction) => void; onChooseTactic: (id: string) => void;
  onWind: () => void; onWindDirection: (direction: 'n' | 'e' | 's' | 'w') => void; onClose: () => void;
}) {
  const ref = useRef<HTMLElement>(null);
  const [position, setPosition] = useState({ left: 8, top: 8 });
  useLayoutEffect(() => {
    const menu = ref.current;
    const board = menu?.parentElement;
    if (!menu || !board) return;
    const place = () => {
      const box = board.getBoundingClientRect();
      const width = menu.offsetWidth, height = menu.offsetHeight;
      const x = ((anchor.x + 0.5) / (state.battle?.width ?? 7)) * box.width;
      const y = ((anchor.y + 0.5) / (state.battle?.height ?? 5)) * box.height;
      const left = x + width + 12 <= box.width ? x + 12 : x - width - 12;
      const top = y + height + 12 <= box.height ? y + 12 : y - height - 12;
      setPosition({ left: Math.max(6, Math.min(box.width - width - 6, left)), top: Math.max(6, Math.min(box.height - height - 6, top)) });
    };
    place();
    const observer = new ResizeObserver(place); observer.observe(board); observer.observe(menu);
    window.addEventListener('resize', place);
    return () => { observer.disconnect(); window.removeEventListener('resize', place); };
  }, [anchor.x, anchor.y, state.battle?.width, state.battle?.height, submenu, tactics.length]);
  const style = { left: position.left, top: position.top } as CSSProperties;
  const button = (id: string, label: ReactNode, onClick: () => void, disabled = false) => <button type="button" key={id} data-testid={id} disabled={disabled} onClick={onClick}>{label}</button>;
  const preview = selectedTactic ? playerPreview(session, { type: 'battleUseTactic', unitId: actorId, tacticId: selectedTactic.id, targetUnitId: actorId }) : null;
  return <section ref={ref} className="battle-float-menu" data-testid="battle-float-menu" style={style} aria-label="战术指令">
    {submenu === 'tactics' ? <>
      <header><strong>计谋</strong>{button('float-menu-back', '返回', onClose)}</header>
      <div className="battle-float-options">{tactics.map((tactic) => {
        const check = playerPreview(session, { type: 'battleUseTactic', unitId: actorId, tacticId: tactic.id, targetUnitId: actorId, ...(moveTo ? { moveTo } : {}) });
        return button(`float-tactic-${tactic.id}`, <><b>{tactic.name}</b><small>体力 {tactic.staminaCost} · 射程 {tactic.range}{!check.valid ? ` · ${check.reason ?? '当前不可用'}` : ''}</small></>, () => onChooseTactic(tactic.id), !check.valid);
      })}{button('float-tactic-wind', '借风 ▸', onWind)}</div>
      {preview?.reason && <small>{preview.reason}</small>}
    </> : submenu === 'wind-directions' ? <>
      <header><strong>借风</strong>{button('float-menu-back', '返回', onClose)}</header>
      <div className="battle-float-options">{(['n', 'e', 's', 'w'] as const).map((direction, index) => button(`float-wind-${direction}`, ['北 ↑', '东 →', '南 ↓', '西 ←'][index], () => onWindDirection(direction)))}</div>
    </> : submenu === 'extinguish' ? <>
      <header><strong>灭火</strong>{button('float-menu-back', '返回', onClose)}</header>
      <div className="battle-float-options">{button('float-extinguish-water', '水计灭火', () => onAction('water-quench'))}{button('float-extinguish-douse', '扑灭邻火', () => onAction('douse'))}</div>
    </> : <div className="battle-float-options">
      {button('float-action-attack', '攻击', () => onAction('attack'))}
      {button('float-action-tactic', '计谋 ▸', () => onAction('tactic'), !tactics.length)}
      {button('float-action-duel', '单挑', () => onAction('duel'))}
      {button('float-action-item', '敷药', () => onAction('item'))}
      {button('float-action-extinguish', '灭火', () => onAction('extinguish'))}
      {button('float-action-wait', '待机', () => onAction('wait'))}
      {button('float-action-cancel', '取消', () => onAction('cancel'))}
    </div>}
  </section>;
}
