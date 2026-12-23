import type { Officer, State } from '@bawang-dalu/core-sim';
import { OfficerPortrait } from './assets/OfficerPortrait.js';
import { buildOfficerPortraitSpec } from './assets/portraitModel.js';
import { equipmentSummary, factionName, officerStatusLabel, troopLabel } from './labels.js';

const attributes = [['martial', '武', '武力'], ['intellect', '智', '智略'], ['command', '统', '统率'],
  ['defense', '防', '防御'], ['politics', '政', '政务'], ['charisma', '魅', '魅力']] as const;
const costumes = { ruler: '领袖', strategist: '谋士', warrior: '猛将', commander: '统将', admiral: '水军将领', civil: '文臣' } as const;

export function OfficerStats({ officer }: { officer: Officer }) {
  return <dl className="officer-stats" aria-label="六项属性">{attributes.map(([key, short, name]) => {
    const value = officer.baseAttributes[key];
    return <div key={key}><dt aria-label={name}>{short}</dt><dd>
      {value !== undefined && <progress aria-label={name} max={100} value={value} />}
      <span>{value ?? '未录'}</span></dd></div>;
  })}</dl>;
}
export function OfficerBio({ officer }: { officer: Officer }) {
  return <p className="officer-bio" data-testid="officer-bio">{officer.bio ?? `${officerStatusLabel[officer.status]} · ${troopLabel[officer.troopType]}，现领兵 ${officer.troops}。`}</p>;
}
export function OfficerDetail({ state, officer, onClose }: { state: State; officer: Officer; onClose: () => void }) {
  const city = state.cities.find(({ id }) => id === officer.cityId);
  return <section className="officer-detail" data-testid="officer-detail-card" aria-label={`${officer.name}详情`}>
    <div className="panel-heading"><div className="emblem-label"><OfficerPortrait officer={officer} size={48} />
      <div><h3>{officer.name}{officer.courtesyName && <small> 字 {officer.courtesyName}</small>}</h3>
        <p>{factionName(state, officer.factionId)} · {costumes[officer.archetype ?? buildOfficerPortraitSpec(officer).archetype]} · {city?.name} {officerStatusLabel[officer.status]}</p></div></div>
      <button type="button" data-testid="officer-detail-close" onClick={onClose}>收起</button></div>
    <OfficerBio officer={officer} />
    <OfficerStats officer={officer} />
    <p>{troopLabel[officer.troopType]} · 兵力 {officer.troops} · 体力 {officer.stamina}</p>
    <p>装备：{equipmentSummary(state, officer.equipmentIds)}</p>
  </section>;
}
