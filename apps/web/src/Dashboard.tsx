import { useState } from 'react';
import type { City, Command, DelegationPolicy, DomesticCommand, Faction, Officer, State } from '@bawang-dalu/core-sim';
import { FactionEmblem } from './assets/FactionEmblem.js';
import { OfficerPortrait } from './assets/OfficerPortrait.js';
import { OfficerBio, OfficerStats } from './OfficerDetails.js';
import { type Session } from './controller.js';
import { playerPreview, SelectField } from './controls.js';
import { delegationDisclaimer, delegationLabel, domesticLabel, equipmentSummary, factionName, officerStatusLabel, percentage, reasonLabel, regionName, troopLabel } from './labels.js';
import { RearDelegationPanel } from './RearDelegationPanel.js';

type Tab = 'cities' | 'officers' | 'diplomacy';
const tabs: Record<Tab, string> = { cities: '城池总览', officers: '将领名录', diplomacy: '外交与俘虏' };
const owners = { all: '全部归属', own: '己方', enemy: '其他势力', neutral: '中立' } as const;
const alerts = { 'low-food': '缺粮预警', 'idle-officers': '闲将提示', frontline: '前线预警' } as const;
const alertIds = Object.keys(alerts) as (keyof typeof alerts)[];
type CommandProps = { session: Session; onCommand: (command: Command) => void };

function relation(state: State, left: string, right: string) {
  return state.diplomacy.find(({ factionIds }) => factionIds.includes(left) && factionIds.includes(right));
}

function ForecastAction({ session, onCommand, command, id, label }: CommandProps & { command: Command; id: string; label: string }) {
  const preview = playerPreview(session, command);
  return <div className="forecast-action">
    <button type="button" data-testid={id} disabled={!preview.valid} onClick={() => onCommand(command)}>{label}</button>
    {!preview.valid ? <small>{reasonLabel(preview.reason)}</small> : session.state.ruleMode === 'modernized' && preview.successProbability !== undefined
      ? <small>成功概率 {percentage(preview.successProbability)}</small> : null}
  </div>;
}

function RivalCard({ session, onCommand, player, rival }: CommandProps & { player: Faction; rival: Faction }) {
  const [durationMonths, setDuration] = useState(3);
  const { state } = session;
  const cities = state.cities.filter(({ factionId }) => factionId === rival.id);
  const pact = relation(state, player.id, rival.id);
  const shared = { factionId: player.id, targetFactionId: rival.id };
  return <article className="dashboard-card diplomatic-card">
    <div><strong className="emblem-label"><FactionEmblem factionId={rival.id} name={rival.name} />{rival.name}</strong>
      <p>{pact?.status === 'truce' ? `停战剩余 ${pact.truceRemainingMonths} 月` : '交战'} · {cities.length} 城 · 守军 {cities.reduce((sum, { garrison }) => sum + garrison, 0)}</p></div>
    <SelectField id={`diplomacy-truce-duration-${rival.id}`} label="停战月数" value={String(durationMonths)} change={(value) => setDuration(Number(value))}>
      {Array.from({ length: 12 }, (_, i) => <option key={i} value={i + 1}>{i + 1} 月</option>)}
    </SelectField>
    <ForecastAction session={session} onCommand={onCommand} id={`action-propose-truce-${rival.id}`} label="提议停战" command={{ type: 'proposeTruce', ...shared, durationMonths }} />
    <ForecastAction session={session} onCommand={onCommand} id={`action-demand-surrender-${rival.id}`} label="劝降势力" command={{ type: 'demandSurrender', ...shared }} />
  </article>;
}

function PrisonerCard({ session, onCommand, player, officer, cities }: CommandProps & { player: Faction; officer: Officer; cities: City[] }) {
  const [selected, setCity] = useState('');
  const { state } = session;
  const cityId = cities.find(({ id }) => id === selected)?.id ?? cities.find((city) => city.stationedOfficers.length < 4)?.id ?? cities[0]?.id ?? '';
  const shared = { factionId: player.id, officerId: officer.id };
  return <article className="dashboard-card diplomatic-card prisoner-card">
    <strong className="emblem-label"><OfficerPortrait officer={officer} size={36} />{officer.name}</strong>
    <SelectField id={`prisoner-city-${officer.id}`} label="安置城市" value={cityId} change={setCity}>
      {!cities.length && <option value="">无己方城市</option>}
      {cities.map((city) => <option key={city.id} value={city.id}>{city.name}{city.stationedOfficers.length >= 4 ? '（已满）' : ''}</option>)}
    </SelectField>
    <ForecastAction session={session} onCommand={onCommand} id={`action-persuade-prisoner-${officer.id}`} label="说服" command={{ type: 'persuadePrisoner', ...shared, cityId }} />
    <ForecastAction session={session} onCommand={onCommand} id={`action-release-prisoner-${officer.id}`} label="释放" command={{ type: 'releasePrisoner', ...shared }} />
    <ForecastAction session={session} onCommand={onCommand} id={`action-dismiss-prisoner-${officer.id}`} label="遣散" command={{ type: 'dismissPrisoner', ...shared }} />
  </article>;
}

export function Dashboard({ session, onCommand, onClose, onJump, onReject }: CommandProps & {
  onClose: () => void; onJump: (id: string) => void; onReject: () => void;
}) {
  const { state } = session;
  const [tab, setTab] = useState<Tab>('cities');
  const [ownerFilter, setOwner] = useState('all');
  const [region, setRegion] = useState('');
  const [query, setQuery] = useState('');
  const [checked, setChecked] = useState<string[]>([]);
  const [kind, setKind] = useState<DomesticCommand['type']>('developFarm');
  const [amount, setAmount] = useState('25');
  const player = state.factions.find(({ player }) => player)!;
  const modernized = state.ruleMode === 'modernized';
  const own = state.cities.filter(({ factionId }) => factionId === player.id);
  const selected = own.filter(({ id }) => checked.includes(id));
  const commands: DomesticCommand[] = selected.map(({ id: cityId }) => {
    const shared = { cityId, factionId: player.id };
    return kind === 'levyTroops' ? { type: kind, ...shared, amount: Number(amount) } : { type: kind, ...shared };
  });
  const batch = { type: 'batchDomestic', factionId: player.id, commands } as const;
  const preview = playerPreview(session, batch);
  const detail = preview.reason === 'batch precheck failed' ? commands.map((command) => ({ command, preview: playerPreview(session, command) })).find((item) => !item.preview.valid) : undefined;
  const batchError = detail ? `${state.cities.find(({ id }) => id === detail.command.cityId)?.name}：${reasonLabel(detail.preview.reason)}`
    : preview.reason === 'batch precheck failed' && selected.length > player.commandsRemaining ? reasonLabel('no commands remaining') : reasonLabel(preview.reason);
  const levy = kind === 'levyTroops';
  const cost = selected.length * (levy ? Number(amount) : kind === 'buildDefense' ? 30 : 20);
  const unassigned = state.officers.some((officer) => officer.status === 'inactive' && officer.factionId === null);
  const cityAlerts = (city: City) => city.factionId !== player.id ? [] : alertIds.filter((key) => {
    if (key === 'low-food') return city.food < city.garrison * 2;
    if (key === 'idle-officers') return unassigned && city.stationedOfficers.length < 4;
    return state.edges.some((edge) => {
      const id = edge.from === city.id ? edge.to : edge.to === city.id ? edge.from : null;
      const hostile = state.cities.find((other) => other.id === id)?.factionId;
      return hostile && hostile !== player.id && relation(state, player.id, hostile)?.status !== 'truce';
    });
  });
  const ownerMatches = (id: string | null) => ownerFilter === 'all' || (ownerFilter === 'own' && id === player.id)
    || (ownerFilter === 'enemy' && id !== null && id !== player.id) || (ownerFilter === 'neutral' && id === null);
  const regions = [...new Set(state.cities.map((city) => regionName(city.region)))];
  const search = (fields: string[]) => fields.some((value) => value.includes(query.trim()));
  const cities = state.cities.filter((city) => ownerMatches(city.factionId) && (!region || regionName(city.region) === region)
    && search([city.name, factionName(state, city.factionId), regionName(city.region)]));
  const officers = state.officers.filter((officer) => {
    const location = state.cities.find(({ id }) => id === officer.cityId);
    return ownerMatches(officer.factionId) && (!region || (location && regionName(location.region) === region))
      && search([officer.name, officer.courtesyName ?? '', factionName(state, officer.factionId), officerStatusLabel[officer.status], location?.name ?? '']);
  });

  return <>
    {state.ruleset === 'v3-p2' && <RearDelegationPanel session={session} onCommand={onCommand} />}
    <div className="panel-heading"><div><span className="eyebrow">全局情报</span><h2>行军总览</h2></div><button data-testid="btn-close-dashboard" onClick={onClose}>关闭</button></div>
    <div className="actions three dashboard-tabs" role="group" aria-label="总览分区">{(Object.keys(tabs) as Tab[]).map((key) => <button type="button" key={key}
      data-testid={`dashboard-tab-${key}`} aria-pressed={tab === key} onClick={() => setTab(key)}>{tabs[key]}</button>)}</div>
    {modernized && <div className="dashboard-alerts" data-testid="dashboard-alerts" aria-label="己方预警">{alertIds.map((key) => {
      const affected = own.filter((city) => cityAlerts(city).includes(key));
      return <div className="alert-chip" key={key} data-testid={`alert-${key}`}><strong>{alerts[key]} · {affected.length} 城</strong><small>{affected.map(({ name }) => name).join('、') || '暂无'}</small></div>;
    })}</div>}
    {tab !== 'diplomacy' && <div className="actions three">
      <SelectField id="dashboard-filter-owner" label="归属" value={ownerFilter} change={setOwner}>{Object.entries(owners).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</SelectField>
      <SelectField id="dashboard-filter-region" label="地区" value={region} change={setRegion}><option value="">全部地区</option>{regions.map((name) => <option key={name}>{name}</option>)}</SelectField>
      <label className="field">名称筛选<input type="search" data-testid="dashboard-filter-query" value={query} onChange={(event) => setQuery(event.currentTarget.value)} /></label>
    </div>}
    {tab === 'cities' && <>
      {modernized && <section className="batch" data-testid="dashboard-batch-bar" aria-label="跨城批量内政">
        <div className="batch-title"><h3>跨城批量内政</h3><span>同一命令，整体预检</span></div>
        <div className="actions three">
          <button data-testid="dashboard-select-batch-fit" onClick={() => setChecked(own.slice(0, player.commandsRemaining).map(({ id }) => id))}>勾选本月可批</button>
          <button data-testid="dashboard-select-own-cities" onClick={() => setChecked(own.map(({ id }) => id))}>全选己方</button>
          <button data-testid="dashboard-select-clear" onClick={() => setChecked([])}>清空勾选</button>
        </div>
        <div className={`actions ${levy ? 'three' : 'two'}`}>
          <SelectField id="dashboard-batch-kind" label="批量任务" value={kind} change={(value) => setKind(value as DomesticCommand['type'])}>{Object.entries(domesticLabel).map(([key, label]) => <option value={key} key={key}>{label}</option>)}</SelectField>
          {levy && <label className="field">每城征募<input type="number" data-testid="dashboard-batch-amount" value={amount} min={1} step={1} onChange={(event) => setAmount(event.currentTarget.value)} /></label>}
          <button className="primary" data-testid="dashboard-batch-commit" onClick={() => {
            if (!preview.valid) { onReject(); return; }
            onCommand(batch); setChecked([]);
          }}>批量预检并执行</button>
        </div>
        <p data-testid="dashboard-batch-summary">已选 {selected.length} 城 · 命令 {selected.length}／{player.commandsRemaining} · {levy ? '粮' : '金'} {Number.isFinite(cost) && cost >= 0 ? cost : '待填写'}</p>
        {!preview.valid && <p className="error" role="status" data-testid="dashboard-batch-error">{batchError}</p>}
      </section>}
      {modernized && <p className="muted">{delegationDisclaimer}</p>}
      <div className="dashboard-grid">{cities.map((city) => {
        const yours = city.factionId === player.id;
        const name = factionName(state, city.factionId);
        const clear = { type: 'clearDelegation', factionId: player.id, cityId: city.id } as const;
        const canManage = playerPreview(session, clear).valid;
        return <article key={city.id} className="dashboard-card">
          <div className="panel-heading"><strong className="emblem-label"><FactionEmblem factionId={city.factionId} name={name} />{city.name}</strong>
            <button data-testid={`dashboard-jump-city-${city.id}`} disabled={Boolean(state.battle)} onClick={() => onJump(city.id)}>定位</button></div>
          <p>{name} · {regionName(city.region)} · {city.delegation ? delegationLabel[city.delegation] : '未委任'}</p>
          <p>粮 {city.food} · 金 {city.gold} · 守军 {city.garrison} · 城防 {city.defense} · 农田 {city.farm} · 商贸 {city.commerce}</p>
          {modernized && cityAlerts(city).length > 0 && <div className="card-tags">{cityAlerts(city).map((key) => <span className="tag" key={key}>{alerts[key]}</span>)}</div>}
          {modernized && yours && <>
            <label className="check-field"><input type="checkbox" data-testid={`dashboard-select-city-${city.id}`} checked={checked.includes(city.id)} onChange={(event) => {
              setChecked(event.currentTarget.checked ? [...checked, city.id] : checked.filter((id) => id !== city.id));
            }} />纳入批量内政</label>
            <fieldset className="actions two" disabled={!canManage}>
              <SelectField id={`dashboard-delegation-${city.id}`} label="委任方针" value={city.delegation ?? ''} change={(policy) => onCommand({ type: 'setDelegation', factionId: player.id, cityId: city.id, policy: policy as DelegationPolicy })}>
                <option value="" disabled>未委任</option>{Object.entries(delegationLabel).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
              </SelectField>
              <button data-testid={`dashboard-clear-delegation-${city.id}`} disabled={!city.delegation} onClick={() => onCommand(clear)}>解除委任</button>
            </fieldset>
          </>}
        </article>;
      })}</div>
      {!cities.length && <p>没有满足筛选条件的城市。</p>}
    </>}
    {tab === 'officers' && <>
      <div className="dashboard-grid">{officers.map((officer) => {
        const city = state.cities.find(({ id }) => id === officer.cityId);
        const name = factionName(state, officer.factionId);
        return <article className="dashboard-card officer-card" key={officer.id}>
          <OfficerPortrait officer={officer} size={52} eager={false} />
          <div><strong>{officer.name}{officer.courtesyName && <small> 字 {officer.courtesyName}</small>}</strong><p className="emblem-label"><FactionEmblem factionId={officer.factionId} name={name} size={18} />{name} · {officerStatusLabel[officer.status]} · {city?.name ?? (officer.status === 'on-expedition' ? '战场' : '无驻地')}</p>
            <OfficerBio officer={officer} />
            <OfficerStats officer={officer} />
            <p>忠诚 {officer.loyalty} · {troopLabel[officer.troopType]} · {equipmentSummary(state, officer.equipmentIds)}</p>
            {city && officer.status === 'stationed' && <button data-testid={`dashboard-jump-officer-${officer.id}`} disabled={Boolean(state.battle)} onClick={() => onJump(city.id)}>定位驻城</button>}
          </div>
        </article>;
      })}</div>
      {!officers.length && <p>没有满足筛选条件的将领。</p>}
    </>}
    {tab === 'diplomacy' && <>
      <h3>存续势力</h3>
      {state.factions.filter((item) => !item.player && !item.ended).map((rival) => <RivalCard key={rival.id} session={session} onCommand={onCommand} player={player} rival={rival} />)}
      <h3>己方俘虏</h3>
      {state.officers.some((officer) => officer.captorFactionId === player.id) ? state.officers.filter((officer) => officer.captorFactionId === player.id && officer.status === 'captured')
        .map((officer) => <PrisonerCard key={officer.id} session={session} onCommand={onCommand} player={player} officer={officer} cities={own} />) : <p>暂无俘虏可处置。</p>}
    </>}
  </>;
}
