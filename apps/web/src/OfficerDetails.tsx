import { officerCarryCap, traitIdForOfficer } from '@bawang-dalu/core-sim';
import type { Officer, State } from '@bawang-dalu/core-sim';
import { OfficerPortrait } from './assets/OfficerPortrait.js';
import { buildOfficerPortraitSpec } from './assets/portraitModel.js';
import { equipmentSummary, factionName, officerStatusLabel, traitDescription, traitLabel, troopLabel } from './labels.js';

const attributes = [['martial', '武', '武力'], ['intellect', '智', '智略'], ['command', '统', '统率'],
  ['defense', '防', '防御'], ['politics', '政', '政务'], ['charisma', '魅', '魅力']] as const;
const costumes = { ruler: '领袖', strategist: '谋士', warrior: '猛将', commander: '统将', admiral: '水军将领', civil: '文臣' } as const;

export function OfficerStats({ officer }: { officer: Officer }) {
  return <dl className="officer-stats" aria-label="六项属性">{attributes.map(([key, short, name]) => {
    const value = officer.baseAttributes[key];
    return <div key={key}><dt aria-label={name}>{short}</dt><dd>
      {value !== undefined && <progress data-testid={`officer-stat-${key}`} aria-label={name} max={100} value={value} />}
      <span>{value ?? '未录'}</span></dd></div>;
  })}</dl>;
}
export function OfficerBio({ officer }: { officer: Officer }) {
  return <p className="officer-bio" data-testid="officer-bio">{officer.bio ?? `${officerStatusLabel[officer.status]} · ${troopLabel[officer.troopType]}，现领兵 ${officer.troops}。`}</p>;
}
export function OfficerDetail({ state, officer, onClose }: { state: State; officer: Officer; onClose?: () => void }) {
  const city = state.cities.find(({ id }) => id === officer.cityId);
  const carryCap = officerCarryCap(officer);
  const traitId = traitIdForOfficer(officer.id, officer.troopType);
  return <section className="officer-detail" data-testid="officer-detail-card" aria-label={`${officer.name}详情`}>
    <div className="panel-heading"><div className="emblem-label"><div className="officer-detail-portrait" data-testid="officer-detail-portrait"><OfficerPortrait officer={officer} size={80} eager /></div>
      <div><h3>{officer.name}{officer.courtesyName && <small className="officer-detail-courtesy" data-testid="officer-detail-courtesy"> 字 {officer.courtesyName}</small>}</h3>
        <p>{factionName(state, officer.factionId)} · {costumes[officer.archetype ?? buildOfficerPortraitSpec(officer).archetype]} · {city?.name} {officerStatusLabel[officer.status]}</p></div></div>
      {onClose && <button type="button" className="officer-detail-close" data-testid="officer-detail-close" onClick={onClose}>收起</button>}</div>
    <div className="officer-detail-bio" data-testid="officer-detail-bio"><OfficerBio officer={officer} /></div>
    <p className="officer-detail-source" data-testid="officer-detail-source">史源：{officer.sourceRef ?? '《三国志·本传》'}</p>
    <OfficerStats officer={officer} />
    {traitId && <p className="officer-trait-badge" data-testid="officer-trait"><strong>{traitLabel[traitId]}</strong><span>{traitDescription[traitId]}</span></p>}
    <p>兵种：{troopLabel[officer.troopType]} · 兵力 {officer.troops}／{carryCap} · 忠诚 {officer.loyalty} · 体力 {officer.stamina}</p>
    <div className="officer-detail-skills" aria-label="计谋"><span>计谋</span>{officer.tacticIds.map((id) => <span className="skill-chip" data-testid={`officer-skill-${id}`} key={id}>{state.tactics.find((tactic) => tactic.id === id)?.name ?? '计谋'}</span>)}</div>
    <div className="officer-detail-equipment" aria-label="装备"><span>装备</span>{officer.equipmentIds.length ? officer.equipmentIds.map((id, index) => <span data-testid={`officer-equipment-slot-${index}`} key={id}>{state.equipment.find((item) => item.id === id)?.name ?? equipmentSummary(state, [id])}</span>) : <span data-testid="officer-equipment-slot-0">无</span>}</div>
  </section>;
}
