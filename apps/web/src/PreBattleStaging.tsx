import { useEffect, useMemo, useRef, useState } from 'react';
import type { Command, Officer, PreBattlePreparation, State, TroopType } from '@bawang-dalu/core-sim';
import type { Session } from './controller.js';
import { OfficerPortrait } from './assets/OfficerPortrait.js';

const troopNames: Record<TroopType, string> = { mobile: '骑兵', guard: '步兵', archer: '弓兵', naval: '水军' };
const activeSlots = [['front', '前锋'], ['main', '主阵'], ['rear', '后军']] as const;
const defenseSlots = [['gate', '城门'], ['inner', '内城'], ['flank', '侧翼']] as const;

export function PreBattleStaging({ session, onCommand, minimized = false, onMinimize = () => undefined, onResume = () => undefined }: { session: Session; onCommand: (command: Command) => void; minimized?: boolean; onMinimize?: () => void; onResume?: () => void }) {
  const state = session.state;
  const prep = state.prebattle;
  const playerId = state.factions.find((faction) => faction.player)?.id;
  if (state.phase !== 'prebattle' || !prep || prep.controllingFactionId !== playerId) return null;
  return <StagingInner state={state} prep={prep} onCommand={onCommand} minimized={minimized} onMinimize={onMinimize} onResume={onResume} />;
}

function StagingInner({ state, prep, onCommand, minimized, onMinimize, onResume }: { state: State; prep: PreBattlePreparation; onCommand: (command: Command) => void; minimized: boolean; onMinimize: () => void; onResume: () => void }) {
  const pendingId = `${prep.mode}:${prep.sourceCityId}:${prep.targetCityId}:${prep.waveIndex}:${prep.attackerFactionId}`;
  const [selected, setSelected] = useState(prep.selectedOfficerIds.slice(0, 5));
  const [commander, setCommander] = useState(prep.commanderId ?? prep.selectedOfficerIds[0] ?? '');
  const [allocations, setAllocations] = useState<Record<string, number>>({ ...prep.troopAllocations });
  const [troopTypes, setTroopTypes] = useState<Record<string, TroopType>>({ ...prep.troopTypes });
  const [gold, setGold] = useState(prep.carriedGold);
  const [food, setFood] = useState(prep.supplyFood);
  const [positions, setPositions] = useState(prep.positions);
  const [limitError, setLimitError] = useState(false);
  const [surrenderConfirm, setSurrenderConfirm] = useState(false);
  const [retreatConfirm, setRetreatConfirm] = useState(false);
  const [retreatTarget, setRetreatTarget] = useState(prep.retreatCandidates[0] ?? '');
  const [stateMode, setStateMode] = useState<'editing' | 'decision' | 'pending' | 'rejected'>('editing');
  const decisionRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const commandRef = useRef(onCommand);
  const minimizeRef = useRef(onMinimize);
  commandRef.current = onCommand;
  minimizeRef.current = onMinimize;
  const source = state.cities.find((city) => city.id === prep.sourceCityId);
  const target = state.cities.find((city) => city.id === prep.targetCityId);
  const city = prep.mode === 'active' ? source : target;
  useEffect(() => { setStateMode('editing'); setSurrenderConfirm(false); setRetreatConfirm(false); }, [pendingId]);
  useEffect(() => { setStateMode('editing'); }, [state.step, state.events.length]);
  useEffect(() => {
    setSelected(prep.selectedOfficerIds.slice(0, 5)); setCommander(prep.commanderId ?? prep.selectedOfficerIds[0] ?? '');
    setAllocations({ ...prep.troopAllocations }); setTroopTypes({ ...prep.troopTypes }); setGold(prep.carriedGold);
    setFood(prep.supplyFood); setPositions(prep.positions);
  }, [pendingId, prep.selectedOfficerIds, prep.commanderId, prep.troopAllocations, prep.troopTypes, prep.carriedGold, prep.supplyFood, prep.positions]);
  const officers = useMemo(() => state.officers.filter((officer) => city?.stationedOfficers.includes(officer.id) && !(prep.mode === 'wave' && prep.excludedOfficerIds?.includes(officer.id))), [state.officers, city?.stationedOfficers, prep.mode, prep.excludedOfficerIds]);
  const selectedOfficers = selected.map((id) => state.officers.find((officer) => officer.id === id)).filter((officer): officer is Officer => Boolean(officer));
  const slots = prep.mode === 'active' ? activeSlots : defenseSlots;
  const title = prep.mode === 'active' ? '出征准备' : prep.mode === 'wave' ? `第 ${prep.waveIndex} 波防守` : '遇袭 · 请决策';
  const sendUpdate = (next: Partial<Parameters<typeof update>[0]> = {}) => {
    const payload = { selectedOfficerIds: selected, ...(commander || selected[0] ? { commanderId: commander || selected[0] } : {}), troopAllocations: allocations, troopTypes, carriedGold: gold, supplyFood: food, positions, ...next };
    onCommand({ type: 'updatePrebattle', ...payload });
  };
  function update(next: { selectedOfficerIds?: string[]; commanderId?: string; troopAllocations?: Record<string, number>; troopTypes?: Record<string, TroopType>; carriedGold?: number; supplyFood?: number; positions?: PreBattlePreparation['positions'] }) { return next; }
  const toggleOfficer = (id: string) => {
    if (selected.includes(id)) {
      const next = selected.filter((item) => item !== id); const nextCommander = commander === id ? next[0] ?? '' : commander;
      setSelected(next); setCommander(nextCommander); setLimitError(false); sendUpdate({ selectedOfficerIds: next, commanderId: nextCommander }); return;
    }
    if (selected.length >= 5) { setLimitError(true); return; }
    const next = [...selected, id]; setSelected(next); setLimitError(false); sendUpdate({ selectedOfficerIds: next, commanderId: commander || id });
  };
  const selectCommanderOnly = () => {
    const nextCommander = selected.includes(commander) ? commander : selected[0] ?? officers[0]?.id ?? '';
    const next = nextCommander ? [nextCommander] : [];
    setSelected(next); setCommander(nextCommander); setLimitError(false);
    sendUpdate({ selectedOfficerIds: next, commanderId: nextCommander });
  };
  const selectTopFive = () => {
    const next = officers.slice(0, 5).map((officer) => officer.id);
    const nextCommander = next.includes(commander) ? commander : next[0] ?? '';
    setSelected(next); setCommander(nextCommander); setLimitError(false);
    sendUpdate({ selectedOfficerIds: next, commanderId: nextCommander });
  };
  const moveOfficer = (id: string, direction: -1 | 1) => {
    const index = selected.indexOf(id); const nextIndex = Math.max(0, Math.min(selected.length - 1, index + direction));
    if (index < 0 || index === nextIndex) return;
    const next = selected.slice(); [next[index], next[nextIndex]] = [next[nextIndex]!, next[index]!]; setSelected(next); sendUpdate({ selectedOfficerIds: next });
  };
  const setPosition = (slot: (typeof slots)[number][0], id: string) => {
    const next = { ...positions, [id]: slot }; setPositions(next); sendUpdate({ positions: next });
  };
  useEffect(() => {
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || document.querySelector('dialog[open]')) return;
      if (event.target instanceof Element && event.target.closest('select')) return;
      if (surrenderConfirm) { event.preventDefault(); setSurrenderConfirm(false); closeRef.current?.focus(); return; }
      if (retreatConfirm) { event.preventDefault(); setRetreatConfirm(false); closeRef.current?.focus(); return; }
      event.preventDefault();
      if (prep.mode === 'active') commandRef.current({ type: 'cancelPrebattle' }); else minimizeRef.current();
    };
    window.addEventListener('keydown', escape); return () => window.removeEventListener('keydown', escape);
  }, [prep.mode, surrenderConfirm, retreatConfirm]);
  const confirm = () => { if (stateMode === 'pending') return; setStateMode('pending'); commandRef.current({ type: 'confirmPrebattle' }); window.setTimeout(() => setStateMode((mode) => mode === 'pending' ? 'editing' : mode), 0); };
  const retreat = (cityId: string) => { if (stateMode === 'pending') return; setStateMode('pending'); commandRef.current({ type: 'retreatPrebattle', targetCityId: cityId }); window.setTimeout(() => setStateMode((mode) => mode === 'pending' ? 'editing' : mode), 0); };
  const enemy = state.factions.find((faction) => faction.id === (prep.mode === 'active' ? prep.defenderFactionId : prep.attackerFactionId));
  const foodSummary = city ? `粮 ${city.food}` : '';
  const totalTroops = selectedOfficers.reduce((sum, officer) => sum + (allocations[officer.id] ?? officer.troops), 0);
  if (minimized && prep.mode !== 'active') return <aside className="prebattle-pending" data-testid="prebattle-pending" data-pending-id={pendingId}><span>待决未处理 · AI 已暂停</span><button type="button" data-testid="prebattle-resume" onClick={onResume}>继续整备</button></aside>;
  return <section className="prebattle-staging" data-testid="prebattle-staging" data-mode={prep.mode} data-state={stateMode}>
    <header className="prebattle-heading"><div><span className="eyebrow">战前军议</span><h1 data-testid="prebattle-title">{title}</h1><div className="prebattle-risk" aria-live="polite"><span data-testid="prebattle-wave">{prep.mode === 'wave' ? `第 ${prep.waveIndex} 波` : '当前战局'}</span><span data-testid="prebattle-idle-count">待命将 {officers.filter((officer) => !officer.actedStrategicThisTurn).length}</span>{prep.mode === 'wave' && <><strong data-testid="staging-no-retreat">本波不可撤退</strong><strong data-testid="prebattle-wounded-note">波间伤兵不恢复</strong></>}</div></div><button ref={closeRef} type="button" data-testid="staging-close" onClick={() => prep.mode === 'active' ? commandRef.current({ type: 'cancelPrebattle' }) : onMinimize()}>关闭</button></header>
    <div className="prebattle-summary"><span data-testid="prebattle-enemy-summary">{prep.mode === 'active' ? enemy ? `敌军：${enemy.name}` : `目标：${target?.name ?? '目标'} · 无主城` : `来袭：${enemy?.name ?? '来袭军势'}`}</span><span data-testid="prebattle-food-summary">{foodSummary}</span><span data-testid="prebattle-order-note">战前调整 · 不耗政令</span>{prep.mode === 'defense' && prep.isIsolatedCity && <strong data-testid="prebattle-lonely-city">孤城无退路</strong>}</div>
    <div className="prebattle-body" data-testid="prebattle-body"><div className="prebattle-columns"><section className="staging-roster" data-testid="staging-roster"><div className="staging-section-title"><h2>出阵将领</h2><div className="staging-roster-tools"><button type="button" data-testid="staging-select-commander-only" onClick={selectCommanderOnly}>仅留主将</button><button type="button" data-testid="staging-select-top5" onClick={selectTopFive}>全选前 5</button><strong data-testid="staging-count" data-selected={selected.length} data-limit="5">{selected.length} / 5</strong></div></div>{officers.map((officer) => <article key={officer.id} className={`staging-officer${selected.includes(officer.id) ? ' is-deployed' : ' is-reserve'}`} data-testid={`staging-officer-${officer.id}`}><button type="button" aria-pressed={selected.includes(officer.id)} data-testid={`staging-officer-check-${officer.id}`} onClick={() => toggleOfficer(officer.id)}><span className="staging-check" aria-hidden="true">{selected.includes(officer.id) ? '☑' : '☐'}</span><OfficerPortrait officer={officer} size={34} /><span>{officer.name}<small>{troopNames[troopTypes[officer.id] ?? officer.troopType]} · {officer.troops}</small></span><b className="staging-status">{selected.includes(officer.id) ? '已出阵' : '留守'}</b></button><div className="staging-officer-actions" hidden={!selected.includes(officer.id)}><button type="button" data-testid={`staging-officer-up-${officer.id}`} aria-label="上移" onClick={() => moveOfficer(officer.id, -1)}>↑</button><button type="button" data-testid={`staging-officer-down-${officer.id}`} aria-label="下移" onClick={() => moveOfficer(officer.id, 1)}>↓</button><button type="button" data-testid={`staging-commander-${officer.id}`} aria-pressed={commander === officer.id} onClick={() => { if (!selected.includes(officer.id)) return; setCommander(officer.id); sendUpdate({ commanderId: officer.id }); }}>主将</button></div><div className="staging-fields" hidden={!selected.includes(officer.id)}><label>带兵<input type="number" min="0" value={allocations[officer.id] ?? officer.troops} onChange={(event) => { const value = Math.max(0, Number(event.currentTarget.value) || 0); const next = { ...allocations, [officer.id]: value }; setAllocations(next); sendUpdate({ troopAllocations: next }); }} /></label><label>兵种<select data-testid="staging-troop-type" value={troopTypes[officer.id] ?? officer.troopType} onChange={(event) => { const next = { ...troopTypes, [officer.id]: event.currentTarget.value as TroopType }; setTroopTypes(next); sendUpdate({ troopTypes: next }); }}>{Object.entries(troopNames).map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label></div></article>)}{limitError && <p className="error" data-testid="staging-limit-error">最多出阵 5 人</p>}</section>
      <section className="staging-deploy" data-testid="staging-free-deploy"><h2>{prep.mode === 'active' ? '免费一次性调配' : '守城军情'}</h2>{prep.mode === 'active' ? <><span data-testid="staging-free-label">不耗政令</span><label>随军携金<input data-testid="staging-gold" type="number" min="0" max={source?.gold ?? 0} value={gold} onChange={(event) => { const value = Math.max(0, Number(event.currentTarget.value) || 0); setGold(value); sendUpdate({ carriedGold: value }); }} /></label><label>随军粮草<input data-testid="staging-food" type="number" min="0" max={source?.food ?? 0} value={food} onChange={(event) => { const value = Math.max(0, Number(event.currentTarget.value) || 0); setFood(value); sendUpdate({ supplyFood: value }); }} /></label></> : <p>城内粮草 {target?.food ?? 0} · 守军 {target?.garrison ?? 0}</p>}<strong data-testid="staging-troop-total">总兵力 {totalTroops}</strong></section>
      <section className="staging-positions" data-testid="staging-position-grid"><h2>战术站位</h2><div className="position-grid">{slots.map(([slot, label]) => <button type="button" key={slot} data-testid={`staging-position-${slot}`} onClick={() => { const id = selected[0]; if (id) setPosition(slot, id); }}><strong>{label}</strong><span data-testid={`staging-position-${slot}-officer`}>{selected.find((id) => positions[id] === slot) ? state.officers.find((officer) => officer.id === selected.find((id) => positions[id] === slot))?.name : '点击将领换位'}</span></button>)}</div><div className="position-roster">{selectedOfficers.map((officer) => <button type="button" key={officer.id} onClick={() => { const slot = slots.find(([candidate]) => !Object.values(positions).includes(candidate))?.[0] ?? slots[0]![0]; setPosition(slot, officer.id); }}>{officer.name}</button>)}</div></section></div></div>
    <div className="prebattle-footer"><div className="staging-decision" ref={decisionRef} tabIndex={-1} data-testid="staging-decision"><div className="staging-actions">{prep.mode === 'active' ? <><button className="primary" data-testid="staging-confirm" disabled={stateMode === 'pending'} onClick={confirm}>确认出征</button><button data-testid="staging-cancel" disabled={stateMode === 'pending'} onClick={() => commandRef.current({ type: 'cancelPrebattle' })}>取消</button></> : <>{prep.mode === 'defense' && prep.retreatCandidates.length > 0 && <label data-testid="staging-retreat-select">撤退路线<select value={retreatTarget} onChange={(event) => setRetreatTarget(event.currentTarget.value)}>{prep.retreatCandidates.map((id) => <option key={id} value={id}>{state.cities.find((cityItem) => cityItem.id === id)?.name ?? id}</option>)}</select><button data-testid="staging-retreat" disabled={stateMode === 'pending'} onClick={() => setRetreatConfirm(true)}>撤退</button></label>}{prep.mode === 'defense' && prep.isIsolatedCity && <p data-testid="staging-no-retreat">无可连通己方城</p>}<button className="primary" data-testid="staging-defend" disabled={stateMode === 'pending'} onClick={confirm}>死战到底</button>{prep.mode === 'defense' && prep.isIsolatedCity && <button data-testid="staging-surrender" disabled={stateMode === 'pending'} onClick={() => setSurrenderConfirm(true)}>投降</button>}</>}</div>{surrenderConfirm && <div className="staging-surrender-confirm" role="alertdialog" aria-label="确认投降"><p>确认投降后失去此城</p><button data-testid="staging-surrender-confirm" disabled={stateMode === 'pending'} onClick={() => { setStateMode('pending'); commandRef.current({ type: 'surrenderPrebattle' }); window.setTimeout(() => setStateMode((mode) => mode === 'pending' ? 'editing' : mode), 0); }}>确认投降</button><button data-testid="staging-surrender-cancel" onClick={() => setSurrenderConfirm(false)}>关闭</button></div>}{retreatConfirm && <div className="staging-surrender-confirm" role="alertdialog" aria-label="确认撤退"><p>确认撤退至{state.cities.find((item) => item.id === retreatTarget)?.name ?? '所选城池'}？</p><button data-testid="staging-retreat-confirm" disabled={stateMode === 'pending'} onClick={() => { setRetreatConfirm(false); retreat(retreatTarget); }}>确认撤退</button><button data-testid="staging-retreat-cancel" onClick={() => setRetreatConfirm(false)}>关闭</button></div>}</div></div>
  </section>;
}
