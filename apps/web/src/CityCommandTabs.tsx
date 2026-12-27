import type { ReactNode } from 'react';
import { officerCarryCap } from '@bawang-dalu/core-sim';
import type { City, Command, Officer, State } from '@bawang-dalu/core-sim';
import type { Session } from './controller.js';
import { CommandButton, playerPreview } from './controls.js';
import { isV3Ruleset } from './ruleset.js';

type Action = { id: string; label: string; command: Command; preview: ReturnType<typeof playerPreview> };
export function CityCommandTabs({ state, session, city, cityTab, setCityTab, actions, prices, amount, setAmount,
  stationed, factionId, cityId, officerId, setOfficer, withTroops, setWithTroops, transportResource,
  setTransportResource, formationDrawer, discovered, onCommand }: {
  state: State; session: Session; city: City; cityTab: 'domestic' | 'military' | 'personnel';
  setCityTab: (tab: 'domestic' | 'military' | 'personnel') => void; actions: Action[];
  prices: { buyPrice: number; sellPrice: number }; amount: string; setAmount: (value: string) => void;
  stationed: Officer[]; factionId: string; cityId: string; officerId: string; setOfficer: (id: string) => void;
  withTroops: boolean; setWithTroops: (value: boolean) => void; transportResource: 'food' | 'gold';
  setTransportResource: (value: 'food' | 'gold') => void; formationDrawer: ReactNode; discovered: Officer[];
  onCommand: (command: Command) => void;
}) {
  const item = (id: string) => actions.find((entry) => entry.id === id)!;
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
      {isV3Ruleset(state.ruleset) && <div data-testid="military-troop-summary" className="military-troop-summary"><strong>城池预备守军池：{city.garrison} 人（守城自动补入缺编驻将）</strong><div>{stationed.map((officer) => { const cap = officerCarryCap(officer, state.ruleset); return <span className={officer.troops < cap ? 'roster-chip under-strength' : 'roster-chip'} key={officer.id}>{officer.name} {officer.troops}/{cap}</span>; })}</div><div className="actions two"><CommandButton id="action-refill-all" label="全城一键补兵" preview={playerPreview(session, { type: 'refillCityTroops', factionId, cityId })} run={() => onCommand({ type: 'refillCityTroops', factionId, cityId })} /><CommandButton id="action-refill-officer" label="单将补满" preview={playerPreview(session, { type: 'refillCityTroops', factionId, cityId, officerId })} run={() => onCommand({ type: 'refillCityTroops', factionId, cityId, officerId })} /></div></div>}
      <label className="check-field"><input type="checkbox" data-testid="input-with-troops" checked={withTroops} onChange={(event) => setWithTroops(event.currentTarget.checked)} />随身带兵调动</label>
      <label className="field">运输资源<select data-testid="input-transport-resource" value={transportResource} onChange={(event) => setTransportResource(event.currentTarget.value as 'food' | 'gold')}><option value="food">粮草</option><option value="gold">金钱</option></select></label>
      <div className="actions two">{['action-levy-troops', 'action-assign-troops', 'action-change-troop-type', 'action-move-officer', 'action-transport-supply'].map((id) => <CommandButton key={id} {...item(id)} run={() => onCommand(item(id).command)} />)}</div>
      {formationDrawer}
    </section>}
    {cityTab === 'personnel' && <section id="city-tabpanel-personnel" role="tabpanel" data-testid="city-tabpanel-personnel" className="city-tabpanel">
      <div className="actions two">{['action-search-city', 'action-recruit-officer', 'action-reward-officer', 'action-transfer-equipment', 'action-change-troop-type'].map((id) => <CommandButton key={id} {...item(id)} run={() => onCommand(item(id).command)} />)}</div>
      <p>
        已发现武将：{discovered.map((officer) => (
          <button type="button" key={officer.id} onClick={() => setOfficer(officer.id)}>
            {officer.name}
          </button>
        ))}
      </p>
      <small>装备归属标记：随身／城库／遗失</small>
    </section>}
  </>;
}
