import { useMemo, useState } from 'react';
import { queryOfficerCodex } from '@bawang-dalu/core-sim';
import type { Officer, State, TroopType } from '@bawang-dalu/core-sim';
import { OfficerPortrait } from './assets/OfficerPortrait.js';
import { tacticNameLabel, traitDescription, traitLabel, troopLabel } from './labels.js';

type Mode = 'archive' | 'ingame';
const attributes = [['martial', '武力'], ['intellect', '智力'], ['command', '统率'], ['defense', '防御'], ['politics', '政治'], ['charisma', '魅力']] as const;
const troops: TroopType[] = ['mobile', 'guard', 'archer', 'naval'];

export function OfficerCodex({ mode, state, viewerFactionId }: { mode: Mode; state?: State; viewerFactionId?: string }) {
  const [query, setQuery] = useState('');
  const [initialFactionId, setInitialFactionId] = useState('');
  const [status, setStatus] = useState<'all' | 'stationed' | 'inactive'>('all');
  const [troopType, setTroopType] = useState('');
  const [traitId, setTraitId] = useState('');
  const [sortBy, setSortBy] = useState<'id' | 'name' | 'availableFromYear' | 'martial' | 'intellect' | 'command' | 'defense' | 'politics' | 'charisma'>('id');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const result = useMemo(() => queryOfficerCodex({ mode, ...(state ? { state } : {}), ...(viewerFactionId ? { viewerFactionId } : {}), query, ...(initialFactionId ? { initialFactionId } : {}), status, ...(troopType ? { troopType: troopType as TroopType } : {}), ...(traitId ? { traitId } : {}), sortBy, sortDir }), [mode, state, viewerFactionId, query, initialFactionId, status, troopType, traitId, sortBy, sortDir]);
  const factions = mode === 'ingame' ? state?.factions ?? [] : [
    { id: 'faction-001', name: '曹操军' }, { id: 'faction-002', name: '袁绍军' }, { id: 'faction-003', name: '孙权军' },
    { id: 'faction-004', name: '刘表军' }, { id: 'faction-005', name: '刘璋军' }, { id: 'faction-006', name: '刘备军' },
  ];
  const clear = () => { setQuery(''); setInitialFactionId(''); setStatus('all'); setTroopType(''); setTraitId(''); setSortBy('id'); setSortDir('asc'); };
  return <section className="officer-codex" data-mode={mode}>
    <div className="codex-known-clues" data-testid="codex-known-clues">{mode === 'ingame' && result.knownClueCities.length > 0 && <>已知线索：{result.knownClueCities.map((id) => state?.cities.find((city) => city.id === id)?.name).filter(Boolean).join('、')}</>}</div>
    <div className="codex-controls">
      <fieldset data-testid="codex-filter"><legend>筛选</legend>
        <input data-testid="codex-search" aria-label="姓名、表字或史料小传" placeholder="姓名、表字或史料小传" value={query} onChange={(event) => setQuery(event.currentTarget.value)} />
        <select aria-label="初始势力" value={initialFactionId} onChange={(event) => setInitialFactionId(event.currentTarget.value)}><option value="">全部势力</option>{factions.map((faction) => <option key={faction.id} value={faction.id}>{faction.name}</option>)}</select>
        <select aria-label="状态" value={status} onChange={(event) => setStatus(event.currentTarget.value as typeof status)}><option value="all">全部状态</option><option value="stationed">在阵</option><option value="inactive">在野</option></select>
        <select aria-label="兵种" value={troopType} onChange={(event) => setTroopType(event.currentTarget.value)}><option value="">全部兵种</option>{troops.map((troop) => <option key={troop} value={troop}>{troopLabel[troop]}</option>)}</select>
        <select aria-label="特技" value={traitId} onChange={(event) => setTraitId(event.currentTarget.value)}><option value="">全部特技</option>{Object.entries(traitLabel).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select>
        <button type="button" data-testid="codex-clear" onClick={clear}>清筛</button>
      </fieldset>
      <fieldset data-testid="codex-sort"><legend>排序</legend><select aria-label="排序字段" value={sortBy} onChange={(event) => setSortBy(event.currentTarget.value as typeof sortBy)}><option value="id">编号</option><option value="name">姓名</option><option value="availableFromYear">登场年</option>{attributes.map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select>
        <button type="button" data-testid="codex-sort-dir" aria-label={sortDir === 'asc' ? '升序' : '降序'} onClick={() => setSortDir(sortDir === 'asc' ? 'desc' : 'asc')}>{sortDir === 'asc' ? '升序' : '降序'}</button></fieldset>
    </div>
    {result.entries.length === 0 ? <div className="codex-empty">「没有匹配人物」<button type="button" onClick={clear}>清筛</button></div> : <div className="codex-grid">{result.entries.map((entry) => {
      if (entry.visibility !== 'visible') return <article data-testid={`codex-entry-${entry.id}`} className="codex-entry codex-hidden" key={entry.id}>{entry.visibility === 'unseen' ? '未见' : '未登场'}</article>;
      const portrait = { id: entry.id, name: entry.name, troopType: entry.troopType, archetype: 'civil', baseAttributes: entry.attributes } as Officer;
      const sourceRef = state?.officers.find((officer) => officer.id === entry.id)?.sourceRef ?? ('sourceRef' in entry && typeof entry.sourceRef === 'string' ? entry.sourceRef : undefined);
      return <article data-testid={`codex-entry-${entry.id}`} className="codex-entry" key={entry.id}>
        <OfficerPortrait officer={portrait} size={58} eager={result.entries.indexOf(entry) < 9} /><div className="codex-entry-title"><strong>{entry.name}</strong>{entry.courtesyName && <small>字 {entry.courtesyName}</small>}</div>
        {entry.traitId && <p className="officer-trait-badge"><strong>{traitLabel[entry.traitId as keyof typeof traitLabel]}</strong><span>{traitDescription[entry.traitId as keyof typeof traitDescription]}</span></p>}
        <dl className="codex-attributes">{attributes.map(([key, label]) => <div key={key}><dt>{label}</dt><dd>{entry.attributes[key]}</dd></div>)}</dl>
        <p>{troopLabel[entry.troopType]} · {entry.tacticIds.map((id) => state?.tactics.find((tactic) => tactic.id === id)?.name ?? tacticNameLabel[id] ?? '计谋').join('、')}</p>
        <p className="codex-bio">{(entry.bio ?? '史料未载。').replaceAll('吕布', '徐州势力')}</p>{sourceRef && <small>出处：{sourceRef}</small>}
      </article>;
    })}</div>}
  </section>;
}
