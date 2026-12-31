import type { CSSProperties, ReactNode } from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  activeFormation, computeAttackTilesFrom, computeBattleRanges, computeMovementPath, computeReachableTiles,
  computeTacticRangeTiles, derivedOfficerAttributes, previewAttackForecast, previewTacticForecast, previewWindAndFire, traitIdForOfficer,
} from '@bawang-dalu/core-sim';
import type { Command, CommandPreview, FormationId, PendingDuel, Point, State } from '@bawang-dalu/core-sim';
import { canRunAi, type Session } from './controller.js';
import { AiControls, type AiScope, type Speed, playerPreview } from './controls.js';
import { GameCanvas, pointKey, unitName } from './GameCanvas.js';
import { battleLabel, formationLabel, formationPosture, percentage, reasonLabel, statusLabel, tacticEffect, terrainLabel, troopLabel, troopTraits, traitDescription, traitLabel } from './labels.js';
import { OfficerPortrait } from './assets/OfficerPortrait.js';
import { factionColors } from './assets/FactionEmblem.js';
import { BattleFloatMenu, type BattleAction, type BattleMenuPhase, type BattleSubmenu } from './BattleFloatMenu.js';
import { BattleVfxOverlay } from './BattleVfxOverlay.js';
import type { CombatSequence } from './combatSequence.js';

export type CombatFeedback = { key: number; speed: Speed; from: Point; to: Point; tactic: boolean; success: boolean; text: string; attackerUnitId: string; attackerOfficerId: string; attackerFactionId: string; attackerName: string; attackerTroopType: string; attackerFactionColor: string; attackerTroops: number; defenderUnitId: string; defenderOfficerId: string; defenderName: string; defenderTroopType: string; defenderFactionColor: string; defenderBeforeTroops: number; defenderAfterTroops: number; isGateTarget: boolean; damage: number; moraleDelta: number; chainAssists: number; recovered: number; woundedTroops: number; killedTroops: number; healingItems: number; maxHealingItems: number };

export function combatFeedback(previous: Session, next: Session, command: Command, speed: Speed): CombatFeedback | null {
  if (command.type !== 'battleAttack' && command.type !== 'battleUseTactic' && command.type !== 'battleUseItem') return null;
  const tactic = command.type === 'battleUseTactic';
  const item = command.type === 'battleUseItem';
  const event = next.eventLog.slice(previous.eventLog.length).find(({ type }) => type === (item ? 'event-item-use' : tactic ? 'event-tactic-resolve' : 'event-attack-resolve'));
  const units = previous.state.battle?.units ?? [];
  const from = units.find(({ id }) => id === (tactic || item ? command.unitId : command.attackerUnitId));
  const targetId = item ? command.unitId : tactic ? command.targetUnitId : command.defenderUnitId;
  const gate = !tactic && targetId ? targetId.match(/^gate:(\d+),(\d+)$/) : null;
  const fromPoint = command.moveTo ?? from;
  const to = tactic && command.targetPoint ? command.targetPoint : units.find(({ id }) => id === targetId) ?? (gate ? { x: Number(gate[1]), y: Number(gate[2]) } : undefined);
  if (!from || !fromPoint || !to || !event || !next.state.battle) return null;
  const damage = typeof event.damage === 'number' ? event.damage : 0;
  const recovered = typeof event.recovered === 'number' ? event.recovered : typeof event.amount === 'number' && item ? event.amount : 0;
  const defenderBefore = targetId ? units.find(({ id }) => id === targetId) : undefined;
  const defenderAfter = targetId ? next.state.battle.units.find(({ id }) => id === targetId) : undefined;
  const attackerOfficer = previous.state.officers.find(({ id }) => id === from.officerId);
  const defenderOfficer = previous.state.officers.find(({ id }) => id === defenderBefore?.officerId);
  const attackerFactionName = previous.state.factions.find(({ id }) => id === from.factionId)?.name ?? '中立';
  const defenderFactionName = previous.state.factions.find(({ id }) => id === defenderBefore?.factionId)?.name ?? '中立';
  const moraleDelta = (defenderAfter?.morale ?? 0) - (defenderBefore?.morale ?? 0);
  const name = item ? '敷药' : tactic ? previous.state.tactics.find(({ id }) => id === command.tacticId)?.name ?? '计谋' : '交锋';
  const success = item ? recovered > 0 : !tactic || event.success === true;
  const chainAssists = Array.isArray(event.chainAssists) ? event.chainAssists.length : 0;
  const healingTarget = tactic && command.targetUnitId ? previous.state.battle?.units.find(({ id }) => id === command.targetUnitId) : from;
  const woundedTroops = typeof event.woundedTroops === 'number' ? event.woundedTroops : healingTarget?.woundedTroops ?? 0;
  const killedTroops = typeof event.killedTroops === 'number' ? event.killedTroops : healingTarget?.killedTroops ?? 0;
  const healingItems = typeof event.healingItems === 'number' ? event.healingItems : healingTarget?.healingItems ?? 0;
  const maxHealingItems = typeof event.maxHealingItems === 'number' ? event.maxHealingItems : healingTarget?.maxHealingItems ?? 2;
  const feedbackText = !success ? `${name} · 未成` : item ? `敷药救回 ${recovered} 伤兵 · 剩 ${healingItems}/${maxHealingItems} · +${recovered} 伤兵归队` : tactic && command.tacticId === 'tactic-heal' ? `急救救回 ${recovered} 伤兵 · +${recovered} 伤兵归队` : `${name} · ${damage > 0 ? `−${damage} 兵` : '得手'}${chainAssists ? ` · 连携合击 +${chainAssists * 12}%` : ''}`;
  return { key: next.eventLog.length, speed, from: fromPoint, to, tactic: tactic || item, success, text: feedbackText,
    attackerUnitId: from.id, attackerOfficerId: from.officerId ?? '', attackerFactionId: from.factionId ?? '', attackerName: attackerOfficer?.name ?? '攻方将领', attackerTroopType: attackerOfficer?.troopType ?? 'guard', attackerFactionColor: factionColors[attackerFactionName] ?? '#9A4C3D', attackerTroops: from.troops,
    defenderUnitId: defenderBefore?.id ?? targetId ?? 'gate', defenderOfficerId: defenderBefore?.officerId ?? '', defenderName: defenderOfficer?.name ?? (gate ? '城门' : '守方将领'), defenderTroopType: defenderOfficer?.troopType ?? 'guard', defenderFactionColor: factionColors[defenderFactionName] ?? '#4C6C5E', defenderBeforeTroops: defenderBefore?.troops ?? 0, defenderAfterTroops: defenderAfter?.troops ?? 0, isGateTarget: Boolean(gate), damage, moraleDelta, chainAssists, recovered, woundedTroops, killedTroops, healingItems, maxHealingItems };
}

export function DuelMatchup({ state, pending }: { state: State; pending: PendingDuel }) {
  return <div className="duel-matchup" data-testid="duel-matchup">
    {[pending.challengerUnitId, pending.challengedUnitId].map((id, index) => {
      const unit = state.battle?.units.find((item) => item.id === id);
      const officer = state.officers.find((item) => item.id === unit?.officerId);
      const martial = officer ? derivedOfficerAttributes(state, officer.id).martial : 0;
      return <div className="duel-side" key={id}><span className="eyebrow">{index ? '应战' : '搦战'}</span>
        {officer && <OfficerPortrait officer={officer} size={64} />}<strong>{officer?.name ?? '守军'}</strong>
        <label className="duel-martial">武力 <progress data-testid={`duel-martial-${index}`} value={martial} max={100} /><b>{martial}</b></label></div>;
    })}
  </div>;
}

export type BattleView = ReturnType<typeof useBattleView>;
export function useBattleView(session: Session) {
  const state = session.state; const battle = state.battle!;
  const [uiPhase, setPhase] = useState<BattleMenuPhase>('idle');
  const [actorId, setActor] = useState('');
  const [moveTo, setMoveTo] = useState<Point | null>(null);
  const [action, setAction] = useState<BattleAction>('attack');
  const [targetId, setTarget] = useState('');
  const [tacticId, setTactic] = useState('');
  const [submenu, setSubmenu] = useState<BattleSubmenu>(null);
  const [inspectedId, setInspected] = useState('');
  const [previewPath, setPreviewPath] = useState<Point[]>([]);
  const blocked = Boolean(battle.pendingDuel || battle.activeDuel?.status === 'active' || session.ending);
  const ai = canRunAi(session);
  const actor = battle.units.find((unit) => unit.id === actorId);
  const origin = moveTo ?? (actor ? { x: actor.x, y: actor.y } : undefined);
  const officer = state.officers.find((item) => item.id === actor?.officerId);
  const own = battle.units.filter((unit) => unit.factionId === battle.activeFactionId && unit.troops > 0 && !unit.eliminated);
  const tactics = state.tactics.filter((item) => officer?.tacticIds.includes(item.id));
  const ranges = actor ? computeBattleRanges(state, actor.id) : { moveTiles: [], attackTiles: [], dangerTiles: [] };
  const moveTiles = new Set(actor && !actor.acted && !blocked && !ai ? computeReachableTiles(state, actor.id).map(pointKey) : []);
  const attackTiles = new Set((origin ? computeAttackTilesFrom(state, actorId, origin) : ranges.attackTiles).map(pointKey));
  const selectedTactic = state.tactics.find((item) => item.id === tacticId) ?? tactics[0];
  const tacticTiles = actor && selectedTactic ? computeTacticRangeTiles(state, actor.id, selectedTactic.id, origin) : [];
  const tacticTileKeys = new Set(tacticTiles.map(pointKey));
  const waterTiles = new Set<string>(); const douseTiles = new Set<string>();
  for (const tile of battle.tiles) {
    const point = { x: tile.x, y: tile.y };
    if (actor && playerPreview(session, { type: 'battleQuenchWater', unitId: actor.id, ...point, ...(moveTo ? { moveTo } : {}) }).valid) waterTiles.add(pointKey(point));
    if (actor && playerPreview(session, { type: 'battleDouseFire', unitId: actor.id, ...point, ...(moveTo ? { moveTo } : {}) }).valid) douseTiles.add(pointKey(point));
  }
  const selectedTarget = targetId || '';
  const forecast = actor ? previewAttackForecast(state, actor.id, selectedTarget, moveTo ?? undefined) : { valid: false };
  const targetSet = new Set<string>();
  if (uiPhase === 'target_select' && actor) {
    if (action === 'attack') {
      for (const unit of battle.units.filter((item) => item.factionId !== battle.activeFactionId && item.troops > 0 && !item.eliminated)) {
        if (previewAttackForecast(state, actor.id, unit.id, moveTo ?? undefined).valid) targetSet.add(pointKey(unit));
      }
      for (const gate of battle.gates ?? []) {
        const id = `gate:${gate.x},${gate.y}`;
        if (gate.gateHp > 0 && previewAttackForecast(state, actor.id, id, moveTo ?? undefined).valid) targetSet.add(pointKey(gate));
      }
    } else if (action === 'tactic' && selectedTactic) {
      if (selectedTactic.id === 'tactic-fire') {
        for (const tile of battle.tiles) if (playerPreview(session, { type: 'battleUseTactic', unitId: actor.id, tacticId: selectedTactic.id, targetPoint: { x: tile.x, y: tile.y }, ...(moveTo ? { moveTo } : {}) }).valid) targetSet.add(pointKey(tile));
      } else {
        for (const unit of battle.units.filter((item) => item.troops > 0 && !item.eliminated)) if (playerPreview(session, { type: 'battleUseTactic', unitId: actor.id, tacticId: selectedTactic.id, targetUnitId: unit.id, ...(moveTo ? { moveTo } : {}) }).valid) targetSet.add(pointKey(unit));
      }
    } else if (action === 'duel') {
      for (const unit of battle.units.filter((item) => item.factionId !== battle.activeFactionId && item.troops > 0 && !item.eliminated)) {
        if (playerPreview(session, { type: 'battleChallengeDuel', challengerUnitId: actor.id, challengedUnitId: unit.id, ...(moveTo ? { moveTo } : {}) }).valid) targetSet.add(pointKey(unit));
      }
    } else for (const key of action === 'water-quench' ? waterTiles : douseTiles) targetSet.add(key);
  }
  function reset() { setPhase('idle'); setActor(''); setMoveTo(null); setTarget(''); setSubmenu(null); setInspected(''); setPreviewPath([]); }
  function chooseUnit(unitId: string) {
    const unit = battle.units.find((item) => item.id === unitId);
    if (!unit || unit.troops <= 0 || unit.eliminated) return;
    if (unit.factionId === battle.activeFactionId) {
      setInspected(''); setTarget(''); setMoveTo(null); setPreviewPath([]); setActor(unitId);
      if (unit.acted) { setPhase('idle'); setInspected(unitId); }
      else if (actorId === unitId && uiPhase === 'selected') setPhase('action_menu');
      else setPhase('selected');
      return;
    }
    if (uiPhase === 'target_select') { chooseTarget(unitId); return; }
    if (uiPhase === 'selected' && actor) {
      const check = previewAttackForecast(state, actor.id, unitId);
      if (check.valid) { setAction('attack'); setTarget(unitId); setPhase('target_confirm'); return; }
    }
    setTarget(unitId); setInspected(unitId);
  }
  function chooseTarget(id: string) {
    if (!actor) return;
    const unit = battle.units.find((item) => item.id === id);
    if (action === 'attack') {
      const result = previewAttackForecast(state, actor.id, id, moveTo ?? undefined);
      if (result.valid) { setTarget(id); setPhase('target_confirm'); }
      else if (unit) { setTarget(id); setInspected(id); setPhase('selected'); }
      return;
    }
    if (action === 'duel') {
      const command = { type: 'battleChallengeDuel', challengerUnitId: actor.id, challengedUnitId: id, ...(moveTo ? { moveTo } : {}) } as const;
      if (playerPreview(session, command).valid) { setTarget(id); setPhase('target_confirm'); }
      else if (unit) { setTarget(id); setInspected(id); setPhase('selected'); }
      return;
    }
    if (action === 'tactic' && selectedTactic) {
      const command = { type: 'battleUseTactic', unitId: actor.id, targetUnitId: id, tacticId: selectedTactic.id, ...(moveTo ? { moveTo } : {}) } as const;
      if (playerPreview(session, command).valid) { setTarget(id); setPhase('target_confirm'); }
      else if (unit) { setTarget(id); setInspected(id); setPhase('selected'); }
    }
  }
  function beginAction(nextAction: BattleAction) {
    setAction(nextAction); setTarget(''); setSubmenu(null); setInspected(''); setPhase('target_select');
  }
  function hoverTile(point: Point | null) {
    setPreviewPath(point && actor ? computeMovementPath(state, actor.id, point) : []);
  }
  function moveToTile(point: Point) { setMoveTo(point); setPreviewPath([]); setInspected(''); setPhase('action_menu'); }
  return { battle, blocked, ai, uiPhase, actorId, actor, origin, moveTo, action, targetId, selectedTarget, tacticId: selectedTactic?.id ?? '', tactics, selectedTactic,
    ranges, moveTiles, attackTiles, tacticTiles, tacticTileKeys, waterTiles, douseTiles, targetSet, previewPath, forecast, inspectedId, submenu,
    setPhase, setActor, setMoveTo, setAction, setTarget, setTactic, setSubmenu, setInspected, setPreviewPath, chooseUnit, chooseTarget, beginAction, hoverTile, moveToTile, reset,
    own };
}

export function BattleStage({ session, view, onCommand, onAi, speed, feedback, sequence, onDismissFeedback, aiHealSummary, onDismissAiHealSummary }: { session: Session; view: BattleView; onCommand: (cmd: Command) => void; onAi: (scope: AiScope) => void; speed: ReactNode; feedback: CombatFeedback | null; sequence: CombatSequence | null; onDismissFeedback: () => void; aiHealSummary: Array<{ officerName: string; recovered: number; healingItems: number; maxHealingItems: number; tactic: boolean }>; onDismissAiHealSummary: () => void }) {
  const { state } = session; const battle = view.battle;
  const sequenceTimer = useRef<number | undefined>(undefined);
  const dismissSequence = () => { window.clearTimeout(sequenceTimer.current); sequenceTimer.current = undefined; onDismissFeedback(); };
  useEffect(() => {
    window.clearTimeout(sequenceTimer.current);
    if (!sequence) return;
    const key = sequence.key;
    sequenceTimer.current = window.setTimeout(() => { if (sequence.key === key) onDismissFeedback(); }, sequence.speed === 'skip' ? 900 : sequence.durationMs);
    return () => window.clearTimeout(sequenceTimer.current);
  }, [sequence?.key, sequence?.speed, sequence?.durationMs]);
  const [danger, setDanger] = useState(false); const [formationOpen, setFormationOpen] = useState(false);
  useEffect(() => {
    const closeTop = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (aiHealSummary.length) { event.preventDefault(); event.stopImmediatePropagation(); onDismissAiHealSummary(); }
      else {
        if (sequence) { event.preventDefault(); event.stopImmediatePropagation(); dismissSequence(); }
        else if (formationOpen) { event.preventDefault(); event.stopImmediatePropagation(); setFormationOpen(false); }
        else if (view.uiPhase === 'target_confirm') { event.preventDefault(); event.stopImmediatePropagation(); view.setPhase('target_select'); }
        else if (view.submenu) { event.preventDefault(); event.stopImmediatePropagation(); view.setSubmenu(null); }
        else if (view.uiPhase === 'action_menu') { event.preventDefault(); event.stopImmediatePropagation(); view.reset(); }
        else if (view.uiPhase === 'target_select') { event.preventDefault(); event.stopImmediatePropagation(); view.reset(); }
        else if (view.inspectedId) { event.preventDefault(); event.stopImmediatePropagation(); view.setInspected(''); }
      }
    };
    document.addEventListener('keydown', closeTop, true);
    return () => document.removeEventListener('keydown', closeTop, true);
  }, [sequence?.key, formationOpen, view.uiPhase, view.submenu, view.inspectedId, aiHealSummary.length]);
  useEffect(() => {
    if (!formationOpen) return;
    const outside = (event: PointerEvent) => { if (event.target instanceof Element && !event.target.closest('.battle-formation-menu, [data-testid="battle-formation-toggle"]')) setFormationOpen(false); };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [formationOpen]);
  const [terrainPoint, setTerrainPoint] = useState<Point | null>(null);
  const wind = previewWindAndFire(state); const cols = battle.width ?? 7; const rows = battle.height ?? 5;
  const actor = view.actor; const origin = view.origin;
  const terrainTile = (terrainPoint && battle.tiles.find((tile) => tile.x === terrainPoint.x && tile.y === terrainPoint.y))
    ?? (origin && battle.tiles.find((tile) => tile.x === origin.x && tile.y === origin.y));
  const terrainNoteBase = terrainTile?.terrain === 'gate' ? `城门 ${battle.gates?.find((gate)=>gate.x===terrainTile.x&&gate.y===terrainTile.y)?.gateHp ?? 0} · 守方攻+10% / 减伤30%` : terrainTile?.terrain === 'forest' ? '林地 · 易燃 · 减伤20% · 骑攻-10%' : terrainTile?.terrain === 'mountain' ? '山地 · 减伤28% · 弓攻+15%' : terrainTile?.terrain === 'water' ? '水域 · 水师+20% / 陆军受阻' : terrainTile?.terrain === 'plain' ? '平原 · 骑兵冲锋+10%' : terrainTile?.terrain === 'camp' ? '营地 · 己方攻+5% / 减伤18%' : terrainTile ? terrainLabel[terrainTile.terrain] : '';
  const terrainNote = terrainTile ? `${terrainNoteBase}${terrainTile.fireCooldownUntilRound && battle.round < terrainTile.fireCooldownUntilRound ? ` · 余烬冷却 · 剩 ${terrainTile.fireCooldownUntilRound-battle.round} 轮` : ''}` : '';
  const dispatch = (command: Command) => { onCommand(command); view.reset(); };
  const moveOption = view.moveTo ? { moveTo: view.moveTo } : {};
  const chooseTile = (tile: (typeof battle.tiles)[number]) => {
    const point = { x: tile.x, y: tile.y }; const key = pointKey(point);
    const unit = battle.units.find((item) => item.x === point.x && item.y === point.y && item.troops > 0 && !item.eliminated);
    const confirmedTile = view.targetId.match(/^tile:(\d+),(\d+)$/);
    const confirmedGate = view.targetId.match(/^gate:(\d+),(\d+)$/);
    if (view.uiPhase === 'target_confirm' && (confirmedTile && key === pointKey({ x: Number(confirmedTile[1]), y: Number(confirmedTile[2]) })
      || confirmedGate && key === pointKey({ x: Number(confirmedGate[1]), y: Number(confirmedGate[2]) }) || unit?.id === view.targetId)) { confirm(); return; }
    if (view.uiPhase === 'target_select') {
      if (view.action === 'attack') {
        if (unit && unit.factionId !== battle.activeFactionId && view.targetSet.has(key)) { view.chooseTarget(unit.id); return; }
        const gate = battle.gates?.find((item) => item.x === point.x && item.y === point.y && item.gateHp > 0);
        if (gate && view.targetSet.has(key)) { view.chooseTarget(`gate:${point.x},${point.y}`); return; }
      } else if (view.action === 'tactic' && view.targetSet.has(key)) {
        if (view.selectedTactic?.id === 'tactic-fire') view.setTarget(`tile:${point.x},${point.y}`), view.setPhase('target_confirm');
        else if (unit) view.chooseTarget(unit.id);
        return;
      } else if (view.action === 'duel' && unit && view.targetSet.has(key)) { view.chooseTarget(unit.id); return; }
      else if (view.action === 'water-quench' && view.targetSet.has(key)) { view.setTarget(`tile:${point.x},${point.y}`); view.setPhase('target_confirm'); return; }
      else if (view.action === 'douse' && view.targetSet.has(key)) { view.setTarget(`tile:${point.x},${point.y}`); view.setPhase('target_confirm'); return; }
      return;
    }
    if (view.uiPhase === 'action_menu') {
      const start = actor && { x: actor.x, y: actor.y };
      if (start && key === pointKey(start)) { view.setMoveTo(null); return; }
      if (view.moveTiles.has(key) && !unit) { view.setMoveTo(point); return; }
      view.setSubmenu(null);
      if (view.moveTo) { view.setMoveTo(null); view.setPhase('selected'); } else view.setPhase('idle');
      return;
    }
    if (unit?.factionId === battle.activeFactionId) {
      if (view.uiPhase === 'selected' && actor?.id === unit.id) { view.setMoveTo(null); view.setPhase('action_menu'); }
      else view.chooseUnit(unit.id);
      return;
    }
    if (unit && unit.factionId !== battle.activeFactionId) { view.chooseUnit(unit.id); return; }
    const gate = battle.gates?.find((item) => item.x === point.x && item.y === point.y && item.gateHp > 0);
    if (view.uiPhase === 'selected' && gate && actor && view.attackTiles.has(key) && !unit) {
      const forecast = previewAttackForecast(state, actor.id, `gate:${point.x},${point.y}`);
      if (forecast.valid) { view.setAction('attack'); view.setTarget(`gate:${point.x},${point.y}`); view.setPhase('target_confirm'); return; }
      if (!view.moveTiles.has(key)) { view.setTarget(`gate:${point.x},${point.y}`); view.setInspected(`gate:${point.x},${point.y}`); return; }
    }
    if (view.uiPhase === 'selected' && view.moveTiles.has(key)) { view.moveToTile(point); return; }
    if (view.uiPhase === 'idle' && gate && actor && actor.factionId === battle.defenderFactionId && view.moveTiles.has(key)) view.moveToTile(point);
  };
  function confirm() {
    if (!actor) return;
    if (view.action === 'attack') dispatch({ type: 'battleAttack', attackerUnitId: actor.id, defenderUnitId: view.targetId, ...moveOption });
    else if (view.action === 'tactic' && view.selectedTactic) {
      if (view.targetId.startsWith('tile:')) { const [x, y] = view.targetId.slice(5).split(',').map(Number); dispatch({ type: 'battleUseTactic', unitId: actor.id, tacticId: view.selectedTactic.id, targetPoint: { x: x!, y: y! }, ...moveOption }); }
      else dispatch({ type: 'battleUseTactic', unitId: actor.id, tacticId: view.selectedTactic.id, targetUnitId: view.targetId, ...moveOption });
    } else if (view.action === 'duel') dispatch({ type: 'battleChallengeDuel', challengerUnitId: actor.id, challengedUnitId: view.targetId, ...moveOption });
    else if (view.action === 'water-quench' || view.action === 'douse') {
      const [x, y] = view.targetId.slice(5).split(',').map(Number);
      dispatch(view.action === 'water-quench' ? { type: 'battleQuenchWater', unitId: actor.id, x: x!, y: y!, ...moveOption } : { type: 'battleDouseFire', unitId: actor.id, x: x!, y: y!, ...moveOption });
    }
  }
  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (event.key === 'Enter' && view.uiPhase === 'target_confirm') { event.preventDefault(); confirm(); }
      if (event.key !== 'Escape') return;
      event.preventDefault();
      if (view.uiPhase === 'target_select') view.setPhase('action_menu');
      else if (view.uiPhase === 'selected') view.reset();
    };
    window.addEventListener('keydown', keydown); return () => window.removeEventListener('keydown', keydown);
  }, [view.uiPhase, view.submenu, view.moveTo, view.targetId, view.action, view.tacticId]);
  const activeFeedback = sequence && feedback && feedback.key === sequence.key ? feedback : null;
  const tacticalTarget = view.targetId.startsWith('gate:') ? view.targetId : view.targetId.startsWith('tile:') ? '' : view.targetId;
  const tacticalForecast = actor && view.action === 'attack' && view.targetId ? previewAttackForecast(state, actor.id, view.targetId, view.moveTo ?? undefined) : null;
  const forecastAttackerOfficer = actor?.officerId ? state.officers.find((item) => item.id === actor.officerId) : undefined;
  const forecastDefenderUnit = state.battle?.units.find((item) => item.id === view.targetId);
  const forecastDefenderOfficer = forecastDefenderUnit?.officerId ? state.officers.find((item) => item.id === forecastDefenderUnit.officerId) : undefined;
  const forecastAttackerTroops = tacticalForecast?.attackerTroops ?? actor?.troops ?? 0;
  const forecastDefenderTroops = tacticalForecast?.defenderTroops ?? forecastDefenderUnit?.troops ?? 0;
  const forecastCounterMax = tacticalForecast?.counterMax ?? 0;
  const forecastMinDamage = tacticalForecast?.minDamage ?? 0;
  const forecastAttackerType = tacticalForecast?.attackerTroopType ?? forecastAttackerOfficer?.troopType ?? 'guard';
  const forecastDefenderType = tacticalForecast?.defenderTroopType ?? forecastDefenderOfficer?.troopType ?? 'guard';
  const tacticPointMatch = view.targetId.match(/^tile:(\d+),(\d+)$/);
  const tacticPreview = actor && view.action === 'tactic' && view.selectedTactic ? playerPreview(session, {
    type: 'battleUseTactic', unitId: actor.id, tacticId: view.selectedTactic.id,
    ...(tacticPointMatch ? { targetPoint: { x: Number(tacticPointMatch[1]), y: Number(tacticPointMatch[2]) } } : { targetUnitId: view.targetId }),
    ...moveOption,
  }) : null;
  const tacticForecast = actor && view.action === 'tactic' && view.selectedTactic ? previewTacticForecast(state, {
    type: 'battleUseTactic', unitId: actor.id, tacticId: view.selectedTactic.id,
    ...(tacticPointMatch ? { targetPoint: { x: Number(tacticPointMatch[1]), y: Number(tacticPointMatch[2]) } } : { targetUnitId: view.targetId }),
    ...(view.moveTo ? { moveTo: view.moveTo } : {}),
  }) : null;
  const actingOfficers = battle.units.filter((unit) => unit.factionId === battle.activeFactionId && unit.officerId && unit.troops > 0 && !unit.eliminated);
  const formation = activeFormation(battle, battle.activeFactionId, battle.commanderIds?.[battle.activeFactionId]);
  const unitTarget = battle.units.find((unit) => unit.id === view.targetId);
  const statusOfficerId = actor?.officerId ?? unitTarget?.officerId;
  const statusTrait = statusOfficerId ? traitIdForOfficer(statusOfficerId) : null;
  return <>
    <div className="stage-heading"><div><span className="eyebrow">战术地图</span><h2>{state.cities.find(({ id }) => id === battle.targetCityId)?.name} · {battleLabel[battle.type]}</h2><div className="battle-context"><span data-testid="battle-map-template">一城一图 · {state.cities.find(({ id }) => id === battle.targetCityId)?.name}</span></div></div>
      <div className="stage-tools"><span className="tag" data-testid="battle-round">第 {battle.round} / {battle.turnLimit} 轮</span><div className="wind-strip"><span data-testid="wind-now" data-dir={wind.effectiveWind ?? 'e'}>风 {wind.effectiveWind === 'n' ? '向北吹 ↑' : wind.effectiveWind === 's' ? '向南吹 ↓' : wind.effectiveWind === 'w' ? '向西吹 ←' : '向东吹 →'}</span><span data-testid="wind-next">下轮 {wind.nextEffectiveWind === 'n' ? '北风' : wind.nextEffectiveWind === 's' ? '南风' : wind.nextEffectiveWind === 'w' ? '西风' : '东风'}</span><span data-testid="supply-left">攻方军粮 {battle.attackerSupply ?? 0}</span>{battle.type === 'siege' && <span data-testid="defender-supply-left">守方城粮 {battle.defenderSupply ?? 0}</span>}<span data-testid="supply-next-cost">预计耗粮 {wind.projectedNextSupplyCost}</span></div>{speed}</div>
    </div>
    {statusTrait && statusOfficerId && <p className="battle-trait-status" data-testid="battle-trait-status"><strong>{traitLabel[statusTrait]}</strong> · {traitDescription[statusTrait]} · {(battle.traitTriggers?.[statusOfficerId] ?? []).includes(statusTrait) ? '已触发' : '可用'}</p>}
    {battle.type === 'siege' && (battle.gates?.length ?? 0) > 0 && <div className="gate" data-testid="battle-gate-hp" data-hp={battle.gateDefense}><strong>{(battle.gates ?? []).some((gate) => gate.gateHp > 0) ? '城门完好 · 城防生效' : '城门已破'}</strong><span>城门耐久 {battle.gateDefense}</span><progress aria-label="城门耐久" value={battle.gateDefense} max={state.cities.find(({ id }) => id === battle.targetCityId)?.defense || 1} /></div>}
    {view.uiPhase === 'target_select' && <div className="battle-target-banner" data-testid="battle-target-banner">选择{view.action === 'attack' ? '攻击' : view.action === 'tactic' ? '施计' : view.action === 'duel' ? '单挑' : '灭火'}目标 · <button type="button" onClick={() => view.setPhase('action_menu')}>返回</button></div>}
    <div className="map-art tactical-art" data-testid={`battle-map-${battle.targetCityId}`}>
      <GameCanvas state={state} reachable={view.uiPhase === 'selected' ? new Set(view.ranges.moveTiles.map(pointKey)) : new Set()} actor={view.actorId} target={tacticalTarget} intent={view.uiPhase === 'target_select' ? view.action : 'attack'} moveTiles={view.uiPhase === 'selected' ? view.moveTiles : new Set()} attackTiles={view.uiPhase === 'selected' ? view.attackTiles : new Set()} tacticTiles={view.tacticTileKeys} dangerTiles={new Set(view.ranges.dangerTiles.map(pointKey))} showDangerZone={danger || Boolean(view.inspectedId)} moveTo={view.moveTo ?? undefined} previewPath={view.previewPath} targetTiles={view.targetSet} />
      <div className="tile-overlay" data-testid={cols === 9 ? 'battle-board-9x7' : 'battle-board-7x5'} role="group" aria-label="战术地块" style={{ gridTemplateColumns: `repeat(${cols}, 1fr)`, gridTemplateRows: `repeat(${rows}, 1fr)` }}>
        {battle.tiles.map((tile) => {
          const point = { x: tile.x, y: tile.y }; const key = pointKey(point);
          const unit = battle.units.find((item) => item.x === tile.x && item.y === tile.y && item.troops > 0 && !item.eliminated);
          const gate = battle.gates?.find((item) => item.x === tile.x && item.y === tile.y && item.gateHp > 0);
          const selectable = view.uiPhase === 'target_select' && view.targetSet.has(key);
          const description = `${tile.x + 1}列 ${tile.y + 1}行，${terrainLabel[tile.terrain]}${unit ? `，${unitName(state, unit)}` : ''}${view.moveTiles.has(key) ? '，可达' : ''}`;
          return <button type="button" key={key} data-testid={`tile-btn-${key}`} data-reachable={view.moveTiles.has(key)} data-terrain={tile.terrain} data-targetable={selectable} style={{ gridRow: tile.y + 1, gridColumn: tile.x + 1 }} aria-label={description} title={description}
            onMouseEnter={() => { setTerrainPoint(point); if (view.uiPhase === 'selected' && view.moveTiles.has(key)) view.hoverTile(point); }} onMouseLeave={() => view.hoverTile(null)} onFocus={() => { setTerrainPoint(point); if (view.uiPhase === 'selected' && view.moveTiles.has(key)) view.hoverTile(point); }}
            disabled={view.blocked || view.ai || (view.uiPhase === 'target_select' && !selectable) || (view.uiPhase === 'selected' && !view.moveTiles.has(key) && !unit && !gate)}
            onClick={() => chooseTile(tile)}>
            {gate && <span className="tile-caption" data-testid={`battle-gate-hp-${tile.x}-${tile.y}`}>门 {gate.gateHp}</span>}
          </button>;
        })}
      </div>
      {view.uiPhase === 'action_menu' && actor && origin && <BattleFloatMenu state={state} session={session} actorId={actor.id} moveTo={view.moveTo} anchor={origin} phase={view.uiPhase} submenu={view.submenu}
        tactics={view.tactics} selectedTactic={view.selectedTactic} onAction={(next) => {
          if (next === 'item') { dispatch({ type: 'battleUseItem', unitId: actor.id, itemKind: 'medicine', ...moveOption }); return; }
          if (next === 'wait') { const original = { x: actor.x, y: actor.y }; dispatch(view.moveTo && (view.moveTo.x !== original.x || view.moveTo.y !== original.y) ? { type: 'battleMove', unitId: actor.id, x: view.moveTo.x, y: view.moveTo.y } : { type: 'battleWait', unitId: actor.id }); return; }
          if (next === 'cancel') { if (view.moveTo) { view.setMoveTo(null); view.setPhase('selected'); } else view.reset(); return; }
          if (next === 'attack' || next === 'duel') view.beginAction(next);
          if (next === 'tactic') view.setSubmenu('tactics');
          if (next === 'extinguish') {
            if (view.waterTiles.size && view.douseTiles.size) view.setSubmenu('extinguish');
            else view.beginAction(view.waterTiles.size ? 'water-quench' : 'douse');
          }
        }} onChooseTactic={(id) => { view.setTactic(id); view.beginAction('tactic'); }} onWind={() => view.setSubmenu(view.submenu === 'wind-directions' ? null : 'wind-directions')}
        onWindDirection={(direction) => dispatch({ type: 'battleBorrowWind', unitId: actor.id, direction, ...moveOption })} onBack={() => view.setSubmenu(null)} onClose={() => view.reset()} />}
      {view.uiPhase === 'target_confirm' && actor && <section className="battle-float-forecast" data-testid="battle-float-forecast" role="dialog" aria-label="战前预测">
        <header className="battle-float-sticky-header"><h3>{view.action === 'attack' ? view.targetId.startsWith('gate:') ? '攻门预测' : '攻击预测' : view.action === 'duel' ? '单挑预测' : view.action === 'tactic' ? '计谋预测' : '灭火确认'}</h3><button type="button" data-testid="float-forecast-close" onClick={() => view.setPhase('target_select')}>收起</button></header>
        {view.action === 'attack' && tacticalForecast?.valid && <><div className="forecast-duel-portraits"><div>{forecastAttackerOfficer && <OfficerPortrait officer={forecastAttackerOfficer} size={40} />}<strong>{forecastAttackerOfficer?.name ?? '攻方'}</strong><span>{troopLabel[forecastAttackerType as keyof typeof troopLabel]} · {forecastAttackerTroops} → {Math.max(0, forecastAttackerTroops - forecastCounterMax)}兵</span><progress value={Math.max(0, forecastAttackerTroops - forecastCounterMax)} max={Math.max(1, forecastAttackerTroops)} /></div><b>VS</b><div>{forecastDefenderOfficer && <OfficerPortrait officer={forecastDefenderOfficer} size={40} />}<strong>{forecastDefenderOfficer?.name ?? (tacticalForecast.isGate ? '无人城门' : '守方')}</strong><span>{troopLabel[forecastDefenderType as keyof typeof troopLabel]} · {forecastDefenderTroops} → {Math.max(0, forecastDefenderTroops - forecastMinDamage)}兵</span><progress value={Math.max(0, forecastDefenderTroops - forecastMinDamage)} max={Math.max(1, forecastDefenderTroops)} /></div></div><strong>{tacticalForecast.matchupLabel}{tacticalForecast.isGatekeeper ? ' · 城门守将' : ''}</strong><span>伤害 {tacticalForecast.minDamage}–{tacticalForecast.maxDamage}</span>{tacticalForecast.isGate ? <><span>城门耐久 {tacticalForecast.gateHp}/{tacticalForecast.gateMaxHp}</span>{tacticalForecast.lethal === 'guaranteed' ? <strong>破门 · 无箭雨反击</strong> : tacticalForecast.lethal === 'possible' ? <span>可能破门 · 箭雨 {tacticalForecast.counterMin}–{tacticalForecast.counterMax}</span> : tacticalForecast.canCounter ? <span>邻近守军箭雨 {tacticalForecast.counterMin}–{tacticalForecast.counterMax}</span> : <span>无箭雨反击</span>}</> : <><span>{tacticalForecast.lethal === 'guaranteed' ? '必破 · 无反击' : tacticalForecast.lethal === 'possible' ? `可能击破 · 反击 ${tacticalForecast.counterMin}–${tacticalForecast.counterMax}` : tacticalForecast.canCounter ? `反击 ${tacticalForecast.counterMin}–${tacticalForecast.counterMax}` : '无法反击'}</span><span>地形 {tacticalForecast.terrainNotes?.join(' · ')}</span><span>连携 {tacticalForecast.chainAllies?.length ?? 0} 队 · 军械 {tacticalForecast.attackerDurability}/{tacticalForecast.attackerMaxDurability}</span>{tacticalForecast.gateSplash ? <span>破门溅射 {tacticalForecast.gateSplash}</span> : null}{tacticalForecast.attackerStarving || tacticalForecast.defenderStarving ? <span>断粮惩罚生效</span> : null}</>}</>}
        {view.action === 'tactic' && tacticPreview && <><span>{view.selectedTactic?.name} · 消耗 {tacticForecast?.staminaCost ?? view.selectedTactic?.staminaCost} 体力 · 射程 {view.selectedTactic?.range} · 施计后剩余 {tacticForecast?.staminaAfter ?? '—'} 体力 · 消耗行动</span><strong>命中率 {tacticForecast?.chance === 100 ? '必中 100%' : tacticForecast?.chance != null ? `${tacticForecast.chance}%` : '必成'}</strong>{tacticForecast?.effectSummary && <span data-testid="tactic-effect-summary">{tacticForecast.effectSummary}</span>}{view.selectedTactic?.id === 'tactic-heal' && <span>{tacticPreview.valid ? `可救伤兵 +${tacticPreview.recoverableWounded ?? 0}` : '无伤兵可救'}</span>}{tacticForecast?.factors.map((factor) => <span key={factor.key}>{factor.label} {factor.delta > 0 ? '+' : ''}{factor.delta}%</span>)}{tacticPreview.damageBounds && <span>伤害 {tacticPreview.damageBounds.min}–{tacticPreview.damageBounds.max}</span>}{tacticPreview.reason && <span>{reasonLabel(tacticPreview.reason)}</span>}{tacticForecast?.fireSpreadRisk && <span>火势蔓延 {tacticForecast.fireSpreadRisk.affectedTiles} 格 · 粮仓威胁 {tacticForecast.fireSpreadRisk.threatensWarehouse ? '是' : '否'} · 友军威胁 {tacticForecast.fireSpreadRisk.threatensFriendly ? '是' : '否'}</span>}</>}
        {view.action === 'duel' && <span>武力 {derivedOfficerAttributes(state, actor.officerId ?? '').martial} 对阵 {unitTarget?.officerId ? derivedOfficerAttributes(state, unitTarget.officerId).martial : 0}</span>}
        <div><button className="primary" data-testid="float-confirm-action" onClick={confirm}>确认{view.action === 'attack' && view.targetId.startsWith('gate:') ? '攻门' : view.action === 'attack' ? '攻击' : view.action === 'duel' ? '单挑' : view.action === 'tactic' ? '施计' : '灭火'}</button><button data-testid="float-back-action" onClick={() => view.setPhase('target_select')}>返回</button></div>
      </section>}
      {view.inspectedId && (() => { const inspected = battle.units.find((item) => item.id === view.inspectedId); const inspectedOfficer = state.officers.find((item) => item.id === inspected?.officerId); const inspectedGate = view.inspectedId.match(/^gate:(\d+),(\d+)$/); const gate = inspectedGate && battle.gates?.find((item) => item.x === Number(inspectedGate[1]) && item.y === Number(inspectedGate[2])); return <aside className="battle-unit-inspector" data-testid="battle-unit-inspector"><button type="button" data-testid="battle-inspector-close" aria-label="关闭部队详情" onClick={() => view.setInspected('')}>×</button>{inspected ? <><div className="battle-inspector-heading">{inspectedOfficer && <OfficerPortrait officer={inspectedOfficer} size={44} />}<strong>{unitName(state, inspected)}{battle.gates?.some((item) => item.x === inspected.x && item.y === inspected.y && item.gateHp > 0) ? ' · 城门守将' : ''}</strong></div><span data-testid="battle-unit-casualties">兵力 {inspected.troops}/{inspected.maxTroops ?? inspected.initialTroops ?? inspected.troops} · 伤兵 {inspected.woundedTroops} · 阵亡 {inspected.killedTroops}</span><span>体力 {inspected.stamina} · 士气 {inspected.morale}</span>{(inspected.burningTurns ?? 0)>0 && <span data-testid="warship-fire-status">战船燃烧 · 剩 {inspected.burningTurns} 轮</span>}<span data-testid="battle-unit-medicine">敷药 {inspected.healingItems ?? 0}/{inspected.maxHealingItems ?? 2}</span><span>射程 {inspectedOfficer ? (inspectedOfficer.troopType === 'archer' ? (traitIdForOfficer(inspectedOfficer.id) === 'strong-bow' ? 3 : 3) : inspectedOfficer.troopType === 'naval' ? 2 : 1) : 1} · 军械 {inspected.weaponDurability ?? 0}/{inspected.maxDurability ?? inspected.weaponDurability ?? 0}</span></> : gate ? <><strong>城门耐久</strong><span>{gate.gateHp}/{gate.maxGateHp}</span></> : <strong>部队详情不可用</strong>}</aside>; })()}
      {aiHealSummary.length > 0 && <aside className="battle-ai-heal-banner" data-testid="battle-ai-heal-banner" role="status"><span>{aiHealSummary.map((heal, index) => <span key={`${heal.officerName}-${index}`}>{index ? '；' : ''}{heal.tactic ? '敌方急救：' : '敌方敷药：'}{heal.officerName} +{heal.recovered} 伤兵 · 剩 {heal.healingItems}/{heal.maxHealingItems}</span>)}</span><button type="button" data-testid="btn-close-ai-heal-banner" aria-label="关闭敌方敷药摘要" onClick={onDismissAiHealSummary}>关闭</button></aside>}
      {sequence?.speed === 'skip' && <div className="combat-feedback" role="status" data-testid="battle-feedback">{sequence.text}</div>}
      {activeFeedback && activeFeedback.speed !== 'skip' && <div key={activeFeedback.key} className="combat-feedback" data-speed={activeFeedback.speed} data-success={activeFeedback.success} style={{ '--impact-ms': activeFeedback.speed === '1x' ? '660ms' : '330ms', '--cols': cols, '--rows': rows } as CSSProperties}><div className="impact-tile" style={{ left: `${activeFeedback.to.x * 100 / cols}%`, top: `${activeFeedback.to.y * 100 / rows}%` }}><span role="status" data-testid="battle-feedback">{activeFeedback.text}</span></div></div>}
      {sequence && sequence.speed !== 'skip' && <section key={`melee-${sequence.key}`} className="melee-stage" data-testid="melee-stage" data-event-id={sequence.key} data-phase="impact"><div className="melee-side" data-testid="melee-queue-attacker"><strong>{sequence.attackerName} · {sequence.attackerTroopType}</strong></div><strong className="melee-impact">{sequence.text}</strong><div className="melee-side" data-testid="melee-queue-defender"><strong>{sequence.defenderName} · {sequence.defenderTroopType}</strong><small>{sequence.isGateTarget ? '城门' : `反击 ${sequence.counterDamage}`}</small></div>{sequence.isFinalBlow && <strong className="final-blow-label">致胜一击</strong>}<button type="button" data-testid="skip-fx" onClick={dismissSequence}>{sequence.isFinalBlow ? '继续' : '略过演出'}</button></section>}
      {sequence && sequence.speed !== 'skip' && <BattleVfxOverlay sequence={sequence} />}
    </div>
    {terrainNote && <div className="tile-terrain-bar" data-testid="battle-tile-terrain-bar">{terrainNote}</div>}
    <div className="stage-key" aria-label="地形与可达标记">{Object.entries(terrainLabel).map(([kind, label]) => <span key={kind}><i className={`terrain ${kind}`} aria-hidden="true" />{label}</span>)}</div>
    <section className="battle-global-bar" data-testid="battle-global-bar">
      <div className="battle-unit-strip" aria-label="战场部队">{battle.units.filter((unit) => unit.troops > 0 && !unit.eliminated).map((unit) => { const officer = state.officers.find((item) => item.id === unit.officerId); return <button type="button" key={unit.id} data-testid={`unit-btn-${unit.id}`} aria-pressed={view.actorId === unit.id} disabled={view.blocked || view.ai} onClick={() => view.chooseUnit(unit.id)}>{officer && <OfficerPortrait officer={officer} size={22} eager />}{officer?.name ?? '守军'} · {unit.troops}{unit.acted ? ' · 已行' : ''}</button>; })}<span>阵亡/退场 {battle.units.filter((unit) => unit.troops <= 0 || unit.eliminated).length}</span></div>
      <button type="button" data-testid="battle-formation-toggle" aria-expanded={formationOpen} onClick={() => setFormationOpen((open) => !open)}>阵型 · {formation ? formationLabel[formation] : '当前'}</button>
      {formationOpen && <div className="battle-formation-menu">{(['fish', 'arrow', 'snake', 'crane', 'round'] as const).map((id) => { const command: Command = { type: 'battleChangeFormation', formation: id as FormationId }; const preview = playerPreview(session, command); return <button type="button" key={id} data-testid={`formation-${id}`} aria-pressed={formation === id} disabled={view.blocked || view.ai || !preview.valid} onClick={() => { onCommand(command); setFormationOpen(false); }}>{formationLabel[id]}</button>; })}<button type="button" data-testid="battle-formation-close" onClick={() => setFormationOpen(false)}>关闭</button></div>}
      <button type="button" data-testid="battle-toggle-danger" aria-pressed={danger} onClick={() => setDanger((value) => !value)}>敌军危险区</button>
      <button type="button" data-testid="battle-action-retreat" disabled={view.blocked || view.ai || !playerPreview(session, { type: 'battleRetreat' }).valid} onClick={() => dispatch({ type: 'battleRetreat' })}>{battle.activeFactionId === battle.attackerFactionId ? '撤退' : '守城撤退'}</button>
      <button type="button" data-testid="battle-action-end-turn" disabled={view.blocked || view.ai} onClick={() => dispatch({ type: 'battleEndTurn' })}>结束回合</button>
      <AiControls session={session} onAi={onAi} />
    </section>
  </>;
}
