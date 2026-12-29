import { useRef, useState } from 'react';
import { createGame } from '@bawang-dalu/core-sim';
import type { AiDifficulty, GameOptions, GameRules, RuleMode } from '@bawang-dalu/core-sim';
import { FactionEmblem } from './assets/FactionEmblem.js';
import { OfficerPortrait } from './assets/OfficerPortrait.js';
import { GameCanvas } from './GameCanvas.js';
import { cityPosition } from './strategicMap.js';
import { aiDifficultyLabel, modeLabel, scenarioTitle, tacticEffect, troopLabel } from './labels.js';

const lineup = createGame('classic', 1, { scenarioId: 'national-campaign' });
const modes = ['classic', 'modernized'] as const;
const difficulties = ['standard', 'advanced'] as const;
type Info = 'load' | 'tutorial' | 'help' | 'codex';
export type OpeningPlan = { factionId: string; title: string; fromCityId: string; toCityId: string; note: string };
const FACTION_DILEMMAS: Record<string, { advantage: string; danger: string; plans: [OpeningPlan, OpeningPlan] }> = {
  'faction-001': { advantage: '四城连成中原腹地，粮令与名将储备充足。', danger: '下邳与洛阳两翼相隔，前线摊开后补给容易分散。', plans: [
    { factionId: 'faction-001', title: '东出濮阳', fromCityId: 'city-001', toCityId: 'city-004', note: '一跳接官渡要道，扩大兖豫缓冲，代价是东线立刻承压。' },
    { factionId: 'faction-001', title: '南稳汝南', fromCityId: 'city-001', toCityId: 'city-022', note: '一跳接颍汝官道，稳住南翼，收益是把侧后连成一线。' },
  ] },
  'faction-002': { advantage: '邺城、南皮、北平据河北北部，易守北线。', danger: '南下通道受晋阳与濮阳牵制，向南推进会拉长战线。', plans: [
    { factionId: 'faction-002', title: '争夺濮阳', fromCityId: 'city-005', toCityId: 'city-004', note: '一跳接官渡要道，逼近中原，代价是与强敌正面相接。' },
    { factionId: 'faction-002', title: '西取晋阳', fromCityId: 'city-005', toCityId: 'city-008', note: '一跳接并州山路，拓宽侧翼，代价是山地行军较慢。' },
  ] },
  'faction-003': { advantage: '江东三城互为支点，南线稳定且水网可守。', danger: '北上必经寿春或下邳，抢先扩张会暴露江淮门户。', plans: [
    { factionId: 'faction-003', title: '北争寿春', fromCityId: 'city-009', toCityId: 'city-024', note: '一跳接江淮水路，取得北进支点，代价是门户临敌。' },
    { factionId: 'faction-003', title: '西拓柴桑', fromCityId: 'city-009', toCityId: 'city-012', note: '一跳沿江联通荆州，收益是稳固长江中游通路。' },
  ] },
  'faction-004': { advantage: '襄阳、江陵、长沙沿江成带，可向南北调度。', danger: '新野与柴桑相邻势力，襄阳和江陵两头都可能受压。', plans: [
    { factionId: 'faction-004', title: '北守新野', fromCityId: 'city-013', toCityId: 'city-016', note: '一跳接宛洛通路，提前布防北门，代价是兵力向北集中。' },
    { factionId: 'faction-004', title: '东固柴桑', fromCityId: 'city-014', toCityId: 'city-012', note: '一跳沿江连通东线，稳住水路，收益是减少江陵孤立风险。' },
  ] },
  'faction-005': { advantage: '成都、梓潼、江州背靠蜀中山地，腹地稳固。', danger: '出蜀道路少，汉中与江陵方向都需提前经营。', plans: [
    { factionId: 'faction-005', title: '北扼汉中', fromCityId: 'city-018', toCityId: 'city-020', note: '一跳越秦岭栈道，封住北门，代价是山道运输损耗较高。' },
    { factionId: 'faction-005', title: '东联江陵', fromCityId: 'city-019', toCityId: 'city-014', note: '一跳沿江通向荆州，收益是打开东出走廊。' },
  ] },
  'faction-006': { advantage: '小沛、汝南夹在中原与江淮之间，转向灵活。', danger: '两城分处要冲，四面邻敌，守城与出征难以兼顾。', plans: [
    { factionId: 'faction-006', title: '依小沛争下邳', fromCityId: 'city-021', toCityId: 'city-023', note: '一跳沿泗水道连向下邳，补强东线，代价是直面徐州争夺。' },
    { factionId: 'faction-006', title: '汝南接新野', fromCityId: 'city-022', toCityId: 'city-016', note: '一跳接颍汝官道，打通南北转圜，代价是许昌方向门户受压。' },
  ] },
};

export function TitleScreen({ onNewGame, onOpen, onCustomFaction, muted, onMute, onAudioSettings }: { onNewGame: () => void; onOpen: (kind: Info) => void; onCustomFaction: () => void; muted: boolean; onMute: () => void; onAudioSettings: () => void }) {
  const relief = lineup;
  return <main className="title-screen" data-testid="screen-title">
    <div className="title-relief" aria-hidden="true"><GameCanvas state={relief} testId="" season="spring" /></div>
    <section className="title-copy"><span className="eyebrow">建安五年 · 官渡风云</span><h1>汉末风云</h1>
      <p className="title-hook">官渡之前，天下未定。展开二十四城山河舆图，择一方帅旗。</p>
      <nav className="title-menu" aria-label="主菜单">
        <button className="primary" data-testid="btn-title-new-game" onClick={onNewGame}>开启新局</button>
        <button data-testid="btn-open-load" onClick={() => onOpen('load')}>读取存档</button>
        <button data-testid="btn-open-codex" onClick={() => onOpen('codex')}>群英图鉴</button>
        <button data-testid="btn-open-custom-faction" onClick={onCustomFaction}>穿越者诸侯</button>
        <button data-testid="btn-open-tutorial" onClick={() => onOpen('tutorial')}>入门教学</button>
        <button data-testid="btn-open-help" onClick={() => onOpen('help')}>规则帮助</button>
        <button data-testid="title-audio-mute" aria-pressed={muted} onClick={onMute}>{muted ? '开启声音' : '主静音'}</button>
        <button data-testid="title-audio-settings" onClick={onAudioSettings}>调音</button>
      </nav>
    </section>
  </main>;
}

export function NewGame({ seed, seedValid, mode, step, playerFactionId, onFaction, onStep, onBackTitle, gameRules = { noAgingDeath: true, noBattleDeath: true, resourceTier: 'standard' }, onGameRules = () => {}, onSeed, onMode, onOpen, onStart, onCustomFaction = () => {}, onPlan = () => {} }: {
  seed: string; seedValid: boolean; mode: RuleMode;
  step: 1 | 2; playerFactionId: string; onFaction: (id: string) => void; onStep: (step: 1 | 2) => void; onBackTitle: () => void;
  gameRules: GameRules; onGameRules: (rules: GameRules) => void;
  onSeed: (seed: string) => void; onMode: (mode: RuleMode) => void;
  onOpen: (kind: Info) => void; onStart: (options: GameOptions) => void; onCustomFaction: () => void; onPlan?: (plan: OpeningPlan | null) => void;
}) {
  const [difficulty, setDifficulty] = useState<AiDifficulty>('standard');
  const [inspectedCity, setInspectedCity] = useState('');
  const [selectedPlan, setSelectedPlan] = useState<OpeningPlan | null>(null);
  const [rulerPan, setRulerPan] = useState({ x: 0, y: 0 });
  const rulerDrag = useRef<{ pointer: number; x: number; y: number; panX: number; panY: number; moved: boolean } | null>(null);
  const suppressRulerClick = useRef(false);
  const selected = lineup.factions.find(({ id }) => id === playerFactionId) ?? lineup.factions[0]!;
  const ruler = lineup.officers.find(({ id }) => id === selected.rulerOfficerId) ?? lineup.officers[0]!;
  const owned = lineup.cities.filter(({ factionId }) => factionId === selected.id);
  const dilemma = FACTION_DILEMMAS[selected.id]!;
  const plan = selectedPlan?.factionId === selected.id ? selectedPlan : null;
  const hosted = lineup.officers.filter(({ factionId }) => factionId === selected.id);
  const relief = lineup;
  const selectCity = (id: string) => { const city = lineup.cities.find((item) => item.id === id); if (city?.factionId) { onFaction(city.factionId); setSelectedPlan(null); onPlan(null); } setInspectedCity(city?.name ?? ''); };
  return <main className={`intro newgame step-${step}`} data-testid="screen-new-game">
    <section className="intro-card" aria-labelledby="new-title">
      <header className="newgame-header"><button type="button" data-testid="btn-back-title" onClick={onBackTitle}>返回标题</button><div className="newgame-steps" aria-label="开局步骤">
        {(['壹 择主', '贰 确认'] as const).map((label, index) => <button type="button" key={label} aria-current={step === index + 1 ? 'step' : undefined} onClick={() => onStep((index + 1) as 1 | 2)}>{label}</button>)}
      </div></header>
      <div className="intro-heading"><div><span className="eyebrow">汉末风云 · 三国策略</span><h1 id="new-title">汉末群雄</h1></div><span className="campaign-seal" aria-label="离线战役">汉末<br />战图</span></div>
      {step === 1 && <section data-testid="newgame-step-ruler" className="ruler-step">
        <h2 className="chapter-title">壹 择主 · 二十四城山河舆图</h2>
        <div className="ruler-map" data-testid="newgame-atlas" onPointerDown={(event) => { rulerDrag.current = { pointer: event.pointerId, x: event.clientX, y: event.clientY, panX: rulerPan.x, panY: rulerPan.y, moved: false }; }} onPointerMove={(event) => { const drag = rulerDrag.current; if (!drag || drag.pointer !== event.pointerId) return; const dx = event.clientX - drag.x, dy = event.clientY - drag.y; if (Math.hypot(dx, dy) < 6 && !drag.moved) return; if (!drag.moved) { drag.moved = true; event.currentTarget.setPointerCapture(event.pointerId); } const box = event.currentTarget.getBoundingClientRect(); setRulerPan({ x: Math.max(box.width * -.2, Math.min(0, drag.panX + dx)), y: Math.max(box.height * -.2, Math.min(0, drag.panY + dy)) }); }} onPointerUp={() => { const drag = rulerDrag.current; rulerDrag.current = null; if (drag?.moved) { suppressRulerClick.current = true; window.setTimeout(() => { suppressRulerClick.current = false; }, 0); } }} onPointerCancel={() => { rulerDrag.current = null; }}>
          <div className="ruler-world" style={{ transform: `translate3d(${rulerPan.x}px, ${rulerPan.y}px, 0)` }}><GameCanvas state={relief} selectedCity={owned[0]?.id ?? ''} season="spring" layers={{ factions: true, supply: false, forces: false, roads: true }} testId="" />
          {plan && (() => { const from = lineup.cities.find(({ id }) => id === plan.fromCityId)!; const to = lineup.cities.find(({ id }) => id === plan.toCityId)!; const a = cityPosition(relief, from, lineup.cities.indexOf(from)); const b = cityPosition(relief, to, lineup.cities.indexOf(to)); return <svg className="ruler-plan-overlay" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><line x1={a[0] * 100} y1={a[1] * 100} x2={b[0] * 100} y2={b[1] * 100} /><circle cx={b[0] * 100} cy={b[1] * 100} r="1.7" /></svg>; })()}
          <div className="city-overlay" role="group" aria-label="选择城池">{lineup.cities.map((city, index) => { const [x, y] = cityPosition(relief, city, index); return <button key={city.id} className="city-button national" style={{ left: `${x * 100}%`, top: `${y * 100}%`, '--faction-ink': city.factionId ? '#BCA16C' : '#9EAAA0' } as React.CSSProperties} data-testid={`city-btn-${city.id}`} aria-pressed={city.factionId === playerFactionId} onClick={(event) => { if (suppressRulerClick.current) { event.preventDefault(); suppressRulerClick.current = false; return; } selectCity(city.id); }}>{city.name}</button>; })}</div></div>
        </div><aside className="ruler-dossier"><span className="eyebrow">帅旗档案 · 建安五年</span><div className="ruler-portrait"><OfficerPortrait officer={ruler} size={128} eager /><div><h2>{selected.name}</h2><span>{ruler.courtesyName ?? ''}</span></div></div>
          <p>{ruler.bio?.slice(0, 190) ?? `${ruler.name}据守${owned[0]?.name ?? '本城'}，以所辖诸城经营军政。`}</p><dl className="ruler-stats"><div><dt>属城数</dt><dd>{owned.length}</dd></div><div><dt>驻将数</dt><dd>{hosted.length}</dd></div><div><dt>守军合计</dt><dd>{owned.reduce((sum, city) => sum + city.garrison, 0)}</dd></div></dl><p className="owned-cities">属城：{owned.map(({ name }) => name).join('、')}</p>
          <section className="ruler-dilemma" data-testid="ruler-dilemma"><p><strong>优势（你有什么）</strong> · {dilemma.advantage}</p><p><strong>危机（你最怕什么）</strong> · {dilemma.danger}</p><div><strong>开局两条路</strong>{dilemma.plans.map((choice, index) => <button type="button" key={choice.title} data-testid={`opening-plan-${index}`} aria-pressed={plan?.title === choice.title} onClick={() => { setSelectedPlan(choice); onPlan(choice); }}>{choice.title}</button>)}</div>{plan && <p role="status">{plan.note}</p>}</section>
          <div className="faction-choices">{lineup.factions.map(({ id, name }) => <button type="button" className="faction-choice" key={id} data-testid={`faction-choice-${id}`} aria-pressed={id === playerFactionId} onClick={() => { onFaction(id); setSelectedPlan(null); onPlan(null); }}><FactionEmblem factionId={id} name={name} size={32} /><strong>{name}</strong></button>)}</div>
          <p role="status">{inspectedCity ? `所指：${inspectedCity}` : '择一方帅旗，或点选其属城。'}</p>
        </aside><div className="intro-actions"><button onClick={onBackTitle}>返回标题</button><button data-testid="newgame-next-ruler" className="primary" onClick={() => onStep(2)}>下一步：确认</button></div>
      </section>}
      <form onSubmit={(event) => {
        event.preventDefault();
          if (seedValid) onStart({ scenarioId: 'national-campaign', playerFactionId, gameRules, ...(mode === 'modernized' ? { aiDifficulty: difficulty } : {}) });
      }}>
        {step === 2 && <section data-testid="newgame-step-confirm">
        <h2 className="chapter-title">贰 确认 · {selected.name}统率汉末战局</h2>
        <fieldset data-testid="newgame-rules" className="newgame-rules"><legend>开局规则</legend>
          <label><input data-testid="rule-no-aging-death" type="checkbox" checked={gameRules.noAgingDeath} onChange={(event) => onGameRules({ ...gameRules, noAgingDeath: event.currentTarget.checked })} />不老死 <small>关闭后 70 岁以上确证生年将领年末检定</small></label>
          <label><input data-testid="rule-no-battle-death" type="checkbox" checked={gameRules.noBattleDeath} onChange={(event) => onGameRules({ ...gameRules, noBattleDeath: event.currentTarget.checked })} />不战死 <small>关闭后零兵未俘参战将领 5% 检定</small></label>
          <div role="radiogroup" aria-label="资源档" className="resource-tier">{([['tight', '紧缩 90%'], ['standard', '标准 100%'], ['abundant', '丰裕 110%']] as const).map(([id, label]) => <label key={id}><input data-testid={`rule-resource-${id}`} type="radio" name="resource-tier" checked={gameRules.resourceTier === id} onChange={() => onGameRules({ ...gameRules, resourceTier: id })} />{label}</label>)}</div>
        </fieldset>
        <fieldset><legend>选择节奏</legend><div className="actions two">
          {modes.map((item) => <button className="mode-choice" type="button" key={item} data-testid={`mode-${item}`} aria-pressed={mode === item} onClick={() => onMode(item)}>
            <strong>{modeLabel[item]}{item === 'modernized' ? '（推荐）' : ''}</strong><span>{item === 'classic' ? '精简指挥，不显示战术概率；全国他国交兵自动后台结算，可开启手动步进' : '批量内政、撤销及战术预览；全国默认自动交接行动权'}</span>
          </button>)}
        </div></fieldset>
        <div className="intro-settings">
          <label className="field">对局种子 <small>0–4294967295</small><span className="seed-control"><input data-testid="seed-input" type="number" required min={0} max={4294967295} step={1} value={seed} onChange={(event) => onSeed(event.currentTarget.value)} /><button type="button" data-testid="btn-randomize-seed" onClick={() => onSeed(String(1 + Math.floor(Math.random() * 999999)))}>换一局势</button></span><small>仅影响寻访/招贤与战局随机检定，不改城池版图</small></label>
          {mode === 'modernized' && <fieldset><legend>电脑难度</legend><div className="actions two">
            {difficulties.map((item) => <button type="button" key={item} data-testid={`ai-diff-${item}`} aria-pressed={difficulty === item} onClick={() => setDifficulty(item)}>{aiDifficultyLabel[item]}</button>)}
          </div></fieldset>}
        </div>
        <div className="intro-actions"><button type="button" onClick={() => onStep(1)}>上一步</button><button className="primary" data-testid="btn-start-game" disabled={!seedValid} type="submit">确认开局</button></div>
        </section>}
      </form>
    </section>
  </main>;
}

const lesson = [
  ['选择帅旗', '汉末群雄以二十四城山河舆图展开，六支帅旗可择其一。对局种子可用于重现战局。'],
  ['经营城池', '点选己方城池，查看粮、金、守军与城防。点击驻将头像可选为指令将领。每月兵符按属城数量配给（曹操开局四城四令，其余诸侯二至三城三令）；交权后让电脑行动。'],
  ['派兵交锋', '选择驻将与直连城池发起远征。火焰纹章式战术浮层支持移动后攻击、施计、单挑、灭火与待机；选择目标后查看战前预测并确认。单挑时须回应。'],
  ['谋划长局', '总览可定位城池和将领、查看停战及俘虏。月初自动轮存三份；手动存档请在战斗外进行。'],
] as const;
export function Tutorial({ onClose }: { onClose: () => void }) {
  const [page, setPage] = useState(0);
  const [title, text] = lesson[page]!;
  return <>
    <div className="panel-heading"><h2>入门教学</h2><button data-testid="btn-close-tutorial" onClick={onClose}>关闭</button></div>
    <article className="guide-step" aria-live="polite"><span className="eyebrow">建安行军简 · 第 {page + 1}／{lesson.length} 步</span><h3>{title}</h3><p>{text}</p></article>
    <div className="actions two"><button data-testid="tutorial-prev" disabled={page === 0} onClick={() => setPage(page - 1)}>上一步</button><button data-testid="tutorial-next" disabled={page === lesson.length - 1} onClick={() => setPage(page + 1)}>下一步</button></div>
  </>;
}

export function Help({ onClose }: { onClose: () => void }) {
  return <>
    <div className="panel-heading"><h2>规则速查</h2><button data-testid="btn-close-help" onClick={onClose}>关闭</button></div>
    <div className="guide-step"><h3>兵种与计谋</h3><p>{troopLabel.mobile}善于行军；{troopLabel.guard}擅长守备；{troopLabel.naval}适合水域。</p>
      <ul>{lineup.tactics.map((tactic) => <li key={tactic.id}><strong>{tactic.name}</strong> · {tacticEffect[tactic.id as keyof typeof tacticEffect]}</li>)}</ul><p>施计须满足将领习得、目标、距离和体力条件。</p></div>
    <div className="guide-step"><h3>战场指挥</h3><p>二十四城战役使用火焰纹章式地图浮层多级菜单。先选己方部队，再选择移动、攻击、计谋、单挑、灭火或待机；目标确认卡会展示伤害、反击和地形信息。结束回合后可手动步进电脑行动。</p></div>
    <div className="guide-step"><h3>外交、委任与存档</h3><p>向存续势力提议停战，或劝降明显弱小的邻敌。俘虏可安置说服、释放或遣散。委任只执行内政和城防。月初轮存三份，不覆盖手动档。</p></div>
  </>;
}
