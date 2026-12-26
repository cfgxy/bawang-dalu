import { useState } from 'react';
import { createGame } from '@bawang-dalu/core-sim';
import type { AiDifficulty, GameOptions, GameRules, RuleMode, Ruleset, ScenarioId } from '@bawang-dalu/core-sim';
import { FactionEmblem } from './assets/FactionEmblem.js';
import { aiDifficultyLabel, modeLabel, scenarioLabel, scenarioTitle, tacticEffect, troopLabel } from './labels.js';

const lineup = createGame('classic', 1, { scenarioId: 'national-campaign' });
const scenarioOrder: ScenarioId[] = ['national-campaign', 'five-city'];
const modes = ['classic', 'modernized'] as const;
const difficulties = ['standard', 'advanced'] as const;
type Info = 'load' | 'tutorial' | 'help' | 'codex';

export function NewGame({ seed, seedValid, mode, scenario, ruleset, gameRules = { noAgingDeath: true, noBattleDeath: true, resourceTier: 'standard' }, onGameRules = () => {}, onSeed, onMode, onScenario, onRuleset, onOpen, onStart, onCustomFaction = () => {} }: {
  seed: string; seedValid: boolean; mode: RuleMode; scenario: ScenarioId;
  ruleset: Ruleset; gameRules: GameRules; onGameRules: (rules: GameRules) => void;
  onSeed: (seed: string) => void; onMode: (mode: RuleMode) => void; onScenario: (scenario: ScenarioId) => void;
  onRuleset: (ruleset: Ruleset) => void;
  onOpen: (kind: Info) => void; onStart: (options: GameOptions) => void; onCustomFaction: () => void;
}) {
  const [playerFactionId, setFaction] = useState('faction-001');
  const [difficulty, setDifficulty] = useState<AiDifficulty>('standard');
  return <main className="intro" data-testid="screen-new-game">
    <section className="intro-card" aria-labelledby="new-title">
      <div className="intro-heading"><div><span className="eyebrow">汉末风云 · 三国策略</span><h1 id="new-title">{scenarioTitle[scenario]}</h1></div><span className="campaign-seal" aria-label="离线战役">汉末<br />战图</span></div>
      {scenario === 'national-campaign' && <><h2 className="chapter-title">建安五年 · 官渡风云</h2>
        <p className="historical-note">以建安五年为背景；开局势力与驻地为剧本编排，旗印、肖像与舆图为原创示意。</p></>}
      <p>{scenario === 'national-campaign' ? '河北旌旗南下，中原隔河相持。江东、荆襄与巴蜀各据其地，徐淮又成争途。择一方帅旗，经营城池，整编将领。' : '以五城演练经营与行军。相同规则、种子与指令序列将复现同一战局。'}</p>
      <form onSubmit={(event) => {
        event.preventDefault();
          if (seedValid) onStart({ scenarioId: scenario, ...(scenario === 'national-campaign' ? { playerFactionId, ruleset, ...(ruleset === 'v3-p2' ? { gameRules } : {}) } : { ruleset: 'v2' }), ...(mode === 'modernized' ? { aiDifficulty: difficulty } : {}) });
      }}>
        <fieldset><legend>战役剧本</legend><div className="actions two">
          {scenarioOrder.map((id) => <button type="button" key={id} data-testid={`scenario-${id}`} aria-pressed={scenario === id} onClick={() => { onScenario(id); onRuleset(id === 'national-campaign' ? 'v3-p2' : 'v2'); }}>{scenarioLabel[id]}</button>)}
        </div></fieldset>
        {scenario === 'national-campaign' && <fieldset data-testid="ruleset-choice"><legend>规则版本</legend><div className="actions two">
          <button type="button" data-testid="ruleset-v3-p2" aria-pressed={ruleset === 'v3-p2'} onClick={() => onRuleset('v3-p2')}>v3.0 完整版</button>
          <button type="button" data-testid="ruleset-v3-p1" aria-pressed={ruleset === 'v3-p1'} onClick={() => onRuleset('v3-p1')}>v3.0 战棋版</button>
          <button type="button" data-testid="ruleset-v2" aria-pressed={ruleset === 'v2'} onClick={() => onRuleset('v2')}>v2.0 经典版</button>
        </div></fieldset>}
        {scenario === 'national-campaign' && ruleset === 'v3-p2' && <fieldset data-testid="newgame-rules" className="newgame-rules"><legend>开局规则</legend>
          <label><input data-testid="rule-no-aging-death" type="checkbox" checked={gameRules.noAgingDeath} onChange={(event) => onGameRules({ ...gameRules, noAgingDeath: event.currentTarget.checked })} />不老死 <small>关闭后 70 岁以上确证生年将领年末检定</small></label>
          <label><input data-testid="rule-no-battle-death" type="checkbox" checked={gameRules.noBattleDeath} onChange={(event) => onGameRules({ ...gameRules, noBattleDeath: event.currentTarget.checked })} />不战死 <small>关闭后零兵未俘参战将领 5% 检定</small></label>
          <div role="radiogroup" aria-label="资源档" className="resource-tier">{([['tight', '紧缩 90%'], ['standard', '标准 100%'], ['abundant', '丰裕 110%']] as const).map(([id, label]) => <label key={id}><input data-testid={`rule-resource-${id}`} type="radio" name="resource-tier" checked={gameRules.resourceTier === id} onChange={() => onGameRules({ ...gameRules, resourceTier: id })} />{label}</label>)}</div>
        </fieldset>}
        {scenario === 'national-campaign' && <fieldset><legend>执掌势力</legend><div className="faction-choices">
          {lineup.factions.map(({ id, name }, index) => {
            const seat = ['中原·司兖', '河北·冀并', '江东·扬州', '荆州·襄汉', '益州·巴蜀', '徐淮·沛豫'][index];
            const cities = lineup.cities.filter(({ factionId }) => factionId === id);
            const officers = lineup.officers.filter(({ factionId }) => factionId === id).length;
            const force = cities.reduce((sum, city) => sum + city.garrison, 0);
            const tier = force >= 600 ? '强' : force >= 480 ? '中' : '弱';
            return <button type="button" key={id} className="faction-choice" data-testid={`faction-choice-${id}`} aria-pressed={id === playerFactionId} onClick={() => setFaction(id)}>
              <FactionEmblem factionId={id} name={name} size={44} />
              <span><strong>{name}</strong><small>{seat} · {tier}势</small><small>{cities.length} 城 · {officers} 将</small></span>
            </button>;
          })}
        </div></fieldset>}
        <fieldset><legend>选择节奏</legend><div className="actions two">
          {modes.map((item) => <button className="mode-choice" type="button" key={item} data-testid={`mode-${item}`} aria-pressed={mode === item} onClick={() => onMode(item)}>
            <strong>{modeLabel[item]}{item === 'modernized' ? '（推荐）' : ''}</strong><span>{item === 'classic' ? '精简指挥，不显示战术概率；全国他国交兵自动后台结算，可开启手动步进' : '批量内政、撤销及战术预览；全国默认自动交接行动权'}</span>
          </button>)}
        </div></fieldset>
        <div className="intro-settings">
          <label className="field">对局种子 <small>0–4294967295</small><input data-testid="seed-input" type="number" required min={0} max={4294967295} step={1} value={seed} onChange={(event) => onSeed(event.currentTarget.value)} /></label>
          {mode === 'modernized' && <fieldset><legend>电脑难度</legend><div className="actions two">
            {difficulties.map((item) => <button type="button" key={item} data-testid={`ai-diff-${item}`} aria-pressed={difficulty === item} onClick={() => setDifficulty(item)}>{aiDifficultyLabel[item]}</button>)}
          </div></fieldset>}
        </div>
        <div className="intro-actions"><button className="primary" data-testid="btn-start-game" disabled={!seedValid} type="submit">开始新局</button>
          <button type="button" data-testid="btn-open-codex" onClick={() => onOpen('codex')}>群英图鉴</button>
          {scenario === 'national-campaign' && ruleset === 'v3-p2' && <button type="button" data-testid="btn-open-custom-faction" onClick={onCustomFaction}>穿越者诸侯</button>}
          <button data-testid="btn-open-load" type="button" onClick={() => onOpen('load')}>读取存档</button>
          <button data-testid="btn-open-tutorial" type="button" onClick={() => onOpen('tutorial')}>入门教学</button>
          <button data-testid="btn-open-help" type="button" onClick={() => onOpen('help')}>规则帮助</button></div>
      </form>
    </section>
  </main>;
}

const lesson = [
  ['选择战役', '初次游玩可从「中原初战」五城教学剧本开始。「汉末群雄」以建安五年官渡相持为背景，六支帅旗可择其一。对局种子可用于重现战局。'],
  ['经营城池', '点选己方城池，查看粮、金、守军与城防。点击驻将头像可选为指令将领。每月每方四枚兵符；交权后让电脑行动。'],
  ['派兵交锋', '选择驻将与直连城池发起远征。战术地图上先选部队，再点虚线可达格直接移动，或选择目标攻击、施计。单挑时须回应。'],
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
    <div className="guide-step"><h3>经典与现代</h3><p>经典节奏隐去战术概率；推荐的现代改良提供预览、批量内政、预警和撤销。撤销不能越过随机判定、交权、出征或读档。全国剧本两种节奏均在后台结算他国交兵；如需逐步查看电脑军令，可开启「手动步进 AI」。</p></div>
    <div className="guide-step"><h3>外交、委任与存档</h3><p>向存续势力提议停战，或劝降明显弱小的邻敌。俘虏可安置说服、释放或遣散。委任只执行内政和城防。月初轮存三份，不覆盖手动档。</p></div>
  </>;
}
