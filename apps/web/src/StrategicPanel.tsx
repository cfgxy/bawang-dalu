import { useEffect, useMemo, useRef, useState, type Ref, type RefCallback } from 'react';
import { estimateCityDefenseForce, findConnectedFriendlyRetreatCities, marketFoodPrices, previewLevyV36, previewTransportSupply, type City, type Command, type DelegationPolicy, type DomesticCommand, type Officer } from '@bawang-dalu/core-sim';
import { canRunAi, previewSessionCommand, type Session } from './controller.js';
import { OfficerDetail } from './OfficerDetails.js';
import { OfficerPortrait } from './assets/OfficerPortrait.js';
import { MonthlyBriefing } from './MonthlyBriefing.js';
import { RearDelegationPanel } from './RearDelegationPanel.js';
import type { Briefing } from './briefing.js';
import { cityRank, neighborId, rankLabel, routeLabel } from './strategicMap.js';
import { delegationDisclaimer, delegationLabel, domesticLabel, factionName } from './labels.js';
import { reasonLabel } from './labels.js';

type Dock = 'domestic' | 'personnel' | 'military' | 'diplomacy' | 'intel';
type Action = { slug: string; label: string };
const title: Record<Dock, string> = { domestic: '内政', personnel: '人事', military: '军事', diplomacy: '外交', intel: '情报' };
const actions: Record<Dock, Action[]> = {
  domestic: [{ slug: 'develop-farm', label: '发展农田' }, { slug: 'develop-commerce', label: '发展商贸' }, { slug: 'pacify-city', label: '安抚城池' }, { slug: 'build-defense', label: '修筑城防' }, { slug: 'trade-food', label: '米市交易' }, { slug: 'batch-domestic', label: '批量内政' }, { slug: 'city-delegation', label: '城市委任' }, { slug: 'undo', label: '撤销上令' }],
  personnel: [{ slug: 'search-city', label: '寻访名士' }, { slug: 'recruit-officer', label: '登庸在野' }, { slug: 'prisoners', label: '俘虏处置' }, { slug: 'reward-officer', label: '赏赐将领' }, { slug: 'move-officer', label: '调动将领' }, { slug: 'transfer-equipment', label: '调配装备' }, { slug: 'stationed-officers', label: '驻城将领' }],
  military: [{ slug: 'expedition', label: '出征攻城' }, { slug: 'levy', label: '征募守军' }, { slug: 'transport', label: '运送粮金' }],
  diplomacy: [{ slug: 'diplomacy-truce', label: '势力关系与停战' }, { slug: 'diplomacy-prisoners', label: '俘虏总览' }, { slug: 'diplomacy-surrender', label: '劝降势力' }],
  intel: [{ slug: 'briefing', label: '月度军情简报' }, { slug: 'rear-delegation', label: '后方委任' }, { slug: 'dashboard', label: '行军总览' }, { slug: 'codex', label: '群英图鉴' }, { slug: 'auto-ai', label: '自动推演' }],
};

export function StrategicPanel({ session, city, activeDock, onCommand, onAi, summaryHostRef, briefing, briefingRef, manualAi, onManualAi, onClose, onOpenDashboard, onOpenCodex, restoredTarget, onConsumeRestoredTarget, cityCardCollapsed, onToggleCityCard }: {
  session: Session; city: City; activeDock: Dock | null; onCommand: (command: Command) => void; onAi: (scope: 'step' | 'turn' | 'all') => void;
  summaryHostRef: RefCallback<HTMLDivElement>; briefing: Briefing | null; briefingRef: Ref<HTMLDetailsElement>; manualAi: boolean; onManualAi: (enabled: boolean) => void;
  onClose: () => void; onOpenDashboard: (diplomacy?: boolean) => void; onOpenCodex: () => void; restoredTarget?: { cityId: string; targetCityId: string } | null | undefined; onConsumeRestoredTarget: () => void;
  cityCardCollapsed: boolean; onToggleCityCard: () => void;
}) {
  const { state } = session; const playerId = state.factions.find((item) => item.player)?.id ?? state.activeFactionId;
  const own = city.factionId === playerId; const modernized = state.ruleMode === 'modernized'; const ai = canRunAi(session);
  const [action, setAction] = useState(''); const [detailId, setDetailId] = useState(''); const [targetId, setTargetId] = useState('');
  const [officerId, setOfficerId] = useState(''); const [amount, setAmount] = useState(''); const [resource, setResource] = useState<'food' | 'gold'>('food');
  const [equipmentId, setEquipmentId] = useState('');
  const [batchKind, setBatchKind] = useState<DomesticCommand['type']>('developFarm'); const [batchQueue, setBatchQueue] = useState<DomesticCommand[]>([]);
  const [withTroops, setWithTroops] = useState(false); const [policy, setPolicy] = useState<DelegationPolicy>('balanced');
  const actionButton = useRef<HTMLButtonElement | null>(null); const dockHeader = useRef<HTMLDivElement | null>(null);
  const rosterButton = useRef<HTMLButtonElement | null>(null);
  const category = activeDock ?? 'domestic'; const availableActions = actions[category].filter(({ slug }) => modernized || !['batch-domestic', 'undo', 'city-delegation'].includes(slug));
  const stationed = state.officers.filter((item) => city.stationedOfficers.includes(item.id));
  const idle = stationed.filter((item) => !item.actedStrategicThisTurn && item.stamina >= 15);
  const levyIdle = stationed.filter((item) => !item.actedStrategicThisTurn);
  const officer = state.officers.find((item) => item.id === officerId) ?? idle[0] ?? stationed[0];
  const edges = state.edges.filter((edge) => edge.from === city.id || edge.to === city.id);
  const adjacent = edges.map((edge) => ({ edge, city: state.cities.find((item) => item.id === neighborId(edge, city.id)) })).filter((item): item is { edge: typeof edges[number]; city: City } => Boolean(item.city));
  const truces = adjacent.filter(({ city: target }) => target.factionId && target.factionId !== playerId && state.diplomacy.some((relation) => relation.status === 'truce' && relation.factionIds.includes(playerId) && relation.factionIds.includes(target.factionId!)));
  const expeditionTargets = adjacent.filter(({ city: target }) => target.factionId !== playerId && !truceIds(truces).has(target.id));
  const connected = findConnectedFriendlyRetreatCities(state, playerId, city.id).map((id) => state.cities.find((item) => item.id === id)).filter((item): item is City => Boolean(item && item.id !== city.id));
  const selectedTarget = state.cities.find((item) => item.id === targetId);
  const quantity = Number(amount) || 0;
  const levyOfficer = state.officers.find((item) => item.id === officerId && levyIdle.some((candidate) => candidate.id === item.id)) ?? levyIdle[0];
  const levyPreview = levyOfficer ? previewLevyV36(city, levyOfficer, 10000, quantity) : null;
  const levyValidAmount = quantity > 0 && quantity % 10 === 0 && Boolean(levyPreview && quantity <= levyPreview.maxAffordableAmount);
  const formation = defaultFormation(stationed, city.garrison);
  const expeditionCommand: Command = { type: 'openPrebattle', factionId: playerId, sourceCityId: city.id, targetCityId: targetId, commanderId: formation[0]?.id ?? '', officerIds: formation.map((item) => item.id) };
  const expeditionPreview = targetId ? previewSessionCommand(session, expeditionCommand) : { valid: false, reason: '请选择出征目标' };
  const transportPreview = targetId ? previewTransportSupply(state, playerId, city.id, targetId, quantity, resource) : null;
  const transportCommandPreview = targetId ? previewSessionCommand(session, { type: 'transportSupply', factionId: playerId, fromCityId: city.id, toCityId: targetId, amount: quantity, resource }) : { valid: false, reason: '请选择目标城' };
  const hopCount = selectedTarget ? friendlyDistance(state, playerId, city.id, selectedTarget.id) : 0;
  const movementFood = officer && withTroops ? Math.max(1, Math.ceil((officer.troops + 50) / 40) * hopCount) : hopCount;
  const prices = marketFoodPrices(state.month, city.order ?? 50, city.commerce);
  const selectedDetail = state.officers.find((item) => item.id === detailId && city.stationedOfficers.includes(item.id));
  const closeAction = () => { setAction(''); setDetailId(''); setTargetId(''); setAmount(''); setOfficerId(''); };
  const back = () => { if (detailId) { setDetailId(''); rosterButton.current?.focus(); return; } closeAction(); actionButton.current?.focus(); };
  useEffect(() => { setAction(''); setDetailId(''); setTargetId(''); setAmount(''); setOfficerId(''); setEquipmentId(''); }, [city.id, category, activeDock]);
  useEffect(() => {
    if (!restoredTarget || restoredTarget.cityId !== city.id) return;
    setAction('expedition'); setTargetId(expeditionTargets.some(({ city: item }) => item.id === restoredTarget.targetCityId) ? restoredTarget.targetCityId : '');
    onConsumeRestoredTarget();
  }, [restoredTarget, city.id, expeditionTargets, onConsumeRestoredTarget]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || document.querySelector('dialog[open]') || (event.target instanceof Element && event.target.closest('select'))) return;
      if (selectedDetail) { event.preventDefault(); setDetailId(''); rosterButton.current?.focus(); return; }
      if (action) { event.preventDefault(); closeAction(); actionButton.current?.focus(); return; }
      if (activeDock) { event.preventDefault(); onClose(); }
    };
    window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey);
  }, [action, activeDock, selectedDetail, onClose]);
  const run = (command: Command) => { if (!ai && !session.ending && state.phase !== 'prebattle') onCommand(command); };
  const actionDef = availableActions.find((item) => item.slug === action);
  const commandBySlug = (slug: string): Command | undefined => {
    if (slug === 'develop-farm') return { type: 'developFarm', factionId: playerId, cityId: city.id, ...(officer ? { officerId: officer.id } : {}) };
    if (slug === 'develop-commerce') return { type: 'developCommerce', factionId: playerId, cityId: city.id, ...(officer ? { officerId: officer.id } : {}) };
    if (slug === 'pacify-city') return { type: 'pacifyCity', factionId: playerId, cityId: city.id, ...(officer ? { officerId: officer.id } : {}) };
    if (slug === 'build-defense') return { type: 'buildDefense', factionId: playerId, cityId: city.id, ...(officer ? { officerId: officer.id } : {}) };
    if (slug === 'search-city') return { type: 'searchCity', factionId: playerId, cityId: city.id, ...(officer ? { officerId: officer.id } : {}) };
    if (slug === 'recruit-officer') { const recruit = state.officers.find((item) => item.id === targetId && item.discoveryCityId === city.id && item.discovered && item.status === 'inactive'); return recruit ? { type: 'recruitOfficer', factionId: playerId, cityId: city.id, officerId: recruit.id } : undefined; }
    if (slug === 'reward-officer') return officer ? { type: 'rewardOfficer', factionId: playerId, officerId: officer.id, reward: 'gold', amount: quantity || 50 } : undefined;
    if (slug === 'transfer-equipment') { const equipment = state.equipment.find((item) => item.id === equipmentId) ?? state.equipment[0]; return officer && equipment ? { type: 'transferEquipment', factionId: playerId, officerId: officer.id, equipmentId: equipment.id } : undefined; }
    if (slug === 'move-officer') return officer && selectedTarget ? { type: 'moveOfficer', factionId: playerId, officerId: officer.id, toCityId: selectedTarget.id, withTroops } : undefined;
    return undefined;
  };
  const genericCommand = action ? commandBySlug(action) : undefined;
  const genericPreview = genericCommand ? previewSessionCommand(session, genericCommand) : { valid: false, reason: '请选择可执行命令' };

  if (!own && ['domestic', 'personnel', 'military'].includes(activeDock ?? '')) return <><header className="inspector-sticky-header"><strong>{city.name} · {title[activeDock!]}</strong><button className="drawer-close" type="button" data-testid="btn-dock-close" aria-label="收起指令抽屉" onClick={onClose}>收起 ×</button></header><section className="city-readonly-summary" data-testid="city-readonly-summary"><p>{city.factionId ? '此城不可施政' : '无主城 · 请选择己城出征'}</p><p>人口 {city.population} · 粮 {city.food} · 金 {city.gold} · 守军 {city.garrison} · 城防 {city.defense}</p><div aria-label="驻城将领">{stationed.map((item) => <button type="button" className="roster-chip" key={item.id} data-testid={`roster-officer-${item.id}`} onClick={() => setDetailId(item.id)}><OfficerPortrait officer={item} size={32} />{item.name}</button>)}</div>{selectedDetail && <OfficerDetail state={state} officer={selectedDetail} onClose={() => setDetailId('')} />}<p>相邻道路：{adjacent.map(({ city: item, edge }) => `${item.name} · ${routeLabel[edge.routeKind ?? 'road']}`).join('；') || '暂无'}</p></section></>;
  if (!activeDock && !own) return <section className="city-readonly-summary" data-testid="city-readonly-summary"><h2>{city.name}</h2><p>{city.factionId ? '此城不可施政' : '无主城 · 请选择己城出征'}</p><div aria-label="驻城将领">{stationed.map((item) => <button type="button" className="roster-chip" key={item.id} data-testid={`roster-officer-${item.id}`} onClick={() => setDetailId(item.id)}><OfficerPortrait officer={item} size={32} />{item.name}</button>)}</div>{selectedDetail && <OfficerDetail state={state} officer={selectedDetail} onClose={() => setDetailId("")} />}<p>相邻道路：{adjacent.map(({ city: item, edge }) => `${item.name} · ${routeLabel[edge.routeKind ?? 'road']}`).join('；') || '暂无'}</p></section>;
  if (!activeDock) return <>{cityCardCollapsed && <button type="button" className="city-card-expand" data-testid="btn-city-card-expand" onClick={onToggleCityCard}>展开城池摘要</button>}<section className="city-card" data-testid="city-card" data-collapsed={cityCardCollapsed}><div className="city-summary-host" ref={summaryHostRef} /><h2 data-testid="inspector-city">{city.name}<button type="button" className="city-card-collapse" data-testid="btn-city-card-collapse" aria-expanded={!cityCardCollapsed} onClick={onToggleCityCard}>{cityCardCollapsed ? '展开' : '收起 ×'}</button></h2>{!cityCardCollapsed && <div data-testid="inspector-city-stats"><p>{factionName(state, city.factionId)} · {rankLabel[cityRank(city)]}</p><p>粮 {city.food} · 金 {city.gold} · 守军 {city.garrison} · 城防 {city.defense}</p><p data-testid="city-food-horizon">粮草可支撑 {Math.floor(city.food / Math.max(1, Math.ceil(city.population / 1000)))} 月</p><div className="city-roster" aria-label="驻城将领">{stationed.map((item) => <button type="button" className="roster-chip" key={item.id} data-testid={`roster-officer-${item.id}`} onClick={() => setDetailId(item.id)}><OfficerPortrait officer={item} size={32} />{item.name}</button>)}</div>{selectedDetail && <OfficerDetail state={state} officer={selectedDetail} onClose={() => setDetailId("")} />}</div>}</section></>;
  return <>
    <header className="inspector-sticky-header" ref={dockHeader}>
      {action ? <button type="button" data-testid="strategic-back" onClick={back}>← 返回上级</button> : <strong>{city.name} · {title[category]}</strong>}
      {action && <strong>{selectedDetail?.name ?? actionDef?.label ?? '将领详情'}</strong>}
      <button className="drawer-close" type="button" data-testid="btn-dock-close" aria-label="收起指令抽屉" onClick={() => { closeAction(); onClose(); }}>收起 ×</button>
    </header>
    {!action ? <section className="strategic-submenu" data-testid="strategic-submenu" data-category={category} data-city-id={city.id}>
      {category === 'military' && <p className="military-prebattle-note" data-testid="military-prebattle-note">带兵与兵种在战前免费调整</p>}
      {availableActions.map((item) => <button key={item.slug} type="button" data-testid={`submenu-action-${item.slug}`} disabled={(ai && item.slug !== 'auto-ai') || state.phase === 'prebattle' || (!own && ['domestic', 'personnel', 'military'].includes(category))} ref={(node) => { if (node && action === item.slug) actionButton.current = node; }} onClick={(event) => { actionButton.current = event.currentTarget; setAction(item.slug); setTargetId(''); setAmount(item.slug === 'levy' && levyIdle[0] ? String(previewLevyV36(city, levyIdle[0]).maxAffordableAmount) : ''); setOfficerId(''); }}>{item.label}</button>)}
    </section> : <>
      <section className="strategic-action-body" data-testid="strategic-action" data-action={action} data-city-id={city.id}>
        {action === 'expedition' && <>
          <label className="field">出征目标<select data-testid="expedition-target" value={targetId} onChange={(event) => setTargetId(event.currentTarget.value)}><option value="">请选择出征目标</option>{expeditionTargets.map(({ city: item }) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
          {selectedTarget && (() => { const force = estimateCityDefenseForce(state, selectedTarget.id); return <p data-testid="expedition-target-meta">{factionName(state, selectedTarget.factionId)} · {rankLabel[cityRank(selectedTarget)]} · {routeLabel[adjacent.find(({ city: item }) => item.id === selectedTarget.id)?.edge.routeKind ?? 'road']} · 损耗 {adjacent.find(({ city: item }) => item.id === selectedTarget.id)?.edge.transitLoss ?? 0} · 守军估算 {force.totalFieldTroops + force.reserveGarrison}</p>; })()}
          {truces.length > 0 && <p className="muted">停战中 · 暂不可出征：{truces.map(({ city: item }) => item.name).join('、')}</p>}
          {!expeditionTargets.length && <p>暂无可进军的相邻城</p>}
          {!expeditionPreview.valid && <p className="error" data-testid="expedition-block-reason">{targetId ? reasonLabel(expeditionPreview.reason) : expeditionPreview.reason}</p>}
        </>}
        {action === 'levy' && <>
          <label className="field">执行将<select data-testid="levy-officer-select" value={levyOfficer?.id ?? ''} onChange={(event) => { const next = levyIdle.find((item) => item.id === event.currentTarget.value); setOfficerId(event.currentTarget.value); if (next) setAmount(String(previewLevyV36(city, next).maxAffordableAmount)); }}>{levyIdle.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
          <label className="field">征募数量<input type="number" step={10} min={0} data-testid="levy-amount" value={amount} onChange={(event) => setAmount(event.currentTarget.value)} /></label>
          {levyPreview && <div className="levy-preview" data-testid="levy-preview"><div>人口 / 民忠 <span data-testid="levy-population">{city.population}</span> / <span data-testid="levy-loyalty">{city.order ?? 50}</span></div><div>本次上限 <span data-testid="levy-cap">{levyPreview.levyCap}</span></div><div>耗金 / 耗粮 <span data-testid="levy-cost-gold">{levyPreview.goldCost}</span> / <span data-testid="levy-cost-food">{levyPreview.foodCost}</span></div><div>民忠变化 <span data-testid="levy-cost-loyalty">-{levyPreview.orderDelta}</span></div></div>}
          {quantity > 0 && quantity % 10 !== 0 && <p className="error">征募需按 10 人递增</p>}{quantity > (levyPreview?.maxAffordableAmount ?? 0) && <p className="error">超过本次征募上限</p>}
        </>}
        {action === 'move-officer' && <><label className="field">调动将领<select data-testid="move-officer-select" value={officer?.id ?? ''} onChange={(event) => setOfficerId(event.currentTarget.value)}>{idle.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label><label className="field">目标城<select data-testid="move-target" value={targetId} onChange={(event) => setTargetId(event.currentTarget.value)}><option value="">请选择己方目标城</option>{connected.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label><label className="check-field"><input type="checkbox" data-testid="input-with-troops" checked={withTroops} onChange={(event) => setWithTroops(event.currentTarget.checked)} />随身带兵调动</label><p>连通目标 {hopCount || '—'} 跳 · 预计耗粮 {movementFood}</p></>}
        {action === 'transport' && <><label className="field">目标城<select data-testid="transport-target" value={targetId} onChange={(event) => setTargetId(event.currentTarget.value)}><option value="">请选择目标城</option>{connected.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label><label className="field">资源<select data-testid="input-transport-resource" value={resource} onChange={(event) => setResource(event.currentTarget.value as 'food' | 'gold')}><option value="food">粮草</option><option value="gold">金钱</option></select></label><label className="field">数量<input type="number" data-testid="transport-amount" min={1} value={amount} onChange={(event) => setAmount(event.currentTarget.value)} /></label>{transportPreview && <p>距离 {transportPreview.distance ?? '不可达'} · 损耗 {transportPreview.loss} · 预计到账 {transportPreview.netArrival}</p>}{!transportCommandPreview.valid && <p className="error">{reasonLabel(transportCommandPreview.reason)}</p>}</>}
        {['develop-farm', 'develop-commerce', 'pacify-city', 'build-defense'].includes(action) && <><label className="field">执行将<select value={officer?.id ?? ''} onChange={(event) => setOfficerId(event.currentTarget.value)}>{idle.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label><p>城池当前状态：人口 {city.population} · 民忠 {city.order ?? 50} · 城防 {city.defense}。执行后费用与效果由核心规则结算。</p></>}
        {action === 'trade-food' && <><p>买入 {prices.buyPrice} 金／十粮 · 卖出 {prices.sellPrice} 金／十粮 · 月额度 {Math.floor(city.population / 100)}</p><label className="field">交易数量<input type="number" data-testid="input-market-amount" min={10} step={10} value={amount} onChange={(event) => setAmount(event.currentTarget.value)} /></label>{quantity > 0 && !previewSessionCommand(session, { type: 'tradeFood', factionId: playerId, cityId: city.id, amount: quantity, direction: 'buy' }).valid && <p className="error">{reasonLabel(previewSessionCommand(session, { type: 'tradeFood', factionId: playerId, cityId: city.id, amount: quantity, direction: 'buy' }).reason)}</p>}</>}
        {action === 'stationed-officers' && <>{selectedDetail ? <OfficerDetail state={state} officer={selectedDetail} onClose={() => setDetailId("")} /> : stationed.map((item) => <button type="button" className="roster-chip" key={item.id} data-testid={`roster-officer-${item.id}`} onClick={(event) => { rosterButton.current = event.currentTarget; setDetailId(item.id); }}>{item.name} · 兵力 {item.troops}</button>)}</>}
        {action === 'batch-domestic' && <section className="batch" data-testid="panel-batch-domestic"><h3>批量内政</h3><label className="field">命令<select value={batchKind} onChange={(event) => setBatchKind(event.currentTarget.value as DomesticCommand['type'])}><option value="developFarm">发展农田</option><option value="developCommerce">发展商贸</option><option value="pacifyCity">安抚城池</option><option value="buildDefense">修筑城防</option></select></label><button data-testid="action-batch-add" onClick={() => setBatchQueue((items) => [...items, batchKind === 'levyTroops' ? { type: batchKind, factionId: playerId, cityId: city.id, amount: 10 } : { type: batchKind, factionId: playerId, cityId: city.id }])}>加入队列</button><ol className="batch-list" data-testid="batch-queue">{batchQueue.map((item, index) => <li key={index}>{city.name} · {domesticLabel[item.type]}</li>)}{!batchQueue.length && <li>队列为空</li>}</ol><button data-testid="action-batch-commit" disabled={!batchQueue.length || ai} onClick={() => { run({ type: 'batchDomestic', factionId: playerId, commands: batchQueue }); setBatchQueue([]); }}>整体提交</button></section>}
        {action === 'city-delegation' && <section data-testid="panel-delegation"><p>{city.delegation ? delegationLabel[city.delegation] : delegationDisclaimer}</p><label className="field">委任方针<select value={policy} onChange={(event) => setPolicy(event.currentTarget.value as DelegationPolicy)}>{Object.entries(delegationLabel).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label></section>}
        {action === 'undo' && <p>撤销最近一条现代化命令。当前审计记录 {state.undoAudit.length} 条。</p>}
        {action === 'search-city' && <><label className="field">寻访将领<select data-testid="search-officer-select" value={officer?.id ?? ''} onChange={(event) => setOfficerId(event.currentTarget.value)}>{idle.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label><p>在{city.name}寻访名士。费用 20 金、10 粮、15 体力。</p></>}{action === 'recruit-officer' && <label className="field">在野名士<select value={targetId} onChange={(event) => setTargetId(event.currentTarget.value)}><option value="">请选择在野名士</option>{state.officers.filter((item) => item.discoveryCityId === city.id && item.discovered && item.status === 'inactive').map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>}
        {action === 'reward-officer' && <><label className="field">将领<select value={officer?.id ?? ''} onChange={(event) => setOfficerId(event.currentTarget.value)}>{idle.map((item) => <option key={item.id} value={item.id}>{item.name} · 忠诚 {item.loyalty}</option>)}</select></label><label className="field">赏赐数量<input type="number" min={1} value={amount} onChange={(event) => setAmount(event.currentTarget.value)} /></label></>}
        {action === 'transfer-equipment' && <><label className="field">将领<select value={officer?.id ?? ''} onChange={(event) => setOfficerId(event.currentTarget.value)}>{stationed.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label><label className="field">装备<select data-testid="input-equipment" value={equipmentId || state.equipment[0]?.id || ''} onChange={(event) => setEquipmentId(event.currentTarget.value)}>{state.equipment.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label></>}
        {action === 'prisoners' && <>{state.officers.filter((item) => item.status === 'captured' && item.captorFactionId === playerId).length ? state.officers.filter((item) => item.status === 'captured' && item.captorFactionId === playerId).map((item) => <div className="actions three" key={item.id}><strong>{item.name}</strong><button data-testid={`action-persuade-prisoner-${item.id}`} onClick={() => run({ type: 'persuadePrisoner', factionId: playerId, cityId: city.id, officerId: item.id })}>劝降登庸</button><button data-testid={`action-release-prisoner-${item.id}`} onClick={() => run({ type: 'releasePrisoner', factionId: playerId, officerId: item.id })}>释放</button><button data-testid={`action-dismiss-prisoner-${item.id}`} onClick={() => run({ type: 'dismissPrisoner', factionId: playerId, officerId: item.id })}>遣散</button></div>) : <p>当前无己方俘虏</p>}</>}
        {['diplomacy-truce', 'diplomacy-prisoners', 'diplomacy-surrender', 'briefing', 'rear-delegation', 'dashboard', 'codex', 'auto-ai'].includes(action) && <>{action === 'briefing' && briefing && <MonthlyBriefing briefing={briefing} detailsRef={briefingRef} />}{action === 'rear-delegation' && <RearDelegationPanel session={session} onCommand={onCommand} />}{action === 'auto-ai' && <><label className="check-field"><input data-testid="dock-toggle-manual-ai" type="checkbox" checked={!manualAi} onChange={(event) => onManualAi(!event.currentTarget.checked)} />自动推演</label>{manualAi && <div className="actions three"><button data-testid="action-ai-step" onClick={() => onAi('step')}>推进一步</button><button data-testid="action-ai-turn" onClick={() => onAi('turn')}>推进一回合</button><button data-testid="action-ai-skip-all" onClick={() => onAi('all')}>推进至玩家</button></div>}</>}{['diplomacy-truce', 'diplomacy-prisoners', 'diplomacy-surrender'].includes(action) && <button data-testid="dock-open-diplomacy" onClick={() => onOpenDashboard(true)}>打开外交总览</button>}{action === 'dashboard' && <button data-testid="dock-open-dashboard" onClick={() => onOpenDashboard(false)}>打开行军总览</button>}{action === 'codex' && <button data-testid="btn-codex" onClick={onOpenCodex}>打开群英图鉴</button>}</>}
      </section>
      <footer className="strategic-action-footer">
        {action === 'expedition' ? <button className="primary" data-testid="btn-open-formation" disabled={!targetId || !expeditionPreview.valid || ai} onClick={() => run(expeditionCommand)}>进入战前准备</button>
          : action === 'levy' ? <button className="primary" data-testid="action-levy-troops" disabled={!levyValidAmount || ai} onClick={() => run({ type: 'levyTroops', factionId: playerId, cityId: city.id, ...(officer ? { officerId: officer.id } : {}), amount: quantity })}>确认征募</button>
            : action === 'transport' ? <button className="primary" data-testid="action-transport-supply" disabled={!transportCommandPreview.valid || ai} onClick={() => run({ type: 'transportSupply', factionId: playerId, fromCityId: city.id, toCityId: targetId, amount: quantity, resource })}>确认运送</button>
              : action === 'trade-food' ? <div className="actions two"><button data-testid="action-buy-food" disabled={!quantity || ai} onClick={() => run({ type: 'tradeFood', factionId: playerId, cityId: city.id, amount: quantity, direction: 'buy' })}>买入粮草</button><button data-testid="action-sell-food" disabled={!quantity || ai} onClick={() => run({ type: 'tradeFood', factionId: playerId, cityId: city.id, amount: quantity, direction: 'sell' })}>卖出粮草</button></div>
                : action === 'stationed-officers' || action === 'batch-domestic' || action === 'city-delegation' || action === 'undo' || action.startsWith('diplomacy-') || ['briefing', 'rear-delegation', 'dashboard', 'codex', 'auto-ai', 'prisoners'].includes(action) ? null
                  : <>{!genericPreview.valid && genericCommand && <p className="error">{reasonLabel(genericPreview.reason)}</p>}<button className="primary" data-testid={`action-${action}`} disabled={!genericCommand || !genericPreview.valid || ai} onClick={() => genericCommand && run(genericCommand)}>{actionDef?.label ?? '确认'}</button></>}
        {action === 'city-delegation' && <div className="actions two"><button className="primary" data-testid="action-set-delegation" onClick={() => run({ type: 'setDelegation', factionId: playerId, cityId: city.id, policy })}>设定委任</button><button data-testid="action-clear-delegation" disabled={!city.delegation || ai} onClick={() => run({ type: 'clearDelegation', factionId: playerId, cityId: city.id })}>解除委任</button></div>}
        {action === 'undo' && (() => { const undoPreview = previewSessionCommand(session, { type: 'undoLastCommand' }); return <><button className="primary" data-testid="action-undo" disabled={!undoPreview.valid || ai} onClick={() => run({ type: 'undoLastCommand' })}>撤销上令</button>{!undoPreview.valid && <p className="error">{reasonLabel(undoPreview.reason)}</p>}</>; })()}
      </footer>
    </>}
  </>;
}

function truceIds(items: Array<{ city: City }>) { return new Set(items.map(({ city }) => city.id)); }
function defaultFormation(officers: Officer[], garrison: number) { const candidates = [...officers].filter((item) => item.troops > 0); const fallback = garrison > 0 ? [...officers] : []; return (candidates.length ? candidates : fallback).sort((a, b) => b.baseAttributes.command + b.baseAttributes.martial - a.baseAttributes.command - a.baseAttributes.martial || a.id.localeCompare(b.id)).slice(0, 5); }
function friendlyDistance(state: Session['state'], factionId: string, fromId: string, toId: string) {
  const queue: Array<[string, number]> = [[fromId, 0]], seen = new Set([fromId]);
  while (queue.length) { const [current, distance] = queue.shift()!; if (current === toId) return distance; for (const edge of state.edges) { const next = edge.from === current ? edge.to : edge.to === current ? edge.from : ''; if (next && !seen.has(next) && state.cities.find((item) => item.id === next)?.factionId === factionId) { seen.add(next); queue.push([next, distance + 1]); } } }
  return 0;
}
