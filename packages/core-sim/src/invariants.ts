import type { State } from './types.js';

export function validateStateInvariants(state: State) {
  const errors: string[] = [];
  const cityIds = new Set(state.cities.map((city) => city.id));
  const factionIds = new Set(state.factions.map((faction) => faction.id));
  const officerIds = new Set(state.officers.map((officer) => officer.id));
  const equipmentIds = new Set<string>();
  for (const city of state.cities) {
    if (city.factionId !== null && !factionIds.has(city.factionId)) errors.push(`city faction ${city.id}`);
    const seen = new Set<string>();
    for (const officerId of city.stationedOfficers) {
      if (seen.has(officerId)) errors.push(`duplicate city officer ${officerId}`);
      seen.add(officerId);
      const officer = state.officers.find((item) => item.id === officerId);
      if (!officer || officer.status !== 'stationed' || officer.cityId !== city.id || officer.expeditionUnitId !== null || officer.factionId !== city.factionId) errors.push(`stationed reciprocity ${officerId}`);
    }
    for (const value of [city.food, city.gold, city.garrison, city.defense, city.farm, city.commerce]) if (value < 0) errors.push(`negative city resource ${city.id}`);
    for (const edgeId of city.edges) if (!state.edges.some((edge) => edge.id === edgeId && (edge.from === city.id || edge.to === city.id))) errors.push(`dangling edge ${edgeId}`);
  }
  for (const officer of state.officers) {
    if (officer.status === 'stationed') {
      if (!officer.cityId || !state.cities.find((city) => city.id === officer.cityId)?.stationedOfficers.includes(officer.id)) errors.push(`missing city back-reference ${officer.id}`);
    }
    if (officer.status === 'inactive' && (officer.cityId !== null || officer.expeditionUnitId !== null || officer.factionId !== null)) errors.push(`inactive location ${officer.id}`);
    if (officer.status === 'captured' && (officer.cityId !== null || officer.expeditionUnitId !== null)) errors.push(`captured location ${officer.id}`);
    if (officer.experience < 0 || officer.troops < 0 || officer.stamina < 0 || officer.troopLimit < 0) errors.push(`negative officer ${officer.id}`);
  }
  const holders = new Set<string>();
  for (const item of state.equipment) {
    if (equipmentIds.has(item.id)) errors.push(`duplicate equipment ${item.id}`);
    equipmentIds.add(item.id);
    if (item.holderOfficerId !== null) {
      if (holders.has(item.holderOfficerId)) errors.push(`duplicate equipment holder ${item.holderOfficerId}`);
      holders.add(item.holderOfficerId);
      const officer = state.officers.find((value) => value.id === item.holderOfficerId);
      if (!officer || !officer.equipmentIds.includes(item.id)) errors.push(`equipment back-reference ${item.id}`);
    }
  }
  for (const officer of state.officers) for (const equipmentId of officer.equipmentIds) {
    const equipment = state.equipment.find((item) => item.id === equipmentId);
    if (!equipment || equipment.holderOfficerId !== officer.id) errors.push(`equipment holder mismatch ${equipmentId}`);
  }
  if (state.battle) {
    const unitOfficers = new Set<string>();
    for (const unit of state.battle.units) {
      if (unit.troops < 0 || unit.stamina < 0) errors.push(`negative battle unit ${unit.id}`);
      if (unit.officerId !== null) {
        if (!officerIds.has(unit.officerId) || unitOfficers.has(unit.officerId)) errors.push(`battle officer ${unit.officerId}`);
        unitOfficers.add(unit.officerId);
        const officer = state.officers.find((item) => item.id === unit.officerId)!;
        if (officer.status !== 'on-expedition' || officer.expeditionUnitId !== unit.id || officer.cityId !== null || officer.factionId !== unit.factionId) errors.push(`expedition reciprocity ${unit.officerId}`);
      }
    }
    for (const officer of state.officers) if (officer.status === 'on-expedition' && !unitOfficers.has(officer.id)) errors.push(`orphan expedition ${officer.id}`);
  } else if (state.officers.some((officer) => officer.status === 'on-expedition')) errors.push('expedition without battle');
  if (state.phase === 'ended' !== state.ended) errors.push('ended phase mismatch');
  if (state.phase === 'ended' && state.battle !== null) errors.push('ended battle');
  if (!cityIds.has(state.cities[0]?.id ?? '')) errors.push('no cities');
  for (const faction of state.factions) if (faction.commandsRemaining < 0) errors.push(`negative commands ${faction.id}`);
  return { valid: errors.length === 0, errors };
}
