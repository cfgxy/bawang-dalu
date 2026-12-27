import { useEffect, useRef, useState, type Ref, type RefCallback } from 'react';
import { createV3CityBattleMap, derivedOfficerAttributes, evaluateCityDefensePower, marketFoodPrices, monthlyCityConsumption, officerCarryCap } from '@bawang-dalu/core-sim';
import type { City, Command, DelegationPolicy, DomesticCommand, FormationId, TroopType } from '@bawang-dalu/core-sim';
import { canRunAi, type Session } from './controller.js';
import { AiControls, type AiScope, CommandButton, ManualAiToggle, playerPreview, PreviewReason, SelectField } from './controls.js';
import type { Briefing } from './briefing.js';
import { MonthlyBriefing } from './MonthlyBriefing.js';
import { commandLabel, delegationDisclaimer, delegationLabel, domesticLabel, equipmentLabel, equipmentSummary, factionName, formationLabel, formationSummary, officerName, officerStatusLabel, troopLabel } from './labels.js';
import { cityRank, neighborId, rankLabel, routeLabel } from './strategicMap.js';
import { OfficerDetail } from './OfficerDetails.js';
import { FactionEmblem } from './assets/FactionEmblem.js';
import { OfficerPortrait } from './assets/OfficerPortrait.js';
import { paintV3Tile } from './assets/BattleSprites.js';
import { isV3Ruleset } from './ruleset.js';
type Action = { id: string; label: string; command: Command };

export function StrategicPanel({ session, city, activeDock = null, onCommand, onAi, summaryHostRef, briefing, briefingRef, manualAi, onManualAi, hideEndTurn = false }: {
  session: Session; city: City; activeDock?: 'domestic' | 'personnel' | 'military' | 'diplomacy' | 'intel' | null; onCommand: (cmd: Command) => void; onAi: (scope: AiScope) => void; summaryHostRef: RefCallback<HTMLDivElement>;
  briefing: Briefing | null; briefingRef: Ref<HTMLDetailsElement>; manualAi: boolean; onManualAi: (enabled: boolean) => void; hideEndTurn?: boolean;
}) {
  const { state } = session;
  const factionId = state.activeFactionId;
  const [target, setTarget] = useState('');
  const [officer, setOfficer] = useState('');
  const [amount, setAmount] = useState('100');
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
  const formationPreviewRef = useRef<HTMLCanvasElement>(null);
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
    setTarget(''); setAmount('100'); setEquipment(''); setTroopType('mobile'); setQueue([]); setPolicy('');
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
  const recruitOfficerId = officer || state.officers.find(({ discoveryCityId, discovered, status }) => discoveryCityId === city.id && discovered && status === 'inactive')?.id || '';
  const equipmentOptions = state.equipment;
  const equipmentId = equipment || equipmentOptions[0]?.id || '';
  const prices = marketFoodPrices(state.month, city.order ?? 50, city.commerce);
  const consumption = monthlyCityConsumption(state, city);
  const cityFoodShort = city.food < consumption * 2;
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
    { id: 'action-refill-officer', label: '单将补满', command: { type: 'refillCityTroops', factionId, cityId, officerId } },
    { id: 'action-move-officer', label: '调动将领', command: { type: 'moveOfficer', factionId, officerId, toCityId, withTroops } },
    { id: 'action-search-city', label: '寻访名士', command: { type: 'searchCity', ...shared, officerId } },
    { id: 'action-reward-officer', label: '赏赐将领', command: { type: 'rewardOfficer', factionId, officerId, reward: 'gold', amount: quantity } },
    { id: 'action-levy-troops', label: '征募守军', command: { type: 'levyTroops', ...shared, amount: quantity } },
    { id: 'action-transport-supply', label: transportResource === 'food' ? '运输粮草' : '运输金钱', command: { type: 'transportSupply', factionId, fromCityId: cityId, toCityId, amount: quantity, resource: transportResource } },
    { id: 'action-recruit-officer', label: '招募将领', command: { type: 'recruitOfficer', ...shared, officerId: recruitOfficerId } },
    { id: 'action-transfer-equipment', label: '调配装备', command: { type: 'transferEquipment', factionId, officerId, equipmentId } },
    { id: 'action-change-troop-type', label: '更换兵种', command: { type: 'changeTroopType', factionId, officerId, troopType } },
    { id: 'action-dispatch-expedition', label: '派兵出征', command: { type: 'dispatchExpedition', factionId, sourceCityId: cityId, targetCityId: toCityId, commanderId: officerId, ...(amount === '' ? {} : { troops: quantity }) } },
    { id: 'action-end-turn', label: '结束回合', command: { type: 'endFactionTurn', factionId } },
    { id: 'action-cancel', label: '取消选择', command: { type: 'cancel' } },
    ...(modernized ? [{ id: 'action-undo', label: '撤销上令', command: { type: 'undoLastCommand' } } as const] : []),
  ];
  const actions = definitions.map((item) => ({ ...item, preview: playerPreview(session, item.command) }));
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
    ...(state.ruleset === 'v3-p2' ? { formation: pickedFormation } : {}),
  };
  const formationPreview = playerPreview(session, formationCommand);
  const formationTroops = formationIds.reduce((sum, id) => sum + (state.officers.find((item) => item.id === id)?.troops ?? 0), 0);
  const formationPower = Math.round(formationIds.reduce((sum, id) => {
    const member = state.officers.find((item) => item.id === id);
    if (!member) return sum;
    const attributes = derivedOfficerAttributes(state, member.id);
    return sum + member.troops * (1 + (attributes.martial + attributes.command) / 400);
  }, 0));
  const formationTarget = state.cities.find((item) => item.id === toCityId);
  useEffect(() => {
    if (!formationOpen || !formationTarget || !isV3Ruleset(state.ruleset)) return;
    const canvas = formationPreviewRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const map = createV3CityBattleMap(formationTarget.id, formationTarget.defense);
    const tw = canvas.width / map.width;
    const th = canvas.height / map.height;
    for (const tile of map.tiles) {
      const x = tile.x * tw; const y = tile.y * th;
      paintV3Tile(ctx, tile, x, y, tw, th, 1);
      ctx.strokeStyle = '#25271F'; ctx.lineWidth = .7; ctx.strokeRect(x, y, tw, th);
      if (tile.terrain === 'gate') { ctx.fillStyle = '#F4E6C5'; ctx.beginPath(); ctx.arc(x + tw / 2, y + th / 2, 2, 0, Math.PI * 2); ctx.fill(); }
      if (tile.hasWarehouse) { ctx.fillStyle = '#F5C85B'; ctx.beginPath(); ctx.arc(x + tw / 2, y + th / 2, 2.5, 0, Math.PI * 2); ctx.fill(); }
      if ((tile.fuel ?? 0) >= 3) { ctx.fillStyle = '#D07339'; ctx.fillRect(x + tw - 3, y + 1, 2, 2); }
    }
  }, [formationOpen, formationTarget, state.ruleset]);
  const targetPower = formationTarget
    ? Math.round(evaluateCityDefensePower(state, formationTarget, routes.get(formationTarget.id)?.routeKind))
    : 0;
  const discovered = state.officers.filter(({ discoveryCityId, discovered: isDiscovered, status }) => discoveryCityId === city.id && isDiscovered && status === 'inactive');

  function cancel() {
    onCommand({ type: 'cancel' });
    setTarget(''); setOfficer(''); setAmount('100'); setEquipment(''); setTroopType('mobile'); setDetail('');
    setWithTroops(true); setTransportResource('food'); setFormationOpen(false); setFormation([]); setFormationCommander('');
  }

  return <>
    <div className="city-overview" data-testid="city-card">
      <div className="city-summary-host" ref={summaryHostRef} />
      <div className="panel-heading"><div><span className="eyebrow">城池军简 · {rankLabel[cityRank(city)]}</span><h2 data-testid="inspector-city">{city.name}</h2></div><span className="tag emblem-label"><FactionEmblem factionId={city.factionId} name={owner} size={24} />{owner}</span></div>
      <div className="city-facts" data-testid="inspector-city-stats"><div className="city-metrics"><span>粮 <b>{city.food}</b></span><span>金 <b>{city.gold}</b></span><span>守军 <b>{city.garrison}</b></span><span>城防 <b>{city.defense}</b></span></div><small>农田 {city.farm} · 商贸 {city.commerce} · 人口 {city.population}</small></div>
    </div>
    <h3 className="section-caption">驻城将领</h3>
    <div className="city-roster" data-testid="inspector-city-roster" aria-label="驻守将领">{city.stationedOfficers.length === 0 ? '驻将：无' : city.stationedOfficers.map((id) => {
      const item = state.officers.find((entry) => entry.id === id);
      return item && <button type="button" key={id} className="roster-chip" data-testid={`roster-officer-${id}`} aria-expanded={detail?.id === id} aria-pressed={officerId === id}
        disabled={Boolean(session.ending)} onClick={(event) => { openingChip.current = event.currentTarget; setOfficer(id); setDetail(id); }}><OfficerPortrait officer={item} size={28} />
        <span>{item.name}<small>{troopLabel[item.troopType]} · {equipmentSummary(state, item.equipmentIds)}</small></span></button>;
    })}</div>
    {detail && <OfficerDetail state={state} officer={detail} onClose={closeDetail} />}
    <div className="city-facts-detail" aria-label="城池指标"><span data-testid="city-population">人口 {city.population}</span><span data-testid="city-loyalty">秩序 {city.order ?? 50}</span><span data-testid="city-reserve-troops">守军 {city.garrison}</span><span data-testid="city-monthly-food-cost">月耗粮 {consumption}{cityFoodShort && <b className="error"> · 预计不足</b>}</span></div>
    {state.scenarioId === 'national-campaign' && <>
      <div className={`actions ${modernized ? 'three' : 'two'} national-quick-dispatch`}>
        {['action-dispatch-expedition', 'action-cancel', ...(modernized ? ['action-undo'] : [])].map((id) => {
          const item = actions.find((entry) => entry.id === id)!;
          return <CommandButton key={id} {...item} run={() => item.command.type === 'cancel' ? cancel() : onCommand(item.command)} />;
        })}
      </div>
      <div className="city-tabs" role="tablist" aria-label="城池分区">
        <button type="button" role="tab" data-testid="city-tab-domestic" aria-selected={cityTab === 'domestic'} aria-controls="city-tabpanel-domestic" onClick={() => setCityTab('domestic')}>内政·米市</button>
        <button type="button" role="tab" data-testid="city-tab-military" aria-selected={cityTab === 'military'} aria-controls="city-tabpanel-military" onClick={() => setCityTab('military')}>军备·出征</button>
        <button type="button" role="tab" data-testid="city-tab-personnel" aria-selected={cityTab === 'personnel'} aria-controls="city-tabpanel-personnel" onClick={() => setCityTab('personnel')}>人事·寻访</button>
      </div>
      {cityTab === 'domestic' && <section id="city-tabpanel-domestic" role="tabpanel" data-testid="city-tabpanel-domestic" className="city-tabpanel">
        <div className="actions two">
          {['action-develop-farm', 'action-develop-commerce', 'action-pacify-city', 'action-build-defense'].map((id) => {
            const item = actions.find((entry) => entry.id === id)!;
            return <CommandButton key={id} {...item} run={() => onCommand(item.command)} />;
          })}
        </div>
        <p>米市：买入 {prices.buyPrice} 金／十粮，卖出 {prices.sellPrice} 金／十粮，本月额度 {Math.floor(city.population / 100)}</p>
        <label className="field">米市数量<input type="number" data-testid="input-market-amount" min={10} step={10} value={amount} onChange={(event) => setAmount(event.currentTarget.value)} /></label>
        <div className="actions two">
          {['action-buy-food', 'action-sell-food'].map((id) => {
            const item = actions.find((entry) => entry.id === id)!;
            return <CommandButton key={id} {...item} run={() => onCommand(item.command)} />;
          })}
        </div>
      </section>}
      {cityTab === 'military' && <section id="city-tabpanel-military" role="tabpanel" data-testid="city-tabpanel-military" className="city-tabpanel">
        {isV3Ruleset(state.ruleset) && <div data-testid="military-troop-summary" className="military-troop-summary"><strong>城池预备守军池：{city.garrison} 人（守城自动补入缺编驻将）</strong><div>{stationed.map((item) => { const cap = officerCarryCap(item, state.ruleset); return <span className={item.troops < cap ? 'roster-chip under-strength' : 'roster-chip'} key={item.id}>{item.name} {item.troops}/{cap}</span>; })}</div><div className="actions two"><CommandButton id="action-refill-all" label="全城一键补兵" preview={playerPreview(session, { type: 'refillCityTroops', factionId, cityId })} run={() => onCommand({ type: 'refillCityTroops', factionId, cityId })} /><CommandButton id="action-refill-officer" label="单将补满" preview={playerPreview(session, { type: 'refillCityTroops', factionId, cityId, officerId })} run={() => onCommand({ type: 'refillCityTroops', factionId, cityId, officerId })} /></div></div>}
        <label className="check-field">
          <input type="checkbox" data-testid="input-with-troops" checked={withTroops} onChange={(event) => setWithTroops(event.currentTarget.checked)} />
          随身带兵调动
        </label>
        <label className="field">运输资源
          <select data-testid="input-transport-resource" value={transportResource} onChange={(event) => setTransportResource(event.currentTarget.value as 'food' | 'gold')}>
            <option value="food">粮草</option>
            <option value="gold">金钱</option>
          </select>
        </label>
        <div className="actions two">
          {['action-levy-troops', 'action-assign-troops', 'action-change-troop-type', 'action-move-officer', 'action-transport-supply'].map((id) => {
            const item = actions.find((entry) => entry.id === id)!;
            return <CommandButton key={id} {...item} run={() => onCommand(item.command)} />;
          })}
        </div>
        <button type="button" data-testid="btn-open-formation" onClick={() => setFormationOpen(true)}>开启多将编队</button>
        {formationOpen && <div className="formation-drawer" data-testid="formation-drawer">
          <div className="formation-heading">
            <h3>多将编队</h3>
            <button type="button" data-testid="btn-close-formation" onClick={() => setFormationOpen(false)}>关闭</button>
          </div>
          {state.ruleset === 'v3-p2' && <div className="formation-picks" role="group" aria-label="出征阵型">{(['fish', 'arrow', 'snake', 'crane', 'round'] as const).map((id) => <button type="button" key={id} data-testid={`formation-pick-${id}`} aria-pressed={pickedFormation === id} title={formationSummary[id]} onClick={() => setPickedFormation(id)}>{formationLabel[id]}</button>)}</div>}
          <div className="formation-slots">
            {formationCandidates.map((item, index) => {
              const checked = selectedFormation.includes(item.id);
              return <label key={item.id} data-testid={`formation-slot-${index}`} className="check-field">
                <input type="checkbox" checked={checked} disabled={!checked && selectedFormation.length >= 5} onChange={(event) => {
                  if (event.currentTarget.checked) setFormation([...selectedFormation, item.id].slice(0, 5));
                  else {
                    setFormation(selectedFormation.filter((id) => id !== item.id));
                    if (formationCommander === item.id) setFormationCommander('');
                  }
                }} />
                {item.name} · {item.troops} 兵
              </label>;
            })}
          </div>
          <div className="formation-commanders" aria-label="主将选择">
            {formationIds.map((id) => <button type="button" className="commander-star" data-testid={`formation-commander-${id}`} key={id} aria-pressed={formationLeader === id} onClick={() => setFormationCommander(id)}>
              ★ {state.officers.find((item) => item.id === id)?.name}
            </button>)}
          </div>
          <div className="formation-power-grid">
            <p data-testid="formation-power-player">己方兵力 {formationTroops} · 战力 {formationPower}</p>
            <p data-testid="formation-power-target">目标守军 {formationTarget?.garrison ?? 0} · 战力 {targetPower}</p>
          </div>
          {isV3Ruleset(state.ruleset) && formationTarget && <div className="formation-map-wrap">
            <canvas ref={formationPreviewRef} data-testid={`battle-map-preview-${formationTarget.id}`} className="formation-map-preview" width={180} height={140} aria-label={`${formationTarget.name}战场地形预览`} />
            <small>城门 {createV3CityBattleMap(formationTarget.id, formationTarget.defense).gates.length} · 粮仓 {createV3CityBattleMap(formationTarget.id, formationTarget.defense).tiles.filter((tile) => tile.hasWarehouse).length} · 高燃格 {createV3CityBattleMap(formationTarget.id, formationTarget.defense).tiles.filter((tile) => tile.fuel === 3).length}</small>
          </div>}
          <label className="field">编队粮草<input data-testid="formation-supply" type="number" min={1} value={quantity} onChange={(event) => setAmount(event.currentTarget.value)} /></label>
          <div className="formation-actions">
            <button type="button" data-testid="formation-confirm" disabled={!formationPreview.valid} onClick={() => {
              onCommand(formationCommand);
              setFormationOpen(false);
            }}>确认出征</button>
            <button type="button" data-testid="formation-cancel" onClick={() => setFormationOpen(false)}>取消</button>
          </div>
        </div>}
      </section>}
      {cityTab === 'personnel' && <section id="city-tabpanel-personnel" role="tabpanel" data-testid="city-tabpanel-personnel" className="city-tabpanel">
        <div className="actions two">
          {['action-search-city', 'action-recruit-officer', 'action-reward-officer', 'action-transfer-equipment', 'action-change-troop-type'].map((id) => {
            const item = actions.find((entry) => entry.id === id)!;
            return <CommandButton key={id} {...item} run={() => onCommand(item.command)} />;
          })}
        </div>
        <p>已发现武将：{discovered.map((item) => <button type="button" key={item.id} onClick={() => setOfficer(item.id)}>{item.name}</button>)}</p>
        <small>装备归属标记：随身／城库／遗失</small>
      </section>}
    </>}
    <AiControls session={session} onAi={onAi} />
    <fieldset className="command-fields strategic-fields" disabled={ai || Boolean(session.ending)} aria-label="战略命令参数">
      <SelectField id="input-target-city" label="行军目标" value={toCityId} change={setTarget}>{targetGroups.map(([label, group]) => <optgroup label={label} key={label}>
        {group.map((item) => { const edge = routes.get(item.id); return <option key={item.id} value={item.id}>{item.name} · {rankLabel[cityRank(item)]} · {factionName(state, item.factionId)}{edge && ` · ${edge.corridor ?? '驿路'}／${routeLabel[edge.routeKind ?? 'road']} · 损耗 ${edge.transitLoss}`}</option>; })}</optgroup>)}
      </SelectField>
      <SelectField id="input-officer" label="指令将领" value={officerId} change={setOfficer}>
        <option value="">请选择将领</option>
        {officerGroups.map(([label, group]) => <optgroup key={label} label={label}>{group.map((item) => <option key={item.id} value={item.id}>{item.name}{item.courtesyName && ` 字 ${item.courtesyName}`} · {troopLabel[item.troopType]} · {officerStatusLabel[item.status]}{item.cityId && `／${state.cities.find((place) => place.id === item.cityId)?.name ?? '无驻地'}`}</option>)}</optgroup>)}
      </SelectField>
      <label className="field">数量（出征可留空）<input type="number" data-testid="input-amount" min={1} step={1} value={amount} onChange={(event) => setAmount(event.currentTarget.value)} /></label>
      <SelectField id="input-equipment" label="调配装备" value={equipmentId} change={setEquipment}>{equipmentOptions.map((item) => {
        const ownership = item.holderOfficerId
          ? `随身·${officerName(state, item.holderOfficerId)}`
          : item.ownerType === 'cityVault'
            ? `城库·${state.cities.find((place) => place.id === item.ownerCityId)?.name ?? '未知城池'}`
            : item.ownerType === 'factionVault'
              ? `势力库·${factionName(state, item.ownerFactionId ?? null)}`
              : '遗失未发现';
        const modifier = item.martialModifier
          ? `武＋${item.martialModifier}`
          : item.intellectModifier
            ? `智＋${item.intellectModifier}`
            : item.commandModifier
              ? `统＋${item.commandModifier}`
              : item.movementModifier
                ? `移＋${item.movementModifier}`
                : `防＋${item.defenseModifier}`;
        return <option key={item.id} value={item.id}>{item.name} · {equipmentLabel[item.category]} · {modifier} · {ownership}</option>;
      })}</SelectField>
      <SelectField id="input-troop-type" label="兵种" value={troopType} change={(value) => {
        if (Object.hasOwn(troopLabel, value)) setTroopType(value as TroopType);
      }}>{Object.entries(troopLabel).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </SelectField>
    </fieldset>
    {state.scenarioId !== 'national-campaign' && <div className="orders-grid">{groups.map(([key, label, types]) => <section className="order-group" data-order={key} key={key}>
      <h3>{label}</h3><div className="actions two">
        {actions.filter(({ command }) => (types as readonly string[]).includes(command.type)).map((item) => <CommandButton key={item.id} {...item} run={() => item.command.type === 'cancel' ? cancel() : onCommand(item.command)} />)}
      </div>
    </section>)}</div>}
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
    <PreviewReason issues={modernized ? [...actions, { label: '加入队列', preview: addPreview }, { label: '整体提交', preview: batchPreview }] : actions} hint="军令校验 · 仅可执行的按钮可提交。" />
    <div className="turn-footer"><span>本月剩余 <strong>{remaining}</strong> 令</span>{briefing && <ManualAiToggle checked={manualAi} disabled={Boolean(session.ending)} onChange={onManualAi} />}{!hideEndTurn && <CommandButton {...endTurn} run={() => onCommand(endTurn.command)} />}</div>
  </>;
}
