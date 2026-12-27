import type { CSSProperties, ReactNode } from 'react';
import { useEffect, useState } from 'react';
import { activeFormation, computeBattleRanges, computeReachableTiles, computeTacticRangeTiles, derivedOfficerAttributes, previewAttackForecast, previewWindAndFire } from '@bawang-dalu/core-sim';
import type { Command, CommandPreview, FormationId, PendingDuel, State } from '@bawang-dalu/core-sim';
import { canRunAi, type Session } from './controller.js';
import { AiControls, type AiScope, type Speed, CommandButton, playerPreview, PreviewReason, SelectField } from './controls.js';
import { GameCanvas, pointKey, unitName } from './GameCanvas.js';
import { battleLabel, formationLabel, formationPosture, mapTemplateLabel, percentage, statusLabel, tacticEffect, terrainLabel, troopLabel, troopTraits } from './labels.js';
import { OfficerPortrait } from './assets/OfficerPortrait.js';
import { factionColors } from './assets/FactionEmblem.js';
import { isV3Ruleset } from './ruleset.js';

export type CombatFeedback = { key: number; speed: Speed; from: { x: number; y: number }; to: { x: number; y: number }; tactic: boolean; success: boolean; text: string; attackerUnitId: string; attackerOfficerId: string; attackerFactionId: string; attackerName: string; attackerTroopType: string; attackerFactionColor: string; attackerTroops: number; defenderUnitId: string; defenderOfficerId: string; defenderName: string; defenderTroopType: string; defenderFactionColor: string; defenderBeforeTroops: number; defenderAfterTroops: number; isGateTarget: boolean; damage: number; moraleDelta: number; chainAssists: number };
export function combatFeedback(previous: Session, next: Session, command: Command, speed: Speed): CombatFeedback | null {
  if (command.type !== 'battleAttack' && command.type !== 'battleUseTactic') return null;
  const tactic = command.type === 'battleUseTactic';
  const event = next.eventLog.slice(previous.eventLog.length).find(({ type }) => type === (tactic ? 'event-tactic-resolve' : 'event-attack-resolve'));
  const units = previous.state.battle?.units ?? [];
  const from = units.find(({ id }) => id === (tactic ? command.unitId : command.attackerUnitId));
  const targetId = tactic ? command.targetUnitId : command.defenderUnitId;
  const gate = !tactic && targetId ? targetId.match(/^gate:(\d+),(\d+)$/) : null;
  const to = tactic && command.targetPoint ? command.targetPoint : units.find(({ id }) => id === targetId) ?? (gate ? { x: Number(gate[1]), y: Number(gate[2]) } : undefined);
  if (!from || !to || !event || !next.state.battle) return null;
  const damage = typeof event.damage === 'number' ? event.damage : 0;
  const defenderBefore = targetId ? units.find(({ id }) => id === targetId) : undefined;
  const defenderAfter = targetId ? next.state.battle.units.find(({ id }) => id === targetId) : undefined;
  const attackerOfficer = previous.state.officers.find(({ id }) => id === from.officerId);
  const defenderOfficer = previous.state.officers.find(({ id }) => id === defenderBefore?.officerId);
  const attackerFactionName = previous.state.factions.find(({ id }) => id === from.factionId)?.name ?? '中立';
  const defenderFactionName = previous.state.factions.find(({ id }) => id === defenderBefore?.factionId)?.name ?? '中立';
  const moraleDelta = (defenderAfter?.morale ?? 0) - (defenderBefore?.morale ?? 0);
  const name = tactic ? previous.state.tactics.find(({ id }) => id === command.tacticId)?.name ?? '计谋' : '交锋';
  const success = !tactic || event.success === true;
  const chainAssists = Array.isArray(event.chainAssists) ? event.chainAssists.length : 0;
  return { key: next.eventLog.length, speed, from, to, tactic, success, text: !success ? `${name} · 未成` : `${name} · ${damage > 0 ? `−${damage} 兵` : '得手'}${chainAssists ? ` · 连携合击 +${chainAssists * 12}%` : ''}`,
    attackerUnitId: from.id, attackerOfficerId: from.officerId ?? '', attackerFactionId: from.factionId ?? '', attackerName: attackerOfficer?.name ?? '攻方将领', attackerTroopType: attackerOfficer?.troopType ?? 'guard', attackerFactionColor: factionColors[attackerFactionName] ?? '#9A4C3D', attackerTroops: from.troops,
    defenderUnitId: defenderBefore?.id ?? targetId ?? 'gate', defenderOfficerId: defenderBefore?.officerId ?? '', defenderName: defenderOfficer?.name ?? (gate ? '城门' : '守方将领'), defenderTroopType: defenderOfficer?.troopType ?? 'guard', defenderFactionColor: factionColors[defenderFactionName] ?? '#4C6C5E', defenderBeforeTroops: defenderBefore?.troops ?? 0, defenderAfterTroops: defenderAfter?.troops ?? 0, isGateTarget: Boolean(gate), damage, moraleDelta, chainAssists };
}

export function DuelMatchup({ state, pending }: { state: State; pending: PendingDuel }) {
  return <div className="duel-matchup" data-testid="duel-matchup">
    {[pending.challengerUnitId, pending.challengedUnitId].map((id, index) => {
      const unit = state.battle?.units.find((item) => item.id === id);
      const officer = state.officers.find((item) => item.id === unit?.officerId);
      const martial = officer ? derivedOfficerAttributes(state, officer.id).martial : 0;
      return <div className="duel-side" key={id}>
        <span className="eyebrow">{index ? '应战' : '搦战'}</span>
        {officer && <OfficerPortrait officer={officer} size={64} />}
        <strong>{officer?.name ?? '守军'}{officer?.courtesyName && <small> 字 {officer.courtesyName}</small>}</strong>
        <label className="duel-martial">武力 <progress data-testid={`duel-martial-${index}`} value={martial} max={100} /><b>{martial}</b></label>
      </div>;
    })}
  </div>;
}

export function useBattleView(session: Session) {
  const { state } = session;
  const battle = state.battle!;
  const windFire = previewWindAndFire(state);
  const [actorChoice, setActor] = useState('');
  const [targetChoice, setTarget] = useState('');
  const [inspectedEnemyId, setInspectedEnemyId] = useState('');
  const [tacticChoice, setTactic] = useState('');
  const [intent, setIntent] = useState<'move' | 'attack' | 'tactic' | 'water-quench' | 'douse'>('attack');
  const blocked = Boolean(battle.pendingDuel || battle.activeDuel?.status === 'active' || session.ending);
  const ai = canRunAi(session);
  const own = battle.units.filter((unit) => unit.factionId === battle.activeFactionId && unit.troops > 0 && !unit.eliminated);
  const actor = own.find((unit) => unit.id === actorChoice) ?? own.find((unit) => !unit.acted) ?? own[0];
  const gateChoice = targetChoice.match(/^gate:(\d+),(\d+)$/);
  const selectedGate = gateChoice
    ? battle.gates?.find((gate) => gate.x === Number(gateChoice[1]) && gate.y === Number(gateChoice[2]) && gate.gateHp > 0)
    : undefined;
  const target = battle.units.find((unit) => unit.id === targetChoice) ?? battle.units.find((unit) => unit.factionId !== battle.activeFactionId);
  const actorId = actor?.id ?? '';
  const targetId = selectedGate ? targetChoice : target?.id ?? '';
  const officer = state.officers.find((item) => item.id === actor?.officerId);
  const tactics = state.tactics;
  const learned = tactics.filter((item) => officer?.tacticIds.includes(item.id));
  const tacticId = tactics.find((item) => item.id === tacticChoice)?.id ?? learned[0]?.id ?? tactics[0]?.id ?? '';
  const moveCandidate = { type: 'battleMove', unitId: actorId, x: -1, y: -1 } as const;
  const points = !ai && !blocked && actor && !actor.acted ? computeReachableTiles(state, actor.id) : [];
  const ranges = actor ? computeBattleRanges(state, actor.id) : { moveTiles: [], attackTiles: [], dangerTiles: [] };
  const tacticTiles = actor ? computeTacticRangeTiles(state, actor.id, tacticId) : [];
  const reachable = new Set(points.map(pointKey));
  const waterQuenchTiles = new Set<string>();
  const douseTiles = new Set<string>();
  const fireTiles = new Set<string>();
  for (const tile of battle.tiles) {
    if (!ai && !blocked && actor) {
      const point = { x: tile.x, y: tile.y };
      if (playerPreview(session, { type: 'battleQuenchWater', unitId: actorId, ...point }).valid) waterQuenchTiles.add(pointKey(tile));
      if (playerPreview(session, { type: 'battleDouseFire', unitId: actorId, ...point }).valid) douseTiles.add(pointKey(tile));
      if (isV3Ruleset(state.ruleset) && playerPreview(session, { type: 'battleUseTactic', unitId: actorId, tacticId: 'tactic-fire', targetPoint: point }).valid) fireTiles.add(pointKey(tile));
    }
  }
  const movePreview: CommandPreview = points[0]
    ? playerPreview(session, { ...moveCandidate, ...points[0] })
    : playerPreview(session, moveCandidate);
  const attack = { type: 'battleAttack', attackerUnitId: actorId, defenderUnitId: targetId } as const;
  const tactic = { type: 'battleUseTactic', unitId: actorId, targetUnitId: targetId, tacticId } as const;
  const retreatPreview = playerPreview(session, { type: 'battleRetreat' });
  const commands = [
    { id: 'battle-action-attack', label: '攻击', command: attack, preview: playerPreview(session, attack) },
    { id: 'battle-action-tactic', label: '施计', command: tactic, preview: playerPreview(session, tactic) },
    { id: 'battle-action-duel', label: '发起单挑', command: { type: 'battleChallengeDuel', challengerUnitId: actorId, challengedUnitId: targetId }, preview: playerPreview(session, { type: 'battleChallengeDuel', challengerUnitId: actorId, challengedUnitId: targetId }) },
    { id: 'battle-action-retreat', label: battle.activeFactionId === battle.attackerFactionId ? '撤退' : '守城撤退', command: { type: 'battleRetreat' }, preview: retreatPreview },
    { id: 'battle-action-end-turn', label: '结束战术回合', command: { type: 'battleEndTurn' }, preview: playerPreview(session, { type: 'battleEndTurn' }) },
    { id: 'battle-action-cancel', label: '取消选择', command: { type: 'cancel' }, preview: playerPreview(session, { type: 'cancel' }) },
  ] satisfies { id: string; label: string; command: Command; preview: CommandPreview }[];
  function chooseUnit(unitId: string) {
    if (own.some((unit) => unit.id === unitId)) { setActor(unitId); setInspectedEnemyId(''); }
    else { setTarget(unitId); setInspectedEnemyId(unitId); }
    if (intent === 'move') setIntent('attack');
  }
  function reset() { setActor(''); setTarget(''); setInspectedEnemyId(''); setTactic(''); setIntent('attack'); }
  return { battle, blocked, ai, actorId, targetId, tacticId, intent, tactics, officer, reachable, movePreview, attack, tactic,
    commands, setTarget, setTactic, setIntent, chooseUnit, reset, inspectedEnemyId, setInspectedEnemyId, waterQuenchTiles, douseTiles, fireTiles, ranges, tacticTiles };
}

type BattleView = ReturnType<typeof useBattleView>;
export function BattleStage({ session, view, onCommand, speed, feedback }: { session: Session; view: BattleView; onCommand: (cmd: Command) => void; speed: ReactNode; feedback: CombatFeedback | null }) {
  const [compact, setCompact] = useState(false);
  const [showDangerZone, setShowDangerZone] = useState(false);
  const [terrainPoint, setTerrainPoint] = useState<{ x: number; y: number } | null>(null);
  const [pendingTile, setPendingTile] = useState<{ x: number; y: number; command: Command; summary: string } | null>(null);
  useEffect(() => { const update = () => setCompact(window.innerWidth <= 900 || window.innerHeight <= 460); update(); window.addEventListener('resize', update); return () => window.removeEventListener('resize', update); }, []);
  const { state } = session;
  const { battle, blocked, ai, reachable, actorId, targetId } = view;
  const actor = battle.units.find((unit) => unit.id === actorId);
  const windFire = previewWindAndFire(state);
  const cols = battle.width ?? 7;
  const rows = battle.height ?? 5;
  const showGateSummary = battle.type === 'siege' && (!isV3Ruleset(state.ruleset) || Boolean((battle.gates && battle.gates.length > 0) || (!battle.gates && battle.gateDefense > 0)));
  const terrainFocus = terrainPoint ?? (actor ? { x: actor.x, y: actor.y } : null);
  const terrainTile = terrainFocus ? battle.tiles.find((item) => item.x === terrainFocus.x && item.y === terrainFocus.y) : undefined;
  const terrainNote = terrainTile?.terrain === 'gate' ? '城门 · 守方攻+15% / 减伤30%' : terrainTile?.terrain === 'forest' ? '林地 · 减伤20% · 骑攻-10%' : terrainTile?.terrain === 'mountain' ? '山地 · 减伤28% · 弓攻+15%' : terrainTile?.terrain === 'water' ? '水域 · 水师+20% / 陆军受阻' : terrainTile?.terrain === 'plain' ? '平原 · 骑兵冲锋+10%' : terrainTile?.terrain === 'camp' ? '营地 · 己方攻+5% / 减伤18%' : terrainTile ? terrainLabel[terrainTile.terrain] : '';
  useEffect(() => {
    if (!feedback || feedback.tactic || feedback.speed === 'skip') return;
    const timer = window.setTimeout(() => document.querySelector(`[data-testid="melee-stage"][data-event-id="${feedback.key}"]`)?.setAttribute('data-phase', 'settled'), 900);
    return () => window.clearTimeout(timer);
  }, [feedback]);
  function runTileCommand(command: Command, tile: (typeof battle.tiles)[number]) {
    view.setInspectedEnemyId('');
    if (isV3Ruleset(state.ruleset) && compact) {
      setPendingTile({ x: tile.x, y: tile.y, command, summary: `${terrainLabel[tile.terrain]} · 燃级 ${tile.fuel ?? 0} · ${tile.burnState ?? '干燥'}` });
      return;
    }
    onCommand(command);
    view.setIntent('attack');
  }
  return <>
    <div className="stage-heading"><div><span className="eyebrow">战术地图</span><h2>{state.cities.find(({ id }) => id === battle.targetCityId)?.name} · {battleLabel[battle.type]}</h2>
      {state.scenarioId === 'national-campaign' && <div className="battle-context"><span data-testid="battle-map-template">{isV3Ruleset(state.ruleset) ? `一城一图 · ${state.cities.find(({ id }) => id === battle.targetCityId)?.name ?? ''}${state.cities.find(({ id }) => id === battle.targetCityId)?.region ? `（${state.cities.find(({ id }) => id === battle.targetCityId)?.region}）` : ''}` : mapTemplateLabel[battle.mapTemplate as keyof typeof mapTemplateLabel] ?? '中原城关'}</span>{!isV3Ruleset(state.ruleset) && <span data-testid="battle-supply">军粮 {battle.attackerSupply ?? 0}</span>}</div>}</div>
      <div className="stage-tools"><span className="tag" data-testid="battle-round">第 {battle.round} / {battle.turnLimit} 轮</span>{isV3Ruleset(state.ruleset) && <div className="wind-strip"><span data-testid="wind-now" data-dir={windFire.effectiveWind ?? 'e'}>风 {windFire.effectiveWind === 'n' ? '向北吹 ↑' : windFire.effectiveWind === 's' ? '向南吹 ↓' : windFire.effectiveWind === 'w' ? '向西吹 ←' : '向东吹 →'}</span><span data-testid="wind-next" data-dir={windFire.nextEffectiveWind ?? 'e'}>下轮 {windFire.nextEffectiveWind === 'n' ? '向北吹 ↑' : windFire.nextEffectiveWind === 's' ? '向南吹 ↓' : windFire.nextEffectiveWind === 'w' ? '向西吹 ←' : '向东吹 →'}</span>{windFire.windOverride && <span data-testid="wind-override" data-ttl={windFire.windOverride.remainingEnvSteps}>借风余步 {windFire.windOverride.remainingEnvSteps}</span>}<span className={(battle.attackerSupply ?? 0) === 0 ? 'supply danger' : (battle.attackerSupply ?? 0) < 10 ? 'supply warning' : undefined} data-testid="supply-left">攻方军粮 {(battle.attackerSupply ?? 0) === 0 ? '断粮' : battle.attackerSupply ?? 0}</span>{battle.type === 'siege' && <span className={(battle.defenderSupply ?? 0) === 0 ? 'supply danger' : (battle.defenderSupply ?? 0) < 20 ? 'supply warning' : undefined} data-testid="defender-supply-left">守方城粮 {(battle.defenderSupply ?? 0) === 0 ? '断粮' : battle.defenderSupply ?? 0}</span>}<span data-testid="supply-next-cost">预计耗粮 {windFire.projectedNextSupplyCost}</span><span data-testid="fire-risk-attacker">攻方火险 {windFire.unitRisks.attackerUnitIds.length}</span><span data-testid="fire-risk-defender">守方火险 {windFire.unitRisks.defenderUnitIds.length}</span></div>}{isV3Ruleset(state.ruleset) && <button type="button" className="danger-toggle" data-testid="battle-toggle-danger" aria-pressed={showDangerZone} onClick={() => setShowDangerZone((value) => !value)}>敌军危险区</button>}{speed}</div></div>
    {showGateSummary && <div className="gate" data-testid="battle-gate-hp" data-hp={battle.gateDefense}>
      <span>城门耐久 {battle.gateDefense}</span><progress aria-label="城门耐久" value={battle.gateDefense} max={state.cities.find(({ id }) => id === battle.targetCityId)?.defense || 1} />
    </div>}
    {!showGateSummary && <div className="gate-spacer" aria-hidden="true" />}
    <div className="map-art tactical-art" data-testid={`battle-map-${battle.targetCityId}`}>
      <GameCanvas state={state} reachable={reachable} actor={actorId} target={targetId} intent={view.intent}
        moveTiles={new Set(view.ranges.moveTiles.map(pointKey))} attackTiles={new Set(view.ranges.attackTiles.map(pointKey))} tacticTiles={new Set(view.tacticTiles.map(pointKey))} dangerTiles={new Set(view.ranges.dangerTiles.map(pointKey))} showDangerZone={showDangerZone || Boolean(view.inspectedEnemyId)}
        selectable={view.intent === 'water-quench' ? view.waterQuenchTiles : view.intent === 'douse' ? view.douseTiles : view.intent === 'tactic' ? new Set(view.tacticTiles.map(pointKey)) : new Set()} />
      <div className="tile-overlay" data-testid={cols === 9 ? 'battle-board-9x7' : 'battle-board-7x5'} role="group" aria-label="战术地块" style={{ gridTemplateColumns: `repeat(${cols}, 1fr)`, gridTemplateRows: `repeat(${rows}, 1fr)` }}>
        {battle.tiles.map((tile) => {
          const key = pointKey(tile);
          const unit = battle.units.find((item) => item.x === tile.x && item.y === tile.y && (!isV3Ruleset(state.ruleset) || item.troops > 0 && !item.eliminated));
          const canMove = reachable.has(key) && !unit;
          const isGate = tile.terrain === 'gate';
          const gate = battle.gates?.find((item) => item.x === tile.x && item.y === tile.y);
          const description = `${tile.x + 1}列 ${tile.y + 1}行，${terrainLabel[tile.terrain]}${unit ? `，${unitName(state, unit)}` : ''}${reachable.has(key) ? '，可达' : ''}`;
          const fireMode = isV3Ruleset(state.ruleset) && view.intent === 'tactic' && view.tacticId === 'tactic-fire';
          const tacticMode = view.intent === 'tactic' && !fireMode;
          const waterMode = view.intent === 'water-quench';
          const douseMode = view.intent === 'douse';
          const selecting = fireMode || tacticMode || waterMode || douseMode;
          const preview = fireMode ? playerPreview(session, { type: 'battleUseTactic', unitId: actorId, tacticId: 'tactic-fire', targetPoint: { x: tile.x, y: tile.y } }) : tacticMode && unit ? playerPreview(session, { type: 'battleUseTactic', unitId: actorId, tacticId: view.tacticId, targetUnitId: unit.id }) : waterMode ? playerPreview(session, { type: 'battleQuenchWater', unitId: actorId, x: tile.x, y: tile.y }) : douseMode ? playerPreview(session, { type: 'battleDouseFire', unitId: actorId, x: tile.x, y: tile.y }) : null;
          const warehouseRisk = isV3Ruleset(state.ruleset) && tile.hasWarehouse && (tile.burnState === 'burning' || windFire.spreadCandidates.some((item) => item.targetTileId === `${tile.x},${tile.y}`));
          return <button type="button" key={key} onMouseEnter={() => setTerrainPoint({ x: tile.x, y: tile.y })} onFocus={() => setTerrainPoint({ x: tile.x, y: tile.y })} data-testid={`tile-btn-${key}`} data-reachable={reachable.has(key)} data-terrain={tile.terrain} data-fuel={tile.fuel ?? 0} data-effective-fuel={(tile.wetThrough !== null && tile.wetThrough !== undefined && tile.wetThrough >= battle.round) || tile.burnState === 'charred' || tile.spent ? 0 : (tile.fuel ?? 0)} data-state={tile.wetThrough !== null && tile.wetThrough !== undefined && tile.wetThrough >= battle.round ? 'wet' : tile.burnState ?? 'dry'} data-ttl={tile.burnState === 'burning' ? tile.ttl ?? 0 : undefined} data-spent={String(Boolean(tile.spent))} data-fire-preview={windFire.spreadCandidates.some((item) => item.targetTileId === `${tile.x},${tile.y}`)}
            style={{ gridRow: tile.y + 1, gridColumn: tile.x + 1 }} aria-label={description} title={description}
            disabled={blocked || ai || (selecting ? !preview?.valid && !tacticMode : !canMove && !unit && !isGate)} onClick={() => {
              if (selecting && preview?.valid) {
                const command: Command = fireMode ? { type: 'battleUseTactic', unitId: actorId, tacticId: 'tactic-fire', targetPoint: { x: tile.x, y: tile.y } } : tacticMode && unit ? { type: 'battleUseTactic', unitId: actorId, tacticId: view.tacticId, targetUnitId: unit.id } : waterMode ? { type: 'battleQuenchWater', unitId: actorId, x: tile.x, y: tile.y } : { type: 'battleDouseFire', unitId: actorId, x: tile.x, y: tile.y };
                runTileCommand(command, tile); return;
              }
              if (unit && unit.factionId !== battle.activeFactionId) { view.chooseUnit(unit.id); return; }
              if (isGate && actorId && actor?.factionId === battle.defenderFactionId && canMove) { runTileCommand({ type: 'battleMove', unitId: actorId, x: tile.x, y: tile.y }, tile); return; }
              if (isGate) {
                const gateId = `gate:${tile.x},${tile.y}`;
                const attack: Command = { type: 'battleAttack', attackerUnitId: actorId, defenderUnitId: gateId };
                view.setTarget(gateId);
                view.setIntent('attack');
                if (playerPreview(session, attack).valid) runTileCommand(attack, tile);
              }
              else if (canMove) runTileCommand({ type: 'battleMove', unitId: actorId, x: tile.x, y: tile.y }, tile);
              else if (unit) view.chooseUnit(unit.id);
            }}>{isGate && gate && gate.gateHp > 0 && <span className="tile-caption" data-testid={`battle-gate-hp-${tile.x}-${tile.y}`}>门 {gate.gateHp}</span>}{warehouseRisk && <span className="warehouse-risk-badge" data-testid={`warehouse-risk-${tile.x}-${tile.y}`}>粮仓险</span>}</button>;
        })}
      </div>
      {pendingTile && <div className="battle-tile-confirm" data-testid="battle-tile-confirm" role="group" aria-label="确认战棋选格"><strong>({pendingTile.x},{pendingTile.y}) · {pendingTile.summary}</strong><button className="primary" onClick={() => { onCommand(pendingTile.command); setPendingTile(null); view.setIntent('attack'); }}>确认（{pendingTile.x},{pendingTile.y}）</button><button onClick={() => setPendingTile(null)}>取消</button></div>}
      {feedback && <div key={feedback.key} className="combat-feedback" data-speed={feedback.speed} data-success={feedback.success} style={{
        '--impact-ms': feedback.speed === '1x' ? '660ms' : feedback.speed === '2x' ? '330ms' : '0ms',
        '--cols': cols,
        '--rows': rows,
      } as CSSProperties}>
        {feedback.tactic && feedback.success && feedback.speed !== 'skip' && <svg className="tactic-ray" viewBox={`0 0 ${cols} ${rows}`} preserveAspectRatio="none" aria-hidden="true">
          <line x1={feedback.from.x + .5} y1={feedback.from.y + .5} x2={feedback.to.x + .5} y2={feedback.to.y + .5} vectorEffect="non-scaling-stroke" /></svg>}
        <div className="impact-tile" style={{ left: `${feedback.to.x * 100 / cols}%`, top: `${feedback.to.y * 100 / rows}%` }}><span role="status" data-testid="battle-feedback">{feedback.text}</span></div>
      </div>}
      {feedback && !feedback.tactic && <section key={`melee-${feedback.key}`} className="melee-stage" data-testid="melee-stage" data-event-id={feedback.key} data-phase={feedback.speed === 'skip' ? 'settled' : 'impact'}>
        {state.ruleset === 'v3-p2' && activeFormation(battle, feedback.attackerFactionId) && <span className="melee-formation" data-testid="melee-formation">{formationLabel[activeFormation(battle, feedback.attackerFactionId)!]}·{formationPosture[activeFormation(battle, feedback.attackerFactionId)!]}</span>}
        <div className="melee-side" data-testid="melee-queue-attacker">{state.officers.find(({ id }) => id === feedback.attackerOfficerId) && <OfficerPortrait officer={state.officers.find(({ id }) => id === feedback.attackerOfficerId)!} size={52} eager />}<span className="melee-soldiers" style={{ color: feedback.attackerFactionColor }}>⚑ ▰ ▰ ▰</span><span>{feedback.attackerName} · {feedback.attackerTroops}兵</span><small data-testid={`melee-unit-${feedback.attackerUnitId}`}>{troopLabel[feedback.attackerTroopType as keyof typeof troopLabel] ?? feedback.attackerTroopType}</small></div>
        <strong className="melee-impact" aria-label="交锋">⚔<span>{feedback.damage ? `−${feedback.damage} 兵` : '避开'}{feedback.moraleDelta ? ` · 士气 ${feedback.moraleDelta > 0 ? '+' : ''}${feedback.moraleDelta}` : ''}</span></strong>
        <div className="melee-side" data-testid="melee-queue-defender">{feedback.isGateTarget ? <b className="melee-gate">城门</b> : state.officers.find(({ id }) => id === feedback.defenderOfficerId) && <OfficerPortrait officer={state.officers.find(({ id }) => id === feedback.defenderOfficerId)!} size={52} eager />}<span className="melee-soldiers" style={{ color: feedback.defenderFactionColor }}>⚑ ▰ ▰ ▰</span><span>{feedback.defenderName} · {feedback.defenderAfterTroops}兵</span><small data-testid={`melee-unit-${feedback.defenderUnitId}`}>{feedback.isGateTarget ? '城门' : (troopLabel[feedback.defenderTroopType as keyof typeof troopLabel] ?? feedback.defenderTroopType)}</small></div>
        <button type="button" data-testid="skip-fx" onClick={(event) => { event.currentTarget.closest('.melee-stage')?.setAttribute('data-phase', 'settled'); }}>略过演出</button>
      </section>}
    </div>
    {terrainNote && <div className="tile-terrain-bar" data-testid="battle-tile-terrain-bar">{terrainNote}</div>}
    <div className="stage-key" aria-label="地形与可达标记">{Object.entries(terrainLabel).map(([kind, label]) => <span key={kind}><i className={`terrain ${kind}`} aria-hidden="true" />{label}</span>)}<span><i className="reach" aria-hidden="true" />可达</span></div>
  </>;
}

export function BattlePanel({ session, view, onCommand, onAi }: {
  session: Session; view: BattleView; onCommand: (cmd: Command) => void; onAi: (scope: AiScope) => void;
}) {
  const { state } = session;
  const { battle, blocked, ai, actorId, targetId, intent, commands, movePreview } = view;
  const wind = previewWindAndFire(state);
  const modernized = state.ruleMode === 'modernized';
  const analysis = playerPreview(session, intent === 'tactic' ? view.tactic : view.attack);
  const selectedTactic = view.tactics.find(({ id }) => id === view.tacticId);
  const actingUnit = battle.units.find(({ id, factionId }) => id === actorId && factionId === battle.activeFactionId)
    ?? battle.units.find(({ factionId, troops }) => factionId === battle.activeFactionId && troops > 0);
  const actingType = state.officers.find(({ id }) => id === actingUnit?.officerId)?.troopType ?? 'guard';
  const formationId = activeFormation(battle, battle.activeFactionId, battle.commanderIds?.[battle.activeFactionId]);
  const formationInvalid = battle.units.filter((unit) => unit.factionId === battle.activeFactionId && unit.officerId && unit.troops > 0).length < 2
    || !battle.units.some((unit) => unit.factionId === battle.activeFactionId && unit.officerId === battle.commanderIds?.[battle.activeFactionId] && unit.troops > 0);
  return <>
    <div className="panel-heading"><div><span className="eyebrow">部队与指令</span><h2>{battleLabel[battle.type]}指挥</h2></div><span className="tag">{ai ? '电脑回合' : '手动回合'}</span></div>
    <div className="unit-list" aria-label="战场部队">
      {battle.units.filter((unit) => !isV3Ruleset(state.ruleset) || unit.troops > 0 && !unit.eliminated).map((unit) => {
        const officer = state.officers.find(({ id }) => id === unit.officerId);
        return <button key={unit.id} data-testid={`unit-btn-${unit.id}`} data-selected={actorId === unit.id ? 'actor' : targetId === unit.id ? 'target' : 'false'}
          disabled={blocked || ai} onClick={() => view.chooseUnit(unit.id)}>
          {officer && <OfficerPortrait officer={officer} size={28} eager />}<strong>{unitName(state, unit)}</strong>
          <span className="status">{troopLabel[officer?.troopType ?? 'guard']}</span><span>{unit.troops} 兵 · {unit.stamina} 体力 · {unit.acted ? '已行动' : '待行动'}</span>
          {isV3Ruleset(state.ruleset) && <span className={(unit.weaponDurability ?? 0) === 0 ? 'status warning' : 'status'}>{officer?.troopType === 'archer' ? '矢' : '械'} {unit.weaponDurability ?? 0}/{unit.maxDurability ?? 0}{(unit.weaponDurability ?? 0) === 0 ? ' 告罄' : ''}</span>}
          {isV3Ruleset(state.ruleset) && <span className="status">药 ×{unit.healingItems ?? 0}</span>}
          <span data-testid={`unit-troops-${unit.id}`} className="unit-meter troops" aria-label={`兵力 ${unit.troops}`}><i style={{ width: `${Math.min(100, unit.troops / Math.max(1, unit.initialTroops ?? unit.troops) * 100)}%` }} /></span>
          <span data-testid={`unit-morale-${unit.id}`} className="unit-meter morale" aria-label={`士气 ${unit.morale ?? 80}`}><i style={{ width: `${unit.morale ?? 80}%` }} /></span>
          {unit.statusEffects.map((effect) => <span className={`status ${effect.kind}`} data-testid={`status-${unit.id}-${effect.kind}`} key={effect.kind}>{statusLabel[effect.kind]} · {effect.remainingRounds} 轮</span>)}
        </button>;
      })}
      {battle.units.filter((unit) => unit.troops <= 0 || unit.eliminated).map((unit) => <span className="unit-defeated" key={`defeated-${unit.id}`}>{unitName(state, unit)} · {unit.fate === 'captured' ? '已俘虏' : unit.fate === 'dead' ? '已阵亡' : '已溃退'}</span>)}
    </div>
    {state.ruleset === 'v3-p2' && <section className="battle-formations" aria-label="阵型指挥">
      {formationInvalid ? <strong>阵型未激活（需≥2支有将活队且主将健在）</strong> : <><strong>{formationId ? `当前阵型：${formationLabel[formationId]}·${formationPosture[formationId]}` : ''}</strong><div>{(['fish', 'arrow', 'snake', 'crane', 'round'] as const).map((formation) => {
        const command: Command = { type: 'battleChangeFormation', formation: formation as FormationId };
        const preview = playerPreview(session, command);
        return <button type="button" key={formation} data-testid={`formation-${formation}`} aria-pressed={formationId === formation} disabled={blocked || ai || formationInvalid || !preview.valid} title={preview.valid ? formationLabel[formation] : preview.reason === 'formation change unavailable' ? '需要两支有将活队、主将未行动且体力不少于 12。' : preview.reason} onClick={() => onCommand(command)}>{formationLabel[formation]}</button>;
      })}</div></>}
    </section>}
    {actingUnit && <p className="tactic-description" data-testid="battle-troop-trait">{troopLabel[actingType]} · {troopTraits[actingType]}</p>}
    <AiControls session={session} onAi={onAi} />
    <fieldset className="command-fields battle-fields" disabled={blocked || ai} aria-label="战术命令参数">
      <SelectField id="battle-input-target" label="目标部队或城门" value={targetId} change={view.setTarget}>
        {battle.units.filter((unit) => unit.troops > 0 && !unit.eliminated).map((unit) => <option key={unit.id} value={unit.id}>{unitName(state, unit)}</option>)}
        {battle.gates?.filter(({ gateHp }) => gateHp > 0).map((gate) => <option key={`gate:${gate.x},${gate.y}`} value={`gate:${gate.x},${gate.y}`}>城门 {gate.x + 1}列·{gate.y + 1}行 · 耐久 {gate.gateHp}</option>)}
      </SelectField>
      <SelectField id="battle-input-tactic" label="计谋" value={view.tacticId} change={(id) => { view.setTactic(id); view.setIntent('tactic'); }}>
        {view.tactics.map((item) => <option key={item.id} value={item.id}>{item.name} · 距{item.range}格／耗{item.staminaCost}体力{view.officer?.tacticIds.includes(item.id) ? '' : '（未习得）'}</option>)}
      </SelectField>
    </fieldset>
    {isV3Ruleset(state.ruleset) && <button type="button" data-testid="battle-action-item" disabled={blocked || ai || !actingUnit || !(actingUnit.healingItems ?? 0) || !playerPreview(session, { type: 'battleUseItem', unitId: actorId, itemKind: 'medicine' }).valid} onClick={() => onCommand({ type: 'battleUseItem', unitId: actorId, itemKind: 'medicine' })}>敷药回兵 · 余 {actingUnit?.healingItems ?? 0}</button>}
    {isV3Ruleset(state.ruleset) && <section className="battle-fe-forecast" data-testid="battle-fe-forecast">
      <div className="actions two">
        <button data-testid="battle-preview-attack" aria-pressed={intent !== 'tactic'} disabled={blocked || ai} onClick={() => view.setIntent('attack')}>攻击预览</button>
        <button data-testid="battle-preview-tactic" aria-pressed={intent === 'tactic'} disabled={blocked || ai} onClick={() => view.setIntent('tactic')}>计谋预览</button>
      </div>
      <div data-testid="battle-preview-box" className="battle-preview-unified">
      {intent === 'tactic' ? <>
        <div data-testid="battle-preview-bounds">计谋影响范围：{view.tacticTiles.length} 格 · 伤害范围：{analysis.damageBounds ? `${analysis.damageBounds.min}–${analysis.damageBounds.max}` : '暂无'}</div>
        <div data-testid="battle-preview-probability">成功概率：{analysis.successProbability !== undefined ? percentage(analysis.successProbability) : '暂无'}</div>
      </> : (() => {
        const forecast = previewAttackForecast(state, actorId, targetId);
        if (!forecast.valid) return <span>请选择可攻击目标</span>;
        const notes = forecast.terrainNotes ?? [];
        const allies = forecast.chainAllies ?? [];
        const allyNames = allies.map((id) => {
          const unit = battle.units.find((item) => item.id === id);
          return state.officers.find((item) => item.id === unit?.officerId)?.name ?? id;
        });
        const relation = forecast.matchup ?? 'neutral';
        const symbol = relation === 'advantage' ? '▲' : relation === 'disadvantage' ? '▼' : '◆';
        return <>
          <strong className={`matchup-badge ${relation}`}>{symbol} {forecast.matchupLabel}</strong>
          <span>我方伤害 {forecast.minDamage}–{forecast.maxDamage}</span>
          <span>{forecast.canCounter ? `敌方反击 ${forecast.counterMin}–${forecast.counterMax}` : '无法反击'}</span>
          {notes.length > 0 && <span>地形：{notes.join(' · ')}</span>}
          <span>连携合击：{allyNames.length ? `${allyNames.join('、')} +${allyNames.length * 12}%` : '无'}</span>
          <span>军械 {forecast.attackerDurability}/{forecast.attackerMaxDurability}</span>
          {forecast.attackerStarving && <span>攻方断粮 · 攻防惩罚</span>}
          {forecast.defenderStarving && <span>守方断粮 · 攻防惩罚</span>}
          {forecast.gateSplash && forecast.gateSplash > 0 && <span>破门溅射 -{forecast.gateSplash}</span>}
          <div data-testid="battle-preview-bounds">伤害范围：{forecast.minDamage}–{forecast.maxDamage}</div>
          <div data-testid="battle-preview-probability">成功概率：普击无额外判定</div>
        </>;
      })()}
      </div>
    </section>}
    {selectedTactic && <p className="tactic-description" data-testid="battle-tactic-description">
      {tacticEffect[selectedTactic.id as keyof typeof tacticEffect] ?? '请依目标与施放条件使用。'}。需习得且本轮未行动，目标为{selectedTactic.category === 'control' ? '敌军' : '己方'}，距 {selectedTactic.range} 格以内；消耗 {selectedTactic.staminaCost} 体力，持续 {selectedTactic.id === 'tactic-ambush' ? '1 轮' : '2 轮'}。
    </p>}
    <div className="actions two">
      <span className="action-wrap"><button data-testid="battle-mode-move" aria-pressed={intent === 'move'} disabled={!movePreview.valid} title={movePreview.valid ? undefined : '当前部队不能移动。'} onClick={() => view.setIntent(intent === 'move' ? 'attack' : 'move')}>移动选点</button></span>
      {commands.map((item) => <CommandButton key={item.id} {...item} run={() => {
        onCommand(item.command);
        if (item.command.type === 'cancel' || item.command.type === 'battleEndTurn') view.reset();
        else view.setIntent(item.command.type === 'battleUseTactic' ? 'tactic' : 'attack');
      }} />)}
    </div>
    {isV3Ruleset(state.ruleset) && <section className="battle-wind-actions" aria-label="风火命令">
      <div className="actions four">{([['n', '北'], ['e', '东'], ['s', '南'], ['w', '西']] as const).map(([direction, label]) => { const command = { type: 'battleBorrowWind', unitId: actorId, direction } as const; const preview = playerPreview(session, command); return <button key={direction} data-testid={direction === 'e' ? 'action-wind' : `action-wind-${direction}`} disabled={blocked || ai || !preview.valid} title={preview.reason ?? `借风向${label}`} onClick={() => onCommand(command)}>借风向{label}</button>; })}</div>
      <div className="actions two"><button data-testid="action-water-quench" aria-pressed={intent === 'water-quench'} disabled={blocked || ai || view.waterQuenchTiles.size === 0} title={view.waterQuenchTiles.size ? '选择合法格施放水计' : playerPreview(session, { type: 'battleQuenchWater', unitId: actorId, x: 0, y: 0 }).reason} onClick={() => view.setIntent(intent === 'water-quench' ? 'attack' : 'water-quench')}>水计灭火</button><button data-testid="action-douse" aria-pressed={intent === 'douse'} disabled={blocked || ai || view.douseTiles.size === 0} title={view.douseTiles.size ? '选择自身或邻近活火格' : playerPreview(session, { type: 'battleDouseFire', unitId: actorId, x: 0, y: 0 }).reason} onClick={() => view.setIntent(intent === 'douse' ? 'attack' : 'douse')}>扑灭邻火</button></div>
    </section>}
    {!isV3Ruleset(state.ruleset) && modernized && <section className="battle-preview" data-testid="battle-preview-box" aria-label="战术预览">
      <div className="actions two">
        <button data-testid="battle-preview-attack" aria-pressed={intent !== 'tactic'} disabled={blocked || ai} onClick={() => view.setIntent('attack')}>攻击预览</button>
        <button data-testid="battle-preview-tactic" aria-pressed={intent === 'tactic'} disabled={blocked || ai} onClick={() => view.setIntent('tactic')}>计谋预览</button>
      </div>
      <div data-testid="battle-preview-bounds">伤害范围：{analysis.damageBounds ? `${analysis.damageBounds.min}–${analysis.damageBounds.max}` : '暂无'}</div>
      <div data-testid="battle-preview-probability">成功概率：{analysis.successProbability !== undefined ? percentage(analysis.successProbability) : '暂无'}</div>
    </section>}
    <PreviewReason issues={[{ label: '移动', preview: movePreview }, ...commands]} hint={intent === 'move' ? '请选择虚线描边的可达地块。' : intent === 'water-quench' ? '请选择青色虚线地块施放水计。' : intent === 'douse' ? '请选择碧绿虚线地块扑火。' : intent === 'tactic' && view.tacticId === 'tactic-fire' ? '请选择琥珀红虚线地块施放火计。' : '点虚线地块移动，或选取目标后攻击、施计。'} />
  </>;
}
