import type { ReactNode } from 'react';
import { officerCarryCap } from '@bawang-dalu/core-sim';
import type { City, Command, Officer, State } from '@bawang-dalu/core-sim';
import type { Session } from './controller.js';
import { CommandButton, playerPreview } from './controls.js';

type Action = { id: string; label: string; command: Command; preview: ReturnType<typeof playerPreview> };
export function CityCommandTabs({ state, session, city, cityTab, setCityTab, actions, prices, amount, setAmount,
  stationed, factionId, cityId, officerId, setOfficer, withTroops, setWithTroops, transportResource,
  setTransportResource, formationDrawer, discovered, onCommand, troopType, setTroopType }: {
  state: State; session: Session; city: City; cityTab: 'domestic' | 'military' | 'personnel';
  setCityTab: (tab: 'domestic' | 'military' | 'personnel') => void; actions: Action[];
  prices: { buyPrice: number; sellPrice: number }; amount: string; setAmount: (value: string) => void;
  stationed: Officer[]; factionId: string; cityId: string; officerId: string; setOfficer: (id: string) => void;
  withTroops: boolean; setWithTroops: (value: boolean) => void; transportResource: 'food' | 'gold';
  setTransportResource: (value: 'food' | 'gold') => void; formationDrawer: ReactNode; discovered: Officer[];
  onCommand: (command: Command) => void;
  troopType: Officer['troopType']; setTroopType: (value: Officer['troopType']) => void;
}) {
  const item = (id: string) => actions.find((entry) => entry.id === id)!;
  const selectedOfficer = state.officers.find(({ id }) => id === officerId);
  const troopNames = { mobile: '骑兵', guard: '步兵', naval: '水师', archer: '弓兵' };
  return <>
    <div className="city-tabs" role="tablist" aria-label="城池分区">
      <button type="button" role="tab" data-testid="city-tab-domestic" aria-selected={cityTab === 'domestic'} aria-controls="city-tabpanel-domestic" onClick={() => setCityTab('domestic')}>内政·米市</button>
      <button type="button" role="tab" data-testid="city-tab-military" aria-selected={cityTab === 'military'} aria-controls="city-tabpanel-military" onClick={() => setCityTab('military')}>军备·出征</button>
      <button type="button" role="tab" data-testid="city-tab-personnel" aria-selected={cityTab === 'personnel'} aria-controls="city-tabpanel-personnel" onClick={() => setCityTab('personnel')}>人事·寻访</button>
    </div>
    {cityTab === 'domestic' && <section id="city-tabpanel-domestic" role="tabpanel" data-testid="city-tabpanel-domestic" className="city-tabpanel">
      <div className="actions two">{['action-develop-farm', 'action-develop-commerce', 'action-pacify-city', 'action-build-defense'].map((id) => <CommandButton key={id} {...item(id)} run={() => onCommand(item(id).command)} />)}</div>
      <p>
        米市：买入 {prices.buyPrice} 金／十粮，卖出 {prices.sellPrice} 金／十粮，
        本月额度 {Math.floor(city.population / 100)}
      </p>
      <label className="field">米市数量<input type="number" data-testid="input-market-amount" min={10} step={10} value={amount} onChange={(event) => setAmount(event.currentTarget.value)} /></label>
      <div className="actions two">{['action-buy-food', 'action-sell-food'].map((id) => <CommandButton key={id} {...item(id)} run={() => onCommand(item(id).command)} />)}</div>
    </section>}
    {cityTab === 'military' && <section id="city-tabpanel-military" role="tabpanel" data-testid="city-tabpanel-military" className="city-tabpanel">
      <div data-testid="military-troop-summary" className="military-troop-summary"><strong>预备守军 {city.garrison}</strong><div>{stationed.map((officer) => { const cap = officerCarryCap(officer); return <button type="button" data-testid={`military-pick-${officer.id}`} aria-pressed={officerId === officer.id} className={officer.troops < cap ? 'roster-chip under-strength' : 'roster-chip'} key={officer.id} onClick={() => setOfficer(officer.id)}>{officer.name} · {officer.actedStrategicThisTurn ? '本轮已令' : '待命'} · {troopNames[officer.troopType]} · {officer.troops}/{cap}</button>; })}</div><div className="actions two"><CommandButton id="action-refill-all" label="全城一键补兵" preview={playerPreview(session, { type: 'refillCityTroops', factionId, cityId })} run={() => onCommand({ type: 'refillCityTroops', factionId, cityId })} /><CommandButton id="action-refill-officer" label={selectedOfficer ? `单将补满 · ${selectedOfficer.name} · ${selectedOfficer.troops}/${officerCarryCap(selectedOfficer)}` : '单将补满 · 请选择将领'} preview={playerPreview(session, { type: 'refillCityTroops', factionId, cityId, officerId })} run={() => onCommand({ type: 'refillCityTroops', factionId, cityId, officerId })} /></div></div>
      <label className="check-field"><input type="checkbox" data-testid="input-with-troops" checked={withTroops} onChange={(event) => setWithTroops(event.currentTarget.checked)} />随身带兵调动</label>
      <label className="field">运输资源<select data-testid="input-transport-resource" value={transportResource} onChange={(event) => setTransportResource(event.currentTarget.value as 'food' | 'gold')}><option value="food">粮草</option><option value="gold">金钱</option></select></label>
      <div className="troop-change-inline"><label className="field">更换兵种目标<select value={troopType} onChange={(event) => setTroopType(event.currentTarget.value as Officer['troopType'])}>{Object.entries(troopNames).map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label></div>
      <div className="actions two">{['action-levy-troops', 'action-assign-troops', 'action-change-troop-type', 'action-move-officer', 'action-transport-supply'].map((id) => <CommandButton key={id} {...item(id)} run={() => { if (id === 'action-change-troop-type' && selectedOfficer?.troopType === troopType) return; onCommand(item(id).command); }} />)}</div>
      {formationDrawer}
    </section>}
    {cityTab === 'personnel' && <section id="city-tabpanel-personnel" role="tabpanel" data-testid="city-tabpanel-personnel" className="city-tabpanel">
      <p>目标在野将领：{discovered[0]?.name ?? '暂无'} · 可调配装备 {state.equipment.length} 件。</p>
      <p>寻访 20金/10粮/15体/1令；招募 30金/10粮/1令。当前剩余 {state.factions.find(({ id }) => id === factionId)?.commandsRemaining ?? 0} 令。</p>
      <div className="actions two">{['action-search-city', 'action-recruit-officer', 'action-reward-officer', 'action-transfer-equipment', 'action-change-troop-type'].map((id) => <CommandButton key={id} {...item(id)} run={() => { if (id === 'action-change-troop-type' && selectedOfficer?.troopType === troopType) return; onCommand(item(id).command); }} />)}</div>
      <p>
        已发现武将：{discovered.map((officer) => (
          <button type="button" key={officer.id} onClick={() => setOfficer(officer.id)}>
            {officer.name}
          </button>
        ))}
      </p>
      <small>装备归属标记：随身／城库／遗失</small>
      {state.officers.filter((officer) => officer.status === 'captured' && officer.captorFactionId === factionId).length > 0 && <section className="prisoner-shortcuts" aria-label="己方俘虏">
        <h4>己方俘虏 <span className="count-badge">{state.officers.filter((officer) => officer.status === 'captured' && officer.captorFactionId === factionId).length}</span></h4>
        {state.officers.filter((officer) => officer.status === 'captured' && officer.captorFactionId === factionId).map((prisoner) => {
          const persuade = { type: 'persuadePrisoner' as const, factionId, officerId: prisoner.id, cityId };
          const preview = playerPreview(session, persuade);
          return <article key={prisoner.id} className="prisoner-shortcut"><strong>{prisoner.name} · 忠诚 {prisoner.loyalty}</strong>
            <CommandButton id={`action-persuade-prisoner-${prisoner.id}`} label={`劝降登庸${preview.successProbability === undefined ? '' : ` · 成功率 ${Math.round(preview.successProbability)}%`}`} preview={preview} run={() => onCommand(persuade)} />
            <CommandButton id={`action-release-prisoner-${prisoner.id}`} label="释放" preview={playerPreview(session, { type: 'releasePrisoner', factionId, officerId: prisoner.id })} run={() => onCommand({ type: 'releasePrisoner', factionId, officerId: prisoner.id })} />
            <CommandButton id={`action-dismiss-prisoner-${prisoner.id}`} label="遣散" preview={playerPreview(session, { type: 'dismissPrisoner', factionId, officerId: prisoner.id })} run={() => onCommand({ type: 'dismissPrisoner', factionId, officerId: prisoner.id })} />
          </article>;
        })}
      </section>}
    </section>}
  </>;
}
