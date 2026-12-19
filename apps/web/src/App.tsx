import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { Command, RuleMode, SimEvent } from '@bawang-dalu/core-sim';
import { seedPrng, stateDigest } from '@bawang-dalu/core-sim';
import {
  activeFactionId, importSession, loadSession, runAi, runCommand, saveSession, startSession,
} from './controller.js';
import type { LoadResult, SaveResult, Session, StorageAdapter } from './controller.js';
import { BattlePanel, BattleStage, useBattleView } from './BattleView.js';
import { cityPosition, GameCanvas, unitName } from './GameCanvas.js';
import { factionName, loadIssueLabel, modeLabel, narrate, phaseLabel, restoreLabel, saveIssueLabel } from './labels.js';
import { StrategicPanel } from './StrategicPanel.js';

const browserStorage: StorageAdapter = {
  getItem: (key) => window.localStorage.getItem(key),
  setItem: (key, value) => window.localStorage.setItem(key, value),
};

type CommandsProps = { session: Session; onCommand: (command: Command) => void; onAi: (scope: 'step' | 'turn') => void };
function Layout({ stage, panel }: { stage: ReactNode; panel: ReactNode }) {
  return <div className="layout"><section className="stage" aria-label="地图">{stage}</section>
    <aside className="inspector" data-testid="inspector-panel" aria-label="命令与详情" tabIndex={0}>{panel}</aside></div>;
}

function StrategicScreen(props: CommandsProps) {
  const { state, ending } = props.session;
  const [cityId, setCityId] = useState(state.cities[0]?.id);
  const city = state.cities.find((item) => item.id === cityId) ?? state.cities[0];
  if (!city) return null;
  return <Layout stage={<>
    <div className="stage-heading"><div><span className="eyebrow">战略地图</span><h2>五城战记</h2></div><span className="tag">{state.cities.length} 座城池</span></div>
    <div className="map-art">
      <GameCanvas state={state} />
      <div className="city-overlay" role="group" aria-label="选择城市">
        {state.cities.map((item, index) => {
          const [x, y] = cityPosition(index);
          return <button type="button" key={item.id} data-testid={`city-btn-${item.id}`} data-faction={item.factionId ?? 'neutral'}
            className="city-button" style={{ left: `${x * 100}%`, top: `${y * 100}%` }}
            aria-pressed={city.id === item.id} aria-label={`${item.name} · ${factionName(state, item.factionId)}`}
            disabled={Boolean(ending)} onClick={() => setCityId(item.id)}>{item.name}</button>;
        })}
      </div>
    </div>
    <div className="stage-key" aria-label="势力图例"><span><i className="mark first" aria-hidden="true" />苍岚军</span><span><i className="mark second" aria-hidden="true" />玄岳军</span><span><i className="mark neutral" aria-hidden="true" />中立</span></div>
  </>} panel={<StrategicPanel {...props} city={city} />} />;
}

function BattleScreen(props: CommandsProps) {
  const view = useBattleView(props.session);
  return <Layout stage={<BattleStage {...props} view={view} />} panel={<BattlePanel {...props} view={view} />} />;
}

function Dialog({ testId, label, children, onDismiss, ending }: {
  testId: string; label: string; children: ReactNode; onDismiss?: () => void; ending?: Session['ending'];
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return <dialog ref={ref} data-testid={testId} data-ending={ending ?? undefined} aria-label={label}
    className={onDismiss ? 'dialog save-drawer' : 'dialog'} onCancel={(event) => { event.preventDefault(); onDismiss?.(); }}>
    {children}
  </dialog>;
}

function EventLog({ session }: { session: Session }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { if (ref.current) ref.current.scrollTop = ref.current.scrollHeight; }, [session.eventLog]);
  return <section className="log-section" aria-label="事件记录">
    <div className="log-heading"><h2>事件记录</h2><span>{session.eventLog.length} 条</span></div>
    <div ref={ref} id="event-log" className="event-log" data-testid="event-log" tabIndex={0} role="log" aria-label="按顺序记录的战报">
      {session.eventLog.length === 0 && <p className="empty">战局已就绪，尚无事件。</p>}
      <ol>{session.eventLog.map((entry: SimEvent, index) => <li key={index} data-event-type={entry.type}><span className="log-step">步 {entry.step}</span><span>{narrate(entry, session.state)}</span></li>)}</ol>
    </div>
  </section>;
}

function downloadJson(payload: string) {
  const url = URL.createObjectURL(new Blob([payload], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'five-city-save.json';
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [draftMode, setDraftMode] = useState<RuleMode>('classic');
  const [seed, setSeed] = useState('1');
  const [generation, setGeneration] = useState(0);
  const [open, setOpen] = useState(false);
  const [saveResult, setSaveResult] = useState<Extract<SaveResult, { ok: false }> | null>(null);
  const [loadResult, setLoadResult] = useState<Extract<LoadResult, { ok: false }> | null>(null);
  const [notice, setNotice] = useState('');
  const [json, setJson] = useState('');
  const state = session?.state;
  const pending = state?.battle?.pendingDuel;
  const ending = session?.ending;
  const locked = Boolean(pending || ending);
  let seedValid = false;
  if (seed.trim()) {
    try { seedPrng(Number(seed)); seedValid = true; } catch { /* The engine defines the seed domain. */ }
  }

  function initialize(next: Session | null) {
    setSession(next); setGeneration((id) => id + 1); setOpen(false);
    if (next) setDraftMode(next.state.ruleMode);
  }
  function openDrawer() { setJson(''); setSaveResult(null); setLoadResult(null); setNotice(''); setOpen(true); }
  function save(local: boolean) {
    const result = saveSession(session, local ? browserStorage : undefined);
    setSession(result.session); setSaveResult(result.ok ? null : result); setLoadResult(null);
    setNotice(result.ok ? (local ? '存档已写入此浏览器。' : 'JSON 下载已创建。') : '');
    if (result.ok && !local) downloadJson(result.payload);
  }
  function load(local: boolean) {
    const result = local ? loadSession(session, browserStorage) : importSession(session, json);
    setSaveResult(null); setNotice('');
    if (result.ok) { setLoadResult(null); initialize(result.session); }
    else { setSession(result.session); setLoadResult(result); }
  }
  function onCommand(command: Command) { setSession((current) => current ? runCommand(current, command) : null); }
  function onAi(scope: 'step' | 'turn') { setSession((current) => current ? runAi(current, scope) : null); }
  const active = state?.factions.find((item) => item.id === activeFactionId(state));

  return <>
    {!session || !state ? <main className="intro" data-testid="screen-new-game">
      <section className="intro-card" aria-labelledby="new-title">
        <span className="eyebrow">原创策略切片 · 桌面试玩</span><h1 id="new-title">五城战记</h1>
        <p>经营城池、派兵交战。相同规则、种子与指令序列会得到相同战局。</p>
        <form onSubmit={(event) => { event.preventDefault(); if (seedValid) initialize(startSession(draftMode, Number(seed))); }}>
          <fieldset><legend>选择节奏</legend><div className="actions two">
            {(['classic', 'modernized'] as const).map((mode) => <button className="mode-choice" type="button" key={mode} data-testid={`mode-${mode}`} aria-pressed={draftMode === mode} onClick={() => setDraftMode(mode)}>
              <strong>{modeLabel[mode]}</strong><span>{mode === 'classic' ? '精简指挥，不显示战术概率' : '支持批量内政、撤销及战术预览'}</span>
            </button>)}
          </div></fieldset>
          <label className="field">对局种子（0–4294967295）<input data-testid="seed-input" type="number" required min={0} max={4294967295} step={1} value={seed} onChange={(event) => setSeed(event.currentTarget.value)} /></label>
          <div className="actions two"><button className="primary" data-testid="btn-start-game" disabled={!seedValid} type="submit">开始新局</button>
            <button data-testid="btn-open-load" type="button" onClick={openDrawer}>读取已有存档</button></div>
        </form>
      </section>
    </main> : <main className="shell">
      <header className="hud" data-testid="hud-bar">
        <div className="brand"><span className="eyebrow">原创策略切片</span><strong>五城战记</strong></div>
        <dl>
          <div><dt>规则</dt><dd data-testid="hud-mode" data-mode={state.ruleMode}>{modeLabel[state.ruleMode]}</dd></div>
          <div><dt>日期</dt><dd data-testid="hud-date">{state.year} 年 {state.month + 1} 月</dd></div>
          <div><dt>行动方</dt><dd data-testid="hud-active-faction" data-faction={active?.id}>{active?.name ?? '中立'}</dd></div>
          <div><dt>战略命令</dt><dd data-testid="hud-commands">{active?.commandsRemaining ?? 0}</dd></div>
          <div><dt>阶段</dt><dd data-testid="hud-phase" data-phase={state.phase}>{phaseLabel[state.phase]}</dd></div>
          <div><dt>状态摘要</dt><dd className="digest" data-testid="hud-digest">{stateDigest(state)}</dd></div>
        </dl>
        <div className="hud-actions"><button data-testid="btn-save-load" disabled={locked} onClick={openDrawer}>存档／读档</button><button data-testid="btn-new-game" disabled={locked} onClick={() => initialize(null)}>新游戏</button></div>
      </header>
      {state.battle ? <BattleScreen key={`${generation}-${state.battle.id}`} session={session} onCommand={onCommand} onAi={onAi} />
        : <StrategicScreen key={generation} session={session} onCommand={onCommand} onAi={onAi} />}
      <EventLog session={session} />
    </main>}
    {open && !locked && <Dialog testId="modal-save-load" label="存档与读档" onDismiss={() => setOpen(false)}>
      <div className="panel-heading"><div><span className="eyebrow">本地存档</span><h2>存档与读档</h2></div><button data-testid="btn-close-save-load" onClick={() => setOpen(false)}>关闭</button></div>
      <p>浏览器保留一个手动存档。导出或导入 JSON 不会覆盖本地存档。</p>
      <div className="actions two">
        <button data-testid="btn-save-local" disabled={!session} onClick={() => save(true)}>保存到浏览器</button>
        <button data-testid="btn-load-local" onClick={() => load(true)}>读取浏览器存档</button>
        <button data-testid="btn-export-json" disabled={!session} onClick={() => save(false)}>导出 JSON</button>
      </div>
      <label className="field">粘贴存档 JSON<textarea data-testid="input-import-json" rows={8} spellCheck={false} value={json} onChange={(event) => setJson(event.currentTarget.value)} /></label>
      <button className="primary" data-testid="btn-import-json" onClick={() => load(false)}>导入 JSON</button>
      {notice && <p role="status" data-testid="save-notice">{notice}</p>}
      {saveResult && <p role="alert" className="error" data-testid="save-error-banner" data-event-type="event-save-rejected" data-restore-point={saveResult.lastRestorePoint?.kind}>
        {saveIssueLabel[saveResult.issue]}{saveResult.lastRestorePoint && <> 最近恢复点：{restoreLabel[saveResult.lastRestorePoint.kind]}（{saveResult.lastRestorePoint.kind}），{saveResult.lastRestorePoint.month + 1} 月 · 步 {saveResult.lastRestorePoint.step}。已有存档未覆盖。</>}
      </p>}
      {loadResult && <p role="alert" className="error" data-testid="load-error-banner" data-event-type="event-load-rejected">{loadIssueLabel[loadResult.issue]} 当前战局与原存档不变。</p>}
    </Dialog>}
    {pending && state?.battle && <Dialog testId="modal-pending-duel" label="单挑等待回应">
      <span className="eyebrow">战场抉择</span><h2>单挑等待回应</h2>
      <p>{state.battle.units.filter((unit) => unit.id === pending.challengerUnitId || unit.id === pending.challengedUnitId).map((unit) => unitName(state, unit)).join(' 对阵 ')}</p>
      <p>接受后将结算单挑；拒绝会损失应战方少量兵力。回应前战局暂停。</p>
      <div className="actions two"><button className="primary" data-testid="duel-accept" onClick={() => onCommand({ type: 'battleRespondDuel', response: 'accept' })}>接受单挑</button>
        <button data-testid="duel-decline" onClick={() => onCommand({ type: 'battleRespondDuel', response: 'decline' })}>拒绝单挑</button></div>
    </Dialog>}
    {ending && <Dialog testId="modal-ending" label="战局结束" ending={ending}>
      <span className="eyebrow">战局封口</span><h2>{ending === 'unification' ? '统一' : '败亡'}</h2>
      <p>{ending === 'unification' ? '苍岚军赢得最终胜利。' : '苍岚军失去最后的城池。'} 此战局已结束。</p>
      <button className="primary" data-testid="ending-new-game" onClick={() => initialize(null)}>返回新游戏</button>
    </Dialog>}
  </>;
}
