import { useEffect, useRef, useState, type Ref, type RefCallback } from 'react';
import type { City, Command, DelegationPolicy, DomesticCommand, TroopType } from '@bawang-dalu/core-sim';
import { canRunAi, type Session } from './controller.js';
import { AiControls, type AiScope, CommandButton, ManualAiToggle, playerPreview, PreviewReason, SelectField } from './controls.js';
import type { Briefing } from './briefing.js';
import { MonthlyBriefing } from './MonthlyBriefing.js';
import { commandLabel, delegationDisclaimer, delegationLabel, domesticLabel, equipmentLabel, equipmentSummary, factionName, officerName, officerStatusLabel, troopLabel } from './labels.js';
import { cityRank, neighborId, rankLabel, routeLabel } from './strategicMap.js';
import { OfficerDetail } from './OfficerDetails.js';
import { FactionEmblem } from './assets/FactionEmblem.js';
import { OfficerPortrait } from './assets/OfficerPortrait.js';
type Action = { id: string; label: string; command: Command };

export function StrategicPanel({ session, city, onCommand, onAi, summaryHostRef, briefing, briefingRef, manualAi, onManualAi }: {
  session: Session; city: City; onCommand: (cmd: Command) => void; onAi: (scope: AiScope) => void; summaryHostRef: RefCallback<HTMLDivElement>;
  briefing: Briefing | null; briefingRef: Ref<HTMLDetailsElement>; manualAi: boolean; onManualAi: (enabled: boolean) => void;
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
  const openingChip = useRef<HTMLButtonElement>(null);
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
  const officerId = officer || city.stationedOfficers[0] || '';
  const equipmentId = equipment || state.equipment[0]?.id || '';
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
    { id: 'action-build-defense', label: '修筑城防', command: { type: 'buildDefense', ...shared } },
    { id: 'action-levy-troops', label: '征募守军', command: { type: 'levyTroops', ...shared, amount: quantity } },
    { id: 'action-transport-supply', label: '运输粮草', command: { type: 'transportSupply', factionId, fromCityId: cityId, toCityId, amount: quantity } },
    { id: 'action-recruit-officer', label: '招募将领', command: { type: 'recruitOfficer', ...shared, officerId } },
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

  function cancel() {
    onCommand({ type: 'cancel' });
    setTarget(''); setOfficer(''); setAmount('100'); setEquipment(''); setTroopType('mobile'); setDetail('');
  }

  return <>
    <div className="city-overview">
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
      <SelectField id="input-equipment" label="调配装备" value={equipmentId} change={setEquipment}>{state.equipment.map((item) => <option key={item.id} value={item.id}>{item.name} · {equipmentLabel[item.category]} · {item.martialModifier ? `武＋${item.martialModifier}` : item.movementModifier ? `移＋${item.movementModifier}` : `防＋${item.defenseModifier}`} · {item.holderOfficerId ? officerName(state, item.holderOfficerId) : '未装备'}</option>)}</SelectField>
      <SelectField id="input-troop-type" label="兵种" value={troopType} change={(value) => {
        if (Object.hasOwn(troopLabel, value)) setTroopType(value as TroopType);
      }}>{Object.entries(troopLabel).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </SelectField>
    </fieldset>
    <div className="orders-grid">{groups.map(([key, label, types]) => <section className="order-group" data-order={key} key={key}>
      <h3>{label}</h3><div className="actions two">
        {actions.filter(({ command }) => (types as readonly string[]).includes(command.type)).map((item) => <CommandButton key={item.id} {...item} run={() => item.command.type === 'cancel' ? cancel() : onCommand(item.command)} />)}
      </div>
    </section>)}</div>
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
    <div className="turn-footer"><span>本月剩余 <strong>{remaining}</strong> 令</span>{briefing && <ManualAiToggle checked={manualAi} disabled={Boolean(session.ending)} onChange={onManualAi} />}<CommandButton {...endTurn} run={() => onCommand(endTurn.command)} /></div>
  </>;
}
