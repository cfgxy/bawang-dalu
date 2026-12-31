import { useEffect, useRef, useState, type Ref, type RefCallback } from 'react';
import { createBattlePreview, evaluateRearCities, marketFoodPrices, monthlyCityConsumption, officerCarryCap, previewLevyV36 } from '@bawang-dalu/core-sim';
import type { City, Command, DelegationPolicy, DomesticCommand, FormationId, TroopType } from '@bawang-dalu/core-sim';
import { canRunAi, type Session } from './controller.js';
import { AiControls, type AiScope, CommandButton, ManualAiToggle, playerPreview, PreviewReason, SelectField } from './controls.js';
import type { Briefing } from './briefing.js';
import { MonthlyBriefing } from './MonthlyBriefing.js';
import { commandLabel, delegationDisclaimer, delegationLabel, domesticLabel, equipmentLabel, equipmentSummary, factionName, officerStatusLabel, troopLabel } from './labels.js';
import { cityRank, neighborId, rankLabel, routeLabel } from './strategicMap.js';
import { OfficerDetail } from './OfficerDetails.js';
import { FactionEmblem } from './assets/FactionEmblem.js';
import { OfficerPortrait } from './assets/OfficerPortrait.js';
import { CityCommandTabs } from './CityCommandTabs.js';
import { FormationDrawer } from './FormationDrawer.js';
type Action = { id: string; label: string; command: Command };

export function StrategicPanel({ session, city, activeDock = null, onCommand, onAi, summaryHostRef, briefing, briefingRef, manualAi, onManualAi, onCollapseCityCard, onOpenRearDelegation, hideEndTurn = false }: {
  session: Session; city: City; activeDock?: 'domestic' | 'personnel' | 'military' | 'diplomacy' | 'intel' | null; onCommand: (cmd: Command) => void; onAi: (scope: AiScope) => void; summaryHostRef: RefCallback<HTMLDivElement>;
  briefing: Briefing | null; briefingRef: Ref<HTMLDetailsElement>; manualAi: boolean; onManualAi: (enabled: boolean) => void; onCollapseCityCard?: () => void; onOpenRearDelegation?: () => void; hideEndTurn?: boolean;
}) {
  const { state } = session;
  const factionId = state.activeFactionId;
  const [target, setTarget] = useState('');
  const [officer, setOfficer] = useState('');
  const [amount, setAmount] = useState('0');
  const [levyOfficerId, setLevyOfficerId] = useState('');
  const [equipment, setEquipment] = useState('');
  const [troopType, setTroopType] = useState<TroopType>('mobile');
  const [queue, setQueue] = useState<DomesticCommand[]>([]);
  const [batchKind, setBatchKind] = useState<DomesticCommand['type']>('developFarm');
  const [policy, setPolicy] = useState<DelegationPolicy | ''>('');
  const [detailId, setDetail] = useState('');
  const [cityTab, setCityTab] = useState<'domestic' | 'military' | 'personnel'>('domestic');
  const [formationOpen, setFormationOpen] = useState(false);
  const [formation, setFormation] = useState<string[]>([]);
  const [formationCommander, setFormationCommander] = useState('');
  const [pickedFormation, setPickedFormation] = useState<FormationId>('fish');
  const [withTroops, setWithTroops] = useState(true);
  const [transportResource, setTransportResource] = useState<'food' | 'gold'>('food');
  const openingChip = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!formationOpen) return;
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault(); event.stopImmediatePropagation(); setFormationOpen(false);
    };
    document.addEventListener('keydown', escape, true);
    return () => document.removeEventListener('keydown', escape, true);
  }, [formationOpen]);
  const detail = city.stationedOfficers.includes(detailId) ? state.officers.find(({ id }) => id === detailId) : undefined;
  const closeDetail = () => { setDetail(''); openingChip.current?.focus(); };
  useEffect(() => {
    if (!detail) return;
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || (event.target instanceof Element && event.target.closest('select')) || document.querySelector('dialog[open]')) return;
      event.preventDefault(); setDetail(''); openingChip.current?.focus();
    };
    document.addEventListener('keydown', escape);
    return () => document.removeEventListener('keydown', escape);
  }, [detail]);
  useEffect(() => {
    setTarget(''); setAmount('0'); setLevyOfficerId(''); setEquipment(''); setTroopType('mobile'); setQueue([]); setPolicy('');
    setDetail(''); setWithTroops(true); setTransportResource('food');
    setFormationOpen(false);
    setFormation([]);
    setFormationCommander('');
  }, [city.id]);
  useEffect(() => {
    if (activeDock === 'domestic') setCityTab('domestic');
    if (activeDock === 'personnel') setCityTab('personnel');
    if (activeDock === 'military') setCityTab('military');
  }, [activeDock]);
  const targets = state.cities.filter((item) => item.id !== city.id);
  const routes = new Map(state.edges.flatMap((edge) => {
    const neighbor = neighborId(edge, city.id); return neighbor ? [[neighbor, edge] as const] : [];
  }));
  const toCityId = targets.find((item) => item.id === target)?.id ?? routes.keys().next().value ?? targets[0]?.id ?? '';
  const targetGroups = [
    ['直连相邻城池', targets.filter(({ id }) => routes.has(id))],
    ['同州域城池', targets.filter(({ id, region }) => !routes.has(id) && region === city.region)],
    ['远方城池', targets.filter(({ id, region }) => !routes.has(id) && region !== city.region)],
  ] as const;
  const officerGroups = [
    ['本城驻将', state.officers.filter(({ id }) => city.stationedOfficers.includes(id))],
    ['在野名贤', state.officers.filter(({ status }) => status === 'inactive')],
    ['他城驻将／出征中', state.officers.filter(({ id, status }) => !city.stationedOfficers.includes(id) && status !== 'inactive')],
  ] as const;
  const stationed = state.officers.filter(({ id }) => city.stationedOfficers.includes(id));
  const formationCandidates = stationed.filter(({ troops }) => troops > 0);
  const officerId = officer || stationed.find(({ stamina }) => stamina >= 15)?.id || city.stationedOfficers[0] || '';
  const selectedOfficer = state.officers.find(({ id }) => id === officerId);
  const levyCandidates = stationed.filter((item) => !item.actedStrategicThisTurn).sort((a, b) => b.baseAttributes.command - a.baseAttributes.command || a.id.localeCompare(b.id));
  const levyOfficer = levyCandidates.find((item) => item.id === levyOfficerId) ?? levyCandidates[0];
  const levyPreview = levyOfficer ? previewLevyV36(city, levyOfficer) : null;
  useEffect(() => { if (levyOfficer) setAmount(String(levyPreview?.maxAffordableAmount ?? 0)); else setAmount('0'); }, [city.id, levyOfficer?.id]);
  const rulerOfficerId = state.factions.find(({ id }) => id === factionId)?.rulerOfficerId;
  const eligibleRewardOfficers = stationed.filter(({ id, loyalty }) => id !== rulerOfficerId && loyalty < 100);
  const selectedRewardOfficer = eligibleRewardOfficers.find(({ id }) => id === selectedOfficer?.id);
  const rewardOfficer = selectedRewardOfficer ?? eligibleRewardOfficers[0];
  const rewardOfficerId = rewardOfficer?.id ?? '';
  useEffect(() => {
    if (selectedOfficer && selectedOfficer.troopType === troopType) {
      const alternate = (Object.keys(troopLabel) as TroopType[]).find((type) => type !== selectedOfficer.troopType);
      if (alternate) setTroopType(alternate);
    }
  }, [selectedOfficer?.id]);
  const recruitOfficerId = officer || state.officers.find(({ discoveryCityId, discovered, status }) => discoveryCityId === city.id && discovered && status === 'inactive')?.id || '';
  const equipmentOptions = state.equipment;
  const equipmentId = equipment || equipmentOptions[0]?.id || '';
  const prices = marketFoodPrices(state.month, city.order ?? 50, city.commerce);
  const consumption = monthlyCityConsumption(state, city);
  const cityFoodShort = city.food < consumption * 2;
  const harvestDistance = state.month === 9 ? 0 : (9 - state.month + 12) % 12;
  const foodMonths = consumption > 0 ? Math.floor(city.food / consumption) : null;
  const player = state.factions.find(({ player }) => player);
  const readOnlyDock = city.factionId !== player?.id && ['domestic', 'personnel', 'military'].includes(activeDock ?? '');
  const rearEligible = player && city.factionId === player.id && evaluateRearCities(state, player.id).some((item) => item.cityId === city.id && (item.status === 'eligible' || city.delegation));
  const cityId = city.id;
  const quantity = amount === '' ? 0 : Number(amount);
  const shared = { factionId, cityId };
  const modernized = state.ruleMode === 'modernized';
  const delegationPolicy = policy || city.delegation || 'balanced';
  const setDelegation = { type: 'setDelegation', ...shared, policy: delegationPolicy } as const;
  const clearDelegation = { type: 'clearDelegation', ...shared } as const;
  const delegationPreview = playerPreview(session, setDelegation);
  const lastUndo = state.undoAudit.at(-1);
  const owner = factionName(state, city.factionId);
  const ai = canRunAi(session);
  const definitions: Action[] = [
    { id: 'action-develop-farm', label: '发展农田', command: { type: 'developFarm', ...shared } },
    { id: 'action-develop-commerce', label: '发展商贸', command: { type: 'developCommerce', ...shared } },
    { id: 'action-pacify-city', label: '安抚城池', command: { type: 'pacifyCity', ...shared } },
    { id: 'action-build-defense', label: '修筑城防', command: { type: 'buildDefense', ...shared } },
    { id: 'action-buy-food', label: '买入粮草', command: { type: 'tradeFood', ...shared, amount: quantity, direction: 'buy' } },
    { id: 'action-sell-food', label: '卖出粮草', command: { type: 'tradeFood', ...shared, amount: quantity, direction: 'sell' } },
    { id: 'action-assign-troops', label: '编兵补兵', command: { type: 'assignTroops', ...shared, officerId, delta: quantity } },
    { id: 'action-refill-all', label: '全城一键补兵', command: { type: 'refillCityTroops', factionId, cityId } },
    { id: 'action-refill-officer', label: selectedOfficer ? `单将补满 · ${selectedOfficer.name} · ${selectedOfficer.troops}/${officerCarryCap(selectedOfficer)}` : '单将补满 · 请选择将领', command: { type: 'refillCityTroops', factionId, cityId, officerId } },
    { id: 'action-move-officer', label: '调动将领', command: { type: 'moveOfficer', factionId, officerId, toCityId, withTroops } },
    { id: 'action-search-city', label: '寻访名士', command: { type: 'searchCity', ...shared, officerId } },
    { id: 'action-reward-officer', label: rewardOfficer ? `赏赐 ${rewardOfficer.name} · 忠${rewardOfficer.loyalty}` : '无可赏赐将领', command: { type: 'rewardOfficer', factionId, officerId: rewardOfficerId, reward: 'gold', amount: quantity } },
    { id: 'action-levy-troops', label: '征募守军', command: { type: 'levyTroops', ...shared, officerId: levyOfficer?.id ?? '', amount: quantity } },
    { id: 'action-transport-supply', label: transportResource === 'food' ? '运输粮草' : '运输金钱', command: { type: 'transportSupply', factionId, fromCityId: cityId, toCityId, amount: quantity, resource: transportResource } },
    { id: 'action-recruit-officer', label: '招募将领', command: { type: 'recruitOfficer', ...shared, officerId: recruitOfficerId } },
    { id: 'action-transfer-equipment', label: '调配装备', command: { type: 'transferEquipment', factionId, officerId, equipmentId } },
    { id: 'action-change-troop-type', label: selectedOfficer ? `换兵种 ${selectedOfficer.name} · ${troopLabel[selectedOfficer.troopType]}→${troopLabel[troopType]}` : '换兵种 · 请选择将领', command: { type: 'changeTroopType', factionId, officerId, troopType } },
    { id: 'action-dispatch-expedition', label: '派兵出征', command: { type: 'dispatchExpedition', factionId, sourceCityId: cityId, targetCityId: toCityId, commanderId: officerId, ...(amount === '' ? {} : { troops: quantity }) } },
    { id: 'action-end-turn', label: '结束回合', command: { type: 'endFactionTurn', factionId } },
    { id: 'action-cancel', label: '取消选择', command: { type: 'cancel' } },
    ...(modernized ? [{ id: 'action-undo', label: '撤销上令', command: { type: 'undoLastCommand' } } as const] : []),
  ];
  const actions = definitions.map((item) => ({ ...item, preview: item.id === 'action-reward-officer' && !rewardOfficer ? { valid: false, reason: 'loyalty already full' } : playerPreview(session, item.command) }));
  const groups = [
    ['domestic', '内政', ['developFarm', 'developCommerce', 'buildDefense', 'levyTroops']],
    ['military', '军事', ['transportSupply', 'dispatchExpedition']],
    ['personnel', '人事', ['recruitOfficer', 'transferEquipment', 'changeTroopType']],
    ['turn', '委任与回合', ['cancel', 'undoLastCommand']],
  ] as const;
  const endTurn = actions.find(({ id }) => id === 'action-end-turn')!;
  const remaining = state.factions.find(({ id }) => id === factionId)?.commandsRemaining ?? 0;
  const queuedItem: DomesticCommand = batchKind === 'levyTroops'
    ? { type: batchKind, ...shared, amount: quantity } : { type: batchKind, ...shared };
  const batch: Command = { type: 'batchDomestic', factionId, commands: queue };
  const batchPreview = playerPreview(session, batch);
  const addPreview = playerPreview(session, queuedItem);
  const selectedFormation = formation.filter((id) => formationCandidates.some((item) => item.id === id)).slice(0, 5);
  const formationIds = selectedFormation.length ? selectedFormation : [formationCandidates[0]?.id].filter((id): id is string => Boolean(id));
  const formationLeader = formationIds.includes(formationCommander) ? formationCommander : formationIds[0] ?? '';
  const formationCommand: Command = {
    type: 'dispatchExpedition',
    factionId,
    sourceCityId: cityId,
    targetCityId: toCityId,
    commanderId: formationLeader,
    officerIds: formationIds,
    supplyFood: quantity,
    formation: pickedFormation,
  };
  const formationPreview = playerPreview(session, formationCommand);
  const formationTroops = formationIds.reduce((sum, id) => sum + (state.officers.find((item) => item.id === id)?.troops ?? 0), 0);
  const formationTarget = state.cities.find((item) => item.id === toCityId);
  // One core preview supplies map geometry and both force estimates for the drawer.
  const battlePreview = formationTarget
    ? createBattlePreview(state, formationTarget.id, formationIds, toCityId)
    : undefined;
  const discovered = state.officers.filter(({ discoveryCityId, discovered: isDiscovered, status }) => discoveryCityId === city.id && isDiscovered && status === 'inactive');
  const officerName = (id: string) => state.officers.find((item) => item.id === id)?.name ?? '未知将领';

  function cancel() {
    onCommand({ type: 'cancel' });
    setTarget(''); setOfficer(''); setAmount('100'); setEquipment(''); setTroopType('mobile'); setDetail('');
    setWithTroops(true); setTransportResource('food'); setFormationOpen(false); setFormation([]); setFormationCommander('');
  }

  return <>
    <div className="city-overview" data-testid="city-card">
      <div className="city-summary-host" ref={summaryHostRef} />
      <div className="panel-heading"><div><span className="eyebrow">城池军简 · {rankLabel[cityRank(city)]}</span><h2 data-testid="inspector-city">{city.name}</h2></div><span className="tag emblem-label"><FactionEmblem factionId={city.factionId} name={owner} size={24} />{owner}</span>{activeDock === null && <button className="city-card-collapse" type="button" data-testid="btn-city-card-collapse" disabled={Boolean(session.ending)} onClick={onCollapseCityCard}>×</button>}</div>
      <div className="city-facts" data-testid="inspector-city-stats"><div className="city-metrics"><span>粮 <b>{city.food}</b></span><span>金 <b>{city.gold}</b></span><span>守军 <b>{city.garrison}</b></span><span>城防 <b>{city.defense}</b></span></div><small>农田 {city.farm} · 商贸 {city.commerce} · 人口 {city.population}</small><small data-testid="city-food-horizon" className={foodMonths !== null && foodMonths < 2 ? 'food-horizon warning' : 'food-horizon'}>{foodMonths === null ? '粮耗极低' : `可撑 ${foodMonths} 月`} · {harvestDistance === 0 ? '本月收粮' : `距收粮 ${harvestDistance} 月`}</small>{rearEligible && !readOnlyDock && <button type="button" data-testid="btn-open-rear-delegation" onClick={onOpenRearDelegation}>查看后方季委任</button>}</div>
    </div>
    <h3 className="section-caption">驻城将领</h3>
    <div className="city-roster" data-testid="inspector-city-roster" aria-label="驻守将领">{city.stationedOfficers.length === 0 ? '驻将：无' : city.stationedOfficers.map((id) => {
      const item = state.officers.find((entry) => entry.id === id);
      return item && <button type="button" key={id} className="roster-chip" data-testid={`roster-officer-${id}`} aria-expanded={detail?.id === id} aria-pressed={officerId === id}
        disabled={Boolean(session.ending)} onClick={(event) => { openingChip.current = event.currentTarget; setOfficer(id); setDetail(id); }}><OfficerPortrait officer={item} size={28} />
        <span>{item.name}<small>{item.actedStrategicThisTurn ? '本轮已令' : '待命'} · {troopLabel[item.troopType]} · {equipmentSummary(state, item.equipmentIds)}</small></span></button>;
    })}</div>
    {detail && <OfficerDetail state={state} officer={detail} onClose={closeDetail} />}
    {readOnlyDock && <><p className="preview-status" data-testid="preview-reason">{city.factionId ? '敌城不可施政' : '无主城，可从邻城出征'}</p><section className="city-road-summary" aria-label="相邻道路"><strong>相邻道路</strong><span>{routes.size ? [...routes.keys()].map((id) => state.cities.find((item) => item.id === id)?.name).filter(Boolean).join(' · ') : '暂无相邻城池'}</span></section></>}
    {!readOnlyDock && <>
    <div className="city-facts-detail" aria-label="城池指标"><span data-testid="city-population">人口 {city.population}</span><span data-testid="city-loyalty">秩序 {city.order ?? 50}</span><span data-testid="city-reserve-troops">守军 {city.garrison}</span><span data-testid="city-monthly-food-cost">月耗粮 {consumption}{cityFoodShort && <b className="error"> · 预计不足</b>}</span></div>
    <fieldset className="command-fields strategic-fields" disabled={ai || Boolean(session.ending)} aria-label="战略命令参数">
      <SelectField id="input-target-city" label="行军目标" value={toCityId} change={setTarget}>{targetGroups.map(([label, group]) => <optgroup label={label} key={label}>
        {group.map((item) => { const edge = routes.get(item.id); return <option key={item.id} value={item.id}>{item.name} · {rankLabel[cityRank(item)]} · {factionName(state, item.factionId)}{edge && ` · ${edge.corridor ?? '驿路'}／${routeLabel[edge.routeKind ?? 'road']} · 损耗 ${edge.transitLoss}`}</option>; })}</optgroup>)}
      </SelectField>
      <SelectField id="input-officer" label="指令将领" value={officerId} change={setOfficer}>
        <option value="">请选择将领</option>
        {officerGroups.map(([label, group]) => <optgroup key={label} label={label}>{group.map((item) => <option key={item.id} value={item.id}>{item.name}{item.courtesyName && ` 字 ${item.courtesyName}`} · {troopLabel[item.troopType]} · {officerStatusLabel[item.status]}{item.cityId && `／${state.cities.find((place) => place.id === item.cityId)?.name ?? '无驻地'}`}</option>)}</optgroup>)}
      </SelectField>
      <label className="field">数量<input type="number" data-testid="input-amount" min={1} step={1} value={amount} onChange={(event) => setAmount(event.currentTarget.value)} /></label>
      <label className="field">征兵执行将<select data-testid="levy-officer-select" value={levyOfficer?.id ?? ''} disabled={!levyCandidates.length} onChange={(event) => { setLevyOfficerId(event.currentTarget.value); const candidate = levyCandidates.find((item) => item.id === event.currentTarget.value); if (candidate) setAmount(String(previewLevyV36(city, candidate).maxAffordableAmount)); }}><option value="">{levyCandidates.length ? '选择待命将领' : '无可行动将领'}</option>{levyCandidates.map((item) => <option key={item.id} value={item.id}>{item.name} · 统帅 {item.baseAttributes.command}</option>)}</select></label>
      {levyPreview && <p className="field" data-testid="levy-preview">人口 <span data-testid="levy-population">{city.population}</span> · 民忠 <span data-testid="levy-loyalty">{city.order ?? 50}</span> · 本次上限 <span data-testid="levy-cap">{levyPreview.levyCap}</span> · 金 <span data-testid="levy-cost-gold">{levyPreview.goldCost}</span> · 粮 <span data-testid="levy-cost-food">{levyPreview.foodCost}</span> · 民忠变化 <span data-testid="levy-cost-loyalty">-{levyPreview.orderDelta}</span></p>}
      <SelectField id="input-equipment" label="调配装备" value={equipmentId} change={setEquipment}>{equipmentOptions.map((item) => {
        const ownership = item.holderOfficerId ? `随身·${officerName(item.holderOfficerId)}` : item.ownerType === 'cityVault'
          ? `城库·${state.cities.find((place) => place.id === item.ownerCityId)?.name ?? '未知城池'}` : item.ownerType === 'factionVault'
            ? `势力库·${factionName(state, item.ownerFactionId ?? null)}` : '遗失未发现';
        const modifier = item.martialModifier ? `武＋${item.martialModifier}` : item.intellectModifier ? `智＋${item.intellectModifier}`
          : item.commandModifier ? `统＋${item.commandModifier}` : item.movementModifier ? `移＋${item.movementModifier}` : `防＋${item.defenseModifier}`;
        return <option key={item.id} value={item.id}>{item.name} · {equipmentLabel[item.category]} · {modifier} · {ownership}</option>;
      })}</SelectField>
      <SelectField id="input-troop-type" label="目标兵种" value={troopType} change={(value) => {
        if (Object.hasOwn(troopLabel, value)) setTroopType(value as TroopType);
      }}>{Object.entries(troopLabel).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</SelectField>
    </fieldset>
    <>
      <div className={`actions ${modernized ? 'three' : 'two'} national-quick-dispatch`}>
        {['action-dispatch-expedition', 'action-cancel', ...(modernized ? ['action-undo'] : [])].map((id) => {
          const item = actions.find((entry) => entry.id === id)!;
          return <CommandButton key={id} {...item} run={() => item.command.type === 'cancel' ? cancel() : onCommand(item.command)} />;
        })}
      </div>
      <CityCommandTabs state={state} session={session} city={city} cityTab={cityTab} setCityTab={setCityTab} actions={actions}
        prices={prices} amount={amount} setAmount={setAmount} stationed={stationed} factionId={factionId} cityId={city.id}
        officerId={officerId} setOfficer={setOfficer} withTroops={withTroops} setWithTroops={setWithTroops}
        transportResource={transportResource} setTransportResource={setTransportResource} discovered={discovered} onCommand={onCommand}
        troopType={troopType} setTroopType={setTroopType}
        formationDrawer={<><button type="button" data-testid="btn-open-formation" onClick={() => setFormationOpen(true)}>开启多将编队</button>
          <FormationDrawer open={formationOpen} state={state} target={formationTarget} preview={battlePreview}
            officers={formationCandidates} selected={selectedFormation} setSelected={setFormation} formationIds={formationIds}
            leaderId={formationLeader} onLeader={setFormationCommander} picked={pickedFormation} onPicked={setPickedFormation}
            troops={formationTroops} supply={quantity} onSupply={setAmount} command={formationCommand}
            commandValid={formationPreview.valid} onCommand={onCommand} onClose={() => setFormationOpen(false)} /></>} />
    </>
    <AiControls session={session} onAi={onAi} />
    {briefing && <MonthlyBriefing briefing={briefing} detailsRef={briefingRef} />}
    {modernized && <section className="batch" data-testid="panel-batch-domestic" aria-label="批量内政">
      <div className="batch-title"><h3>批量内政</h3><span>按当前城市加入</span></div>
      <div className="actions two">
        <fieldset disabled={ai || Boolean(session.ending)}><SelectField id="input-batch-kind" label="内政类型" value={batchKind} change={(value) => {
          if (Object.hasOwn(domesticLabel, value)) setBatchKind(value as DomesticCommand['type']);
        }}>{Object.entries(domesticLabel).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</SelectField></fieldset>
        <CommandButton id="action-batch-add" label="加入队列" preview={addPreview} run={() => setQueue([...queue, queuedItem])} />
      </div>
      <ol className="batch-list" data-testid="batch-queue" tabIndex={0} aria-label="待提交队列">
        {queue.map((item, index) => <li key={index}>{state.cities.find(({ id }) => id === item.cityId)?.name} · {domesticLabel[item.type]}{item.type === 'levyTroops' ? ` ${item.amount}` : ''}</li>)}
        {queue.length === 0 && <li>队列为空</li>}
      </ol>
      <div className="actions two">
        <CommandButton id="action-batch-commit" label="整体提交" preview={batchPreview} run={() => { onCommand(batch); setQueue([]); }} />
        <button data-testid="action-batch-clear" disabled={!queue.length || ai || Boolean(session.ending)} onClick={() => setQueue([])}>清空队列</button>
      </div>
    </section>}
    {modernized && <>
      <section className="batch" data-testid="panel-delegation" aria-label="城市委任">
        <div className="batch-title"><h3>城市委任</h3><span>{city.delegation ? delegationLabel[city.delegation] : '尚未委任'}</span></div>
        <p className="muted">{delegationDisclaimer}</p>
        <div className="actions three">
          <fieldset disabled={!delegationPreview.valid}><SelectField id="input-delegation-policy" label="委任方针" value={delegationPolicy} change={(value) => setPolicy(value as DelegationPolicy)}>
            {Object.entries(delegationLabel).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </SelectField></fieldset>
          <CommandButton id="action-set-delegation" label="设定委任" preview={delegationPreview} run={() => { onCommand(setDelegation); setPolicy(''); }} />
          <CommandButton id="action-clear-delegation" label="解除委任" preview={city.delegation ? playerPreview(session, clearDelegation) : { valid: false, reason: 'no delegation' }} run={() => { onCommand(clearDelegation); setPolicy(''); }} />
        </div>
      </section>
      <p className="tag" data-testid="undo-audit-count">撤销审计 {state.undoAudit.length} 次{lastUndo && ` · 最近：${commandLabel(lastUndo.undoneCommandType)}`}</p>
    </>}
    {city.factionId !== player?.id
      ? <p className="preview-status" data-testid="preview-reason">{city.factionId ? '敌城不可施政' : '无主城，可从邻城出征'}</p>
      : <PreviewReason issues={modernized ? [...actions, { label: '加入队列', preview: addPreview }, { label: '整体提交', preview: batchPreview }] : actions} />}
    <div className="turn-footer"><span>本月剩余 <strong>{remaining}</strong> 令</span>{briefing && <ManualAiToggle checked={manualAi} disabled={Boolean(session.ending)} onChange={onManualAi} />}{!hideEndTurn && <CommandButton {...endTurn} run={() => onCommand(endTurn.command)} />}</div>
    </>}
  </>;
}
