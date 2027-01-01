import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { computeFactionOrderBudget, computeSeasonalFoodV36, computeSeasonalGoldV36, derivedOfficerAttributes, previewDuelAction } from '@bawang-dalu/core-sim';
import type { Command, GameOptions, GameRules, RuleMode, ScenarioId, SimEvent } from '@bawang-dalu/core-sim';
import { seedPrng, stateDigest } from '@bawang-dalu/core-sim';
import { activeFactionId, importSession, isPlayerBattle, listAutoSaves, loadAutoSave, loadSession, MANUAL_AI_KEY, resolveNextAiHealSummary, runAi, runAiUntilPlayerWithSummary, runCommand, saveSession, startSession, type AiHealSummary } from './controller.js';
import { buildMonthlyBriefing } from './briefing.js';
import { buildRecentChronicle, extractTurnWorldNews, type WorldNews } from './worldNews.js';
import { buildEndingChronicle, formatChronicleText } from './chronicle.js';
import type { OpeningPlan } from './GameGuide.js';
import type { LoadResult, SaveResult, Session, StorageAdapter } from './controller.js';
import { BattleStage, combatFeedback, DuelMatchup, useBattleView, type CombatFeedback } from './BattleView.js';
import { StrategicMap } from './StrategicMap.js';
import { factionName, loadIssueLabel, modeLabel, narrate, phaseLabel, restoreLabel, saveIssueLabel, scenarioTitle } from './labels.js';
import { StrategicPanel } from './StrategicPanel.js';
import { MonthlyBriefing } from './MonthlyBriefing.js';
import { FactionEmblem } from './assets/FactionEmblem.js';
import { OfficerPortrait } from './assets/OfficerPortrait.js';
import { createSoundEngine, type AudioScene, type AudioSnapshot, type SoundCue } from './audio.js';
import { SpeedControls, type AiScope, type Speed } from './controls.js';
import { Dashboard } from './Dashboard.js';
import { Help, NewGame, TitleScreen, Tutorial } from './GameGuide.js';
import { ResultCard, type ResultSnapshot } from './ResultCard.js';
import { OfficerCodex } from './OfficerCodex.js';
import { CustomFactionWizard } from './CustomFactionWizard.js';
import { RearDelegationPanel } from './RearDelegationPanel.js';
import { buildCombatSequence, type CombatSequence } from './combatSequence.js';
import { PreBattleStaging } from './PreBattleStaging.js';

const browserStorage: StorageAdapter = {
  getItem: (key) => window.localStorage.getItem(key),
  setItem: (key, value) => window.localStorage.setItem(key, value),
};
const speedMs: Record<Speed, number> = { '1x': 320, '2x': 120, skip: 0 };
const eventCues: Record<string, SoundCue> = {
  'event-command-commit': 'commandCommit', 'event-illegal-command': 'illegalBuzz', 'event-battle-encounter': 'battleEncounter',
  'event-attack-resolve': 'attackStrike', 'event-tactic-resolve': 'tacticCast', 'event-duel-offer': 'duelHorn', 'event-duel-action': 'battleClash',
  'event-unit-captured': 'battleClash', 'event-unit-killed': 'battleClash', 'event-unit-routed': 'battleClash', 'event-supply-starvation': 'battleClash', 'event-gate-defense-counter': 'attackStrike', 'event-item-use': 'tacticCast', 'event-garrison-mobilized': 'battleEncounter',
  'event-month-open': 'monthOpen',
  'event-seasonal-harvest': 'harvestChime', 'event-officer-recruited': 'recruitFanfare', 'event-dispatch-departure': 'marchDrum',
  'event-turn-handoff': 'turnHandoff',
};
type CommandsProps = { session: Session; onCommand: (command: Command) => void; onAi: (scope: AiScope) => void };
type Drawer = 'load' | 'dashboard' | 'tutorial' | 'help' | 'codex';

function Layout({ stage, panel, panelOpen = false, activeDock = null, cityCardCollapsed = false, panelHidden = false }: { stage: ReactNode; panel: ReactNode; panelOpen?: boolean; activeDock?: string | null; cityCardCollapsed?: boolean; panelHidden?: boolean }) {
  return <div className="layout"><section className="stage" aria-label="地图">{stage}</section>
    <aside className={`inspector${panelHidden ? ' is-hidden' : ''}`} data-testid="inspector-panel" data-open={panelOpen} data-city-collapsed={cityCardCollapsed} data-active-dock={activeDock ?? 'none'} aria-label="命令与详情" tabIndex={0} hidden={panelHidden}>{panel}</aside></div>;
}

function StrategicScreen({ cityId, onCity, speed, settlement, onDismissSettlement, manualAi, onManualAi, result, onResultDismiss, onReselect, news, onDismissNews, overlayOpen, onOpenChronicle, focus, onClearFocus, initialDock, restoredTarget, onConsumeRestoredTarget, prebattlePending, pendingId, onResumePrebattle, onOpenDashboard, onOpenCodex, ...props }: CommandsProps & {
  cityId: string; onCity: (id: string) => void; speed: ReactNode; settlement?: SimEvent; onDismissSettlement: () => void;
  manualAi: boolean; onManualAi: (enabled: boolean) => void;
  result: ResultSnapshot | null; onResultDismiss: () => void; onReselect: () => void;
  news: WorldNews | null; onDismissNews: () => void; overlayOpen: boolean; onOpenChronicle: () => void; focus: string; onClearFocus: () => void;
  initialDock?: 'domestic' | 'personnel' | 'military' | 'diplomacy' | 'intel' | null; restoredTarget?: { cityId: string; targetCityId: string } | null | undefined; onConsumeRestoredTarget: () => void;
  prebattlePending?: boolean; pendingId?: string; onResumePrebattle: () => void; onOpenDashboard: () => void; onOpenCodex: () => void;
}) {
  const { state, ending, eventLog } = props.session;
  const briefingRef = useRef<HTMLDetailsElement>(null);
  const briefing = buildMonthlyBriefing(state, eventLog);
  const player = state.factions.find(({ player }) => player);
  const jumpToBriefing = () => {
    const details = briefingRef.current;
    if (!details) return;
    details.open = true;
    details.querySelector('summary')?.focus({ preventScroll: true });
    details.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
  };
  const [summaryHost, setSummaryHost] = useState<HTMLDivElement | null>(null);
  const [cityCardCollapsed, setCityCardCollapsed] = useState(false);
  const [activeDock, setActiveDock] = useState<'domestic' | 'personnel' | 'military' | 'diplomacy' | 'intel' | null>(initialDock ?? null);
  const dockButtons = useRef<Record<string, HTMLButtonElement | null>>({});
  useEffect(() => {
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || overlayOpen) return;
      if (document.querySelector('dialog[open]')) return;
      if (event.target instanceof Element && event.target.closest('select')) return;
      if (activeDock) return;
      if (result) { event.preventDefault(); onResultDismiss(); }
      else if (news) { event.preventDefault(); onDismissNews(); }
    };
    document.addEventListener('keydown', escape); return () => document.removeEventListener('keydown', escape);
  }, [activeDock, overlayOpen, result, news, onResultDismiss, onDismissNews]);
  const previousCityId = useRef(cityId);
  useEffect(() => { if (previousCityId.current !== cityId) { previousCityId.current = cityId; if (activeDock && !state.cities.find((item) => item.id === cityId && item.factionId === player?.id)) setActiveDock(null); } }, [cityId, activeDock, state.cities, player?.id]);
  const city = state.cities.find((item) => item.id === cityId) ?? state.cities.find(({ factionId }) => factionId === player?.id) ?? state.cities[0];
  if (!city) return null;
  const playerOwnsCity = city.factionId === player?.id;
  return <Layout stage={<>
    <div className="stage-heading"><div><span className="eyebrow">战略地图</span><h2>{scenarioTitle[state.scenarioId]}</h2></div><div className="stage-tools"><span className="tag">{state.cities.length} 座城池</span>{briefing && <button type="button" data-testid="btn-briefing-jump" disabled={Boolean(ending)} onClick={jumpToBriefing}>军情 {briefing.count} 项</button>}{speed}</div></div>
    {settlement && <div className="settlement-banner" data-testid="battle-settlement-banner" data-dock-open={activeDock !== null} data-overlay-open={overlayOpen || Boolean(result)} role="status">
      <span>{narrate(settlement, state)}</span><button data-testid="btn-dismiss-settlement" disabled={Boolean(ending)} onClick={onDismissSettlement}>收起</button>
      {settlement.type === 'event-battle-settlement' && (() => { const recent = props.session.eventLog.filter((entry) => entry.step >= settlement.step); const captives = recent.filter((entry) => entry.type === 'event-unit-captured').length; const fallen = recent.filter((entry) => entry.type === 'event-unit-killed').length; const playerUpgrade = state.events.some((entry) => entry.type === 'event-upgrade-unlock' && entry.step >= settlement.step && state.officers.some((officer) => officer.id === entry.officerId && officer.factionId === player?.id)); return <small data-testid="battle-settlement-highlights">战损：攻方 {typeof settlement.attackerLosses === 'number' ? settlement.attackerLosses : '未记'}、守方 {typeof settlement.defenderLosses === 'number' ? settlement.defenderLosses : '未记'}；本战俘虏 {captives} 名、将领退场 {fallen} 人。{playerUpgrade ? ' 将领升级带兵上限提升。' : ''}</small>; })()}
      {settlement.type === 'event-battle-settled' && (() => { const ledger = settlement.ledger as { winnerRecoveredWounded?: { troops?: number }; spoils?: { gold?: number; food?: number; troops?: number }; escapeLoss?: { gold?: number; food?: number; troops?: number } } | undefined; return <small className="military-summary" data-testid="battle-settlement-ledger">战后账本：胜方伤兵恢复 {ledger?.winnerRecoveredWounded?.troops ?? 0} · 战利品 {ledger?.spoils?.gold ?? 0}金/{ledger?.spoils?.food ?? 0}粮 · 逃亡消耗 {ledger?.escapeLoss?.troops ?? 0}兵</small>; })()}
    </div>}
    {focus && <button type="button" className="focus-pill" data-testid="focus-pill" onClick={onClearFocus}>焦点：{focus} · 清除</button>}
    {news && <aside className="world-news-bar" data-testid="world-news-bar" data-dock-open={activeDock !== null} data-overlay-open={overlayOpen || Boolean(result)}><span>{news.summary}{news.impact ? ` · ${news.impact}` : ''}</span><button type="button" onClick={() => document.querySelector<HTMLButtonElement>(`[data-testid="city-btn-${news.focusCityId}"]`)?.click()}>定位</button><button type="button" data-testid="btn-recent-chronicle" onClick={onOpenChronicle}>近三月战报</button><button type="button" data-testid="btn-world-news-dismiss" onClick={onDismissNews}>收起</button></aside>}
    {result && <ResultCard result={result} onCommand={props.onCommand} onReselect={onReselect} onDismiss={onResultDismiss} onNextStep={(dock, action) => { setActiveDock(dock); if (action === 'expedition' || action === 'recruit-officer') setTimeout(() => document.querySelector<HTMLButtonElement>(`[data-testid="submenu-action-${action}"]`)?.click(), 0); }} />}
    <StrategicMap state={state} selectedCity={city.id} news={news} onCity={(id) => { setCityCardCollapsed(false); onCity(id); }} onEmptyTap={() => { setActiveDock(null); setCityCardCollapsed(true); }} locked={Boolean(ending)} summaryHost={summaryHost} />
    {prebattlePending && <aside className="prebattle-pending" data-testid="prebattle-pending" data-pending-id={pendingId}><span>待决未处理 · AI 已暂停</span><button type="button" data-testid="prebattle-resume" onClick={onResumePrebattle}>继续整备</button></aside>}
    <div className="stage-key" aria-label="势力图例">
      {state.factions.filter(({ ended }) => !ended).map(({ id, name }) => <span key={id}><FactionEmblem factionId={id} name={name} size={19} {...(state.customFactionMeta ? { customMeta: state.customFactionMeta } : {})} />{name}</span>)}
      <span><FactionEmblem factionId={null} name="中立" size={19} />中立</span>
    </div>
    <div className="map-grammar" aria-label="舆图标记"><span>■ 都城　● 郡治　◇ 关隘　□ 无主</span><span><i className="supply" />可补给　<i className="hostile" />敌境　<i className="truce" />停战　<i className="neutral" />无主　<i className="pass" />山隘</span></div>
    <nav className="strategic-dock" aria-label="战略指令">
      {(['domestic', 'personnel', 'military', 'diplomacy', 'intel'] as const).map((key) => <button ref={(node) => { dockButtons.current[key] = node; }} type="button" key={key} data-testid={`dock-${key}`} aria-expanded={activeDock === key} aria-pressed={activeDock === key} onClick={() => setActiveDock(key)}>{({ domestic: '内政', personnel: '人事', military: '军事', diplomacy: '外交', intel: '情报' })[key]}</button>)}
      <div className="dock-end" data-testid="end-turn"><button type="button" data-testid="action-end-turn" disabled={Boolean(ending) || state.phase === 'prebattle'} onClick={() => props.onCommand({ type: 'endFactionTurn', factionId: state.activeFactionId })}>结束</button></div>
    </nav>
  </>} panelHidden={Boolean(prebattlePending)} panel={<>
    {!prebattlePending && <StrategicPanel {...props} city={city} activeDock={activeDock} summaryHostRef={setSummaryHost} briefing={briefing} briefingRef={briefingRef} manualAi={manualAi} onManualAi={onManualAi} cityCardCollapsed={cityCardCollapsed} onToggleCityCard={() => setCityCardCollapsed((value) => !value)} onClose={() => { const old = activeDock; setActiveDock(null); if (old) dockButtons.current[old]?.focus(); }} onOpenDashboard={onOpenDashboard} onOpenCodex={onOpenCodex} restoredTarget={restoredTarget} onConsumeRestoredTarget={onConsumeRestoredTarget} />}
  </>} panelOpen={activeDock !== null} activeDock={activeDock} cityCardCollapsed={cityCardCollapsed} />;
}

function BattleScreen({ speed, feedback, sequence, onDismissFeedback, aiHealSummary, onDismissAiHealSummary, ...props }: CommandsProps & { speed: ReactNode; feedback: CombatFeedback | null; sequence: CombatSequence | null; onDismissFeedback: () => void; aiHealSummary: AiHealSummary[]; onDismissAiHealSummary: () => void }) {
  const view = useBattleView(props.session);
  return <div className="layout battle-fe-layout"><section className="stage" aria-label="战术地图"><BattleStage {...props} view={view} speed={speed} feedback={feedback} sequence={sequence} onDismissFeedback={onDismissFeedback} aiHealSummary={aiHealSummary} onDismissAiHealSummary={onDismissAiHealSummary} /></section></div>;
}

function Dialog({ testId, label, children, onDismiss, ending, placement = '', closeTestId }: {
  testId: string; label: string; children: ReactNode; onDismiss?: () => void; ending?: Session['ending']; placement?: string; closeTestId?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return <dialog ref={ref} data-testid={testId} data-ending={ending ?? undefined} aria-label={label}
    className={`dialog ${placement}`} onCancel={(event) => { event.preventDefault(); if (!ending) onDismiss?.(); }} onClick={(event) => { if (event.target === event.currentTarget && !ending) onDismiss?.(); }}>
    <header className="dialog-sticky-header"><strong>{label}</strong>{!ending && <button type="button" data-testid={closeTestId ?? `${testId}-close`} aria-label="收起弹窗" onClick={onDismiss}>关闭 ×</button>}</header>
    <div className="dialog-body">{children}</div>
  </dialog>;
}

function EventLog({ session }: { session: Session }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { if (ref.current) ref.current.scrollTop = ref.current.scrollHeight; }, [session.eventLog]);
  return <section className="log-section" aria-label="事件记录">
    <div className="log-heading"><h2>演义战报 <small>{session.eventLog.length} 条</small></h2><span className="digest-stamp"><span>战局校验 </span><code data-testid="hud-digest">{stateDigest(session.state)}</code></span></div>
    <div ref={ref} id="event-log" className="event-log" data-testid="event-log" tabIndex={0} role="log" aria-label="按顺序记录的战报">
      {session.eventLog.length === 0 && <p className="empty">战局已就绪，尚无事件。</p>}
      <ol>{session.eventLog.map((entry, index) => <li key={index} data-event-type={entry.type}><span className="log-step">步 {entry.step}</span><span>{narrate(entry, session.state)}</span></li>)}</ol>
    </div>
  </section>;
}

function formatDuelLogEntry(entry: string): string {
  return entry
    .replace(/(?<![A-Za-z])steady(?![A-Za-z])/g, '沉稳交锋')
    .replace(/(?<![A-Za-z])strike(?![A-Za-z])/g, '奋力猛击')
    .replace(/(?<![A-Za-z])guard(?![A-Za-z])/g, '谨慎守御')
    .replace(/(?<![A-Za-z])retreat(?![A-Za-z])/g, '鸣金退回');
}

function ActiveDuel({ state, playerId, onCommand }: { state: NonNullable<Session['state']>; playerId: string; onCommand: (command: Command) => void }) {
  const [resolveRest, setResolveRest] = useState(false);
  useEffect(() => {
    if (!resolveRest) return;
    const closeConfirm = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.preventDefault(); setResolveRest(false); } };
    window.addEventListener('keydown', closeConfirm);
    return () => window.removeEventListener('keydown', closeConfirm);
  }, [resolveRest]);
  const duel = state.battle?.activeDuel;
  if (!duel || duel.status !== 'active' || !state.battle || !isPlayerBattle(state)) return null;
  const units = [duel.challengerId, duel.defenderId].map((id) => state.battle!.units.find((unit) => unit.id === id));
  const values = [[duel.challengerMartial, duel.challengerStamina, duel.challengerHp], [duel.defenderMartial, duel.defenderStamina, duel.defenderHp]] as const;
  const inner = <>
    <span className="eyebrow">两军阵前 · 逐轮单挑</span><h2 data-testid="duel-round">第 {duel.round} 轮／最多 {duel.maxRounds} 轮</h2>
    <div className="duel-matchup" data-testid="duel-matchup">{units.map((unit, index) => {
      const officer = state.officers.find((item) => item.id === unit?.officerId);
      return <div className="duel-side" key={unit?.id ?? index}><span className="eyebrow">{index === 0 ? '搦战' : '应战'}</span>
        {officer && <OfficerPortrait officer={officer} size={140} eager />}<strong>{officer?.name ?? '无名将领'}</strong>
        <span data-testid={`duel-martial-${index}`}>武力 {values[index]![0]}</span>
        <label className="duel-meter"><span>体力</span><progress data-testid={`duel-stamina-${index}`} value={values[index]![1]} max={100} /><b>{values[index]![1]}</b></label>
        <label className="duel-meter"><span>体魄</span><progress data-testid={`duel-hp-${index}`} value={values[index]![2]} max={100} /><b>{values[index]![2]}</b></label></div>;
    })}</div>
    <div className="duel-round-log" data-testid="duel-round-log" role="log">{duel.log.map((entry, index) => <p key={index}>{formatDuelLogEntry(entry)}</p>)}</div>
    <div className="actions three duel-actions" data-testid="duel-strike"><button data-testid="duel-action-steady" disabled={!previewDuelAction(state, 'steady').valid} onClick={() => onCommand({ type: 'duelAction', factionId: playerId, action: 'steady' })}>沉稳交锋</button>
      <button data-testid="duel-action-strike" onClick={() => onCommand({ type: 'duelAction', factionId: playerId, action: 'strike' })}>奋力猛击</button>
      <button data-testid="duel-action-guard" onClick={() => onCommand({ type: 'duelAction', factionId: playerId, action: 'guard' })}>谨慎守御</button>
      <button data-testid="duel-action-retreat" onClick={() => onCommand({ type: 'duelAction', factionId: playerId, action: 'retreat' })}>鸣金退回</button>
      <button data-testid="skip-fx" onClick={(event) => event.currentTarget.closest('.duel-inline')?.setAttribute('data-fx', 'skipped')}>略过演出</button><button data-testid="duel-resolve-rest" onClick={() => setResolveRest(true)}>速决余战</button></div>
    {resolveRest && <div className="duel-confirm" role="group" aria-label="确认速决"><p>按当前规则推演剩余轮次？</p><button data-testid="duel-resolve-confirm" onClick={() => onCommand({ type: 'duelAction', factionId: playerId, action: 'steady', skipToEnd: true })}>确认速决</button><button onClick={() => setResolveRest(false)}>返回</button></div>}
  </>;
  return <section className="duel-inline" data-testid="modal-active-duel" data-event-id={state.step} data-phase="active">{inner}</section>;
}

function downloadJson(payload: string, scenarioId: ScenarioId) {
  const url = URL.createObjectURL(new Blob([payload], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `${scenarioId}-save.json`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [entryScreen, setEntryScreen] = useState<'title' | 'new-game'>('title');
  const [newGameStep, setNewGameStep] = useState<1 | 2>(1);
  const [draftFaction, setDraftFaction] = useState('faction-001');
  const [draftMode, setDraftMode] = useState<RuleMode>('modernized');
  const [manualAi, setManualAi] = useState(() => {
    try { return browserStorage.getItem(MANUAL_AI_KEY) === 'true'; } catch { return false; }
  });
  const [draftGameRules, setDraftGameRules] = useState<GameRules>({ noAgingDeath: true, noBattleDeath: true, resourceTier: 'standard' });
  const [seed, setSeed] = useState('1');
  const [generation, setGeneration] = useState(0);
  const [drawer, setDrawer] = useState<Drawer | null>(null);
  const [dashboardTab, setDashboardTab] = useState<'cities' | 'officers' | 'diplomacy'>('cities');
  const [customFactionOpen, setCustomFactionOpen] = useState(false);
  const [cityId, setCityId] = useState('');
  const [prebattleMinimized, setPrebattleMinimized] = useState(false);
  const [prebattlePendingId, setPrebattlePendingId] = useState('');
  const [strategicRoute, setStrategicRoute] = useState<{ cityId: string; targetCityId: string } | null>(null);
  const [dismissedSettlement, dismissSettlement] = useState(-1);
  const [speed, setSpeed] = useState<Speed>('1x');
  const [feedback, setFeedback] = useState<CombatFeedback | null>(null);
  const [aiHealSummary, setAiHealSummary] = useState<AiHealSummary[]>([]);
  const [sequence, setSequence] = useState<CombatSequence | null>(null);
  const [finalBattleHold, setFinalBattleHold] = useState<{ sessionSnapshot: Session; sequence: CombatSequence } | null>(null);
  const [worldNews, setWorldNews] = useState<WorldNews | null>(null);
  const [chronicleOpen, setChronicleOpen] = useState(false);
  const [openingFocus, setOpeningFocus] = useState<OpeningPlan | null>(null);
  const [strategicResult, setStrategicResult] = useState<ResultSnapshot | null>(null);
  const [sound] = useState(() => createSoundEngine(browserStorage));
  const [muted, setMuted] = useState(sound.muted);
  const [audioSnapshot, setAudioSnapshot] = useState<AudioSnapshot>(() => sound.getSnapshot());
  const [audioOpen, setAudioOpen] = useState(false);
  const [hudCollapsed, setHudCollapsed] = useState(false);
  const [hudMenuOpen, setHudMenuOpen] = useState(false);
  const [ordersHelpOpen, setOrdersHelpOpen] = useState(false);
  const overlayOpen = drawer !== null || audioOpen || chronicleOpen || customFactionOpen;
  useEffect(() => { if (!ordersHelpOpen) return; const close = (event: KeyboardEvent) => { if (event.key === 'Escape') setOrdersHelpOpen(false); }; document.addEventListener('keydown', close); return () => document.removeEventListener('keydown', close); }, [ordersHelpOpen]);
  useEffect(() => {
    const closeMenu = () => setHudMenuOpen(false);
    const outside = (event: PointerEvent) => { if (event.target instanceof Element && !event.target.closest('[data-testid="hud-menu-popover"], [data-testid="btn-hud-menu"]')) closeMenu(); };
    window.addEventListener('atlas-empty-tap', closeMenu);
    document.addEventListener('pointerdown', outside);
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') setHudMenuOpen(false); };
    document.addEventListener('keydown', escape);
    return () => { window.removeEventListener('atlas-empty-tap', closeMenu); document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', escape); };
  }, []);
  const [saveResult, setSaveResult] = useState<Extract<SaveResult, { ok: false }> | null>(null);
  const [loadResult, setLoadResult] = useState<Extract<LoadResult, { ok: false }> | null>(null);
  const [notice, setNotice] = useState('');
  const [json, setJson] = useState('');
  const state = session?.state;
  const currentPendingId = state?.phase === 'prebattle' && state.prebattle ? `${state.prebattle.mode}:${state.prebattle.sourceCityId}:${state.prebattle.targetCityId}:${state.prebattle.waveIndex}:${state.prebattle.attackerFactionId}` : '';
  useEffect(() => { if (currentPendingId !== prebattlePendingId) { setPrebattlePendingId(currentPendingId); setPrebattleMinimized(false); } }, [currentPendingId, prebattlePendingId]);
  const pending = state?.battle?.pendingDuel;
  const activeDuel = state?.battle?.activeDuel?.status === 'active' ? state.battle.activeDuel : null;
  const ending = session?.ending;
  const audioScene: AudioScene = !session || !state ? 'title' : ending === 'unification' ? 'victory' : ending === 'defeat' ? 'defeat'
    : activeDuel ? 'duel' : state.battle && isPlayerBattle(state) ? 'battle' : 'strategy';
  useEffect(() => {
    sound.setScene(audioScene); setAudioSnapshot(sound.getSnapshot());
  }, [audioScene, sound]);
  useEffect(() => {
    const unlock = () => { sound.unlock(); setAudioSnapshot(sound.getSnapshot()); };
    const pause = () => sound.setPaused(document.hidden);
    const hide = () => sound.setPaused(true);
    const show = () => sound.setPaused(document.hidden);
    window.addEventListener('pointerdown', unlock, { once: true }); window.addEventListener('keydown', unlock, { once: true });
    document.addEventListener('visibilitychange', pause); window.addEventListener('pagehide', hide); window.addEventListener('pageshow', show);
    return () => {
      window.removeEventListener('pointerdown', unlock); window.removeEventListener('keydown', unlock);
      document.removeEventListener('visibilitychange', pause); window.removeEventListener('pagehide', hide); window.removeEventListener('pageshow', show); sound.dispose();
    };
  }, [sound]);
  const locked = Boolean(pending || activeDuel || ending);
  const player = state?.factions.find(({ player }) => player);
  let seedValid = false;
  if (seed.trim()) {
    try { seedPrng(Number(seed)); seedValid = true; } catch { /* The engine defines the seed domain. */ }
  }

  function initialize(next: Session | null) {
    if (!next) { setEntryScreen('title'); setNewGameStep(1); }
    setSession(next); setGeneration((id) => id + 1); setDrawer(null); setCustomFactionOpen(false); setCityId(''); dismissSettlement(-1); setFeedback(null); setAiHealSummary([]); setStrategicResult(null);
    if (next) setDraftMode(next.state.ruleMode);
  }
  function start(options: GameOptions) { initialize(startSession(draftMode, Number(seed), options, browserStorage)); }
  function closeDrawer() { sound.play('uiCancel'); setDrawer(null); }
  function openDrawer(kind: Drawer) { setJson(''); setSaveResult(null); setLoadResult(null); setNotice(''); setDrawer(kind); }
  function save(local: boolean) {
    const result = saveSession(session, local ? browserStorage : undefined);
    setSession(result.session); setSaveResult(result.ok ? null : result); setLoadResult(null);
    setNotice(result.ok ? (local ? '存档已写入此浏览器。' : 'JSON 下载已创建。') : '');
    if (result.ok && !local) downloadJson(result.payload, result.session.state.scenarioId);
    if (!result.ok) sound.play('illegalBuzz');
  }
  function load(source: 'local' | 'json' | number) {
    const result = source === 'local' ? loadSession(session, browserStorage) : source === 'json' ? importSession(session, json) : loadAutoSave(session, source, browserStorage);
    setSaveResult(null); setNotice('');
    if (result.ok) { setLoadResult(null); initialize(result.session); }
    else { setSession(result.session); setLoadResult(result); sound.play('illegalBuzz'); }
  }
  function commit(next: Session, cueOverride?: SoundCue, heals: AiHealSummary[] = [], options?: { enemyTurnResolved?: boolean }) {
    // Use the last meaningful cue in a burst, rather than overlapping all skipped actions.
    const addedEvents = next.eventLog.slice(session?.eventLog.length ?? 0);
    const cue = addedEvents.reverse().find(({ type }) => Object.hasOwn(eventCues, type));
    if (next.ending) { /* The scene transition owns the one-shot finale. */ }
    else if (cueOverride) sound.play(cueOverride);
    else if (addedEvents.some(({ type }) => type === 'event-seasonal-harvest')) sound.play('harvestChime');
    else if (addedEvents.some(({ type }) => type === 'event-officer-recruited')) sound.play('recruitFanfare');
    else if (addedEvents.some(({ type }) => type === 'event-dispatch-departure')) sound.play('marchDrum');
    else if (addedEvents.some(({ type }) => type === 'event-legal-attempt-failed') || addedEvents.some(({ type, success }) => type === 'event-tactic-resolve' && success === false)) sound.play('tacticMiss');
    else if (cue) sound.play(eventCues[cue.type]!);
    if (next.ending || next.state.battle?.pendingDuel) closeDrawer();
    setAiHealSummary(resolveNextAiHealSummary(aiHealSummary, session?.state, next.state, addedEvents, options));
    setSession(next);
  }
  function changeManualAi(enabled: boolean) {
    setManualAi(enabled);
    try { browserStorage.setItem(MANUAL_AI_KEY, String(enabled)); } catch { /* Keep the session preference. */ }
    if (!enabled && session && session.state.phase !== 'prebattle') { const result = runAiUntilPlayerWithSummary(session, browserStorage); commit(result.session, undefined, result.heals); }
  }
  function onCommand(command: Command) {
    if (!session) return;
    if (session.state.phase === 'prebattle' && !['updatePrebattle', 'confirmPrebattle', 'cancelPrebattle', 'retreatPrebattle', 'surrenderPrebattle'].includes(command.type)) return;
    if (command.type === 'cancelPrebattle' && session.state.prebattle?.mode === 'active') {
      setCityId(session.state.prebattle.sourceCityId);
      setStrategicRoute({ cityId: session.state.prebattle.sourceCityId, targetCityId: session.state.prebattle.targetCityId });
    }
    const next = runCommand(session, command, browserStorage);
    let cue: SoundCue | undefined;
    const recent = next.eventLog.slice(session.eventLog.length);
    const tactic = recent.find(({ type }) => type === 'event-tactic-resolve');
    if (command.type === 'battleAttack') {
      if (command.defenderUnitId.startsWith('gate:')) {
        const [x, y] = command.defenderUnitId.slice(5).split(',').map(Number);
        const beforeGate = session.state.battle?.gates?.find((gate) => gate.x === x && gate.y === y);
        const afterGate = next.state.battle?.gates?.find((gate) => gate.x === x && gate.y === y);
        cue = beforeGate && beforeGate.gateHp > 0 && (!afterGate || afterGate.gateHp <= 0) ? 'gateBreak' : 'gateRam';
      } else {
        const attacker = session.state.battle?.units.find(({ id }) => id === command.attackerUnitId);
        const officer = session.state.officers.find(({ id }) => id === attacker?.officerId);
        cue = officer?.troopType === 'archer' || officer?.troopType === 'naval' ? 'bowVolley' : 'attackStrike';
      }
    } else if (command.type === 'battleUseTactic') {
      cue = tactic?.success === false || recent.some(({ type }) => type === 'event-legal-attempt-failed') ? 'tacticMiss'
        : command.tacticId === 'tactic-fire' ? 'fireIgnite' : command.tacticId === 'tactic-flood' ? 'waterSurge' : 'tacticHit';
    } else if (command.type === 'battleBorrowWind') cue = 'windGust';
    else if (command.type === 'battleQuenchWater' || command.type === 'battleDouseFire') cue = 'waterSurge';
    else if (command.type === 'battleUseItem') cue = 'healChime';
    else if (command.type === 'dispatchExpedition') cue = 'marchDrum';
    else if (command.type === 'cancel') cue = 'uiCancel';
    const resultCommands = new Set(['developFarm', 'developCommerce', 'pacifyCity', 'buildDefense', 'tradeFood', 'buyFood', 'sellFood', 'searchCity', 'recruitOfficer', 'rewardOfficer', 'levyTroops', 'assignTroops', 'moveOfficer', 'dispatchExpedition', 'transportSupply', 'transferEquipment', 'changeTroopType']);
    if (!session.state.battle && resultCommands.has(command.type) && next.state.step > session.state.step) {
      setStrategicResult({ command, before: session.state, after: next.state, step: next.state.step });
    }
    const nextSequence = buildCombatSequence(session, next, command, speed);
    setSequence(nextSequence);
    setFinalBattleHold(nextSequence?.isFinalBlow && speed !== 'skip' ? { sessionSnapshot: session, sequence: nextSequence } : null);
    setFeedback(combatFeedback(session, next, command, speed));
    const auto = !manualAi
      && (!next.state.battle?.activeDuel || next.state.battle.activeDuel.status !== 'active')
      && (command.type === 'endFactionTurn' || command.type === 'battleEndTurn' || command.type === 'battleRespondDuel');
    const resolvedResult = auto ? runAiUntilPlayerWithSummary(next, browserStorage) : { session: next, heals: [] as AiHealSummary[] };
    const resolved = resolvedResult.session;
    if (command.type === 'endFactionTurn') setWorldNews(extractTurnWorldNews(resolved.state, resolved.eventLog, session.eventLog.length));
    commit(resolved, cue, resolvedResult.heals, { enemyTurnResolved: auto && (command.type === 'battleEndTurn' || command.type === 'endFactionTurn') });
  }
  function onAi(scope: AiScope) {
    if (!session || session.state.phase === 'prebattle') return;
    setFeedback(null);
    setSequence(null);
    setFinalBattleHold(null);
    if (scope === 'all') { const result = runAiUntilPlayerWithSummary(session, browserStorage); commit(result.session, undefined, result.heals, { enemyTurnResolved: true }); }
    else commit(runAi(session, scope, browserStorage), undefined, [], { enemyTurnResolved: true });
  }
  const active = state?.factions.find((item) => item.id === activeFactionId(state));
  let settlementIndex = (session?.eventLog.length ?? 0) - 1;
  while (settlementIndex >= 0) {
    const entry = session?.eventLog[settlementIndex];
    if (entry?.type === 'event-battle-settlement' && (!entry.attackerFactionId
      || entry.attackerFactionId === player?.id || entry.defenderFactionId === player?.id)) break;
    settlementIndex--;
  }
  const settlement = settlementIndex > dismissedSettlement ? session?.eventLog[settlementIndex] : undefined;
  const speedUI = <SpeedControls speed={speed} onSpeed={setSpeed} locked={locked} />;
  const orderBudget = active ? computeFactionOrderBudget(state!, active.id) : { orderCap: 0, idleOfficerCount: 0, availableOrders: 0, ownCityCount: 0, ordersUsedThisTurn: 0 };
  const remaining = orderBudget.availableOrders;

  const changeAudio = (change: () => void) => { change(); setAudioSnapshot(sound.getSnapshot()); setMuted(sound.muted); };
  const closeAudio = () => { sound.play('uiCancel'); setAudioOpen(false); };
  const audioControls = <>
    <div className="panel-heading"><div><span className="eyebrow">离线音频</span><h2>乐律与音效</h2></div></div>
    <p className="audio-status"><strong>{({ silent: '静音场景', title: '标题', strategy: '战略', battle: '战斗', duel: '单挑', victory: '胜利', defeat: '败北' })[audioSnapshot.scene]}</strong><span>{audioSnapshot.unlocked ? '音频已激活' : '轻触任意处开启乐律'}</span></p>
    <label className="check-field"><input type="checkbox" data-testid="audio-master-toggle" checked={audioSnapshot.muted} onChange={(event) => changeAudio(() => sound.setMuted(event.currentTarget.checked))} />主静音</label>
    <label className="check-field"><input type="checkbox" data-testid="audio-bgm-toggle" checked={audioSnapshot.bgmEnabled} onChange={(event) => changeAudio(() => sound.setBgmEnabled(event.currentTarget.checked))} />背景音乐</label>
    <label className="field">背景音乐音量 {Math.round(audioSnapshot.bgmVolume * 100)}%<input type="range" data-testid="audio-bgm-volume" min="0" max="100" value={Math.round(audioSnapshot.bgmVolume * 100)} onChange={(event) => changeAudio(() => sound.setBgmVolume(Number(event.currentTarget.value) / 100))} /></label>
    <label className="check-field"><input type="checkbox" data-testid="audio-sfx-toggle" checked={audioSnapshot.sfxEnabled} onChange={(event) => changeAudio(() => sound.setSfxEnabled(event.currentTarget.checked))} />音效</label>
    <label className="field">音效音量 {Math.round(audioSnapshot.sfxVolume * 100)}%<input type="range" data-testid="audio-sfx-volume" min="0" max="100" value={Math.round(audioSnapshot.sfxVolume * 100)} onChange={(event) => changeAudio(() => sound.setSfxVolume(Number(event.currentTarget.value) / 100))} /></label>
    <button type="button" data-testid="audio-test-sfx" onClick={() => sound.play('tacticHit')}>试听音效</button>
  </>;
  const strategicScreen = session ? <StrategicScreen key={generation} session={session} onCommand={onCommand} onAi={onAi} speed={speedUI} cityId={cityId} onCity={(id) => { sound.play('citySelect'); setCityId(id); }} manualAi={manualAi} onManualAi={changeManualAi} result={strategicResult} onResultDismiss={() => setStrategicResult(null)} onReselect={() => setStrategicResult(null)} news={worldNews} onDismissNews={() => setWorldNews(null)} overlayOpen={overlayOpen} onOpenChronicle={() => setChronicleOpen(true)} focus={openingFocus?.title ?? ''} onClearFocus={() => setOpeningFocus(null)} {...(settlement ? { settlement } : {})} onDismissSettlement={() => dismissSettlement(settlementIndex)} initialDock={strategicRoute ? 'military' : null} restoredTarget={strategicRoute} onConsumeRestoredTarget={() => setStrategicRoute(null)} prebattlePending={prebattleMinimized} pendingId={currentPendingId} onResumePrebattle={() => setPrebattleMinimized(false)} onOpenDashboard={(diplomacy = false) => { setDashboardTab(diplomacy ? 'diplomacy' : 'cities'); openDrawer('dashboard'); }} onOpenCodex={() => openDrawer('codex')} /> : null;
  return <div className="application" style={{ '--motion-ms': `${speedMs[speed]}ms` } as CSSProperties} onClickCapture={(event) => {
    if (event.target instanceof Element && event.target.closest('button:not(:disabled):not([data-testid="btn-audio-mute"])')) sound.play('uiClick');
  }}>
    {!session || !state ? <>{entryScreen === 'title' ? <TitleScreen muted={muted} onMute={() => changeAudio(() => sound.setMuted(!muted))} onAudioSettings={() => setAudioOpen(true)} onNewGame={() => { setEntryScreen('new-game'); setNewGameStep(1); }} onOpen={openDrawer} onCustomFaction={() => setCustomFactionOpen(true)} /> : <NewGame seed={seed} seedValid={seedValid} mode={draftMode} step={newGameStep} playerFactionId={draftFaction} onFaction={setDraftFaction} onStep={setNewGameStep} onBackTitle={() => setEntryScreen('title')} gameRules={draftGameRules} onGameRules={setDraftGameRules} onSeed={setSeed} onMode={setDraftMode} onOpen={openDrawer} onStart={start} onCustomFaction={() => setCustomFactionOpen(true)} onPlan={setOpeningFocus} />}</> : <main className="shell">
      <header className={`hud${hudCollapsed ? ' is-collapsed' : ''}`} data-testid="hud-bar">
        <button className="hud-expand" type="button" data-testid="btn-hud-expand" aria-expanded={!hudCollapsed} disabled={locked} onClick={() => setHudCollapsed(false)}>顶栏 ▾</button>
        <div className="brand"><span className="eyebrow">三国策略</span><strong>汉末风云</strong></div>
        <span className="hud-mobile-summary">{state.year}年{state.month + 1}月 · {active?.name ?? '中立'} · {state.battle ? '战术' : `令${remaining}`}</span>
        <dl>
          <div><dt>规则</dt><dd data-testid="hud-mode" data-mode={state.ruleMode}>{modeLabel[state.ruleMode]}</dd></div>
          <div><dt>日期</dt><dd data-testid="hud-date">{state.year} 年 {state.month + 1} 月</dd></div>
          <div><dt>行动方</dt><dd data-testid="hud-active-faction" data-faction={active?.id}>{active?.name ?? '中立'}</dd></div>
          <div><dt>政令</dt><dd data-testid="hud-commands" className="command-tally"><button type="button" data-testid="hud-orders-help" aria-expanded={ordersHelpOpen} onClick={() => setOrdersHelpOpen((open) => !open)}>政令 {remaining} / <span data-testid="hud-orders-limit">{orderBudget.orderCap}</span> · 待命将 <span data-testid="hud-idle-officers">{orderBudget.idleOfficerCount}</span></button><span data-testid="hud-orders-available" hidden>{remaining}</span>{ordersHelpOpen && <small>己方城 {orderBudget.ownCityCount} · 待命将 {orderBudget.idleOfficerCount} · min(城数×5 - 已用, 待命将) <button type="button" aria-label="关闭政令说明" onClick={() => setOrdersHelpOpen(false)}>收起</button></small>}</dd></div>
          <div><dt>阶段</dt><dd data-testid="hud-phase" data-phase={state.phase}>{phaseLabel[state.phase]}</dd></div>
        </dl>
        <div className="season-income-bar" data-testid="season-income-bar">
          {(() => {
            const owned = state.cities.filter(({ factionId }) => factionId === player?.id);
            const gold = owned.reduce((sum, city) => sum + computeSeasonalGoldV36(city.population, city.commerce, city.order ?? 50, city.cityMultiplier ?? 1), 0);
            const food = owned.reduce((sum, city) => sum + computeSeasonalFoodV36(city.population, city.farm, city.order ?? 50, city.cityMultiplier ?? 1), 0);
            const goldMonths = (3 - state.month + 12) % 12;
            const foodMonths = (9 - state.month + 12) % 12;
            return <>
              <span>季收金 <b data-testid="season-gold-forecast">{gold}</b><small data-testid="season-gold-months">{goldMonths === 0 ? '本月收金' : `距 4 月 ${goldMonths} 月`}</small></span>
              <span>季收粮 <b data-testid="season-food-forecast">{food}</b><small data-testid="season-food-months">{foodMonths === 0 ? '本月收粮' : `距 10 月 ${foodMonths} 月`}</small></span>
            </>;
          })()}
        </div>
        <button className="hud-menu-toggle" type="button" data-testid="btn-hud-menu" aria-expanded={hudMenuOpen} disabled={locked} onClick={() => setHudMenuOpen((open) => !open)}>菜单</button>
        <button className="hud-collapse-toggle" type="button" data-testid="btn-hud-collapse" aria-expanded={hudCollapsed} disabled={locked} onClick={() => { setHudCollapsed(true); setHudMenuOpen(false); }}>收起</button>
        <div className={`hud-actions${hudMenuOpen ? ' is-open' : ''}`} data-testid="hud-menu-popover" onClick={() => setHudMenuOpen(false)}>
          <button data-testid="btn-dashboard" disabled={locked} onClick={() => openDrawer('dashboard')}>总览</button>
          <button data-testid="btn-open-codex-session" disabled={locked} onClick={() => openDrawer('codex')}>群英图鉴</button>
          <button data-testid="btn-audio-mute" disabled={locked} aria-pressed={muted} data-muted={String(muted)} onClick={() => {
            changeAudio(() => sound.setMuted(!muted)); if (muted) sound.play('uiClick');
          }}>{muted ? '已静音' : '音效'}</button>
          <button type="button" data-testid="btn-audio-settings" onClick={() => setAudioOpen(true)}>调音</button>
          <button data-testid="btn-tutorial" disabled={locked} onClick={() => openDrawer('tutorial')}>教学</button>
          <button data-testid="btn-help" disabled={locked} onClick={() => openDrawer('help')}>帮助</button>
          <button data-testid="btn-save-load" disabled={locked} onClick={() => openDrawer('load')}>存档／读档</button>
          <button data-testid="btn-new-game" disabled={locked} onClick={() => initialize(null)}>新游戏</button>
        </div>
      </header>
      {(state.phase === 'prebattle' && state.prebattle?.controllingFactionId === player?.id && !prebattleMinimized) ? <PreBattleStaging session={session} onCommand={onCommand} minimized={false} onMinimize={() => setPrebattleMinimized(true)} onResume={() => setPrebattleMinimized(false)} />
        : (state.battle && isPlayerBattle(state) || finalBattleHold) ? <BattleScreen key={`${generation}-${state.battle?.id ?? finalBattleHold?.sequence.key}`} session={state.battle ? session : finalBattleHold!.sessionSnapshot} onCommand={onCommand} onAi={onAi} speed={speedUI} feedback={feedback} sequence={sequence} aiHealSummary={aiHealSummary} onDismissAiHealSummary={() => setAiHealSummary([])} onDismissFeedback={() => { setSequence(null); setFeedback(null); setFinalBattleHold(null); }} />
        : strategicScreen}
      <EventLog session={session} />
    </main>}
    {drawer === 'dashboard' && session && !locked && <Dialog testId="modal-dashboard" label="行军总览" closeTestId="btn-close-dashboard" onDismiss={closeDrawer} placement="dashboard-dialog">
      <Dashboard session={session} onCommand={onCommand} onReject={() => sound.play('illegalBuzz')} onJump={(id) => { setCityId(id); closeDrawer(); }} initialTab={dashboardTab} />
    </Dialog>}
    {drawer === 'tutorial' && !locked && <Dialog testId="modal-tutorial" label="入门教学" closeTestId="btn-close-tutorial" onDismiss={closeDrawer}><Tutorial /></Dialog>}
    {drawer === 'help' && !locked && <Dialog testId="modal-help" label="规则速查" closeTestId="btn-close-help" onDismiss={closeDrawer}><Help /></Dialog>}
    {drawer === 'codex' && !locked && <Dialog testId="modal-codex" label="群英图鉴" onDismiss={closeDrawer} placement="codex-dialog"><OfficerCodex mode={state ? 'ingame' : 'archive'} {...(state && player ? { state, viewerFactionId: player.id } : {})} /></Dialog>}
    {customFactionOpen && !session && <CustomFactionWizard gameRules={draftGameRules} onClose={() => setCustomFactionOpen(false)} onStart={(customFaction) => start({ scenarioId: 'national-campaign', gameRules: draftGameRules, customFaction })} />}
    {audioOpen && <Dialog testId="modal-audio" label="乐律与音效" closeTestId="audio-close" onDismiss={closeAudio} placement="audio-dialog">{audioControls}</Dialog>}
    {chronicleOpen && session && <Dialog testId="modal-chronicle" label="近三月天下战报" onDismiss={() => setChronicleOpen(false)}>{buildRecentChronicle(session.state, session.eventLog).map((month) => <section className="chronicle-month" key={month.label}><h3>{month.label}</h3>{month.events.length ? <ul>{month.events.map((entry, index) => <li key={index}>{entry}</li>)}</ul> : <p>本月暂无关键变动。</p>}</section>)}</Dialog>}
    {drawer === 'load' && !locked && <Dialog testId="modal-save-load" label="存档与读档" closeTestId="btn-close-save-load" onDismiss={closeDrawer} placement="save-drawer">
      <p>手动存档独立于月初轮存。导入或导出 JSON 不会覆盖浏览器存档。</p>
      <div className="actions three">
        <button data-testid="btn-save-local" disabled={!session} onClick={() => save(true)}>保存到浏览器</button>
        <button data-testid="btn-load-local" onClick={() => load('local')}>读取手动档</button>
        <button data-testid="btn-export-json" disabled={!session} onClick={() => save(false)}>导出 JSON</button>
      </div>
      <label className="field">粘贴存档 JSON<textarea data-testid="input-import-json" rows={4} spellCheck={false} value={json} onChange={(event) => setJson(event.currentTarget.value)} /></label>
      <button className="primary" data-testid="btn-import-json" onClick={() => load('json')}>导入 JSON</button>
      {notice && <p role="status" data-testid="save-notice">{notice}</p>}
      {saveResult && <p role="alert" className="error" data-testid="save-error-banner" data-event-type="event-save-rejected" data-restore-point={saveResult.lastRestorePoint?.kind}>
        {saveIssueLabel[saveResult.issue]}{saveResult.lastRestorePoint && <> 最近恢复点：{restoreLabel[saveResult.lastRestorePoint.kind]}，{saveResult.lastRestorePoint.month + 1} 月 · 步 {saveResult.lastRestorePoint.step}。已有存档未覆盖。</>}
      </p>}
      {loadResult && <p role="alert" className="error" data-testid="load-error-banner" data-event-type="event-load-rejected">{loadIssueLabel[loadResult.issue]} 当前战局与原存档不变。</p>}
      <section className="autosave-list" data-testid="autosave-list" aria-label="月初自动存档">
        <h3>月初轮存 · 三个档位</h3>
        {session?.autosaveWarning && <p className="error" role="status" data-testid="autosave-warning">最近一次自动保存未完成。请检查浏览器存储；手动档未受影响。</p>}
        {listAutoSaves(browserStorage).map((slot) => <article className="autosave-slot" key={slot.index} data-testid={`autosave-slot-${slot.index}`}>
          <div><strong>档位 {slot.index + 1}{slot.available && ` · ${scenarioTitle[slot.scenarioId]}`}</strong>
            {slot.available ? <p>{modeLabel[slot.mode]} · {slot.factionName}<br />{slot.year} 年 {slot.month + 1} 月 · 步 {slot.step} · 摘要 {slot.digest.slice(0, 8)}</p>
              : <p>{slot.issue === 'empty' ? '尚无月初档' : loadIssueLabel[slot.issue]}</p>}</div>
          <button data-testid={`btn-load-autosave-${slot.index}`} disabled={!slot.available} onClick={() => load(slot.index)}>读取月初档</button>
        </article>)}
      </section>
    </Dialog>}
    {activeDuel && state && player && <ActiveDuel state={state} playerId={player.id} onCommand={onCommand} />}
    {pending && state?.battle && isPlayerBattle(state) && <section className="duel-inline pending-duel" data-testid="modal-pending-duel" data-phase="pending">
      <span className="eyebrow">两军阵前 · 单挑擂台</span><h2>单挑等待回应</h2>
      <DuelMatchup state={state} pending={pending} />
      <p>两将已至阵前。武力之外，体力与防御亦影响胜负；接受后当场较量。拒战将使己方全军士气 −8。</p>
      <div className="actions two duel-actions"><button className="primary" data-testid="duel-accept" onClick={() => onCommand({ type: 'battleRespondDuel', response: 'accept' })}>接受单挑</button>
        <button data-testid="duel-decline" onClick={() => onCommand({ type: 'battleRespondDuel', response: 'decline' })}>拒绝单挑</button></div>
    </section>}
    {ending && state && player && <Dialog testId="modal-ending" label="战局结束" ending={ending}>
      <div className="emblem-label"><FactionEmblem factionId={player.id} name={player.name} size={48} />
        <div><span className="eyebrow">战役终章 · {player.name}</span><h2>{ending === 'unification' ? '统一 · 战役胜利' : '败亡 · 战役结束'}</h2></div></div>
      <p>{player.name}{ending === 'unification' ? '赢得最终胜利。' : '失去最后的城池。'}</p>
      <dl className="ending-stats"><div><dt>耗月</dt><dd>{1 + state.events.filter(({ type }) => type === 'event-month-open').length}</dd></div><div><dt>执行命令数</dt><dd>{state.step}</dd></div>
        <div><dt>控制城池</dt><dd>{state.cities.filter(({ factionId }) => factionId === player.id).length}</dd></div><div><dt>撤销审计</dt><dd>{state.undoAudit.length} 次</dd></div></dl>
      {(() => { const chronicle = buildEndingChronicle(state, session.eventLog, ending); return <section className="ending-chronicle" data-testid="ending-chronicle"><h3>{chronicle.title} · 演义纪事</h3><ol>{chronicle.milestones.map((line, index) => <li key={index}>{line}</li>)}</ol><button type="button" data-testid="btn-export-chronicle" onClick={() => { const url = URL.createObjectURL(new Blob([formatChronicleText(chronicle)], { type: 'text/plain;charset=utf-8' })); const link = document.createElement('a'); link.href = url; link.download = '汉末风云-演义纪事.txt'; link.click(); window.setTimeout(() => URL.revokeObjectURL(url), 1000); }}>导出演义纪事</button></section>; })()}
      <button className="primary" data-testid="ending-new-game" onClick={() => initialize(null)}>返回新游戏</button>
    </Dialog>}
  </div>;
}
