import type { ReactNode } from 'react';
import { useState } from 'react';
import { computeReachableTiles } from '@bawang-dalu/core-sim';
import type { Command, CommandPreview } from '@bawang-dalu/core-sim';
import { canRunAi, type Session } from './controller.js';
import { AiControls, type AiScope, CommandButton, playerPreview, PreviewReason, SelectField } from './controls.js';
import { GameCanvas, pointKey, unitName } from './GameCanvas.js';
import { battleLabel, percentage, statusLabel, tacticEffect, terrainLabel, troopLabel } from './labels.js';
import { OfficerPortrait } from './assets/OfficerPortrait.js';

export function useBattleView(session: Session) {
  const { state } = session;
  const battle = state.battle!;
  const [actorChoice, setActor] = useState('');
  const [targetChoice, setTarget] = useState('');
  const [tacticChoice, setTactic] = useState('');
  const [intent, setIntent] = useState<'move' | 'attack' | 'tactic'>('attack');
  const blocked = Boolean(battle.pendingDuel || session.ending);
  const ai = canRunAi(session);
  const own = battle.units.filter((unit) => unit.factionId === battle.activeFactionId && unit.troops > 0);
  const actor = own.find((unit) => unit.id === actorChoice) ?? own.find((unit) => !unit.acted) ?? own[0];
  const target = battle.units.find((unit) => unit.id === targetChoice) ?? battle.units.find((unit) => unit.factionId !== battle.activeFactionId);
  const actorId = actor?.id ?? '';
  const targetId = target?.id ?? '';
  const officer = state.officers.find((item) => item.id === actor?.officerId);
  const tactics = state.tactics;
  const learned = tactics.filter((item) => officer?.tacticIds.includes(item.id));
  const tacticId = tactics.find((item) => item.id === tacticChoice)?.id ?? learned[0]?.id ?? tactics[0]?.id ?? '';
  const moveCandidate = { type: 'battleMove', unitId: actorId, x: -1, y: -1 } as const;
  const points = !ai && !blocked && actor && !actor.acted ? computeReachableTiles(state, actor.id) : [];
  const reachable = new Set(points.map(pointKey));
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
    if (own.some((unit) => unit.id === unitId)) setActor(unitId);
    else setTarget(unitId);
    if (intent === 'move') setIntent('attack');
  }
  function reset() { setActor(''); setTarget(''); setTactic(''); setIntent('attack'); }
  return { battle, blocked, ai, actorId, targetId, tacticId, intent, tactics, officer, reachable, movePreview, attack, tactic,
    commands, setTarget, setTactic, setIntent, chooseUnit, reset };
}

type BattleView = ReturnType<typeof useBattleView>;
export function BattleStage({ session, view, onCommand, speed }: { session: Session; view: BattleView; onCommand: (cmd: Command) => void; speed: ReactNode }) {
  const { state } = session;
  const { battle, blocked, ai, reachable, actorId, targetId, intent } = view;
  return <>
    <div className="stage-heading"><div><span className="eyebrow">战术地图</span><h2>{state.cities.find(({ id }) => id === battle.targetCityId)?.name} · {battleLabel[battle.type]}</h2></div>
      <div className="stage-tools"><span className="tag" data-testid="battle-round">第 {battle.round} / {battle.turnLimit} 轮</span>{speed}</div></div>
    {battle.type === 'siege' && <div className="gate" data-testid="battle-gate-hp" data-hp={battle.gateDefense}>
      <span>城门耐久 {battle.gateDefense}</span><progress aria-label="城门耐久" value={battle.gateDefense} max={state.cities.find(({ id }) => id === battle.targetCityId)?.defense || 1} />
    </div>}
    <div className="map-art tactical-art">
      <GameCanvas state={state} reachable={reachable} actor={actorId} target={targetId} />
      <div className="tile-overlay" role="group" aria-label="战术地块">
        {battle.tiles.map((tile) => {
          const key = pointKey(tile);
          const unit = battle.units.find((item) => item.x === tile.x && item.y === tile.y);
          const canMove = intent === 'move' && reachable.has(key);
          const description = `${tile.x + 1}列 ${tile.y + 1}行，${terrainLabel[tile.terrain]}${unit ? `，${unitName(state, unit)}` : ''}${reachable.has(key) ? '，可达' : ''}`;
          return <button type="button" key={key} data-testid={`tile-btn-${key}`} data-reachable={reachable.has(key)} data-terrain={tile.terrain}
            style={{ gridRow: tile.y + 1, gridColumn: tile.x + 1 }} aria-label={description} title={description}
            disabled={blocked || ai || (!canMove && !unit)} onClick={() => {
              if (canMove) { onCommand({ type: 'battleMove', unitId: actorId, x: tile.x, y: tile.y }); view.setIntent('attack'); }
              else if (unit) view.chooseUnit(unit.id);
            }} />;
        })}
      </div>
    </div>
    <div className="stage-key" aria-label="地形与可达标记">{Object.entries(terrainLabel).map(([kind, label]) => <span key={kind}><i className={`terrain ${kind}`} aria-hidden="true" />{label}</span>)}<span><i className="reach" aria-hidden="true" />可达</span></div>
  </>;
}

export function BattlePanel({ session, view, onCommand, onAi }: {
  session: Session; view: BattleView; onCommand: (cmd: Command) => void; onAi: (scope: AiScope) => void;
}) {
  const { state } = session;
  const { battle, blocked, ai, actorId, targetId, intent, commands, movePreview } = view;
  const modernized = state.ruleMode === 'modernized';
  const analysis = playerPreview(session, intent === 'tactic' ? view.tactic : view.attack);
  const selectedTactic = view.tactics.find(({ id }) => id === view.tacticId);
  return <>
    <div className="panel-heading"><div><span className="eyebrow">部队与指令</span><h2>{battleLabel[battle.type]}指挥</h2></div><span className="tag">{ai ? '电脑回合' : '手动回合'}</span></div>
    <div className="unit-list" aria-label="战场部队">
      {battle.units.map((unit) => {
        const officer = state.officers.find(({ id }) => id === unit.officerId);
        return <button key={unit.id} data-testid={`unit-btn-${unit.id}`} data-selected={actorId === unit.id ? 'actor' : targetId === unit.id ? 'target' : 'false'}
          disabled={blocked || ai} onClick={() => view.chooseUnit(unit.id)}>
          {officer && <OfficerPortrait officer={officer} size={28} />}<strong>{unitName(state, unit)}</strong>
          <span className="status">{troopLabel[officer?.troopType ?? 'guard']}</span><span>{unit.troops} 兵 · {unit.stamina} 体力 · {unit.acted ? '已行动' : '待行动'}</span>
          {unit.statusEffects.map((effect) => <span className={`status ${effect.kind}`} data-testid={`status-${unit.id}-${effect.kind}`} key={effect.kind}>{statusLabel[effect.kind]} · {effect.remainingRounds} 轮</span>)}
        </button>;
      })}
    </div>
    <AiControls session={session} onAi={onAi} />
    <fieldset className="command-fields" disabled={blocked || ai} aria-label="战术命令参数">
      <SelectField id="battle-input-target" label="目标部队" value={targetId} change={view.setTarget}>{battle.units.map((unit) => <option key={unit.id} value={unit.id}>{unitName(state, unit)}</option>)}</SelectField>
      <SelectField id="battle-input-tactic" label="计谋" value={view.tacticId} change={(id) => { view.setTactic(id); view.setIntent('tactic'); }}>
        {view.tactics.map((item) => <option key={item.id} value={item.id}>{item.name} · 距{item.range}格／耗{item.staminaCost}体力{view.officer?.tacticIds.includes(item.id) ? '' : '（未习得）'}</option>)}
      </SelectField>
    </fieldset>
    {selectedTactic && <p className="tactic-description" data-testid="battle-tactic-description">{tacticEffect[selectedTactic.id as keyof typeof tacticEffect] ?? '请依目标与施放条件使用。'}</p>}
    <div className="actions two">
      <span className="action-wrap"><button data-testid="battle-mode-move" aria-pressed={intent === 'move'} disabled={!movePreview.valid} title={movePreview.valid ? undefined : '当前部队不能移动。'} onClick={() => view.setIntent(intent === 'move' ? 'attack' : 'move')}>移动选点</button></span>
      {commands.map((item) => <CommandButton key={item.id} {...item} run={() => {
        onCommand(item.command);
        if (item.command.type === 'cancel' || item.command.type === 'battleEndTurn') view.reset();
        else view.setIntent(item.command.type === 'battleUseTactic' ? 'tactic' : 'attack');
      }} />)}
    </div>
    {modernized && <section className="battle-preview" data-testid="battle-preview-box" aria-label="战术预览">
      <div className="actions two">
        <button data-testid="battle-preview-attack" aria-pressed={intent !== 'tactic'} disabled={blocked || ai} onClick={() => view.setIntent('attack')}>攻击预览</button>
        <button data-testid="battle-preview-tactic" aria-pressed={intent === 'tactic'} disabled={blocked || ai} onClick={() => view.setIntent('tactic')}>计谋预览</button>
      </div>
      <div data-testid="battle-preview-bounds">伤害范围：{analysis.damageBounds ? `${analysis.damageBounds.min}–${analysis.damageBounds.max}` : '暂无'}</div>
      <div data-testid="battle-preview-probability">成功概率：{analysis.successProbability !== undefined ? percentage(analysis.successProbability) : '暂无'}</div>
    </section>}
    <PreviewReason issues={[{ label: '移动', preview: movePreview }, ...commands]} hint={intent === 'move' ? '请选择虚线描边的可达地块。' : '选择行动部队和目标，再执行命令。'} />
  </>;
}
